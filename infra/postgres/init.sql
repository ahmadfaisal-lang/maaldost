-- Runs once, on the first start of an empty Postgres volume.
-- One server, three databases: maaldost (web app), chatwoot, n8n.
CREATE DATABASE maaldost;
CREATE DATABASE chatwoot;
CREATE DATABASE n8n;

\connect maaldost
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

\connect chatwoot
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
