-- DEVELOPMENT ONLY. Loaded by `supabase db reset` on a local database.
-- Never run against production.
--
-- Fictional customers and a DRAFT program with no commercial rules: the owner
-- still has to set threshold, rewards and approval before anything goes live.
-- Employees are not seeded: create a user in Supabase Auth, then link it:
--   insert into public.employees (auth_user_id, display_name, role)
--   values ('<auth user id>', 'Owner (dev)', 'admin');

insert into public.loyalty_programs (name) values ('Amici di Cannoleria (draft)');

with c as (
  insert into public.customers (full_name, phone_e164, email) values
    ('Client Test Unu',  '+40700000001', 'unu@example.test'),
    ('Client Test Doi',  '+40700000002', null),
    ('Client Test Trei', '+40700000003', null)
  returning id
)
insert into public.loyalty_cards (customer_id) select id from c;
