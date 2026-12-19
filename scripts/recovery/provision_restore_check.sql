-- Agent-X isolated restore check (Phase 8). RUN BY A POSTGRESQL ADMINISTRATOR, e.g.:
--   psql -h 127.0.0.1 -U postgres -d postgres -f scripts/recovery/provision_restore_check.sql
-- Creates an EMPTY, DISPOSABLE database `agentx_restore_check` owned by the application role, so that
--   python -m app.ops.cli restore-check <backup.dump> --target agentx_restore_check
-- can restore a backup into it and compare it with the backup's manifest. It is never agentx, agentx_test or staging.
-- Idempotent: an existing database is left alone (the restore uses --clean). agentx_app is NOT given CREATEDB.
\set ON_ERROR_STOP on

SELECT NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'agentx_restore_check') AS need_db \gset
\if :need_db
  CREATE DATABASE agentx_restore_check OWNER agentx_app;
\else
  \echo 'database agentx_restore_check already exists (left unchanged)'
\endif

REVOKE CONNECT, TEMPORARY ON DATABASE agentx_restore_check FROM PUBLIC;
GRANT CONNECT ON DATABASE agentx_restore_check TO agentx_app;

-- Verification: the application role stays unprivileged and owns only this disposable database.
SELECT rolname, rolsuper, rolcreatedb, rolcreaterole, rolbypassrls FROM pg_roles WHERE rolname = 'agentx_app';
SELECT datname, pg_get_userbyid(datdba) AS owner FROM pg_database WHERE datname = 'agentx_restore_check';

-- Removal when no longer needed:  DROP DATABASE agentx_restore_check;
