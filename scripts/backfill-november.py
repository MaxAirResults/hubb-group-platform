#!/usr/bin/env python3
"""
Backfill November 2026 into the HUBB Group platform from GHL.

The team carried on working in GHL after the app went live on 1 Nov: bookings
reached the app through the webhook, but no job sheets or invoices were done in
it. GHL Invoicing is the record of what was actually done, so this rebuilds the
app from it:

  * one visit per GHL invoice (date = invoice date, hours / gas / materials from
    its lines, engineer from the GHL calendar that day)
  * an app invoice per GHL invoice, mirroring its lines, total and paid status,
    linked by ghl_invoice_id so the minute-by-minute sync keeps it up to date
  * a pay item per visit for the engineer (labour share, gas share)
  * the engineer assigned from the engineer calendar the booking sits on
  * duplicate jobs for the same customer (return visits that arrived as fresh
    bookings) merged into the first job; test / duplicate cancelled jobs removed
  * jobs for customers who were invoiced in November but booked before the
    webhook existed

Dry run by default: prints the plan and writes nothing.
  python3 scripts/backfill-november.py            # plan only
  python3 scripts/backfill-november.py --apply    # do it
"""
import os, sys, json, re, datetime, pathlib, urllib.request, urllib.parse, collections

APPLY = '--apply' in sys.argv
HOLD = '--hold-pay' in sys.argv
NOPAY = '--no-pay' in sys.argv   # history: jobs, visits and invoices only, no pay items (already paid out long ago)   # create every pay item as 'held' so nothing is payable until the office has checked who did each day
# Date range: --from YYYY-MM-DD --to YYYY-MM-DD (TO exclusive). Defaults to November 2026, the first backfill.
def _arg(flag, default):
    return sys.argv[sys.argv.index(flag) + 1] if flag in sys.argv and sys.argv.index(flag) + 1 < len(sys.argv) else default
FROM, TO = _arg('--from', '2026-11-01'), _arg('--to', '2026-12-01')
ROOT = pathlib.Path(__file__).resolve().parent.parent
for line in (ROOT / '.env.local').read_text().splitlines():
    if '=' in line and not line.startswith('#'):
        k, v = line.split('=', 1); os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))
SB = os.environ['VITE_SUPABASE_URL']; K = os.environ['SUPABASE_SERVICE_ROLE_KEY']
UA = {'User-Agent': 'curl/8.0'}
DIV = '53c2874d-30cd-4589-ae1e-7bae04aacb55'
MAX = 'b3c2c6b7-7cd7-4bc6-ae45-4499e84f928d'
PROFILE_BY_GHL_USER = {  # GHL user id -> app profile id
    'h4OhADITFNDHMl2vWC9h': '4e256f2f-16e4-4994-aed0-0a62b09b2506',  # Ali
    'zVzGDkUcx1SzVJQxZa4c': '378358f2-edfc-48eb-8c39-514e7b8f479f',  # Dean
    'D3xsOpP1zAlGDi65VV1U': '378f7c32-07b7-4621-9470-61d0b1fb91c4',  # Luke
    'psEZIXMMGQxY9vgFCLzz': 'a6370b6d-831f-43d2-bb44-fdab46d485db',  # Lewis
}
NAME = {'4e256f2f-16e4-4994-aed0-0a62b09b2506': 'Ali', '378358f2-edfc-48eb-8c39-514e7b8f479f': 'Dean', '378f7c32-07b7-4621-9470-61d0b1fb91c4': 'Luke',
        'a6370b6d-831f-43d2-bb44-fdab46d485db': 'Lewis', '16341c27-473a-4887-ab52-5a5cbb413227': 'Francesca', MAX: 'Max'}
REMOVE_JOBS = {'LD-2026-0010', 'LD-2026-0014', 'LD-2026-0015', 'LD-2026-0045'} if FROM == '2026-11-01' else set()  # November-only clean-up of test customer, Astley duplicates, Max's own test booking
JOB_DESC_FIELDS = ('ssu6ocPY6EBLTYa48Txf', 'wWTikughdtuIbxhhBa4J', 'qZ0PYB2H3C7g86UkZtID')
NEW_RATES = {'Leak detection - hourly rate': 130, 'Out-of-hours - hourly rate': 150}  # Max, 22 Nov 2026: rates went up mid-November
# scripts/backfill-engineers.json: { "000579": {"engineer": "Dean"}, "000587": {"engineer": "Dean", "helper": "Ali", "helper_hours": 7.5} }
# fills in who did a day when GHL cannot tell us, and splits two-engineer days.
OVERRIDES_PATH = ROOT / 'scripts' / 'backfill-engineers.json'
OVERRIDES = {k: v for k, v in (json.loads(OVERRIDES_PATH.read_text()) if OVERRIDES_PATH.exists() else {}).items() if isinstance(v, dict)}

