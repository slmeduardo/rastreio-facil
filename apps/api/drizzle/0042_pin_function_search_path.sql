-- Part 16 security review: pin the search path of every plpgsql function in schema public, so an
-- object later created in a schema earlier on the caller's search_path cannot hijack a function
-- body (for example a fake `users` table or operator). Future functions must declare
-- `SET search_path = pg_catalog, public, pg_temp` themselves (see docs/architecture/database.md).
DO $$
DECLARE
  fn record;
BEGIN
  FOR fn IN
    SELECT format(
      '%I.%I(%s)',
      n.nspname,
      p.proname,
      pg_get_function_identity_arguments(p.oid)
    ) AS signature
    FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
    JOIN pg_catalog.pg_language l ON l.oid = p.prolang
    WHERE n.nspname = 'public'
      AND l.lanname = 'plpgsql'
      AND p.prokind = 'f'
  LOOP
    EXECUTE format(
      'ALTER FUNCTION %s SET search_path = pg_catalog, public, pg_temp',
      fn.signature
    );
  END LOOP;
END
$$;
