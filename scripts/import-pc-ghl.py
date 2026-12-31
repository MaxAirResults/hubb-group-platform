#!/usr/bin/env python3 -I
"""Bring every Property Care survey that exists in GHL into the app.
Free Survey and Paid Survey pipeline cards (Booked and beyond) become survey_jobs, with the
booking date from the GHL calendar, David as surveyor for free ones, the GHL contact details,
and the stage mapped from the card. Idempotent: skips contacts that already have a job.
  python3 -I scripts/import-pc-ghl.py          # dry run
  python3 -I scripts/import-pc-ghl.py --apply
"""
import json, os, sys, re, urllib.request, datetime, collections, pathlib
APPLY = '--apply' in sys.argv
ROOT = pathlib.Path(__file__).resolve().parent.parent
for line in (ROOT / '.env.local').read_text().splitlines():
    if '=' in line and not line.startswith('#'): k, v = line.split('=', 1); os.environ.setdefault(k.strip(), v.strip().strip('"'))
U = os.environ['VITE_SUPABASE_URL']; K = os.environ['SUPABASE_SERVICE_ROLE_KEY']
TOK = os.environ.get('GHL_PC_TOKEN') or re.search(r'pit-[a-z0-9-]+', pathlib.Path.home().joinpath('.claude/projects/-Users-max/memory/reference_ghl_property_care.md').read_text()).group(0)
LOC = '8cAARQonkwxFNfE8lgHP'; B = 'https://services.leadconnectorhq.com'
def http(url, headers, method='GET', body=None):
    req = urllib.request.Request(url, method=method, data=json.dumps(body).encode() if body is not None else None, headers={**headers, 'User-Agent': 'curl/8', **({'Content-Type': 'application/json'} if body is not None else {})})
    with urllib.request.urlopen(req) as r: t = r.read().decode(); return json.loads(t) if t else None
SBH = {'apikey': K, 'Authorization': f'Bearer {K}'}
def sb(path, method='GET', body=None, prefer='return=representation'):
    if method != 'GET' and not APPLY: return [{'id': 'dry-run', 'job_number': 'DRY'}]
    return http(f"{U}/rest/v1/{path}", {**SBH, 'Prefer': prefer}, method, body)
G = {'Authorization': f'Bearer {TOK}', 'Version': '2021-07-28', 'Accept': 'application/json'}
ms = lambda d: int(datetime.datetime.fromisoformat(d).replace(tzinfo=datetime.timezone.utc).timestamp() * 1000)
today = datetime.date.today().isoformat()

PIPES = {'ibjVLLGABOBCN6hRWdzv': 'free', 'ogfZhRtKhBbIUXnSRYHE': 'paid'}
CALS = {'D2YOHeR59qtGoDxH4VJu': 'free', 'XtilFRITPHQGZ9VFWnWN': 'standard', 'lBrCF2jpbDyKknlRhfwv': 'advanced'}
STAGE = {  # GHL stage name -> app pipeline_stage (None = a lead, stays in GHL)
    'New lead': None, 'Chasing 1': None, 'Chasing 2': None, 'Chasing 3': None,
    'Booked': 'booked', 'No show': 'booked', 'Surveyed': 'surveyed', 'Quoted': 'quote_sent', 'Won': 'accepted', 'Lost': 'lost',
}
profiles = sb('pc_profiles?select=id,full_name,email,role')
DAVID = next((p['id'] for p in profiles if 'david' in (p['email'] or '').lower()), None)
pipes = {p['id']: {s['id']: s['name'] for s in p['stages']} for p in http(f"{B}/opportunities/pipelines?locationId={LOC}", G)['pipelines']}
# calendar events over a wide window, by contact
start, end = '2026-06-01', (datetime.date.today() + datetime.timedelta(days=120)).isoformat()
ev_by_contact = collections.defaultdict(list)
for cid, kind in CALS.items():
    for e in http(f"{B}/calendars/events?locationId={LOC}&calendarId={cid}&startTime={ms(start)}&endTime={ms(end)}", G).get('events', []):
        if e.get('appointmentStatus') in ('cancelled',): continue
        e['_kind'] = kind; ev_by_contact[e.get('contactId')].append(e)
jobs = sb('survey_jobs?select=id,job_number,ghl_contact_id,ghl_appointment_id,survey_type,pipeline_stage')
have_contact = {j['ghl_contact_id'] for j in jobs if j['ghl_contact_id']}
plan = []
for pid, kind in PIPES.items():
    for st in ('open', 'won', 'lost', 'abandoned'):
        page = 1
        while True:
            d = http(f"{B}/opportunities/search?location_id={LOC}&pipeline_id={pid}&status={st}&limit=100&page={page}", G); opps = d.get('opportunities', [])
            for o in opps:
                stage_name = pipes[pid].get(o['pipelineStageId'], '?'); app_stage = STAGE.get(stage_name)
                if not app_stage or not o.get('contactId') or o['contactId'] in have_contact: continue
                if stage_name == 'Lost' and kind == 'paid': continue   # 123 dead paid leads: GHL keeps them
                evs = sorted(ev_by_contact.get(o['contactId'], []), key=lambda e: e['startTime'])
                ev = evs[-1] if evs else None
                plan.append({'kind': kind, 'card': o, 'stage_name': stage_name, 'app_stage': app_stage, 'event': ev})
                have_contact.add(o['contactId'])
            if len(opps) < 100: break
            page += 1