def http(url, method='GET', body=None, headers=None):
    req = urllib.request.Request(url, method=method, data=json.dumps(body).encode() if body is not None else None,
                                 headers={**(headers or {}), **UA, **({'Content-Type': 'application/json'} if body is not None else {})})
    with urllib.request.urlopen(req) as r:
        t = r.read().decode(); return json.loads(t) if t else None
SBH = {'apikey': K, 'Authorization': f'Bearer {K}'}
def sb(path, method='GET', body=None, prefer='return=representation'):
    if method != 'GET' and not APPLY: return [{'id': 'dry-run'}]
    return http(f"{SB}/rest/v1/{path}", method, body, {**SBH, 'Prefer': prefer})

profiles = sb("profiles?select=id,full_name")
PROFILE_BY_NAME = {p['full_name'].split(' ')[0].lower(): p['id'] for p in profiles}
for p in profiles: NAME.setdefault(p['id'], p['full_name'].split(' ')[0])
def profile_named(name):
    pid = PROFILE_BY_NAME.get((name or '').strip().lower())
    if not pid: sys.exit(f"'{name}' is not in the app's Team yet - add them (Team -> Add a person), then run this again")
    return pid
integ = sb(f"division_integrations?select=secret,external_id&provider=eq.ghl&division_id=eq.{DIV}")[0]
G = {'Authorization': f"Bearer {integ['secret']}", 'Version': '2021-07-28', 'Accept': 'application/json'}
LOC = integ['external_id']; B = 'https://services.leadconnectorhq.com'
division = sb(f"divisions?select=vat_rate,pay_labour_share_pct,pay_gas_share_pct,legal_entity&id=eq.{DIV}")[0]
LAB, GAS = division['pay_labour_share_pct'] / 100, division['pay_gas_share_pct'] / 100
r2 = lambda n: round(float(n or 0) + 1e-9, 2)

# ── GHL: invoices, calendar events, users ──────────────────────────────────
invoices, off = [], 0
while True:
    d = http(f"{B}/invoices/?altId={LOC}&altType=location&limit=100&offset={off}", headers=G); page = d.get('invoices', [])
    invoices += page; off += 100
    if not page or off >= d.get('total', 0): break
invoices = [i for i in invoices if FROM <= (i.get('issueDate') or '')[:10] < TO and i.get('status') not in ('void', 'draft', 'deleted')]
invoices.sort(key=lambda i: (i.get('issueDate', ''), i.get('invoiceNumber', '')))
cals = [c for c in http(f"{B}/calendars/?locationId={LOC}", headers=G)['calendars'] if not re.search(r'Damp|Drainage|Dairy', c['name'])]
ms = lambda s: int(datetime.datetime.fromisoformat(s).replace(tzinfo=datetime.timezone.utc).timestamp() * 1000)
events = []
for c in cals:
    for e in http(f"{B}/calendars/events?locationId={LOC}&calendarId={c['id']}&startTime={ms('2026-10-13')}&endTime={ms(TO)}", headers=G).get('events', []):
        e['_cal'] = c['name']; events.append(e)
ev_by_contact = collections.defaultdict(list)
for e in events: ev_by_contact[e.get('contactId')].append(e)
def engineer_for(contact_id, date):
    """Profile id of the engineer whose calendar held this contact's appointment on/near `date`."""
    es = [e for e in ev_by_contact.get(contact_id, []) if e.get('appointmentStatus') != 'cancelled' and PROFILE_BY_GHL_USER.get(e.get('assignedUserId'))]
    if not es: return None
    es.sort(key=lambda e: abs((datetime.date.fromisoformat(e['startTime'][:10]) - datetime.date.fromisoformat(date)).days))
    return PROFILE_BY_GHL_USER.get(es[0].get('assignedUserId'))
