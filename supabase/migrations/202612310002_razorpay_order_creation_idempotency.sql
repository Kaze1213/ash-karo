-- Serialize Razorpay order creation per ASH order and fail closed when
-- provider creation may have succeeded but database persistence is uncertain.
BEGIN;

CREATE TABLE IF NOT EXISTS public.razorpay_order_creation_claims (
  order_id uuid PRIMARY KEY REFERENCES public.orders(id) ON DELETE CASCADE,
  claim_token uuid,
  status text NOT NULL DEFAULT 'creating'
    CHECK (status IN ('creating', 'created', 'failed')),
  provider_order_id text UNIQUE,
  lease_expires_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (status = 'creating' AND claim_token IS NOT NULL AND lease_expires_at IS NOT NULL)
    OR (status <> 'creating' AND claim_token IS NULL AND lease_expires_at IS NULL)
  )
);

ALTER TABLE public.razorpay_order_creation_claims ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.razorpay_order_creation_claims FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.razorpay_order_creation_claims TO service_role;

DROP TRIGGER IF EXISTS razorpay_order_creation_claims_set_updated_at
  ON public.razorpay_order_creation_claims;
CREATE TRIGGER razorpay_order_creation_claims_set_updated_at
  BEFORE UPDATE ON public.razorpay_order_creation_claims
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

CREATE OR REPLACE FUNCTION public.claim_razorpay_order_creation(
  p_order_id uuid,
  p_claim_token uuid,
  p_lease_seconds integer DEFAULT 180
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  o public.orders%rowtype;
  c public.razorpay_order_creation_claims%rowtype;
  existing_payment public.payments%rowtype;
BEGIN
  IF p_order_id IS NULL OR p_claim_token IS NULL
     OR p_lease_seconds IS NULL OR p_lease_seconds < 60 OR p_lease_seconds > 600 THEN
    RAISE EXCEPTION 'INVALID_ORDER_CREATION_CLAIM';
  END IF;

  SELECT * INTO o
  FROM public.orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'ORDER_NOT_FOUND');
  END IF;

  IF o.status <> 'Pending' OR o.payment_status <> 'pending'
     OR (o.reservation_expires_at IS NOT NULL AND o.reservation_expires_at <= clock_timestamp()) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_PAYABLE');
  END IF;

  SELECT * INTO existing_payment
  FROM public.payments
  WHERE order_id = o.id
    AND provider = 'razorpay'
    AND status = 'created'
    AND provider_order_id IS NOT NULL
  ORDER BY created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF FOUND THEN
    INSERT INTO public.razorpay_order_creation_claims(
      order_id, status, provider_order_id, claim_token, lease_expires_at
    )
    VALUES (o.id, 'created', existing_payment.provider_order_id, NULL, NULL)
    ON CONFLICT (order_id) DO UPDATE
      SET status = 'created',
          provider_order_id = EXCLUDED.provider_order_id,
          claim_token = NULL,
          lease_expires_at = NULL,
          last_error = NULL;

    RETURN jsonb_build_object(
      'ok', true,
      'claimed', false,
      'reuse', true,
      'provider_order_id', existing_payment.provider_order_id
    );
  END IF;

  SELECT * INTO c
  FROM public.razorpay_order_creation_claims
  WHERE order_id = o.id
  FOR UPDATE;

  IF FOUND THEN
    IF c.status = 'created' AND c.provider_order_id IS NOT NULL THEN
      RETURN jsonb_build_object(
        'ok', true, 'claimed', false, 'reuse', true,
        'provider_order_id', c.provider_order_id
      );
    END IF;

    IF c.status = 'creating' THEN
      IF c.lease_expires_at > clock_timestamp() THEN
        RETURN jsonb_build_object('ok', false, 'code', 'ORDER_CREATION_IN_PROGRESS');
      END IF;

      -- The network outcome may be ambiguous. Never issue a second provider
      -- order automatically when the first request could have succeeded.
      RETURN jsonb_build_object('ok', false, 'code', 'ORDER_CREATION_RECOVERY_REQUIRED');
    END IF;

    UPDATE public.razorpay_order_creation_claims
       SET status = 'creating',
           claim_token = p_claim_token,
           lease_expires_at = clock_timestamp() + make_interval(secs => p_lease_seconds),
           provider_order_id = NULL,
           last_error = NULL
     WHERE order_id = o.id;
  ELSE
    INSERT INTO public.razorpay_order_creation_claims(
      order_id, claim_token, status, lease_expires_at
    )
    VALUES (
      o.id, p_claim_token, 'creating',
      clock_timestamp() + make_interval(secs => p_lease_seconds)
    );
  END IF;

  RETURN jsonb_build_object('ok', true, 'claimed', true, 'reuse', false);
