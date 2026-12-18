-- Local Docker only (EnvironmentAndDeployment §1.3). Runs once, as the postgres superuser, when the
-- volume is first created. Never used on Supabase or in CI.
--
--   khamar_owner  owns the database and runs migrations (Supabase: the built-in postgres role)
--   khamar_app    the role the app connects as (NOBYPASSRLS). The base migration creates it on
--                 Supabase without a password; locally it is created here so it can log in.
-- Passwords below are for a laptop only.

-- CREATEDB lets `prisma migrate dev` create and drop its own shadow database.
CREATE ROLE khamar_owner LOGIN PASSWORD 'khamar_owner' CREATEROLE CREATEDB;
CREATE ROLE khamar_app   LOGIN PASSWORD 'khamar_app' NOBYPASSRLS;

CREATE DATABASE khamarpro OWNER khamar_owner;

\connect khamarpro
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS btree_gist;
ALTER SCHEMA public OWNER TO khamar_owner;