def engineer_for_invoice(inv):
    """Who did the day: the override file, else the engineer who sent the invoice from their own GHL login, else the calendar."""
    o = OVERRIDES.get(str(inv.get('invoiceNumber')), {})
    if o.get('engineer'): return profile_named(o['engineer'])
    for k in ('sentBy', 'updatedBy'):
        if PROFILE_BY_GHL_USER.get(inv.get(k)): return PROFILE_BY_GHL_USER[inv[k]]
    return engineer_for((inv.get('contactDetails') or {}).get('id'), inv['issueDate'][:10])
def helper_for_invoice(inv):
    o = OVERRIDES.get(str(inv.get('invoiceNumber')), {})
    return (profile_named(o['helper']), float(o.get('helper_hours') or 0)) if o.get('helper') else (None, 0)
def future_appt(contact_id):
    today = datetime.date.today().isoformat()
    es = sorted([e for e in ev_by_contact.get(contact_id, []) if e['startTime'][:10] >= today and e.get('appointmentStatus') != 'cancelled'], key=lambda e: e['startTime'])
    return es[0] if es else None

# ── App: jobs, visits ──────────────────────────────────────────────────────
jobs = sb(f"jobs?select=*&division_id=eq.{DIV}&order=job_number")
by_contact = collections.defaultdict(list)
for j in jobs: by_contact[j['ghl_contact_id']].append(j)
existing_visits = sb(f"visits?select=id,job_id&division_id=eq.{DIV}")
existing_invoices = sb(f"invoices?select=id,job_id,ghl_invoice_id&division_id=eq.{DIV}")
already = {i['ghl_invoice_id'] for i in existing_invoices if i['ghl_invoice_id']}

plan = {'remove': [], 'merge': [], 'create': [], 'visits': [], 'assign': [], 'unresolved': [], 'noinvoice': []}
log = lambda *a: print(*a)

# 1. remove test / duplicate cancelled jobs
for j in jobs:
    if j['job_number'] in REMOVE_JOBS: plan['remove'].append(j)

# 2. the primary job per customer; the rest merge into it
primary = {}
for cid, js in by_contact.items():
    if not cid: continue
    live = [j for j in js if j['status'] != 'cancelled' and j['job_number'] not in REMOVE_JOBS]
    # a "cancelled" job whose customer was actually invoiced in November is live after all
    if not live and any((i.get('contactDetails') or {}).get('id') == cid for i in invoices):
        live = [j for j in js if j['job_number'] not in REMOVE_JOBS]
    if not live: continue
    live.sort(key=lambda j: j['job_number']); primary[cid] = live[0]
    for extra in live[1:]: plan['merge'].append((extra, live[0]))

# 3. invoices -> visits + app invoices per job (creating the job if it is missing)
def classify(item):
    n = (item.get('name') or '').lower()
    if 'gas' in n: return 'gas'
    if 'material' in n: return 'materials'
    if 'out-of-hours' in n or 'out of hours' in n or 'rate 2' in n: return 'ooh'
    if 'labour' in n or 'rate 1' in n or 'trace' in n: return 'labour'
    return 'other'
