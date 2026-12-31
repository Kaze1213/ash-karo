-- ASH manual refund ledger and late-payment review workflow.
-- Additive schema changes only. This migration is NOT applied to Supabase by this commit.
BEGIN;

-- Razorpay payment.status remains "captured" after a partial refund. The order-level
-- payment status separately represents the aggregate refund state.
ALTER TABLE public.orders
  DROP CONSTRAINT IF EXISTS orders_payment_status_check;
ALTER TABLE public.orders
  ADD CONSTRAINT orders_payment_status_check
  CHECK (payment_status = ANY (ARRAY[
    'pending'::text,
    'paid'::text,
    'partially_refunded'::text,
    'failed'::text,
    'refunded'::text
  ]));

CREATE TABLE IF NOT EXISTS public.order_refunds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  payment_id uuid NOT NULL REFERENCES public.payments(id) ON DELETE CASCADE,
  provider text NOT NULL DEFAULT 'razorpay' CHECK (provider = 'razorpay'),
  provider_refund_id text,
  provider_payment_id text NOT NULL,
  amount_paise integer NOT NULL CHECK (amount_paise > 0),
  currency text NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  status text NOT NULL CHECK (status IN ('approved', 'pending', 'processed', 'failed')),
  approval_status text NOT NULL DEFAULT 'approved'
    CHECK (approval_status IN ('approved', 'unapproved')),
  approved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  approved_at timestamptz,
  provider_created_at timestamptz,
  processed_at timestamptz,
  failed_at timestamptz,
  note text CHECK (note IS NULL OR char_length(note) <= 500),
  raw jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS order_refunds_provider_refund_unique_idx
  ON public.order_refunds(provider, provider_refund_id)
  WHERE provider_refund_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS order_refunds_order_created_idx
  ON public.order_refunds(order_id, created_at DESC);
CREATE INDEX IF NOT EXISTS order_refunds_payment_status_idx
  ON public.order_refunds(payment_id, status);

CREATE TABLE IF NOT EXISTS public.late_payment_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  payment_id uuid NOT NULL REFERENCES public.payments(id) ON DELETE CASCADE,
  provider_order_id text NOT NULL,
  provider_payment_id text NOT NULL UNIQUE,
  amount_paise integer NOT NULL CHECK (amount_paise > 0),
  currency text NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  status text NOT NULL DEFAULT 'pending_review'
    CHECK (status IN ('pending_review', 'refund_approved', 'fulfilled', 'resolved')),
  decision text CHECK (decision IS NULL OR decision IN ('refund', 'fulfil')),
  decided_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  decided_at timestamptz,
  note text CHECK (note IS NULL OR char_length(note) <= 500),
  provider_raw jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (payment_id)
);

CREATE INDEX IF NOT EXISTS late_payment_reviews_status_created_idx
  ON public.late_payment_reviews(status, created_at DESC);

ALTER TABLE public.order_refunds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.late_payment_reviews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.order_refunds, public.late_payment_reviews FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.order_refunds, public.late_payment_reviews TO authenticated;
GRANT ALL ON TABLE public.order_refunds, public.late_payment_reviews TO service_role;

DROP POLICY IF EXISTS order_refunds_admin_read ON public.order_refunds;
CREATE POLICY order_refunds_admin_read
  ON public.order_refunds FOR SELECT TO authenticated
  USING ((SELECT private.is_admin()));

DROP POLICY IF EXISTS late_payment_reviews_admin_read ON public.late_payment_reviews;
CREATE POLICY late_payment_reviews_admin_read
  ON public.late_payment_reviews FOR SELECT TO authenticated
  USING ((SELECT private.is_admin()));

-- Keep updated_at consistent for rows maintained by provider webhooks.
DROP TRIGGER IF EXISTS order_refunds_set_updated_at ON public.order_refunds;
CREATE TRIGGER order_refunds_set_updated_at
  BEFORE UPDATE ON public.order_refunds
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

