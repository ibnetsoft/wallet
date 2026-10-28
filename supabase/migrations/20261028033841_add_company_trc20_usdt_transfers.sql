CREATE TABLE public.company_trc20_usdt_transfers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key UUID NOT NULL UNIQUE,
  requested_by UUID NOT NULL REFERENCES auth.users(id),
  source_address TEXT NOT NULL,
  target_address TEXT NOT NULL CHECK(target_address<>source_address),
  amount_raw NUMERIC(36,0) NOT NULL CHECK(amount_raw>0),
  fee_limit_sun BIGINT NOT NULL CHECK(fee_limit_sun BETWEEN 1 AND 100000000),
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','BROADCAST','COMPLETED','FAILED')),
  tx_hash TEXT UNIQUE,
  signed_tx JSONB,
  lease_token UUID,
  lease_until TIMESTAMPTZ,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX company_trc20_usdt_active_source
  ON public.company_trc20_usdt_transfers(source_address) WHERE status IN ('PENDING','BROADCAST');
ALTER TABLE public.company_trc20_usdt_transfers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.company_trc20_usdt_transfers FROM PUBLIC,anon,authenticated;
COMMENT ON TABLE public.company_trc20_usdt_transfers IS
  'Private durable outbox for approved company TRC20 USDT external transfers, limited to 90% of fresh source balance before signing.';

-- Continue the existing worker for both explicitly approved types of requests.
-- Company external transfers do not depend on the member-sweep enable switch.
DO $migration$
DECLARE v_job_id BIGINT; v_command TEXT;
BEGIN
  SELECT jobid,command INTO STRICT v_job_id,v_command FROM cron.job WHERE jobname='hongbou-trc20-usdt-sweep';
  IF position('company_trc20_usdt_transfers' IN v_command)=0 THEN
    v_command:=regexp_replace(v_command,';[[:space:]]*$','');
    v_command:=v_command || E'\n OR EXISTS(SELECT 1 FROM public.company_trc20_usdt_transfers WHERE status IN (''PENDING'',''BROADCAST''));';
    PERFORM cron.alter_job(job_id:=v_job_id,command:=v_command);
  END IF;
END;
$migration$;
