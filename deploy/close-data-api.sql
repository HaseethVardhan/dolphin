-- Run once on a new Supabase database, after the first deploy. Supabase lets everyone who has the public key of
-- the app read and change every table in `public`. Only our server should, and it does not use these two roles. Row level
-- security is on for every table and shows them nothing either way, so one mistake alone opens nothing.
begin;
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
-- Postgres lets everyone call every function, whatever it says about these two.
revoke execute on all functions in schema public from public, anon, authenticated;
-- The same for whatever a later migration adds.
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public revoke execute on functions from anon, authenticated;
-- Without a schema, because what everyone may do can only be taken away everywhere.
alter default privileges for role postgres revoke execute on functions from public;
commit;