created_jobs = {}
for inv in invoices:
    cd = inv.get('contactDetails') or {}; cid = cd.get('id')
    if inv['_id'] in already: continue
    if OVERRIDES.get(str(inv.get('invoiceNumber')), {}).get('skip'): plan.setdefault('skipped', []).append(f"GHL {inv.get('invoiceNumber')} {cd.get('name')} - skipped (job was not in November)"); continue
    job = primary.get(cid) or created_jobs.get(cid)
    if not job:
        try: c = http(f"{B}/contacts/{cid}", headers=G)['contact']
        except Exception: c = {}
        cf = {f['id']: f.get('value') for f in c.get('customFields', [])}
        reported = next((str(cf[k]).strip() for k in JOB_DESC_FIELDS if cf.get(k)), '')
        ev = sorted(ev_by_contact.get(cid, []), key=lambda e: e['startTime'])
        first = ev[0] if ev else None
        addr = cd.get('address') or {}
        address = ', '.join(x for x in [c.get('address1') or addr.get('addressLine1'), c.get('city') or addr.get('city'), c.get('postalCode') or addr.get('postalCode')] if x) or '(address to confirm)'
        job = {'_new': True, 'division_id': DIV, 'status': 'booked', 'source': 'GHL', 'customer_name': cd.get('name') or f"{c.get('firstName','')} {c.get('lastName','')}".strip(),
               'customer_email': (cd.get('email') or c.get('email') or ''), 'customer_phone': (cd.get('phoneNo') or c.get('phone') or ''),
               'address': address, 'postcode': c.get('postalCode') or addr.get('postalCode') or '', 'reported': reported,
               'scheduled_date': first['startTime'][:10] if first else inv['issueDate'][:10], 'scheduled_time': first['startTime'][11:16] if first else '09:00',
               'assigned_to': engineer_for(cid, inv['issueDate'][:10]), 'ghl_contact_id': cid, 'ghl_appointment_id': first['id'] if first else None,
               'synced_at': datetime.datetime.now(datetime.timezone.utc).isoformat(), 'created_by': MAX, 'invoice_each_day': True, 'job_number': None, 'id': None}
        created_jobs[cid] = job; plan['create'].append(job)
    items = inv.get('invoiceItems', [])
    hours = sum(float(it.get('qty') or 0) for it in items if classify(it) == 'labour')
    ooh = sum(float(it.get('qty') or 0) for it in items if classify(it) == 'ooh')
    gas_items = [it for it in items if classify(it) == 'gas']
    bottles = int(sum(float(it.get('qty') or 0) for it in gas_items))
    gas_total = sum(float(it.get('qty') or 0) * float(it.get('amount') or 0) for it in gas_items)
    labour_total = sum(float(it.get('qty') or 0) * float(it.get('amount') or 0) for it in items if classify(it) in ('labour', 'ooh'))
    mats_total = sum(float(it.get('qty') or 0) * float(it.get('amount') or 0) for it in items if classify(it) == 'materials')
    lines = [{'description': (it.get('name') or 'Item').strip() + (f" - {re.sub('<[^>]+>', '', it.get('description') or '').strip()}" if it.get('description') else ''),
              'qty': float(it.get('qty') or 0), 'unit': 'bottle' if classify(it) == 'gas' else ('hr' if classify(it) in ('labour', 'ooh') else 'item'), 'unit_price': float(it.get('amount') or 0)} for it in items]
    paid = inv.get('status') == 'paid'
    eng = engineer_for_invoice(inv) or job.get('assigned_to')
    helper, helper_hours = helper_for_invoice(inv)
    plan['visits'].append({'job': job, 'inv': inv, 'date': inv['issueDate'][:10], 'hours': hours, 'ooh': ooh, 'bottles': bottles, 'gas_total': gas_total, 'labour_total': labour_total,
                           'mats_total': mats_total, 'lines': lines, 'paid': paid, 'engineer': eng, 'total': float(inv.get('total') or 0),
                           'subtotal': float(inv.get('subTotal') if inv.get('subTotal') is not None else (inv.get('total') or 0) / (1 + division['vat_rate'] / 100)), 'helper': helper, 'helper_hours': helper_hours,
                           'rate': next((float(it.get('amount') or 0) for it in items if classify(it) == 'labour'), 110.0),
                           'summary': re.sub('<[^>]+>', '', (inv.get('termsNotes') or '')).strip()[:0] or f"Backfilled from GHL invoice {inv.get('invoiceNumber')}"})
    if not eng: plan['unresolved'].append(f"GHL {inv.get('invoiceNumber')} {job['customer_name']} {inv['issueDate'][:10]}: engineer unknown - add to scripts/backfill-engineers.json")
    elif hours + ooh > 10 and not helper: plan['unresolved'].append(f"GHL {inv.get('invoiceNumber')} {job['customer_name']} {inv['issueDate'][:10]}: {hours + ooh:g} hr in one day looks like two engineers - all pay goes to {NAME.get(eng)} unless split in scripts/backfill-engineers.json")
    if mats_total: plan['unresolved'].append(f"{job.get('job_number') or 'NEW'} {job['customer_name']}: £{mats_total:.2f} materials on GHL {inv.get('invoiceNumber')} - no cost receipt, so no materials reimbursement in pay")

# 4. engineer for future / unassigned jobs from the calendar; past jobs with no invoice
today = datetime.date.today().isoformat()
inv_contacts = {(i.get('contactDetails') or {}).get('id') for i in invoices}
for cid, j in primary.items():
    if not j['assigned_to']:
        eng = engineer_for(cid, j['scheduled_date'] or today)
        if eng: plan['assign'].append((j, eng))
    if (j['scheduled_date'] or '') < today and cid not in inv_contacts and j['status'] == 'booked':
        plan['noinvoice'].append(j)