END;
$function$;

CREATE OR REPLACE FUNCTION public.complete_razorpay_order_creation(
  p_order_id uuid,
  p_claim_token uuid,
  p_provider_order_id text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  o public.orders%rowtype;
  c public.razorpay_order_creation_claims%rowtype;
  p public.payments%rowtype;
  v_checkout_ready boolean;
BEGIN
  IF p_order_id IS NULL OR p_claim_token IS NULL
     OR p_provider_order_id IS NULL
     OR btrim(p_provider_order_id) = ''
     OR char_length(p_provider_order_id) > 100 THEN
    RAISE EXCEPTION 'INVALID_ORDER_CREATION_RESULT';
  END IF;

  SELECT * INTO o FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ORDER_NOT_FOUND'; END IF;

  SELECT * INTO c
  FROM public.razorpay_order_creation_claims
  WHERE order_id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN RAISE EXCEPTION 'ORDER_CREATION_CLAIM_NOT_FOUND'; END IF;

  IF c.status = 'created' AND c.provider_order_id = p_provider_order_id THEN
    RETURN jsonb_build_object(
      'ok', true,
      'checkout_ready', (
        o.status = 'Pending' AND o.payment_status = 'pending'
        AND (o.reservation_expires_at IS NULL OR o.reservation_expires_at > clock_timestamp())
      ),
      'provider_order_id', p_provider_order_id,
      'already_completed', true
    );
  END IF;

  IF c.status <> 'creating' OR c.claim_token <> p_claim_token THEN
    RAISE EXCEPTION 'ORDER_CREATION_CLAIM_LOST';
  END IF;

  SELECT * INTO p
  FROM public.payments
  WHERE order_id = p_order_id AND provider = 'razorpay'
    AND status = 'created' AND provider_order_id IS NULL
  ORDER BY created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF FOUND THEN
    UPDATE public.payments
       SET provider_order_id = p_provider_order_id,
           amount_paise = o.total_paise,
           currency = 'INR',
           updated_at = now()
     WHERE id = p.id;
  ELSE
    SELECT * INTO p
    FROM public.payments
    WHERE order_id = p_order_id AND provider = 'razorpay'
      AND provider_order_id = p_provider_order_id
    LIMIT 1
    FOR UPDATE;

    IF NOT FOUND THEN
      INSERT INTO public.payments(
        order_id, provider, provider_order_id, status, amount_paise, currency
      )
      VALUES (p_order_id, 'razorpay', p_provider_order_id, 'created', o.total_paise, 'INR');
    END IF;
  END IF;

  UPDATE public.razorpay_order_creation_claims
     SET status = 'created',
         provider_order_id = p_provider_order_id,
         claim_token = NULL,
         lease_expires_at = NULL,
         last_error = NULL
   WHERE order_id = p_order_id;

  v_checkout_ready := o.status = 'Pending'
    AND o.payment_status = 'pending'
    AND (o.reservation_expires_at IS NULL OR o.reservation_expires_at > clock_timestamp());

  RETURN jsonb_build_object(
    'ok', true,
    'checkout_ready', v_checkout_ready,
    'provider_order_id', p_provider_order_id,
    'already_completed', false
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.fail_razorpay_order_creation(
  p_order_id uuid,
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
  UPDATE public.razorpay_order_creation_claims
     SET status = 'failed',
         claim_token = NULL,
         lease_expires_at = NULL,
         last_error = left(coalesce(nullif(p_error, ''), 'Razorpay order creation failed'), 500)
   WHERE order_id = p_order_id
     AND status = 'creating'
     AND claim_token = p_claim_token;

  GET DIAGNOSTICS v_rows = ROW_COUNT;
  RETURN v_rows = 1;
END;
$function$;

REVOKE ALL ON FUNCTION public.claim_razorpay_order_creation(uuid, uuid, integer)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.claim_razorpay_order_creation(uuid, uuid, integer)
  TO service_role;

REVOKE ALL ON FUNCTION public.complete_razorpay_order_creation(uuid, uuid, text)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.complete_razorpay_order_creation(uuid, uuid, text)
  TO service_role;

REVOKE ALL ON FUNCTION public.fail_razorpay_order_creation(uuid, uuid, text)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fail_razorpay_order_creation(uuid, uuid, text)
  TO service_role;


-- Owner-only recovery after an ambiguous provider/network outcome. The owner
-- must inspect Razorpay Dashboard first; this RPC never creates or cancels a
-- provider order and refuses to release a claim if any payment/provider ID exists.
GRANT SELECT ON TABLE public.razorpay_order_creation_claims TO authenticated;
DROP POLICY IF EXISTS razorpay_order_creation_claims_admin_read
  ON public.razorpay_order_creation_claims;
CREATE POLICY razorpay_order_creation_claims_admin_read
  ON public.razorpay_order_creation_claims FOR SELECT TO authenticated
  USING ((SELECT private.is_admin()));

CREATE OR REPLACE FUNCTION public.admin_reset_razorpay_order_creation(
  p_order_id uuid,
  p_note text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  o public.orders%rowtype;
  c public.razorpay_order_creation_claims%rowtype;
  v_note text := btrim(coalesce(p_note, ''));
BEGIN
  IF v_uid IS NULL OR NOT private.is_admin() THEN
    RAISE EXCEPTION 'FORBIDDEN' USING errcode = '42501';
  END IF;

  IF char_length(v_note) < 12 OR char_length(v_note) > 300 THEN
    RETURN jsonb_build_object(
      'ok', false,
      'code', 'RECOVERY_NOTE_REQUIRED',
      'error', 'Explain that the Razorpay Dashboard was checked and no payment was completed (12–300 characters).'
    );
  END IF;

  SELECT * INTO o FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'ORDER_NOT_FOUND', 'error', 'Order not found.');
  END IF;

  SELECT * INTO c
  FROM public.razorpay_order_creation_claims
  WHERE order_id = p_order_id
  FOR UPDATE;

  IF NOT FOUND OR c.status <> 'creating' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NO_STALE_CREATION_CLAIM',
      'error', 'There is no unresolved payment-creation claim for this order.');
  END IF;

  IF c.lease_expires_at IS NULL OR c.lease_expires_at > clock_timestamp() THEN
    RETURN jsonb_build_object('ok', false, 'code', 'CREATION_CLAIM_STILL_ACTIVE',
      'error', 'The payment-creation safety window has not expired yet.');
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.payments
    WHERE order_id = p_order_id
      AND provider = 'razorpay'
      AND (provider_order_id IS NOT NULL OR status IN ('authorized', 'captured', 'refunded')
        OR provider_payment_id IS NOT NULL)
  ) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'PAYMENT_RECORD_EXISTS',
      'error', 'A provider/payment record exists. Do not release this claim; reconcile it first.');
  END IF;

  UPDATE public.razorpay_order_creation_claims
     SET status = 'failed',
         claim_token = NULL,
         lease_expires_at = NULL,
         last_error = left('Owner recovery after Dashboard check: ' || v_note, 500)
   WHERE order_id = p_order_id;

  INSERT INTO public.admin_activity_logs(admin_id, action, entity_type, entity_id, details)
  VALUES (
    v_uid, 'payment.order_creation_recovered', 'order', p_order_id::text,
    jsonb_build_object(
      'order_number', o.order_number,
      'note', v_note,
      'provider_order_absence_checked', true
    )
  );

  RETURN jsonb_build_object('ok', true, 'status', 'released_for_retry');
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_reset_razorpay_order_creation(uuid, text)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.admin_reset_razorpay_order_creation(uuid, text)
  TO authenticated;

COMMIT;
