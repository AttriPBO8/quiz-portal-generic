-- One-time setup: a database user for the RUNNING APP that can read and write the app's data
-- but cannot drop tables, change the schema, create users or read other databases.
--
-- Why: if the app's DATABASE_URL ever leaks, the damage is limited to the app's own rows.
-- The master user (postgres) is then used only for database changes during each build
-- (MIGRATE_DATABASE_URL in Amplify) and by you in pgAdmin. Keep its password offline.
--
-- How to run (pgAdmin or psql, connected to the app's database as postgres):
--   1. Replace CHANGE_ME_LONG_RANDOM_PASSWORD below with a new password of 32+ letters and digits
--      (`npm run setup -- --print` prints random values you can use).
--   2. Run the whole file once.
--   3. In Amplify > Environment variables:
--        DATABASE_URL          = postgresql://quiz_app:THAT_PASSWORD@ENDPOINT:5432/quizportal?sslmode=require&connection_limit=2&pool_timeout=20
--        MIGRATE_DATABASE_URL  = the old DATABASE_URL (postgres user), used only by the build
--      then Redeploy. See docs/DEPLOY-AWS.md step 1b.

CREATE ROLE quiz_app LOGIN PASSWORD 'CHANGE_ME_LONG_RANDOM_PASSWORD'
  NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT CONNECTION LIMIT 100;

-- Only this database, only the public schema, only reading and writing rows.
REVOKE ALL ON DATABASE quizportal FROM PUBLIC;
GRANT CONNECT ON DATABASE quizportal TO quiz_app;
GRANT USAGE ON SCHEMA public TO quiz_app;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO quiz_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO quiz_app;

-- The migration history is for the build only.
REVOKE ALL ON TABLE "_prisma_migrations" FROM quiz_app;

-- Tables that future builds add (as postgres) get the same rights automatically.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO quiz_app;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO quiz_app;

-- Check: should list the app's tables with SELECT, INSERT, UPDATE, DELETE.
SELECT table_name, string_agg(privilege_type, ', ' ORDER BY privilege_type) AS rights
FROM information_schema.role_table_grants WHERE grantee = 'quiz_app' GROUP BY table_name ORDER BY table_name;