# ── print the plan ─────────────────────────────────────────────────────────
log(f"\n{'APPLYING' if APPLY else 'DRY RUN'} - November backfill from GHL ({len(invoices)} GHL invoices, {len(events)} calendar events)\n")
log(f"Remove ({len(plan['remove'])}): " + ', '.join(f"{j['job_number']} {j['customer_name']}" for j in plan['remove']))
log(f"\nMerge duplicates into the first job ({len(plan['merge'])}):")
for extra, into in plan['merge']: log(f"  {extra['job_number']} ({extra['scheduled_date']}) -> {into['job_number']} {into['customer_name']}")
log(f"\nCreate jobs for invoiced customers booked before the webhook ({len(plan['create'])}):")
for j in plan['create']: log(f"  {j['customer_name']:26s} {j['postcode']:9s} booked {j['scheduled_date']} {j['scheduled_time']}  engineer {NAME.get(j['assigned_to'], '?')}")
log(f"\nVisits + invoices ({len(plan['visits'])}):")
byjob = collections.defaultdict(list)
for v in plan['visits']: byjob[id(v['job'])].append(v)
tot = collections.Counter()
for vs in byjob.values():
    j = vs[0]['job']; log(f"  {j.get('job_number') or 'NEW'} {j['customer_name']}")
    for n, v in enumerate(sorted(vs, key=lambda v: v['date']), 1):
        pay = r2(v['labour_total'] * LAB + v['gas_total'] * GAS)
        who = NAME.get(v['engineer'], '??') + (f"+{NAME.get(v['helper'])}" if v['helper'] else '')
        log(f"     day {n} {v['date']}  {who:10s} {v['hours']:>4}h{(' +' + str(v['ooh']) + 'h ooh') if v['ooh'] else '':10s} gas x{v['bottles']}  GHL {v['inv']['invoiceNumber']} £{v['total']:>8.2f} {v['inv']['status']:5s} pay £{pay:.2f}")
        tot['inv'] += v['total']; tot['pay'] += pay; tot['paid' if v['paid'] else 'unpaid'] += v['total']
log(f"\n  Totals: invoiced £{tot['inv']:.2f} (paid £{tot['paid']:.2f}, outstanding £{tot['unpaid']:.2f}), engineer pay £{tot['pay']:.2f}")
log(f"\nAssign engineer from the GHL calendar ({len(plan['assign'])}):")
for j, eng in plan['assign']: log(f"  {j['job_number']} {j['customer_name']:26s} {j['scheduled_date']} -> {NAME.get(eng)}")
log(f"\nPast jobs with no GHL invoice - decide: cancel, or invoice missing ({len(plan['noinvoice'])}):")
for j in plan['noinvoice']: log(f"  {j['job_number']} {j['customer_name']:26s} {j['scheduled_date']} {j['scheduled_time']} {NAME.get(j['assigned_to'], 'unassigned')}")
for x in plan.get('skipped', []): log('  ' + x)
log(f"\nTo check by hand ({len(plan['unresolved'])}):")
for u in plan['unresolved']: log(f"  {u}")
if not APPLY: log("\nNothing written. Run with --apply to do it."); sys.exit(0)

# ── apply ──────────────────────────────────────────────────────────────────
now = datetime.datetime.now(datetime.timezone.utc).isoformat()
def act(job_id, actor, what): sb('activity', 'POST', {'job_id': job_id, 'division_id': DIV, **({'actor_id': actor} if actor and '-' in actor else {'actor_label': actor or 'System'}), 'what': what}, prefer='return=minimal')
for j in plan['remove']:
    sb(f"jobs?id=eq.{j['id']}", 'DELETE', prefer='return=minimal'); log('removed', j['job_number'])
for extra, into in plan['merge']:
    sb(f"jobs?id=eq.{extra['id']}", 'DELETE', prefer='return=minimal')
    act(into['id'], MAX, f"Return visit {extra['scheduled_date']} {extra['scheduled_time'] or ''} merged into this job (was {extra['job_number']})")
