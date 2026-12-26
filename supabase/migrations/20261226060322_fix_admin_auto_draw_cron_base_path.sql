-- Preserve the existing schedule and canonical HMAC path. Only the HTTP
-- transport URL in Vault needs Next's /admin basePath.
DO $migration$
DECLARE
  v_secret_id UUID;
  v_url TEXT;
  v_command TEXT;
  v_schedule TEXT;
BEGIN
  SELECT command,schedule INTO STRICT v_command,v_schedule
    FROM cron.job WHERE jobname='hongbou-auto-draw';
  IF v_schedule<>'*/5 * * * *'
     OR position('/api/cron/auto-draw:' IN v_command)=0
     OR position('hongbou_admin_cron_url' IN v_command)=0 THEN
    RAISE EXCEPTION 'Unexpected auto-draw job configuration; refusing to overwrite it';
  END IF;
  SELECT id,decrypted_secret INTO STRICT v_secret_id,v_url
    FROM vault.decrypted_secrets WHERE name='hongbou_admin_cron_url';
  IF v_url NOT IN ('https://admin.hongbou.com/api/cron/auto-draw',
                   'https://admin.hongbou.com/admin/api/cron/auto-draw') THEN
    RAISE EXCEPTION 'Unexpected auto-draw URL; refusing to change another deployment';
  END IF;
  IF v_url<>'https://admin.hongbou.com/admin/api/cron/auto-draw' THEN
    PERFORM vault.update_secret(v_secret_id,'https://admin.hongbou.com/admin/api/cron/auto-draw');
  END IF;
  IF (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE id=v_secret_id)
       <>'https://admin.hongbou.com/admin/api/cron/auto-draw' THEN
    RAISE EXCEPTION 'Auto-draw URL verification failed';
  END IF;
END;
$migration$;
