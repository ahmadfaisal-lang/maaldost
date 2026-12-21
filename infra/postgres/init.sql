-- Runs once, on the first start of an empty Postgres volume.
-- Postgres only serves Chatwoot and n8n; the MaalDost app itself stores its data in MongoDB.
CREATE DATABASE chatwoot;
CREATE DATABASE n8n;

\connect chatwoot
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
