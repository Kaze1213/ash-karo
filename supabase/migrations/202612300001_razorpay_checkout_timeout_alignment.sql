-- Run abandoned-checkout expiry once per minute so an unpaid order is
-- marked failed promptly after its server-side reservation deadline.
-- The Razorpay Checkout modal receives the same deadline via its timeout option.
BEGIN;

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
