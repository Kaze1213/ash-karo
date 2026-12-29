-- Preserve the shopper cart and expire an order only after a server-reported
-- payment failure has remained unresolved for a short UPI safety window.
BEGIN;

ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS failure_observed_at timestamptz;

create or replace function public.fail_payment(
  p_order_id uuid,
  p_provider_order_id text,
  p_payment_id text,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  o public.orders%rowtype;
  p public.payments%rowtype;
begin
  select * into o from public.orders where id = p_order_id for update;
  if not found then raise exception 'ORDER_NOT_FOUND'; end if;
  if o.payment_status = 'paid' then return jsonb_build_object('ok', true, 'already_paid', true); end if;

  select * into p from public.payments
  where order_id = o.id and (p_provider_order_id is null or provider_order_id = p_provider_order_id)
    and status in ('created','authorized','failed')
  order by created_at desc limit 1 for update;
  if found then
    update public.payments
       set status = 'failed',
           provider_payment_id = coalesce(nullif(p_payment_id, ''), provider_payment_id),
           provider_order_id = coalesce(p_provider_order_id, provider_order_id),
           failure_reason = left(coalesce(p_reason, 'Payment failed'), 300),
           failure_observed_at = CASE
             WHEN nullif(p_payment_id, '') IS DISTINCT FROM p.provider_payment_id THEN now()
             ELSE coalesce(failure_observed_at, now())
           END,
           updated_at = now()
     where id = p.id;
  else
    insert into public.payments(order_id, provider_order_id, provider_payment_id, amount_paise, status, failure_reason, failure_observed_at)
    values (o.id, p_provider_order_id, nullif(p_payment_id, ''), o.total_paise, 'failed', left(coalesce(p_reason, 'Payment failed'), 300), now());
  end if;
  return jsonb_build_object('ok', true);
end;
$function$;


create or replace function public.get_order(p_order_id uuid, p_token uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  o public.orders%rowtype;
  v_items jsonb;
  v_history jsonb;
  v_address jsonb;
begin
  select * into o from public.orders where id = p_order_id;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'error', 'Order not found.');
  end if;
  if not (
    (auth.uid() is not null and o.user_id = auth.uid())
    or (p_token is not null and o.guest_token = p_token)
    or private.is_staff()
  ) then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'error', 'Order not found.');
  end if;

  v_address := jsonb_build_object(
    'full_name', o.shipping_name, 'phone', o.shipping_phone,
    'line1', o.shipping_line1, 'line2', o.shipping_line2,
    'landmark', o.shipping_landmark, 'city', o.shipping_city,
    'state', o.shipping_state, 'pincode', o.shipping_pincode, 'country', o.shipping_country
  );
  select coalesce(jsonb_agg(
    to_jsonb(i) || jsonb_build_object(
      'qty', i.quantity, 'image_url', i.image_path, 'product_slug', i.product_slug,
      'mrp_paise', i.mrp_paise
    ) order by i.created_at, i.id
  ), '[]'::jsonb) into v_items
  from public.order_items i where i.order_id = o.id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'status', lower(h.to_status::text), 'from_status', case when h.from_status is null then null else lower(h.from_status::text) end,
    'note', h.note, 'created_at', h.created_at
  ) order by h.created_at, h.id), '[]'::jsonb) into v_history
  from public.order_status_history h where h.order_id = o.id;

  return jsonb_build_object(
    'ok', true,
    'order', jsonb_build_object(
      'id', o.id, 'order_number', o.order_number, 'user_id', o.user_id,
      'full_name', o.customer_name, 'email', o.customer_email, 'phone', o.customer_phone,
      'shipping_address', v_address, 'status', lower(o.status::text), 'payment_status', lower(o.payment_status),
      'payment_method', o.payment_method,
      'reservation_expires_at', o.reservation_expires_at,
      'payment_failure_pending', (
        exists (
          select 1 from public.payments fp
          where fp.order_id = o.id and fp.provider = 'razorpay'
            and fp.status = 'failed' and fp.failure_observed_at is not null
        )
        and not exists (
          select 1 from public.payments ap
          where ap.order_id = o.id and ap.status in ('created', 'authorized', 'captured')
        )
      ),
      'subtotal_paise', o.subtotal_paise,
      'discount_paise', o.discount_paise, 'shipping_paise', o.shipping_paise, 'total_paise', o.total_paise,
      'coupon_code', o.coupon_code, 'customer_note', o.customer_note,
      'courier_name', o.courier_name, 'tracking_number', o.tracking_number, 'tracking_url', o.tracking_url,
      'dispatched_at', o.shipped_at, 'delivered_at', o.delivered_at, 'cancelled_at', o.cancelled_at,
      'cancel_reason', o.cancel_reason, 'return_requested_at', o.return_requested_at, 'return_reason', o.return_reason,
      'refund_amount_paise', o.refund_amount_paise, 'refund_reference', o.refund_reference,
      'refunded_at', o.refunded_at, 'created_at', o.created_at
    ),
    'items', v_items,
    'history', v_history
  );
