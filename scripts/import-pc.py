#!/usr/bin/env python3 -I
"""Copy the survey app's data into the group database.

Safe to re-run: every row is upserted by primary key, so a top-up on cutover
day only brings across what changed. The old database is only ever READ.

  python3 -I scripts/import-pc.py --dry          # counts only
  python3 -I scripts/import-pc.py                # people + tables + files
  python3 -I scripts/import-pc.py --only tables  # or: people | tables | files | verify

Env (from .env.local): PC_SUPABASE_URL, PC_SUPABASE_SERVICE_KEY (source);
VITE_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (target).
"""
import json, os, sys, time, secrets, urllib.request, urllib.error, argparse
from concurrent.futures import ThreadPoolExecutor

def env():
    for line in open(os.path.join(os.path.dirname(__file__), '..', '.env.local')):
        line = line.strip()
        if line and not line.startswith('#') and '=' in line:
            k, v = line.split('=', 1); os.environ.setdefault(k, v.strip().strip('"'))
env()
SRC = (os.environ['PC_SUPABASE_URL'], os.environ['PC_SUPABASE_SERVICE_KEY'])
DST = (os.environ['VITE_SUPABASE_URL'], os.environ['SUPABASE_SERVICE_ROLE_KEY'])
PC_SLUG = 'property_care'

def call(base, path, method='GET', body=None, headers=None, raw=False):
    url, key = base
    h = {'apikey': key, 'Authorization': f'Bearer {key}', 'User-Agent': 'curl/8'}
    if body is not None and not raw: h['Content-Type'] = 'application/json'; body = json.dumps(body).encode()
    h.update(headers or {})
    req = urllib.request.Request(f'{url}{path}', data=body, method=method, headers=h)
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                data = r.read()
                return (data if raw else (json.loads(data) if data else None)), dict(r.headers)
        except urllib.error.HTTPError as e:
            msg = e.read().decode()[:500]
            if e.code in (502, 503, 504, 429) and attempt < 3: time.sleep(2 * (attempt + 1)); continue
            raise RuntimeError(f'{method} {path} -> {e.code}: {msg}')
        except (urllib.error.URLError, TimeoutError):
            if attempt < 3: time.sleep(2 * (attempt + 1)); continue
            raise

def fetch_all(base, table, select='*', order='id'):
    out, page = [], 1000
    for off in range(0, 10_000_000, page):
        rows, _ = call(base, f'/rest/v1/{table}?select={select}&order={order}', headers={'Range': f'{off}-{off+page-1}', 'Range-Unit': 'items'})
        out += rows
        if len(rows) < page: break
    return out

def count(base, table):
    try:
        _, h = call(base, f'/rest/v1/{table}?select=id', headers={'Prefer': 'count=exact', 'Range': '0-0'})
        return int(h.get('Content-Range', '0/0').split('/')[-1])
    except Exception: return None

def upsert(table, rows, on_conflict='id', chunk=200):
    for i in range(0, len(rows), chunk):
        call(DST, f'/rest/v1/{table}?on_conflict={on_conflict}', 'POST', rows[i:i+chunk],
             headers={'Prefer': 'resolution=merge-duplicates,return=minimal'})

# ── People ───────────────────────────────────────────────────────────────
PROFILE_COLS = {
    'survey_jobs': ['assigned_surveyor_id', 'created_by', 'assigned_engineer_id'],
    'survey_data': ['surveyor_id'], 'quotes': ['submitted_by', 'reviewed_by', 'sent_by'],
    'guarantees': ['issued_by'], 'audit_log': ['user_id'], 'notifications': ['user_id'],
    'push_subscriptions': ['user_id'], 'app_integrations': ['connected_by'], 'brain_queue': ['acted_by'],
    'surveyor_calendar': ['surveyor_id'], 'works_updates': ['engineer_id'],
}
ROLE_MAP = {'surveyor': 'surveyor', 'engineer': 'engineer', 'admin': 'admin', 'manager': 'manager', 'owner': 'admin'}