# bookings on the calendars with no card and no job
for cid, evs in ev_by_contact.items():
    if cid in have_contact: continue
    ev = sorted(evs, key=lambda e: e['startTime'])[-1]
    plan.append({'kind': 'free' if ev['_kind'] == 'free' else 'paid', 'card': None, 'stage_name': 'Booked (calendar only)', 'app_stage': 'booked' if ev['startTime'][:10] >= today else 'surveyed', 'event': ev}); have_contact.add(cid)

print(f"{'APPLY' if APPLY else 'DRY RUN'}: {len(plan)} surveys to add ({sum(1 for p in plan if p['kind']=='free')} free, {sum(1 for p in plan if p['kind']!='free')} paid)")
print('  by stage:', dict(collections.Counter(f"{p['kind']}/{p['stage_name']}" for p in plan)))
print('  without a calendar booking:', sum(1 for p in plan if not p['event']))
year = datetime.date.today().year
def next_num():
    rows = sb(f"survey_jobs?select=job_number&job_number=like.SRV-{year}-%25")
    n = max([300] + [int(m.group(1)) for r in rows for m in [re.search(r'(\d+)$', r['job_number'])] if m]) + 1
    return n
n = next_num(); made = 0
for p in sorted(plan, key=lambda p: (p['event'] or {}).get('startTime', '9')):
    cid = (p['card'] or {}).get('contactId') or p['event'].get('contactId')
    try: c = http(f"{B}/contacts/{cid}", G)['contact']
    except Exception: c = {}
    name = (p['card'] or {}).get('name') or f"{c.get('firstName', '')} {c.get('lastName', '')}".strip() or 'Customer'
    name = re.sub(r'\s*-\s*Free Survey$', '', name).strip()
    ev = p['event']; date = ev['startTime'][:10] if ev else None; time = ev['startTime'][11:16] if ev else None
    stage = p['app_stage']
    if re.search(r'Max Huxter|Lewis Work|^Test\b', name, re.I): print(f'  skip test booking: {name}'); continue
    if stage == 'booked' and date and date < today and p['stage_name'] != 'No show': stage = 'surveyed'   # the date has passed: it happened; a no-show stays booked to rebook
    row = {'job_number': f"SRV-{year}-{n:04d}", 'status': 'booked' if stage == 'booked' else 'survey_complete' if stage in ('surveyed', 'quote_sent') else 'accepted' if stage == 'accepted' else 'declined' if stage == 'lost' else 'booked',
           'customer_name': name, 'customer_email': c.get('email') or '', 'customer_phone': c.get('phone') or '',
           'property_address': ', '.join(x for x in [c.get('address1'), c.get('city')] if x) or (ev or {}).get('address') or '(address to confirm)', 'property_postcode': c.get('postalCode') or '',
           'survey_date': date, 'survey_time': time, 'survey_type': 'free' if p['kind'] == 'free' else (ev or {}).get('_kind', 'standard'),
           'assigned_surveyor_id': DAVID if p['kind'] == 'free' else None, 'pipeline_stage': stage,
           'ghl_contact_id': cid, 'ghl_appointment_id': (ev or {}).get('id'), 'ghl_opportunity_id': (p['card'] or {}).get('id'),
           'customer_type': None, 'notes': f"Imported from GHL {p['stage_name']} card on {today}" + (' · No show recorded in GHL' if p['stage_name'] == 'No show' else '') + ('' if ev else ' · no calendar booking found'),
           'pipeline_note': 'No show' if p['stage_name'] == 'No show' else None}
    if stage == 'lost': row['close_outcome'] = 'lost'; row['lost_reason'] = 'other'
    if stage == 'accepted': row['close_outcome'] = 'won'
    print(f"  {row['job_number']} {row['survey_type']:<8} {name:<26} {date or 'no date':<10} {p['stage_name']:<22} -> {stage}")
    r = sb('survey_jobs', 'POST', row)
    if APPLY: sb('audit_log', 'POST', {'job_id': r[0]['id'], 'user_id': None, 'action': 'imported', 'detail': f"Imported from GHL ({p['stage_name']} card{', booking ' + date if date else ''})"}, prefer='return=minimal')
    n += 1; made += 1
print(f"{'Created' if APPLY else 'Would create'} {made} survey jobs.")