end;
$function$;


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
    -- confirm_payment also locks the order row; this serializes a late capture
    -- with expiry so a payment already being confirmed cannot be cancelled.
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

CREATE OR REPLACE FUNCTION public.record_late_payment_refund(
  p_order_id uuid,
  p_provider_order_id text,
  p_payment_id text,
  p_refund_id text,
  p_amount_paise integer
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  o public.orders%rowtype;
BEGIN
  SELECT * INTO o FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ORDER_NOT_FOUND'; END IF;

  IF o.refund_reference IS NOT NULL AND o.payment_status = 'refunded' THEN
    RETURN jsonb_build_object('ok', true, 'already_recorded', true);
  END IF;

  IF o.status <> 'Cancelled' OR o.payment_status NOT IN ('failed', 'pending') THEN
    RAISE EXCEPTION 'ORDER_NOT_EXPIRED';
  END IF;
  IF p_payment_id IS NULL OR btrim(p_payment_id) = ''
     OR p_refund_id IS NULL OR btrim(p_refund_id) = ''
     OR p_amount_paise IS DISTINCT FROM o.total_paise THEN
    RAISE EXCEPTION 'INVALID_REFUND_DETAILS';
  END IF;

  UPDATE public.orders
  SET payment_status = 'refunded',
      refund_amount_paise = p_amount_paise,
      refund_reference = p_refund_id,
      refunded_at = now(),
      stock_reserved = false,
      reservation_expires_at = NULL
  WHERE id = o.id;

  UPDATE public.payments
  SET status = 'refunded',
      provider_payment_id = p_payment_id,
      raw = coalesce(raw, '{}'::jsonb) || jsonb_build_object(
        'late_refund_id', p_refund_id,
        'late_refund_reason', 'payment captured after session expiry'
      ),
      updated_at = now()
  WHERE order_id = o.id
    AND provider_order_id = p_provider_order_id;

  RETURN jsonb_build_object('ok', true, 'payment_status', 'refunded', 'refund_reference', p_refund_id);
END;
$function$;

REVOKE ALL ON FUNCTION public.record_late_payment_refund(uuid, text, text, text, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_late_payment_refund(uuid, text, text, text, integer)
  TO service_role;

REVOKE ALL ON FUNCTION public.finalize_failed_payment_sessions(integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finalize_failed_payment_sessions(integer)
  TO service_role;

-- Run once a minute. The function itself enforces the UPI finality grace period.
DO $schedule$
DECLARE
  v_job record;
BEGIN
  IF to_regclass('cron.job') IS NOT NULL THEN
    FOR v_job IN SELECT jobid FROM cron.job
      WHERE jobname = 'ash-finalize-failed-payment-sessions'
    LOOP
      PERFORM cron.unschedule(v_job.jobid);
    END LOOP;
    PERFORM cron.schedule(
      'ash-finalize-failed-payment-sessions',
      '* * * * *',
      'select public.finalize_failed_payment_sessions(120);'
    );
  END IF;
END;
$schedule$;

COMMIT;