DROP TRIGGER IF EXISTS late_payment_reviews_set_updated_at ON public.late_payment_reviews;
CREATE TRIGGER late_payment_reviews_set_updated_at
  BEFORE UPDATE ON public.late_payment_reviews
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE OR REPLACE FUNCTION public.confirm_payment(
  p_order_id uuid,
  p_provider_order_id text,
  p_payment_id text,
  p_amount_paise integer,
  p_signature_verified boolean,
  p_summary jsonb DEFAULT NULL,
  p_source text DEFAULT 'verify'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  o public.orders%rowtype;
  p public.payments%rowtype;
BEGIN
  SELECT * INTO o
  FROM public.orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ORDER_NOT_FOUND';
  END IF;

  -- Delayed or duplicate capture callbacks after a partial/full refund must
  -- remain idempotent and must not try to resurrect the order.
  IF o.payment_status IN ('paid', 'partially_refunded', 'refunded') THEN
    SELECT * INTO p
    FROM public.payments
    WHERE order_id = o.id
      AND provider_order_id = p_provider_order_id
      AND provider_payment_id = p_payment_id
      AND status IN ('captured', 'refunded')
    ORDER BY created_at DESC
    LIMIT 1
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'PAYMENT_ORDER_MISMATCH';
    END IF;

    RETURN jsonb_build_object(
      'ok', true,
      'already_processed', true,
      'order_status', lower(o.status::text),
      'payment_status', o.payment_status
    );
  END IF;

  IF o.status <> 'Pending' OR o.payment_status <> 'pending' THEN
    RAISE EXCEPTION 'NOT_PAYABLE';
  END IF;

  IF o.reservation_expires_at IS NOT NULL
     AND o.reservation_expires_at < now() THEN
    RAISE EXCEPTION 'RESERVATION_EXPIRED';
  END IF;

  IF p_amount_paise IS DISTINCT FROM o.total_paise THEN
    RAISE EXCEPTION 'PAYMENT_AMOUNT_MISMATCH';
  END IF;

  SELECT * INTO p
  FROM public.payments
  WHERE order_id = o.id
    AND provider_order_id = p_provider_order_id
  ORDER BY created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'PAYMENT_ORDER_MISMATCH';
  END IF;

  PERFORM private.apply_order_status(
    o.id, 'Confirmed', NULL, 'Payment received · ' || p_payment_id
  );

  UPDATE public.orders
     SET payment_status = 'paid',
         reservation_expires_at = NULL
   WHERE id = o.id;

  UPDATE public.payments
     SET provider_payment_id = p_payment_id,
         status = 'captured',
         signature_verified = coalesce(p_signature_verified, false),
         method = nullif(p_summary ->> 'method', ''),
         raw = coalesce(raw, '{}'::jsonb) || coalesce(p_summary, '{}'::jsonb)
           || jsonb_build_object('payment_source', p_source),
         updated_at = now()
   WHERE id = p.id;

  RETURN jsonb_build_object(
    'ok', true,
    'order_status', 'confirmed',
    'payment_status', 'paid'
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.confirm_payment(uuid, text, text, integer, boolean, jsonb, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_payment(uuid, text, text, integer, boolean, jsonb, text)
  TO service_role;

-- Replace the legacy RPC with a server-confirmed refund reconciliation path.
-- The old client RPC is deliberately disabled; it must never mark money refunded.
REVOKE ALL ON FUNCTION public.admin_mark_refund(uuid, integer, text, text)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.record_late_payment_refund(uuid, text, text, text, integer)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_update_order_status(
  p_order_id uuid,
  p_status public.order_status,
  p_note text DEFAULT NULL,
  p_courier text DEFAULT NULL,
  p_tracking_number text DEFAULT NULL,
  p_tracking_url text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  o public.orders%rowtype;
BEGIN
  IF v_uid IS NULL OR NOT private.is_staff() THEN
    RAISE EXCEPTION 'FORBIDDEN' USING errcode = '42501';
  END IF;

  SELECT * INTO o FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ORDER_NOT_FOUND' USING errcode = 'P0002';
  END IF;

  IF p_status = 'Refunded' THEN
    RAISE EXCEPTION 'REFUND_PROVIDER_CONFIRMATION_REQUIRED'
      USING errcode = 'P0001';
  END IF;

  IF p_status = 'Confirmed' AND o.payment_status <> 'paid' THEN
    RAISE EXCEPTION 'PAYMENT_REQUIRED: only paid orders can be confirmed' USING errcode = 'P0001';
  END IF;

  PERFORM private.apply_order_status(p_order_id, p_status, v_uid, p_note);

  IF p_status = 'Cancelled' AND o.payment_status = 'pending' THEN
    UPDATE public.orders SET payment_status = 'failed' WHERE id = p_order_id;
  END IF;

  IF p_status = 'Shipped' THEN
    UPDATE public.orders
       SET courier_name = left(coalesce(p_courier, ''), 80),
           tracking_number = left(coalesce(p_tracking_number, ''), 80),
           tracking_url = left(coalesce(p_tracking_url, ''), 300)
     WHERE id = p_order_id;
  END IF;

  INSERT INTO public.admin_activity_logs(admin_id, action, entity_type, entity_id, details)
  VALUES (
    v_uid,
    'order.status',
    'order',
    p_order_id::text,
    jsonb_build_object('order_number', o.order_number, 'from', o.status, 'to', p_status, 'note', p_note)
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_approve_manual_refund(
  p_order_id uuid,
  p_amount_paise integer,
  p_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  o public.orders%rowtype;
  pay public.payments%rowtype;
  v_committed bigint;
  v_refund_id uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT private.is_admin() THEN
    RAISE EXCEPTION 'FORBIDDEN' USING errcode = '42501';
  END IF;

  SELECT * INTO o FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'error', 'Order not found.');
  END IF;

  IF o.status NOT IN ('Returned', 'Cancelled')
     OR o.payment_status NOT IN ('paid', 'partially_refunded') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'REFUND_NOT_READY',
      'error', 'Only paid, cancelled or returned orders can be approved for a manual refund.');
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.late_payment_reviews r
    WHERE r.order_id = o.id AND r.status = 'pending_review'
  ) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'LATE_PAYMENT_DECISION_REQUIRED',
      'error', 'Resolve the late-payment review before approving a refund.');
  END IF;

  SELECT * INTO pay
  FROM public.payments
  WHERE order_id = o.id AND provider = 'razorpay'
    AND status = 'captured' AND provider_payment_id IS NOT NULL
  ORDER BY created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'CAPTURED_PAYMENT_NOT_FOUND',
      'error', 'A captured Razorpay payment was not found for this order.');
  END IF;

  SELECT coalesce(sum(amount_paise), 0)
    INTO v_committed
  FROM public.order_refunds
  WHERE payment_id = pay.id
    AND status IN ('approved', 'pending', 'processed');

  IF p_amount_paise IS NULL OR p_amount_paise < 1
     OR p_amount_paise > pay.amount_paise - v_committed THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_AMOUNT',
      'error', 'Refund amount exceeds the remaining refundable balance.');
  END IF;

  INSERT INTO public.order_refunds(
    order_id, payment_id, provider_payment_id, amount_paise,
    status, approval_status, approved_by, approved_at, note
  )
  VALUES (
    o.id, pay.id, pay.provider_payment_id, p_amount_paise,
    'approved', 'approved', auth.uid(), now(),
    left(nullif(btrim(coalesce(p_note, '')), ''), 500)
  )
  RETURNING id INTO v_refund_id;

  INSERT INTO public.admin_activity_logs(admin_id, action, entity_type, entity_id, details)
  VALUES (
    auth.uid(), 'refund.manual_approved', 'order', o.id::text,
    jsonb_build_object(
      'order_number', o.order_number,
      'refund_record_id', v_refund_id,
      'amount_paise', p_amount_paise,
      'provider_payment_id', pay.provider_payment_id,
      'money_moved', false
    )
  );

  RETURN jsonb_build_object(
    'ok', true,
    'refund_record_id', v_refund_id,
    'status', 'approved',
    'amount_paise', p_amount_paise,
    'money_moved', false
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_resolve_late_payment_review(
  p_review_id uuid,
  p_decision text,
  p_refund_amount_paise integer DEFAULT NULL,
  p_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  r public.late_payment_reviews%rowtype;
  o public.orders%rowtype;
  pay public.payments%rowtype;
  it record;
  v_after integer;
  v_rows integer;
  v_committed bigint;
  v_refund_amount integer;
  v_refund_id uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT private.is_admin() THEN
    RAISE EXCEPTION 'FORBIDDEN' USING errcode = '42501';
  END IF;

  IF p_decision IS NULL OR p_decision NOT IN ('fulfil', 'refund') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_DECISION',
      'error', 'Choose either fulfil or refund.');
  END IF;

  SELECT * INTO r FROM public.late_payment_reviews WHERE id = p_review_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'REVIEW_NOT_FOUND', 'error', 'Review item not found.');
  END IF;

  IF r.status <> 'pending_review' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'REVIEW_ALREADY_RESOLVED',
      'error', 'This late-payment review has already been decided.');
  END IF;

  SELECT * INTO o FROM public.orders WHERE id = r.order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ORDER_NOT_FOUND';
  END IF;

  SELECT * INTO pay FROM public.payments WHERE id = r.payment_id FOR UPDATE;
  IF NOT FOUND OR pay.status <> 'captured'
     OR pay.provider_payment_id <> r.provider_payment_id
     OR pay.amount_paise <> r.amount_paise THEN
    RAISE EXCEPTION 'CAPTURED_PAYMENT_MISMATCH';
  END IF;

  IF o.status <> 'Cancelled' OR o.payment_status <> 'paid' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'ORDER_STATE_CHANGED',
      'error', 'The order is no longer in the expected cancelled and paid state.');
  END IF;

  IF p_decision = 'refund' THEN
    SELECT coalesce(sum(amount_paise), 0)
      INTO v_committed
    FROM public.order_refunds
    WHERE payment_id = pay.id
      AND status IN ('approved', 'pending', 'processed');

    v_refund_amount := coalesce(p_refund_amount_paise, pay.amount_paise - v_committed);
    IF v_refund_amount < 1 OR v_refund_amount > pay.amount_paise - v_committed THEN
      RETURN jsonb_build_object('ok', false, 'code', 'INVALID_AMOUNT',
        'error', 'Refund amount exceeds the remaining refundable balance.');
    END IF;

    INSERT INTO public.order_refunds(
      order_id, payment_id, provider_payment_id, amount_paise,
      status, approval_status, approved_by, approved_at, note
    )
    VALUES (
      o.id, pay.id, pay.provider_payment_id, v_refund_amount,
      'approved', 'approved', auth.uid(), now(),
      left(nullif(btrim(coalesce(p_note, '')), ''), 500)
    )
    RETURNING id INTO v_refund_id;

    UPDATE public.late_payment_reviews
       SET status = 'refund_approved',
           decision = 'refund',
           decided_by = auth.uid(),
           decided_at = now(),
           note = left(nullif(btrim(coalesce(p_note, '')), ''), 500)
     WHERE id = r.id;

    INSERT INTO public.admin_activity_logs(admin_id, action, entity_type, entity_id, details)
    VALUES (
      auth.uid(), 'late_payment.refund_approved', 'order', o.id::text,
      jsonb_build_object('order_number', o.order_number, 'refund_record_id', v_refund_id,
        'amount_paise', v_refund_amount, 'money_moved', false)
    );

    RETURN jsonb_build_object('ok', true, 'decision', 'refund',
      'refund_record_id', v_refund_id, 'status', 'approved', 'money_moved', false);
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.order_items
    WHERE order_id = o.id AND variant_id IS NULL
  ) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'VARIANT_MISSING',
      'error', 'One or more ordered variants no longer exist. Manual stock review is required.');
  END IF;

  FOR it IN
    SELECT variant_id, sum(quantity)::integer AS quantity
    FROM public.order_items
    WHERE order_id = o.id
    GROUP BY variant_id
    ORDER BY variant_id
  LOOP
    UPDATE public.inventory
       SET quantity = quantity - it.quantity
     WHERE variant_id = it.variant_id
       AND quantity >= it.quantity
     RETURNING quantity INTO v_after;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'INSUFFICIENT_STOCK_FOR_LATE_PAYMENT variant=% quantity=%',
        it.variant_id, it.quantity USING errcode = 'P0001';
    END IF;

    INSERT INTO public.inventory_movements(
      variant_id, delta, quantity_after, reason, order_id, actor_id, note, movement_type
    )
    VALUES (
      it.variant_id, -it.quantity, v_after, 'order_placed', o.id, auth.uid(),
      left('Late payment fulfilment approved. ' || coalesce(p_note, ''), 300),
      'reservation'
    );
  END LOOP;

  IF o.coupon_id IS NOT NULL THEN
    INSERT INTO public.coupon_redemptions(coupon_id, order_id, user_id, discount_paise, email)
    VALUES (o.coupon_id, o.id, o.user_id, o.discount_paise, o.customer_email)
    ON CONFLICT (coupon_id, order_id) DO NOTHING;

    GET DIAGNOSTICS v_rows = ROW_COUNT;
    IF v_rows > 0 THEN
      UPDATE public.coupons
         SET used_count = used_count + 1,
             updated_at = now()
       WHERE id = o.coupon_id;
    END IF;
  END IF;

  UPDATE public.orders
     SET status = 'Confirmed',
         payment_status = 'paid',
         stock_reserved = true,
         reservation_expires_at = NULL
   WHERE id = o.id;

  INSERT INTO public.order_status_history(order_id, from_status, to_status, changed_by, note)
  VALUES (
    o.id, o.status, 'Confirmed', auth.uid(),
    left('Late captured payment manually approved for fulfilment. ' || coalesce(p_note, ''), 500)
  );

  UPDATE public.late_payment_reviews
     SET status = 'fulfilled',
         decision = 'fulfil',
         decided_by = auth.uid(),
         decided_at = now(),
         note = left(nullif(btrim(coalesce(p_note, '')), ''), 500)
   WHERE id = r.id;

  INSERT INTO public.admin_activity_logs(admin_id, action, entity_type, entity_id, details)
  VALUES (
    auth.uid(), 'late_payment.fulfilled', 'order', o.id::text,
    jsonb_build_object('order_number', o.order_number, 'provider_payment_id', pay.provider_payment_id,
      'stock_re_reserved', true)
  );

  RETURN jsonb_build_object('ok', true, 'decision', 'fulfil',
    'order_status', 'Confirmed', 'payment_status', 'paid');
