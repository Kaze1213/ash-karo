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
    SELECT * INTO r
    FROM public.order_refunds
    WHERE payment_id = pay.id
      AND provider_refund_id IS NULL
      AND status = 'approved'
      AND amount_paise = p_amount_paise
    ORDER BY created_at
    LIMIT 1
    FOR UPDATE SKIP LOCKED;

    IF FOUND THEN
      UPDATE public.order_refunds
         SET provider_refund_id = p_refund_id,
             status = v_status,
             provider_created_at = now(),
             processed_at = CASE WHEN v_status = 'processed' THEN now() ELSE NULL END,
             failed_at = CASE WHEN v_status = 'failed' THEN now() ELSE NULL END,
             raw = coalesce(raw, '{}'::jsonb) || coalesce(p_raw, '{}'::jsonb)
       WHERE id = r.id;
      v_approval_status := r.approval_status;
    ELSE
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
        'Provider refund observed without a matching ASH approval record.',
        coalesce(p_raw, '{}'::jsonb)
      )
      RETURNING * INTO r;
      v_approval_status := 'unapproved';
    END IF;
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
         refund_reference = p_refund_id,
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

COMMIT;
