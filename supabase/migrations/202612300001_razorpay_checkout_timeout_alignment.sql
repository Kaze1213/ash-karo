-- Keep unpaid stock reservations short and align cleanup with the
-- five-minute Razorpay Checkout timeout passed by the storefront.
BEGIN;

INSERT INTO public.site_settings (key, value, is_public, description)
VALUES (
  'shipping.reservation_minutes',
  '5'::jsonb,
  false,
  'Minutes stock is reserved while an order awaits payment'
)
ON CONFLICT (key) DO UPDATE
SET value = EXCLUDED.value,
    is_public = false,
    description = EXCLUDED.description,
    updated_at = now();

-- Run abandoned-checkout expiry once per minute so an unpaid order is
-- marked failed promptly after its server-side reservation deadline.
DO $schedule$
DECLARE
  v_job record;
BEGIN
  IF to_regclass('cron.job') IS NOT NULL THEN
    FOR v_job IN
      SELECT jobid FROM cron.job
      WHERE jobname = 'ash-cleanup-reservations'
    LOOP
      PERFORM cron.unschedule(v_job.jobid);
    END LOOP;

    PERFORM cron.schedule(
      'ash-cleanup-reservations',
      '* * * * *',
      'SELECT public.release_expired_reservations();'
    );
  END IF;
END;
$schedule$;

COMMIT;
