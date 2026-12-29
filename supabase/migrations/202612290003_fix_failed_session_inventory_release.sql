-- Fix failed-session expiry to use the established inventory movement reason.
-- The existing inventory_movements_reason_check accepts order_cancelled, not
-- the new payment_failed label. The compatibility trigger maps order_cancelled
-- to movement_type='release'. Replacing the function is safe for the active
-- one-minute cron job because PostgreSQL keeps the same function signature.
BEGIN;

CREATE OR REPLACE FUNCTION public.finalize_failed_payment_sessions(
  p_grace_seconds integer DEFAULT 120
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_order record;
  v_count integer := 0;
BEGIN
  IF p_grace_seconds IS NULL OR p_grace_seconds < 120 OR p_grace_seconds > 600 THEN
    RAISE EXCEPTION 'INVALID_FAILURE_GRACE_PERIOD';
  END IF;

  FOR v_order IN
    SELECT o.id
    FROM public.orders o
    WHERE o.status = 'Pending'
      AND o.payment_status = 'pending'
      AND o.stock_reserved = true
      AND EXISTS (
        SELECT 1 FROM public.payments p
        WHERE p.order_id = o.id
          AND p.status = 'failed'
          AND p.failure_observed_at IS NOT NULL
          AND p.failure_observed_at <= clock_timestamp() - make_interval(secs => p_grace_seconds)
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.payments p
        WHERE p.order_id = o.id
          AND p.status IN ('created', 'authorized', 'captured')
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.payments p
        WHERE p.order_id = o.id
          AND p.status = 'failed'
          AND p.failure_observed_at > clock_timestamp() - make_interval(secs => p_grace_seconds)
      )
    ORDER BY o.created_at
    FOR UPDATE OF o SKIP LOCKED
  LOOP
    -- Use the existing supported cancellation reason. The inventory
    -- compatibility trigger records this as a stock release.
    PERFORM private.apply_order_status(
      v_order.id,
      'Cancelled',
      NULL,
      'Payment session expired after the failed payment was verified',
      'order_cancelled',
      true
    );

    UPDATE public.orders
    SET payment_status = 'failed',
        stock_reserved = false,
        reservation_expires_at = NULL,
        cancel_reason = 'Payment session expired after payment failure'
    WHERE id = v_order.id
      AND status = 'Cancelled'
      AND payment_status = 'pending';

    UPDATE public.payments
    SET status = 'failed',
        failure_reason = COALESCE(failure_reason, 'Payment session expired'),
        updated_at = now()
    WHERE order_id = v_order.id
      AND status IN ('created', 'authorized', 'failed');

    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$function$;

REVOKE ALL ON FUNCTION public.finalize_failed_payment_sessions(integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finalize_failed_payment_sessions(integer)
  TO service_role;

COMMIT;
