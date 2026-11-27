-- Phase 4.2: guard on manual employee provisioning (docs/AUTH.md, "Creating employee accounts").
--
-- Employees are created by the owner with SQL, by pasting an Auth user id. A wrong paste could
-- turn a customer's phone account into staff. This trigger refuses to link an employee row to an
-- Auth user that has no email (customers sign in by phone only) or that is linked to a customer.
-- It adds a check; it does not change who may write public.employees (still only the database
-- owner / service role: API roles have no write privileges, migration 300).

create function private.check_employee_auth_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from auth.users u where u.id = new.auth_user_id and coalesce(u.email, '') <> '') then
    raise exception 'employee_needs_email_account';
  end if;
  if exists (select 1 from public.customers c where c.auth_user_id = new.auth_user_id) then
    raise exception 'employee_is_customer';
  end if;
  return new;
end $$;
revoke execute on function private.check_employee_auth_user() from public, anon, authenticated;

create trigger employees_check_auth_user before insert or update of auth_user_id on public.employees
  for each row execute function private.check_employee_auth_user();
