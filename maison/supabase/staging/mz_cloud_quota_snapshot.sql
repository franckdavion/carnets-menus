-- Cloud du foyer : agrégats + journal quotidien (service_role / Edge cloud-quota).
CREATE OR REPLACE FUNCTION public.mz_cloud_quota_snapshot()
RETURNS json
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, storage, auth, cron
AS $$
  SELECT json_build_object(
    'db_bytes', pg_database_size(current_database()),
    'storage_bytes', COALESCE((SELECT SUM(NULLIF(metadata->>'size', '')::bigint) FROM storage.objects), 0)::bigint,
    'auth_users', (SELECT COUNT(*)::int FROM auth.users),
    'cron_runs_month', COALESCE((
      SELECT COUNT(*)::int FROM cron.job_run_details
      WHERE start_time >= date_trunc('month', now() AT TIME ZONE 'UTC')
    ), 0),
    'at', now()
  );
$$;

REVOKE ALL ON FUNCTION public.mz_cloud_quota_snapshot() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.mz_cloud_quota_snapshot() TO service_role;

CREATE TABLE IF NOT EXISTS public.mz_cloud_quota_log (
  day date PRIMARY KEY,
  db_bytes bigint NOT NULL,
  storage_bytes bigint NOT NULL,
  auth_users int NOT NULL,
  cron_runs_month int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.mz_cloud_quota_log ENABLE ROW LEVEL SECURITY;