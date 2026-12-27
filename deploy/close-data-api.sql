-- Run once on a new Supabase database, after the first deploy. Supabase lets everyone who has the public key of
-- the app read and change every table in `public`. Only our server should, and it does not use these two roles.
begin;
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke execute on all functions in schema public from anon, authenticated;
-- The same for whatever a later migration adds.
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public revoke execute on functions from anon, authenticated;
commit;
