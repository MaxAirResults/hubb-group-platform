-- ════════════════════════════════════════════════════════════════
-- Test data: one surveyor profile + sample jobs to develop against.
-- Safe to re-run (clears its own sample jobs first).
--
-- BEFORE running: create the surveyor's login in
--   Dashboard → Authentication → Add user
-- (dashboard-created users are auto-confirmed and can log in immediately).
-- Then set SURVEYOR_EMAIL below to that user's email and Run.
-- ════════════════════════════════════════════════════════════════

do $$
declare
  surveyor_email text := 'clifford@hubbgroupltd.co.uk';  -- ← change to the email you created
  v_surveyor uuid;
  v_creator  uuid;
begin
  select id into v_surveyor from auth.users where email = surveyor_email;
  if v_surveyor is null then
    raise exception 'No auth user for %, create it in Authentication → Add user first', surveyor_email;
  end if;

  -- Ensure the surveyor has a profile with the surveyor role.
  insert into profiles (id, full_name, role, email)
  values (v_surveyor, 'Clifford', 'surveyor', surveyor_email)
  on conflict (id) do update
    set role = 'surveyor', full_name = excluded.full_name;

  -- Use any manager/admin as created_by (falls back to the surveyor).
  select id into v_creator from profiles
    where role in ('manager','admin') limit 1;
  v_creator := coalesce(v_creator, v_surveyor);

  -- Clear previous sample jobs (identified by the SAMPLE- note tag).
  delete from survey_jobs where notes like 'SAMPLE-%';

  insert into survey_jobs
    (job_number, status, assigned_surveyor_id, created_by,
     customer_name, customer_email, customer_phone,
     property_address, property_postcode, property_type,
     survey_date, survey_time, notes)
  values
    ('SRV-2026-9001', 'booked', v_surveyor, v_creator,
     'Janet Whitcombe', 'janet.w@example.com', '07700 900111',
     '14 Maltings Lane', 'CO6 2DP', 'terraced',
     current_date, '09:30', 'SAMPLE- gable wall damp reported in front bedroom'),
    ('SRV-2026-9002', 'booked', v_surveyor, v_creator,
     'Raymond Pearce', 'r.pearce@example.com', '07700 900222',
     '3 Station Road', 'CO9 1AA', 'semi',
     current_date, '13:00', 'SAMPLE- black mould around bathroom + tenant complaint'),
    ('SRV-2026-9003', 'in_progress', v_surveyor, v_creator,
     'Foxley Lettings (Flat 2)', 'lettings@example.com', '01206 900333',
     '7 Castle View, Flat 2', 'CO1 1UG', 'flat',
     current_date + 1, '10:00', 'SAMPLE- managing agent, access via key safe'),
    ('SRV-2026-9004', 'survey_complete', v_surveyor, v_creator,
     'Mrs E. Dale', 'edale@example.com', '07700 900444',
     '22 Coggeshall Road', 'CO6 1RH', 'detached',
     current_date - 3, '11:15', 'SAMPLE- rising damp ground floor, quote to follow');

  raise notice 'Seeded 4 sample jobs for %', surveyor_email;
end $$;