for j in plan['create']:
    num = sb('rpc/next_number', 'POST', {'p_division': DIV, 'p_kind': 'job'})
    row = {k: v for k, v in j.items() if not k.startswith('_') and k not in ('id', 'job_number')}; row['job_number'] = num
    j['id'] = sb('jobs', 'POST', row)[0]['id']; j['job_number'] = num
    act(j['id'], MAX, f"Added from GHL during the November backfill (booked before the app's webhook existed)")
    if j['assigned_to']: act(j['id'], MAX, f"Assigned {NAME.get(j['assigned_to'])} (from the GHL calendar)")
    log('created', num, j['customer_name'])
for j, eng in plan['assign']:
    sb(f"jobs?id=eq.{j['id']}", 'PATCH', {'assigned_to': eng, 'updated_at': now}, prefer='return=minimal'); act(j['id'], MAX, f"Assigned {NAME.get(eng)} (from the GHL calendar)")
for vs in byjob.values():
    j = vs[0]['job']; jid = j['id']; cid = j['ghl_contact_id']
    # A job already backfilled (its earlier days are linked to GHL invoices) keeps
    # them - the new invoices become the next days. A job with only hand-made
    # stubs starts clean: the GHL record replaces them.
    linked = [i for i in existing_invoices if i['ghl_invoice_id'] and i.get('job_id') == jid]
    kept = sb(f"visits?select=id,day_no,date,invoice_id&job_id=eq.{jid}&order=day_no") if linked else []
    if not kept:
        for t in ('pay_items', 'time_entries', 'visits'): sb(f"{t}?job_id=eq.{jid}", 'DELETE', prefer='return=minimal')
    vs.sort(key=lambda v: v['date']); all_paid = all(bool(sb(f"invoices?select=status&id=eq.{k['invoice_id']}")[0]['status'] == 'paid') for k in kept if k['invoice_id']); last = None
    if kept: sb(f"visits?id=eq.{kept[-1]['id']}", 'PATCH', {'continues': True}, prefer='return=minimal')
    for n, v in enumerate(vs, len(kept) + 1):
        inv = v['inv']; number = sb('rpc/next_number', 'POST', {'p_division': DIV, 'p_kind': 'invoice'})
        eng = v['engineer'] or j.get('assigned_to'); hh = v['helper_hours'] if v['helper'] else 0
        vrow = {'job_id': jid, 'division_id': DIV, 'profile_id': eng or MAX, 'day_no': n, 'date': v['date'], 'arrived_at': '09:00', 'left_at': None,
                'hours': v['hours'] - hh, 'ooh_hours': v['ooh'], 'tracer_gas': v['bottles'] > 0, 'tracer_bottles': v['bottles'], 'out_of_hours': v['ooh'] > 0, 'helper_id': v['helper'], 'helper_hours': hh, 'helper_ooh_hours': 0,
                'summary': v['summary'], 'office_notes': ('ENGINEER UNKNOWN - placeholder, fix in scripts/backfill-engineers.json. ' if not eng else '') + 'Backfilled from GHL - hours and gas taken from the GHL invoice, not a job sheet', 'continues': n < len(kept) + len(vs), 'submitted_at': f"{v['date']}T17:00:00+00:00"}
        vid = sb('visits', 'POST', vrow)[0]['id']
        irow = {'job_id': jid, 'division_id': DIV, 'visit_id': vid, 'number': number, 'status': 'paid' if v['paid'] else 'raised', 'auto': True, 'lines': v['lines'],
                'subtotal': r2(v['subtotal']), 'vat': r2(v['total'] - v['subtotal']), 'total': r2(v['total']), 'raised_at': f"{v['date']}T17:00:00+00:00", 'payment_link': None,
                'paid_at': (inv.get('lastPaidAt') or inv.get('updatedAt') or now) if v['paid'] else None, 'paid_via': 'ghl' if v['paid'] else None,
                'ghl_invoice_id': inv['_id'], 'ghl_invoice_number': inv.get('invoiceNumber'), 'ghl_status': inv.get('status'), 'ghl_sent_at': inv.get('createdAt'),
                'notes': f"Day {n}, {v['date']}: backfilled from GHL invoice {inv.get('invoiceNumber')}"}
        iid = sb('invoices', 'POST', irow)[0]['id']
        sb(f"visits?id=eq.{vid}", 'PATCH', {'invoice_id': iid}, prefer='return=minimal')
        if eng and not NOPAY:
            helper_labour = r2(hh * v['rate'] * LAB) if v['helper'] else 0
            sb('time_entries', 'POST', {'job_id': jid, 'division_id': DIV, 'profile_id': eng, 'date': v['date'], 'hours': v['hours'] - hh + v['ooh'], 'out_of_hours': v['ooh'] > 0, 'source': 'report', 'visit_id': vid, 'note': 'Backfilled from GHL'}, prefer='return=minimal')
            labour, gasp = r2(v['labour_total'] * LAB - helper_labour), r2(v['gas_total'] * GAS)
            sb('pay_items', 'POST', {'job_id': jid, 'division_id': DIV, 'profile_id': eng, 'visit_id': vid, 'date': v['date'], 'earned': (inv.get('lastPaidAt') or v['date'])[:10] if (v['paid'] and not HOLD) else None, 'hours': v['hours'] - hh + v['ooh'],
                                     'labour': labour, 'gas': gasp, 'materials': 0, 'materials_cost': 0, 'capped': False, 'total': r2(labour + gasp), 'status': 'due' if (v['paid'] and not HOLD) else 'held'}, prefer='return=minimal')
            if v['helper']:
                sb('time_entries', 'POST', {'job_id': jid, 'division_id': DIV, 'profile_id': v['helper'], 'date': v['date'], 'hours': hh, 'out_of_hours': False, 'source': 'report', 'visit_id': vid, 'note': 'Second engineer - backfilled from GHL'}, prefer='return=minimal')
                sb('pay_items', 'POST', {'job_id': jid, 'division_id': DIV, 'profile_id': v['helper'], 'visit_id': vid, 'date': v['date'], 'earned': (inv.get('lastPaidAt') or v['date'])[:10] if (v['paid'] and not HOLD) else None, 'hours': hh,
                                         'labour': helper_labour, 'gas': 0, 'materials': 0, 'materials_cost': 0, 'capped': False, 'total': helper_labour, 'status': 'due' if (v['paid'] and not HOLD) else 'held'}, prefer='return=minimal')
        act(jid, v['engineer'] or MAX, f"Day {n} - {v['hours'] + v['ooh']} hr{', tracer gas x' + str(v['bottles']) if v['bottles'] else ''} - backfilled from GHL invoice {inv.get('invoiceNumber')} (£{v['total']:.2f}, {inv.get('status')})")
        all_paid = all_paid and v['paid']; last = v
    nxt = future_appt(cid)
    if nxt: patch = {'status': 'booked', 'scheduled_date': nxt['startTime'][:10], 'scheduled_time': nxt['startTime'][11:16], 'ghl_appointment_id': nxt['id']}
    else: patch = {'status': 'paid' if all_paid else 'invoiced', 'scheduled_date': last['date']}
    if not j.get('assigned_to') and last['engineer']: patch['assigned_to'] = last['engineer']
    sb(f"jobs?id=eq.{jid}", 'PATCH', {**patch, 'updated_at': now}, prefer='return=minimal')
    log('backfilled', j.get('job_number'), j['customer_name'], '->', patch['status'])
# engineer calendars -> profiles, so the webhook assigns new bookings on them automatically
cfg = sb(f"division_integrations?select=config&provider=eq.ghl&division_id=eq.{DIV}")[0]['config'] or {}
cal_cfg = [{'id': c['id'], 'name': c['name'], 'booked': 'Customer Bookings' in c['name'],
            **({'profile_id': PROFILE_BY_NAME[c['name'].split(' ')[0].lower()]} if c['name'].endswith(' Jobs') and c['name'].split(' ')[0].lower() in PROFILE_BY_NAME else {})} for c in cals]
sb(f"division_integrations?provider=eq.ghl&division_id=eq.{DIV}", 'PATCH', {'config': {**cfg, 'calendars': cal_cfg}}, prefer='return=minimal')
for desc, price in NEW_RATES.items():
    sb(f"rate_cards?division_id=eq.{DIV}&description=eq.{urllib.parse.quote(desc)}", 'PATCH', {'unit_price': price}, prefer='return=minimal')
log('rate card updated:', NEW_RATES)
log('calendars mapped:', [(c['name'], NAME.get(c.get('profile_id'))) for c in cal_cfg if c.get('profile_id')])
log('\nDone.')