def people(dry):
    old = fetch_all(SRC, 'profiles')
    new = fetch_all(DST, 'profiles', 'id,email,full_name,is_group_owner')
    divs, _ = call(DST, f'/rest/v1/divisions?select=id&slug=eq.{PC_SLUG}')
    pc_id = divs[0]['id']
    by_email = {p['email'].lower(): p for p in new}
    norm = lambda n: ' '.join((n or '').lower().split())
    by_name = {norm(p['full_name']): p for p in new}
    idmap = {}
    for p in old:
        em = (p.get('email') or '').lower()
        # same person, different email in the two apps (Harvey, Francesca): match on the full name
        g = by_email.get(em) or by_name.get(norm(p['full_name']))
        if g:
            idmap[p['id']] = g['id']; print(f"  match  {p['full_name']:<24} -> existing login")
            if not dry and p.get('qualifications'):
                call(DST, f"/rest/v1/profiles?id=eq.{g['id']}", 'PATCH', {'qualifications': p['qualifications']}, headers={'Prefer': 'return=minimal'})
        else:
            print(f"  create {p['full_name']:<24} ({p['role']}) {'[inactive]' if p.get('active') is False or 'test' in p['full_name'].lower() else ''}")
            if dry: idmap[p['id']] = p['id']; continue
            created, _ = call(DST, '/auth/v1/admin/users', 'POST', {
                'email': em, 'email_confirm': True, 'password': secrets.token_urlsafe(24),
                'user_metadata': {'full_name': p['full_name']}})
            uid = created['id']; idmap[p['id']] = uid
            active = p.get('active') is not False and 'test' not in p['full_name'].lower()
            time.sleep(0.5)  # handle_new_user trigger
            upsert('profiles', [{'id': uid, 'full_name': p['full_name'], 'email': em, 'phone': p.get('phone'), 'active': active, 'qualifications': p.get('qualifications')}])
        role = ROLE_MAP.get(p['role'], 'surveyor')
        if not dry and not (g and g.get('is_group_owner')):
            upsert('division_members', [{'division_id': pc_id, 'profile_id': idmap[p['id']], 'role': role}], on_conflict='division_id,profile_id')
    json.dump(idmap, open(os.path.join(os.path.dirname(__file__), '..', 'docs', 'pc-import', 'profile-idmap.json'), 'w'), indent=1)
    return idmap

# ── Tables ───────────────────────────────────────────────────────────────
# (source table, target table, conflict key, columns to drop)
TABLES = [
    ('survey_jobs', 'survey_jobs', 'id', []),
    ('survey_data', 'survey_data', 'id', []),
    ('survey_photos', 'survey_photos', 'id', []),
    ('quotes', 'quotes', 'id', []),
    ('quote_lines', 'quote_lines', 'id', ['total']),
    ('pricing_templates', 'pricing_templates', 'id', []),
    ('guarantees', 'guarantees', 'id', []),
    ('settings', 'pc_settings', 'id', []),
    ('counters', 'pc_counters', 'name', []),
    ('audit_log', 'audit_log', 'id', []),
    ('notifications', 'notifications', 'id', []),
    ('push_subscriptions', 'push_subscriptions', 'id', []),
    ('app_integrations', 'app_integrations', 'provider', []),
    ('brain_queue', 'brain_queue', 'id', []),
    ('kb_entries', 'kb_entries', 'id', []),
    ('agent_directives', 'agent_directives', 'id', []),
    ('agent_sessions', 'agent_sessions', 'key', []),
    ('agent_log', 'agent_log', 'id', []),
    ('surveyor_calendar', 'surveyor_calendar', 'id', []),
    ('works_updates', 'works_updates', 'id', []),
]