END;
$function$;

-- Service-role-only: record a real captured payment that arrived after the
-- reservation expired. It creates an admin review alert and never issues a refund.
CREATE OR REPLACE FUNCTION public.record_late_payment_capture(
  p_order_id uuid,
  p_provider_order_id text,
  p_payment_id text,
  p_amount_paise integer,
  p_currency text DEFAULT 'INR',
  p_summary jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  o public.orders%rowtype;
  pay public.payments%rowtype;
  r public.late_payment_reviews%rowtype;
BEGIN
  IF p_provider_order_id IS NULL OR btrim(p_provider_order_id) = ''
     OR p_payment_id IS NULL OR btrim(p_payment_id) = ''
     OR p_amount_paise IS NULL OR p_amount_paise < 1
     OR p_currency IS DISTINCT FROM 'INR' THEN
    RAISE EXCEPTION 'INVALID_LATE_PAYMENT_DETAILS';
  END IF;

  SELECT * INTO o FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ORDER_NOT_FOUND'; END IF;

  SELECT * INTO pay
  FROM public.payments
  WHERE order_id = o.id
    AND provider = 'razorpay'
    AND provider_order_id = p_provider_order_id
  ORDER BY created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND OR pay.amount_paise <> p_amount_paise OR pay.currency <> p_currency THEN
    RAISE EXCEPTION 'LATE_PAYMENT_ORDER_MISMATCH';
  END IF;

  IF pay.provider_payment_id IS NOT NULL AND pay.provider_payment_id <> p_payment_id THEN
    RAISE EXCEPTION 'PAYMENT_ID_ALREADY_BOUND';
  END IF;

  IF o.status = 'Pending'
     AND o.payment_status = 'pending'
     AND o.reservation_expires_at IS NOT NULL
     AND o.reservation_expires_at <= now() THEN
    PERFORM private.apply_order_status(
      o.id, 'Cancelled', NULL,
      'Payment was captured after the ASH stock reservation expired.',
      'order_expired', true
    );
    UPDATE public.orders SET payment_status = 'failed' WHERE id = o.id;
    SELECT * INTO o FROM public.orders WHERE id = p_order_id FOR UPDATE;
  END IF;

  IF NOT (
    o.status = 'Cancelled'
    AND o.payment_status IN ('failed', 'pending', 'paid')
  ) THEN
    RAISE EXCEPTION 'ORDER_NOT_ELIGIBLE_FOR_LATE_PAYMENT_REVIEW';
  END IF;

  UPDATE public.payments
     SET provider_payment_id = p_payment_id,
         status = 'captured',
         signature_verified = false,
         raw = coalesce(raw, '{}'::jsonb) || coalesce(p_summary, '{}'::jsonb)
           || jsonb_build_object('source', 'late_payment_webhook'),
         updated_at = now()
   WHERE id = pay.id;

  UPDATE public.orders
     SET payment_status = 'paid',
         stock_reserved = false,
         reservation_expires_at = NULL
   WHERE id = o.id;

  INSERT INTO public.late_payment_reviews(
    order_id, payment_id, provider_order_id, provider_payment_id,
    amount_paise, currency, status, provider_raw
  )
  VALUES (
    o.id, pay.id, p_provider_order_id, p_payment_id,
    p_amount_paise, p_currency, 'pending_review', coalesce(p_summary, '{}'::jsonb)
  )
  ON CONFLICT (payment_id) DO NOTHING;

  SELECT * INTO r
  FROM public.late_payment_reviews
  WHERE payment_id = pay.id;

  RETURN jsonb_build_object(
    'ok', true,
    'late_payment_review_required', true,
    'review_id', r.id,
    'review_status', r.status,
    'provider_payment_id', p_payment_id
  );
END;
$function$;

-- Service-role-only: called only after webhook HMAC validation AND a fresh
-- Razorpay GET /refunds/{id} lookup has verified the returned refund entity.
CREATE OR REPLACE FUNCTION public.reconcile_razorpay_refund(
  p_refund_id text,
  p_payment_id text,
  p_amount_paise integer,
  p_currency text,
  p_provider_status text,
  p_raw jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  pay public.payments%rowtype;
  o public.orders%rowtype;
  r public.order_refunds%rowtype;
  v_status text;
  v_total_refunded bigint;
  v_approval_status text;
BEGIN
  IF p_refund_id IS NULL OR btrim(p_refund_id) = ''
     OR p_payment_id IS NULL OR btrim(p_payment_id) = ''
     OR p_amount_paise IS NULL OR p_amount_paise < 1
     OR p_currency IS DISTINCT FROM 'INR'
     OR p_provider_status IS NULL
     OR p_provider_status NOT IN ('pending', 'processed', 'failed') THEN
    RAISE EXCEPTION 'INVALID_PROVIDER_REFUND_DETAILS';
  END IF;

  SELECT * INTO pay
  FROM public.payments
  WHERE provider = 'razorpay' AND provider_payment_id = p_payment_id
  FOR UPDATE;

  IF NOT FOUND OR pay.status NOT IN ('captured', 'refunded')
     OR p_amount_paise > pay.amount_paise THEN
    RAISE EXCEPTION 'REFUND_PAYMENT_MISMATCH';
  END IF;

  SELECT * INTO o FROM public.orders WHERE id = pay.order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ORDER_NOT_FOUND'; END IF;

  v_status := p_provider_status;

  SELECT * INTO r
  FROM public.order_refunds
  WHERE provider = 'razorpay' AND provider_refund_id = p_refund_id
  FOR UPDATE;

  IF FOUND THEN
    IF r.payment_id <> pay.id OR r.amount_paise <> p_amount_paise
       OR r.provider_payment_id <> p_payment_id THEN
      RAISE EXCEPTION 'REFUND_IDENTITY_MISMATCH';
    END IF;

    -- Provider terminal states cannot be overwritten by a stale pending event.
    IF r.status = 'processed' THEN
      v_status := 'processed';
    ELSIF r.status = 'failed' AND v_status = 'pending' THEN
      v_status := 'failed';
    END IF;

    UPDATE public.order_refunds
       SET status = v_status,
           raw = coalesce(raw, '{}'::jsonb) || coalesce(p_raw, '{}'::jsonb),
           processed_at = CASE WHEN v_status = 'processed' THEN coalesce(processed_at, now()) ELSE processed_at END,
           failed_at = CASE WHEN v_status = 'failed' THEN coalesce(failed_at, now()) ELSE failed_at END
     WHERE id = r.id;
    v_approval_status := r.approval_status;
  ELSE
    -- Never infer approval from an equal amount. The owner must explicitly link
    -- the Razorpay refund ID to a previously approved ASH refund record.
    INSERT INTO public.order_refunds(
      order_id, payment_id, provider_refund_id, provider_payment_id,
      amount_paise, currency, status, approval_status,
      provider_created_at, processed_at, failed_at, note, raw
    )
    VALUES (
      o.id, pay.id, p_refund_id, p_payment_id,
      p_amount_paise, p_currency, v_status, 'unapproved',
      now(),
      CASE WHEN v_status = 'processed' THEN now() ELSE NULL END,
      CASE WHEN v_status = 'failed' THEN now() ELSE NULL END,
      'Provider refund observed without an explicitly linked ASH approval record.',
      coalesce(p_raw, '{}'::jsonb)
    )
    RETURNING * INTO r;
    v_approval_status := 'unapproved';
  END IF;

  SELECT coalesce(sum(amount_paise), 0)
    INTO v_total_refunded
  FROM public.order_refunds
  WHERE payment_id = pay.id AND status = 'processed';

  IF v_total_refunded > pay.amount_paise THEN
    RAISE EXCEPTION 'REFUND_TOTAL_EXCEEDS_CAPTURED_PAYMENT';
  END IF;

  UPDATE public.payments
     SET status = CASE WHEN v_total_refunded >= pay.amount_paise THEN 'refunded' ELSE 'captured' END,
         updated_at = now()
   WHERE id = pay.id;

  UPDATE public.orders
     SET refund_amount_paise = v_total_refunded::integer,
         refund_reference = (
           SELECT pr.provider_refund_id
           FROM public.order_refunds pr
           WHERE pr.payment_id = pay.id
             AND pr.status = 'processed'
           ORDER BY pr.processed_at DESC NULLS LAST, pr.created_at DESC
           LIMIT 1
         ),
         payment_status = CASE
           WHEN v_total_refunded >= pay.amount_paise THEN 'refunded'
           WHEN v_total_refunded > 0 THEN 'partially_refunded'
           ELSE 'paid'
         END,
         refunded_at = CASE WHEN v_total_refunded >= pay.amount_paise THEN coalesce(refunded_at, now()) ELSE NULL END
   WHERE id = o.id;

  IF v_total_refunded >= pay.amount_paise
     AND o.status IN ('Cancelled', 'Returned') THEN
    PERFORM private.apply_order_status(
      o.id, 'Refunded', NULL,
      'Razorpay confirmed full refund ' || p_refund_id
    );
  END IF;

  UPDATE public.late_payment_reviews
     SET status = 'resolved',
         updated_at = now()
   WHERE payment_id = pay.id
     AND decision = 'refund'
     AND v_total_refunded >= pay.amount_paise;

  IF v_approval_status = 'unapproved' THEN
    INSERT INTO public.admin_activity_logs(admin_id, action, entity_type, entity_id, details)
    VALUES (
      NULL, 'refund.provider_unapproved', 'order', o.id::text,
      jsonb_build_object('order_number', o.order_number, 'refund_id', p_refund_id,
        'amount_paise', p_amount_paise, 'provider_status', v_status)
    );
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'refund_id', p_refund_id,
    'refund_status', v_status,
    'processed_refund_total_paise', v_total_refunded,
    'payment_status', CASE
      WHEN v_total_refunded >= pay.amount_paise THEN 'refunded'
      WHEN v_total_refunded > 0 THEN 'partially_refunded'
      ELSE 'paid'
    END,
    'approval_status', v_approval_status
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_link_manual_refund(
  p_refund_record_id uuid,
  p_provider_refund_id text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  approved_refund public.order_refunds%rowtype;
  observed_refund public.order_refunds%rowtype;
  v_refund_id text := btrim(coalesce(p_provider_refund_id, ''));
BEGIN
  IF auth.uid() IS NULL OR NOT private.is_admin() THEN
    RAISE EXCEPTION 'FORBIDDEN' USING errcode = '42501';
  END IF;

  IF v_refund_id !~ '^rfnd_[A-Za-z0-9]+
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.admin_approve_manual_refund(uuid, integer, text)
  TO authenticated;

REVOKE ALL ON FUNCTION public.admin_link_manual_refund(uuid, text)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.admin_link_manual_refund(uuid, text)
  TO authenticated;

REVOKE ALL ON FUNCTION public.admin_resolve_late_payment_review(uuid, text, integer, text)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.admin_resolve_late_payment_review(uuid, text, integer, text)
  TO authenticated;

REVOKE ALL ON FUNCTION public.record_late_payment_capture(uuid, text, text, integer, text, jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.record_late_payment_capture(uuid, text, text, integer, text, jsonb)
  TO service_role;

REVOKE ALL ON FUNCTION public.reconcile_razorpay_refund(text, text, integer, text, text, jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.reconcile_razorpay_refund(text, text, integer, text, text, jsonb)
  TO service_role;

-- Service role needs to log provider-side discrepancies; browser roles retain
-- only the existing admin-activity policies and grants.
GRANT INSERT ON TABLE public.admin_activity_logs TO service_role;


-- Customer lifetime spend is net of provider-confirmed partial/full refunds.
create or replace function public.admin_list_customers(p_search text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_rows jsonb;
  v_search text := nullif(lower(btrim(coalesce(p_search, ''))), '');
begin
  if not private.is_staff() then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]'::jsonb) into v_rows
  from (
    select p.id as user_id, p.email, p.full_name, p.phone, p.created_at,
      (select count(*)::integer from public.orders o where o.user_id = p.id) as order_count,
      (select coalesce(sum(greatest(o.total_paise - coalesce(o.refund_amount_paise,0),0)),0)::bigint from public.orders o
       where o.user_id = p.id and o.payment_status in ('paid','partially_refunded') and o.status not in ('Cancelled','Returned','Refunded')) as total_spent_paise,
      (select max(o.created_at) from public.orders o where o.user_id = p.id) as last_order_at
    from public.profiles p
    where v_search is null or lower(coalesce(p.full_name,'') || ' ' || coalesce(p.email,'') || ' ' || coalesce(p.phone,'')) like '%' || v_search || '%'
    order by p.created_at desc limit 500
  ) x;
  return jsonb_build_object('ok', true, 'customers', v_rows);
end;
$function$;


-- Keep reporting aligned with partial/full refunds. Returned orders are not
-- recognised as sales while a return/refund is being resolved; refund reports
-- sum individual provider-processed ledger entries by their actual processing date.
create or replace function public.admin_dashboard_stats()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_paid_orders integer := 0;
  v_revenue bigint := 0;
  v_refunds bigint := 0;
  v_orders integer := 0;
  v_products_published integer := 0;
  v_products_draft integer := 0;
  v_products_archived integer := 0;
  v_customers integer := 0;
  v_low integer := 0;
  v_out integer := 0;
  v_threshold integer := 3;
  v_status jsonb := '{}'::jsonb;
  v_recent jsonb := '[]'::jsonb;
  v_best jsonb := '[]'::jsonb;
  v_series jsonb := '[]'::jsonb;
  v_low_rows jsonb := '[]'::jsonb;
  v_out_rows jsonb := '[]'::jsonb;
  v_activity jsonb := '[]'::jsonb;
begin
  if not private.is_staff() then raise exception 'FORBIDDEN' using errcode = '42501'; end if;

  select count(*)::integer,
         count(*) filter (where payment_status IN ('paid','partially_refunded') and status not in ('Cancelled','Returned','Refunded'))::integer,
         coalesce(sum(greatest(total_paise - coalesce(refund_amount_paise,0),0)) filter (where payment_status IN ('paid','partially_refunded') and status not in ('Cancelled','Returned','Refunded')),0)::bigint,
         coalesce(sum(refund_amount_paise),0)::bigint
    into v_orders, v_paid_orders, v_revenue, v_refunds
  from public.orders;
  select count(*)::integer into v_products_published from public.products where status='published';
  select count(*)::integer into v_products_draft from public.products where status='draft';
  select count(*)::integer into v_products_archived from public.products where status='archived';
  select count(*)::integer into v_customers from public.profiles;
  select coalesce(nullif(s.value #>> '{}','')::integer,3) into v_threshold
    from public.site_settings s where s.key='ops.low_stock_threshold';

  select coalesce(jsonb_object_agg(lower(x.status::text), x.n), '{}'::jsonb)
    into v_status
  from (select status, count(*)::integer as n from public.orders group by status) x;

  select count(*)::integer into v_low
  from public.product_variants v join public.products p on p.id=v.product_id
  join public.inventory i on i.variant_id=v.id
  where v.is_active and p.status='published' and i.quantity > 0 and i.quantity <= coalesce(v_threshold,3);
  select count(*)::integer into v_out
  from public.product_variants v join public.products p on p.id=v.product_id
  join public.inventory i on i.variant_id=v.id
  where v.is_active and p.status='published' and i.quantity <= 0;

  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc),'[]'::jsonb)
    into v_recent
  from (
    select id, order_number, created_at, customer_name as full_name, customer_email as email,
           customer_phone as phone, total_paise, lower(status::text) as status, payment_status
    from public.orders order by created_at desc limit 10
  ) x;

  select coalesce(jsonb_agg(to_jsonb(x) order by x.units desc),'[]'::jsonb)
    into v_best
  from (
    select oi.product_name, sum(oi.quantity)::bigint as units, sum(oi.line_total_paise)::bigint as revenue_paise
    from public.order_items oi join public.orders o on o.id=oi.order_id
    where o.payment_status in ('paid','partially_refunded') and o.status not in ('Cancelled','Returned','Refunded')
    group by oi.product_name order by units desc limit 10
  ) x;

  select coalesce(jsonb_agg(jsonb_build_object('day',d.day,'orders',coalesce(x.orders,0),'paid_orders',coalesce(x.paid_orders,0),'revenue_paise',coalesce(x.revenue_paise,0)) order by d.day),'[]'::jsonb)
    into v_series
  from generate_series((now() at time zone 'Asia/Kolkata')::date - 29,
                       (now() at time zone 'Asia/Kolkata')::date, interval '1 day') d(day)
  left join (
    select (created_at at time zone 'Asia/Kolkata')::date as day,
      count(*)::integer as orders,
      count(*) filter(where payment_status IN ('paid','partially_refunded') and status not in ('Cancelled','Returned','Refunded'))::integer as paid_orders,
      coalesce(sum(greatest(total_paise - coalesce(refund_amount_paise,0),0)) filter(where payment_status IN ('paid','partially_refunded') and status not in ('Cancelled','Returned','Refunded')),0)::bigint as revenue_paise
    from public.orders
    where (created_at at time zone 'Asia/Kolkata')::date >= (now() at time zone 'Asia/Kolkata')::date - 29
    group by 1
  ) x on x.day=d.day;

  select coalesce(jsonb_agg(to_jsonb(x) order by x.stock),'[]'::jsonb) into v_low_rows
  from (
    select p.name as product_name, v.sku, v.size, v.color, i.quantity as stock
    from public.product_variants v join public.products p on p.id=v.product_id
    join public.inventory i on i.variant_id=v.id
    where v.is_active and p.status='published' and i.quantity > 0 and i.quantity <= coalesce(v_threshold,3)
    order by i.quantity limit 20
  ) x;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.product_name),'[]'::jsonb) into v_out_rows
  from (
    select p.name as product_name, v.sku, v.size, v.color, i.quantity as stock
    from public.product_variants v join public.products p on p.id=v.product_id
    join public.inventory i on i.variant_id=v.id
    where v.is_active and p.status='published' and i.quantity <= 0
    order by p.name limit 20
  ) x;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc),'[]'::jsonb) into v_activity
  from (
    select l.* from public.admin_activity_logs l order by l.created_at desc limit 12
  ) x;

  return jsonb_build_object(
    'ok',true,
    'orders_total',v_orders,'paid_orders',v_paid_orders,'revenue_paid_paise',v_revenue,
    'aov_paise',case when v_paid_orders>0 then floor(v_revenue/v_paid_orders) else 0 end,
    'refunds_paise',v_refunds,'products_published',v_products_published,
    'products_draft',v_products_draft,'products_archived',v_products_archived,
    'customers_total',v_customers,'low_stock_count',v_low,'out_of_stock_count',v_out,
    'low_stock_threshold',coalesce(v_threshold,3),'status_counts',v_status,
    'recent_orders',v_recent,'best_sellers',v_best,'sales_series',v_series,
    'low_stock',v_low_rows,'out_of_stock',v_out_rows,'activity',v_activity
  );
end;
$function$;

create or replace function public.admin_sales_report(p_from date, p_to date, p_granularity text default 'day')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_rows jsonb;
  v_best jsonb;
  v_totals jsonb;
  v_inventory jsonb;
  v_threshold integer := 3;
begin
  if not private.is_staff() then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 730 then
    return jsonb_build_object('ok',false,'error','Choose a valid date range (maximum two years).');
  end if;
  if p_granularity not in ('day','week','month') then
    return jsonb_build_object('ok',false,'error','Granularity must be day, week or month.');
  end if;

  select coalesce(jsonb_agg(to_jsonb(x) order by x.bucket),'[]'::jsonb) into v_rows
  from (
    select case p_granularity
      when 'month' then date_trunc('month', o.created_at at time zone 'Asia/Kolkata')::date
      when 'week' then date_trunc('week', o.created_at at time zone 'Asia/Kolkata')::date
      else (o.created_at at time zone 'Asia/Kolkata')::date
    end as bucket,
    count(*)::integer as orders,
    count(*) filter(where o.payment_status IN ('paid','partially_refunded') and o.status not in ('Cancelled','Returned','Refunded'))::integer as paid_orders,
    coalesce(sum(greatest(o.total_paise - coalesce(o.refund_amount_paise,0),0)) filter(where o.payment_status IN ('paid','partially_refunded') and o.status not in ('Cancelled','Returned','Refunded')),0)::bigint as revenue_paise
    from public.orders o
    where (o.created_at at time zone 'Asia/Kolkata')::date between p_from and p_to
    group by 1 order by 1
  ) x;

  select coalesce(jsonb_agg(to_jsonb(x) order by x.units desc),'[]'::jsonb) into v_best
  from (
    select oi.product_name, sum(oi.quantity)::bigint as units, sum(oi.line_total_paise)::bigint as revenue_paise
    from public.order_items oi join public.orders o on o.id=oi.order_id
    where o.payment_status in ('paid','partially_refunded') and o.status not in ('Cancelled','Returned','Refunded')
      and (o.created_at at time zone 'Asia/Kolkata')::date between p_from and p_to
    group by oi.product_name order by units desc limit 50
  ) x;

  select jsonb_build_object(
    'orders',count(*)::integer,
    'paid_orders',count(*) filter(where payment_status IN ('paid','partially_refunded') and status not in ('Cancelled','Returned','Refunded'))::integer,
    'revenue_paise',coalesce(sum(greatest(total_paise - coalesce(refund_amount_paise,0),0)) filter(where payment_status IN ('paid','partially_refunded') and status not in ('Cancelled','Returned','Refunded')),0)::bigint,
    'refunds_paise',coalesce((select sum(r.amount_paise) from public.order_refunds r where r.status = 'processed' and (r.processed_at at time zone 'Asia/Kolkata')::date between p_from and p_to),0)::bigint
  ) into v_totals from public.orders
  where (created_at at time zone 'Asia/Kolkata')::date between p_from and p_to;

  select coalesce(nullif(s.value #>> '{}','')::integer,3) into v_threshold
  from public.site_settings s where s.key='ops.low_stock_threshold';
  select jsonb_build_object(
    'total_units',coalesce(sum(i.quantity),0),
    'retail_value_paise',coalesce(sum(i.quantity * coalesce(v.price_override_paise,v.price_paise,p.price_paise)),0),
    'low_stock_count',count(*) filter(where i.quantity <= coalesce(i.low_stock_threshold,v_threshold,3))
  ) into v_inventory
  from public.product_variants v join public.products p on p.id=v.product_id
  join public.inventory i on i.variant_id=v.id
  where v.is_active and p.status='published';

  return jsonb_build_object('ok',true,'granularity',p_granularity,'from',p_from,'to',p_to,
    'rows',v_rows,'best_sellers',v_best,'totals',to_jsonb(v_totals),'inventory',v_inventory);
end;
$function$;

COMMIT;
 OR char_length(v_refund_id) > 100 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_REFUND_ID',
      'error', 'Enter a valid Razorpay refund ID beginning with rfnd_.');
  END IF;

  SELECT * INTO approved_refund
  FROM public.order_refunds
  WHERE id = p_refund_record_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'REFUND_APPROVAL_NOT_FOUND',
      'error', 'Approved refund record was not found.');
  END IF;

  IF approved_refund.approval_status <> 'approved'
     OR approved_refund.status NOT IN ('approved', 'pending', 'processed', 'failed') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'REFUND_NOT_APPROVED',
      'error', 'Only an owner-approved refund can be linked.');
  END IF;

  IF approved_refund.provider_refund_id IS NOT NULL
     AND approved_refund.provider_refund_id <> v_refund_id THEN
    RETURN jsonb_build_object('ok', false, 'code', 'REFUND_ALREADY_LINKED',
      'error', 'This approved refund is already linked to another Razorpay refund ID.');
  END IF;

  SELECT * INTO observed_refund
  FROM public.order_refunds
  WHERE provider = 'razorpay'
    AND provider_refund_id = v_refund_id
  FOR UPDATE;

  IF FOUND AND observed_refund.id <> approved_refund.id THEN
    IF observed_refund.approval_status <> 'unapproved'
       OR observed_refund.payment_id <> approved_refund.payment_id
       OR observed_refund.amount_paise <> approved_refund.amount_paise
       OR observed_refund.provider_payment_id <> approved_refund.provider_payment_id THEN
      RETURN jsonb_build_object('ok', false, 'code', 'REFUND_IDENTITY_MISMATCH',
        'error', 'Razorpay refund does not match this approved payment and amount.');
    END IF;

    DELETE FROM public.order_refunds WHERE id = observed_refund.id;

    UPDATE public.order_refunds
       SET provider_refund_id = v_refund_id,
           status = observed_refund.status,
           provider_created_at = observed_refund.provider_created_at,
           processed_at = observed_refund.processed_at,
           failed_at = observed_refund.failed_at,
           raw = coalesce(raw, '{}'::jsonb) || coalesce(observed_refund.raw, '{}'::jsonb)
     WHERE id = approved_refund.id;
  ELSE
    UPDATE public.order_refunds
       SET provider_refund_id = v_refund_id
     WHERE id = approved_refund.id;
  END IF;

  INSERT INTO public.admin_activity_logs(admin_id, action, entity_type, entity_id, details)
  VALUES (
    auth.uid(), 'refund.manual_linked', 'order', approved_refund.order_id::text,
    jsonb_build_object(
      'refund_record_id', approved_refund.id,
      'provider_refund_id', v_refund_id,
      'amount_paise', approved_refund.amount_paise
    )
  );

  RETURN jsonb_build_object(
    'ok', true,
    'refund_record_id', approved_refund.id,
    'provider_refund_id', v_refund_id,
    'status', (
      SELECT status FROM public.order_refunds WHERE id = approved_refund.id
    )
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_approve_manual_refund(uuid, integer, text)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.admin_approve_manual_refund(uuid, integer, text)
  TO authenticated;

REVOKE ALL ON FUNCTION public.admin_resolve_late_payment_review(uuid, text, integer, text)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.admin_resolve_late_payment_review(uuid, text, integer, text)
  TO authenticated;

REVOKE ALL ON FUNCTION public.record_late_payment_capture(uuid, text, text, integer, text, jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.record_late_payment_capture(uuid, text, text, integer, text, jsonb)
  TO service_role;

REVOKE ALL ON FUNCTION public.reconcile_razorpay_refund(text, text, integer, text, text, jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.reconcile_razorpay_refund(text, text, integer, text, text, jsonb)
  TO service_role;

-- Service role needs to log provider-side discrepancies; browser roles retain
-- only the existing admin-activity policies and grants.
GRANT INSERT ON TABLE public.admin_activity_logs TO service_role;


-- Customer lifetime spend is net of provider-confirmed partial/full refunds.
create or replace function public.admin_list_customers(p_search text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_rows jsonb;
  v_search text := nullif(lower(btrim(coalesce(p_search, ''))), '');
begin
  if not private.is_staff() then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]'::jsonb) into v_rows
  from (
    select p.id as user_id, p.email, p.full_name, p.phone, p.created_at,
      (select count(*)::integer from public.orders o where o.user_id = p.id) as order_count,
      (select coalesce(sum(greatest(o.total_paise - coalesce(o.refund_amount_paise,0),0)),0)::bigint from public.orders o
       where o.user_id = p.id and o.payment_status in ('paid','partially_refunded') and o.status not in ('Cancelled','Returned','Refunded')) as total_spent_paise,
      (select max(o.created_at) from public.orders o where o.user_id = p.id) as last_order_at
    from public.profiles p
    where v_search is null or lower(coalesce(p.full_name,'') || ' ' || coalesce(p.email,'') || ' ' || coalesce(p.phone,'')) like '%' || v_search || '%'
    order by p.created_at desc limit 500
  ) x;
  return jsonb_build_object('ok', true, 'customers', v_rows);
end;
$function$;


-- Keep reporting aligned with partial/full refunds. Returned orders are not
-- recognised as sales while a return/refund is being resolved; refund reports
-- sum individual provider-processed ledger entries by their actual processing date.
create or replace function public.admin_dashboard_stats()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_paid_orders integer := 0;
  v_revenue bigint := 0;
  v_refunds bigint := 0;
  v_orders integer := 0;
  v_products_published integer := 0;
  v_products_draft integer := 0;
  v_products_archived integer := 0;
  v_customers integer := 0;
  v_low integer := 0;
  v_out integer := 0;
  v_threshold integer := 3;
  v_status jsonb := '{}'::jsonb;
  v_recent jsonb := '[]'::jsonb;
  v_best jsonb := '[]'::jsonb;
  v_series jsonb := '[]'::jsonb;
  v_low_rows jsonb := '[]'::jsonb;
  v_out_rows jsonb := '[]'::jsonb;
  v_activity jsonb := '[]'::jsonb;
begin
  if not private.is_staff() then raise exception 'FORBIDDEN' using errcode = '42501'; end if;

  select count(*)::integer,
         count(*) filter (where payment_status IN ('paid','partially_refunded') and status not in ('Cancelled','Returned','Refunded'))::integer,
         coalesce(sum(greatest(total_paise - coalesce(refund_amount_paise,0),0)) filter (where payment_status IN ('paid','partially_refunded') and status not in ('Cancelled','Returned','Refunded')),0)::bigint,
         coalesce(sum(refund_amount_paise),0)::bigint
    into v_orders, v_paid_orders, v_revenue, v_refunds
  from public.orders;
  select count(*)::integer into v_products_published from public.products where status='published';
  select count(*)::integer into v_products_draft from public.products where status='draft';
  select count(*)::integer into v_products_archived from public.products where status='archived';
  select count(*)::integer into v_customers from public.profiles;
  select coalesce(nullif(s.value #>> '{}','')::integer,3) into v_threshold
    from public.site_settings s where s.key='ops.low_stock_threshold';

  select coalesce(jsonb_object_agg(lower(x.status::text), x.n), '{}'::jsonb)
    into v_status
  from (select status, count(*)::integer as n from public.orders group by status) x;

  select count(*)::integer into v_low
  from public.product_variants v join public.products p on p.id=v.product_id
  join public.inventory i on i.variant_id=v.id
  where v.is_active and p.status='published' and i.quantity > 0 and i.quantity <= coalesce(v_threshold,3);
  select count(*)::integer into v_out
  from public.product_variants v join public.products p on p.id=v.product_id
  join public.inventory i on i.variant_id=v.id
  where v.is_active and p.status='published' and i.quantity <= 0;

  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc),'[]'::jsonb)
    into v_recent
  from (
    select id, order_number, created_at, customer_name as full_name, customer_email as email,
           customer_phone as phone, total_paise, lower(status::text) as status, payment_status
    from public.orders order by created_at desc limit 10
  ) x;

  select coalesce(jsonb_agg(to_jsonb(x) order by x.units desc),'[]'::jsonb)
    into v_best
  from (
    select oi.product_name, sum(oi.quantity)::bigint as units, sum(oi.line_total_paise)::bigint as revenue_paise
    from public.order_items oi join public.orders o on o.id=oi.order_id
    where o.payment_status in ('paid','partially_refunded') and o.status not in ('Cancelled','Returned','Refunded')
    group by oi.product_name order by units desc limit 10
  ) x;

  select coalesce(jsonb_agg(jsonb_build_object('day',d.day,'orders',coalesce(x.orders,0),'paid_orders',coalesce(x.paid_orders,0),'revenue_paise',coalesce(x.revenue_paise,0)) order by d.day),'[]'::jsonb)
    into v_series
  from generate_series((now() at time zone 'Asia/Kolkata')::date - 29,
                       (now() at time zone 'Asia/Kolkata')::date, interval '1 day') d(day)
  left join (
    select (created_at at time zone 'Asia/Kolkata')::date as day,
      count(*)::integer as orders,
      count(*) filter(where payment_status IN ('paid','partially_refunded') and status not in ('Cancelled','Returned','Refunded'))::integer as paid_orders,
      coalesce(sum(greatest(total_paise - coalesce(refund_amount_paise,0),0)) filter(where payment_status IN ('paid','partially_refunded') and status not in ('Cancelled','Returned','Refunded')),0)::bigint as revenue_paise
    from public.orders
    where (created_at at time zone 'Asia/Kolkata')::date >= (now() at time zone 'Asia/Kolkata')::date - 29
    group by 1
  ) x on x.day=d.day;

  select coalesce(jsonb_agg(to_jsonb(x) order by x.stock),'[]'::jsonb) into v_low_rows
  from (
    select p.name as product_name, v.sku, v.size, v.color, i.quantity as stock
    from public.product_variants v join public.products p on p.id=v.product_id
    join public.inventory i on i.variant_id=v.id
    where v.is_active and p.status='published' and i.quantity > 0 and i.quantity <= coalesce(v_threshold,3)
    order by i.quantity limit 20
  ) x;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.product_name),'[]'::jsonb) into v_out_rows
  from (
    select p.name as product_name, v.sku, v.size, v.color, i.quantity as stock
    from public.product_variants v join public.products p on p.id=v.product_id
    join public.inventory i on i.variant_id=v.id
    where v.is_active and p.status='published' and i.quantity <= 0
    order by p.name limit 20
  ) x;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc),'[]'::jsonb) into v_activity
  from (
    select l.* from public.admin_activity_logs l order by l.created_at desc limit 12
  ) x;

  return jsonb_build_object(
    'ok',true,
    'orders_total',v_orders,'paid_orders',v_paid_orders,'revenue_paid_paise',v_revenue,
    'aov_paise',case when v_paid_orders>0 then floor(v_revenue/v_paid_orders) else 0 end,
    'refunds_paise',v_refunds,'products_published',v_products_published,
    'products_draft',v_products_draft,'products_archived',v_products_archived,
    'customers_total',v_customers,'low_stock_count',v_low,'out_of_stock_count',v_out,
    'low_stock_threshold',coalesce(v_threshold,3),'status_counts',v_status,
    'recent_orders',v_recent,'best_sellers',v_best,'sales_series',v_series,
    'low_stock',v_low_rows,'out_of_stock',v_out_rows,'activity',v_activity
  );
