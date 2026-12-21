\set ON_ERROR_STOP on
\getenv runtime_password SHOP_RUNTIME_PASSWORD
SELECT format('CREATE ROLE shop_runtime LOGIN PASSWORD %L', :'runtime_password')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'shop_runtime') \gexec
ALTER ROLE shop_runtime WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD :'runtime_password';
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO shop_runtime;
SELECT format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO shop_runtime', tablename)
FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations' \gexec
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO shop_runtime;
