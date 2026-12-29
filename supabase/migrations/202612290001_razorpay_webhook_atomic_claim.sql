-- Atomic Razorpay webhook event claiming with retry-safe processing leases.
-- Existing rows were inserted only after the old handler completed processing,
-- so they are preserved as processed events and cannot be replayed.

BEGIN;

ALTER TABLE public.webhook_events
  ADD COLUMN IF NOT EXISTS processing_status text NOT NULL DEFAULT 'processed',
  ADD COLUMN IF NOT EXISTS attempt_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS claim_token uuid,
  ADD COLUMN IF NOT EXISTS processing_started_at timestamptz,
  ADD COLUMN IF NOT EXISTS next_retry_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_error text;

UPDATE public.webhook_events
SET processed_at = COALESCE(processed_at, received_at)
WHERE processing_status = 'processed'
  AND processed_at IS NULL;

DO $migration$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.webhook_events'::regclass
      AND conname = 'webhook_events_processing_status_check'
  ) THEN
    ALTER TABLE public.webhook_events
      ADD CONSTRAINT webhook_events_processing_status_check
      CHECK (processing_status IN ('processing', 'processed', 'failed'));
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.webhook_events'::regclass
      AND conname = 'webhook_events_attempt_count_check'
  ) THEN
    ALTER TABLE public.webhook_events
      ADD CONSTRAINT webhook_events_attempt_count_check
      CHECK (attempt_count >= 0);
  END IF;
END
$migration$;

CREATE INDEX IF NOT EXISTS webhook_events_processing_recovery_idx
  ON public.webhook_events (processing_status, processing_started_at)
  WHERE processing_status = 'processing';

CREATE OR REPLACE FUNCTION public.claim_razorpay_webhook_event(
  p_event_id text,
  p_event_type text,
  p_claim_token uuid,
  p_lease_seconds integer DEFAULT 300
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_status text;
  v_attempt_count integer;
BEGIN
  IF p_event_id IS NULL OR btrim(p_event_id) = '' THEN
    RAISE EXCEPTION 'INVALID_EVENT_ID';
  END IF;

  IF p_event_type IS NULL OR btrim(p_event_type) = '' THEN
    RAISE EXCEPTION 'INVALID_EVENT_TYPE';
  END IF;

  IF p_claim_token IS NULL THEN
    RAISE EXCEPTION 'INVALID_CLAIM_TOKEN';
  END IF;

  IF p_lease_seconds IS NULL OR p_lease_seconds < 60 OR p_lease_seconds > 900 THEN
    RAISE EXCEPTION 'INVALID_LEASE_SECONDS';
  END IF;

  INSERT INTO public.webhook_events (
    id,
    provider,
    event_type,
    processing_status,
    attempt_count,
    claim_token,
    processing_started_at,
    next_retry_at,
    last_error
  )
  VALUES (
    p_event_id,
    'razorpay',
    p_event_type,
    'processing',
    1,
    p_claim_token,
    clock_timestamp(),
    NULL,
    NULL
  )
  ON CONFLICT (id) DO UPDATE
  SET processing_status = 'processing',
      attempt_count = public.webhook_events.attempt_count + 1,
      claim_token = EXCLUDED.claim_token,
      processing_started_at = clock_timestamp(),
      next_retry_at = NULL,
      last_error = NULL,
      event_type = EXCLUDED.event_type
  WHERE public.webhook_events.provider = 'razorpay'
    AND (
      (
        public.webhook_events.processing_status = 'failed'
        AND (
          public.webhook_events.next_retry_at IS NULL
          OR public.webhook_events.next_retry_at <= clock_timestamp()
        )
      )
      OR
      (
        public.webhook_events.processing_status = 'processing'
        AND (
          public.webhook_events.processing_started_at IS NULL
          OR public.webhook_events.processing_started_at
             <= clock_timestamp() - make_interval(secs => p_lease_seconds)
        )
      )
    )
  RETURNING processing_status, attempt_count
  INTO v_status, v_attempt_count;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'claimed', true,
      'status', v_status,
      'attempt_count', v_attempt_count
    );
  END IF;

  SELECT processing_status, attempt_count
  INTO v_status, v_attempt_count
  FROM public.webhook_events
  WHERE id = p_event_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'WEBHOOK_EVENT_CLAIM_FAILED';
  END IF;

  RETURN jsonb_build_object(
    'claimed', false,
    'status', v_status,
    'attempt_count', v_attempt_count
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.complete_razorpay_webhook_event(
  p_event_id text,
  p_claim_token uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_rows integer;
BEGIN
  UPDATE public.webhook_events
  SET processing_status = 'processed',
      processed_at = clock_timestamp(),
      processing_started_at = NULL,
      claim_token = NULL,
      next_retry_at = NULL,
      last_error = NULL
  WHERE id = p_event_id
    AND provider = 'razorpay'
    AND processing_status = 'processing'
    AND claim_token = p_claim_token;

  GET DIAGNOSTICS v_rows = ROW_COUNT;
  RETURN v_rows = 1;
END;
$function$;

CREATE OR REPLACE FUNCTION public.fail_razorpay_webhook_event(
  p_event_id text,
  p_claim_token uuid,
  p_error text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_rows integer;
BEGIN
  UPDATE public.webhook_events
  SET processing_status = 'failed',
      processed_at = NULL,
      processing_started_at = NULL,
      claim_token = NULL,
      next_retry_at = clock_timestamp(),
      last_error = left(COALESCE(NULLIF(p_error, ''), 'Webhook processing failed'), 1000)
  WHERE id = p_event_id
    AND provider = 'razorpay'
    AND processing_status = 'processing'
    AND claim_token = p_claim_token;

  GET DIAGNOSTICS v_rows = ROW_COUNT;
  RETURN v_rows = 1;
END;
$function$;

REVOKE ALL ON FUNCTION public.claim_razorpay_webhook_event(text, text, uuid, integer)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.complete_razorpay_webhook_event(text, uuid)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fail_razorpay_webhook_event(text, uuid, text)
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.claim_razorpay_webhook_event(text, text, uuid, integer)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.complete_razorpay_webhook_event(text, uuid)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.fail_razorpay_webhook_event(text, uuid, text)
  TO service_role;

COMMIT;
