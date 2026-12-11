-- TEST ONLY. Minimal stand-in for what a hosted Supabase project provides before
-- our migrations run: API roles, the auth schema, auth.uid(), and Supabase's default
-- privileges (which grant everything in public to the API roles - our migrations
-- must revoke what they do not want exposed). Never apply this to a real project.

create role anon nologin noinherit;
create role authenticated nologin noinherit;
create role service_role nologin noinherit bypassrls;
create role supabase_auth_admin nologin noinherit;  -- runs Auth hooks in Supabase

create schema auth;
grant usage on schema auth to anon, authenticated, service_role;

create table auth.users (
  id uuid primary key default gen_random_uuid(),
  email text,
  -- Supabase stores the phone without the leading +, e.g. 40722123456.
  phone text unique,
  phone_confirmed_at timestamptz
);

-- Same definition Supabase uses.
create function auth.uid() returns uuid
language sql stable as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid
$$;
grant execute on function auth.uid() to anon, authenticated, service_role;

-- Same definition Supabase uses: every claim of the request's access token (amr, session_id, ...).
create function auth.jwt() returns jsonb
language sql stable as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')
  )::jsonb
$$;
grant execute on function auth.jwt() to anon, authenticated, service_role;

grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