end;
$function$;

create or replace function public.admin_sales_report(p_from date, p_to date, p_granularity text default 'day')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_rows jsonb;
  v_best jsonb;
  v_totals jsonb;
  v_inventory jsonb;
  v_threshold integer := 3;
begin
  if not private.is_staff() then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 730 then
    return jsonb_build_object('ok',false,'error','Choose a valid date range (maximum two years).');
  end if;
  if p_granularity not in ('day','week','month') then
    return jsonb_build_object('ok',false,'error','Granularity must be day, week or month.');
  end if;

  select coalesce(jsonb_agg(to_jsonb(x) order by x.bucket),'[]'::jsonb) into v_rows
  from (
    select case p_granularity
      when 'month' then date_trunc('month', o.created_at at time zone 'Asia/Kolkata')::date
      when 'week' then date_trunc('week', o.created_at at time zone 'Asia/Kolkata')::date
      else (o.created_at at time zone 'Asia/Kolkata')::date
    end as bucket,
    count(*)::integer as orders,
    count(*) filter(where o.payment_status IN ('paid','partially_refunded') and o.status not in ('Cancelled','Returned','Refunded'))::integer as paid_orders,
    coalesce(sum(greatest(o.total_paise - coalesce(o.refund_amount_paise,0),0)) filter(where o.payment_status IN ('paid','partially_refunded') and o.status not in ('Cancelled','Returned','Refunded')),0)::bigint as revenue_paise
    from public.orders o
    where (o.created_at at time zone 'Asia/Kolkata')::date between p_from and p_to
    group by 1 order by 1
  ) x;

  select coalesce(jsonb_agg(to_jsonb(x) order by x.units desc),'[]'::jsonb) into v_best
  from (
    select oi.product_name, sum(oi.quantity)::bigint as units, sum(oi.line_total_paise)::bigint as revenue_paise
    from public.order_items oi join public.orders o on o.id=oi.order_id
    where o.payment_status in ('paid','partially_refunded') and o.status not in ('Cancelled','Returned','Refunded')
      and (o.created_at at time zone 'Asia/Kolkata')::date between p_from and p_to
    group by oi.product_name order by units desc limit 50
  ) x;

  select jsonb_build_object(
    'orders',count(*)::integer,
    'paid_orders',count(*) filter(where payment_status IN ('paid','partially_refunded') and status not in ('Cancelled','Returned','Refunded'))::integer,
    'revenue_paise',coalesce(sum(greatest(total_paise - coalesce(refund_amount_paise,0),0)) filter(where payment_status IN ('paid','partially_refunded') and status not in ('Cancelled','Returned','Refunded')),0)::bigint,
    'refunds_paise',coalesce((select sum(r.amount_paise) from public.order_refunds r where r.status = 'processed' and (r.processed_at at time zone 'Asia/Kolkata')::date between p_from and p_to),0)::bigint
  ) into v_totals from public.orders
  where (created_at at time zone 'Asia/Kolkata')::date between p_from and p_to;

  select coalesce(nullif(s.value #>> '{}','')::integer,3) into v_threshold
  from public.site_settings s where s.key='ops.low_stock_threshold';
  select jsonb_build_object(
    'total_units',coalesce(sum(i.quantity),0),
    'retail_value_paise',coalesce(sum(i.quantity * coalesce(v.price_override_paise,v.price_paise,p.price_paise)),0),
    'low_stock_count',count(*) filter(where i.quantity <= coalesce(i.low_stock_threshold,v_threshold,3))
  ) into v_inventory
  from public.product_variants v join public.products p on p.id=v.product_id
  join public.inventory i on i.variant_id=v.id
  where v.is_active and p.status='published';

  return jsonb_build_object('ok',true,'granularity',p_granularity,'from',p_from,'to',p_to,
    'rows',v_rows,'best_sellers',v_best,'totals',to_jsonb(v_totals),'inventory',v_inventory);
end;
$function$;

COMMIT;
