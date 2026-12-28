-- ════════════════════════════════════════════════════════════════
-- Create your manager profile.
-- Supabase Auth creates the login (auth.users); the app reads roles
-- from the `profiles` table, so each auth user needs a profile row.
--
-- STEP A: In the Dashboard → Authentication → Users → "Add user"
--         create a user with your email + a password.
-- STEP B: Run the query below to give that user the manager role.
--         (It matches on email, so no need to copy the UUID.)
-- ════════════════════════════════════════════════════════════════

insert into profiles (id, full_name, role, email)
select id, 'Max', 'manager', email
from auth.users
where email = 'max@airresults.com'      -- ← change if you used a different email
on conflict (id) do update
  set role = excluded.role, full_name = excluded.full_name;

-- To add the other team members, repeat STEP A for each, then:
--   surveyor → Clifford,  admin → Office,  owner → Lewis
-- e.g.
-- insert into profiles (id, full_name, role, email)
-- select id, 'Clifford', 'surveyor', email from auth.users
-- where email = 'clifford@example.com'
-- on conflict (id) do update set role = excluded.role, full_name = excluded.full_name;