def tables(idmap, dry):
    started = time.strftime('%Y-%m-%dT%H:%M:%S', time.gmtime())
    for src, dst, key, drop in TABLES:
        try: rows = fetch_all(SRC, src, order=key)
        except RuntimeError as e:
            if '404' in str(e): print(f'  {src:<18}  (not in the old database, skipped)'); continue
            raise
        for r in rows:
            for c in drop: r.pop(c, None)
            if src == 'pricing_templates':
                # migration 025 renamed categories and units
                r['category'] = {'mould_remediation': 'mould_treatment', 'survey': 'other'}.get(r['category'], r['category'])
                if r.get('unit') == 'item': r['unit'] = 'each'
            for c in PROFILE_COLS.get(src, []):
                if r.get(c): r[c] = idmap.get(r[c], r[c])
        print(f'  {src:<18} {len(rows):>5} rows -> {dst}')
        if dry or not rows: continue
        if dst == 'notifications':
            # importing jobs fires the 'new job booked' trigger for every row; clear today's job_booked alerts,
            # then the upsert below restores any real ones that were in the old app
            call(DST, f'/rest/v1/notifications?type=eq.job_booked&created_at=gte.{started[:10]}', 'DELETE', headers={'Prefer': 'return=minimal'})
        upsert(dst, rows, key)

# ── Files ────────────────────────────────────────────────────────────────
def list_files(base):
    files, folders = {}, ['']
    while folders:
        p = folders.pop()
        for off in range(0, 100000, 1000):
            ents, _ = call(base, '/storage/v1/object/list/survey-files', 'POST', {'prefix': p, 'limit': 1000, 'offset': off, 'sortBy': {'column': 'name', 'order': 'asc'}})
            for e in ents:
                name = (p + '/' if p else '') + e['name']
                if e.get('id') is None: folders.append(name)
                else: files[name] = (e.get('metadata') or {})
            if len(ents) < 1000: break
    return files

def copy_file(name, meta):
    data, _ = call(SRC, f'/storage/v1/object/survey-files/{name}', raw=True)
    call(DST, f'/storage/v1/object/survey-files/{name}', 'POST', data, raw=True,
         headers={'Content-Type': meta.get('mimetype') or 'application/octet-stream', 'x-upsert': 'true'})
    return len(data)

def files(dry):
    src = list_files(SRC); dst = list_files(DST)
    todo = [n for n, m in src.items() if n not in dst or (dst[n].get('size') != m.get('size'))]
    print(f'  {len(src)} files in old bucket, {len(dst)} already copied, {len(todo)} to copy ({sum((src[n].get("size") or 0) for n in todo)/1e6:.0f} MB)')
    if dry or not todo: return
    done = [0, 0]
    def work(n):
        try: b = copy_file(n, src[n]); done[0] += 1; done[1] += b
        except Exception as e: print('   FAILED', n, e)
        if done[0] % 50 == 0: print(f'   {done[0]}/{len(todo)} files, {done[1]/1e6:.0f} MB')
    with ThreadPoolExecutor(max_workers=6) as ex: list(ex.map(work, todo))
    print(f'  copied {done[0]} files, {done[1]/1e6:.0f} MB')

def verify():
    bad = 0
    for src, dst, *_ in TABLES:
        a, b = count(SRC, src), count(DST, dst)
        if a is None: continue
        flag = '' if a == b else '  <-- differs'; bad += a != b
        print(f'  {src:<18} old {a!s:>5}  new {b!s:>5}{flag}')
    s, d = list_files(SRC), list_files(DST)
    missing = [n for n in s if n not in d]
    print(f'  files: old {len(s)} new {len(d)} missing {len(missing)}')
    return bad == 0 and not missing

if __name__ == '__main__':
    ap = argparse.ArgumentParser(); ap.add_argument('--dry', action='store_true'); ap.add_argument('--only', choices=['people', 'tables', 'files', 'verify'])
    a = ap.parse_args()
    if a.only == 'verify': sys.exit(0 if verify() else 1)
    print('People'); idmap = people(a.dry)
    if a.only in (None, 'tables'): print('Tables'); tables(idmap, a.dry)
    if a.only in (None, 'files'): print('Files'); files(a.dry)
    if not a.dry: print('Verify'); verify()
