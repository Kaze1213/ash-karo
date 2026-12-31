// Verifies the Razorpay Checkout signature server-side and confirms the payment.
// The browser callback is never trusted on its own; the webhook is the second,
// authoritative confirmation path.
import { adminClient, bearer, env, hmacHex, isUuid, json, preflight, safeEqual } from "../_shared/util.ts";

const RAZORPAY_API = "https://api.razorpay.com/v1";

Deno.serve(async (req) => {
  const early = preflight(req);
  if (early) return early;

  const keyId = env("RAZORPAY_KEY_ID");
  const keySecret = env("RAZORPAY_KEY_SECRET");
  if (!keyId || !keySecret) return json({ ok: false, error: "PAYMENT_NOT_CONFIGURED" }, 503);
  if (keyId.startsWith("rzp_live_") && env("RAZORPAY_LIVE_APPROVED") !== "true") {
    return json({ ok: false, error: "LIVE_PAYMENTS_NOT_APPROVED" }, 503);
  }

  let body: any;
  try {
    body = await req.json();
  } catch {
    return json({ ok: false, error: "INVALID_JSON" }, 400);
  }

  const {
    order_id: orderId,
    token,
    razorpay_order_id: rzpOrderId,
    razorpay_payment_id: rzpPaymentId,
    razorpay_signature: signature,
  } = body || {};

  if (
    !isUuid(orderId) ||
    typeof rzpOrderId !== "string" || !rzpOrderId.trim() ||
    typeof rzpPaymentId !== "string" || !rzpPaymentId.trim() ||
    typeof signature !== "string" || !signature.trim()
  ) {
    return json({ ok: false, error: "INVALID_INPUT" }, 400);
  }

  const admin = adminClient();
  const { data: order, error: orderError } = await admin.from("orders")
    .select("id, order_number, user_id, guest_token, status, payment_status, total_paise, reservation_expires_at")
    .eq("id", orderId)
    .maybeSingle();

  if (orderError) {
    console.error("Could not load ASH order for payment verification", orderError.message);
    return json({ ok: false, error: "ORDER_LOOKUP_FAILED" }, 503);
  }
  if (!order) return json({ ok: false, error: "ORDER_NOT_FOUND" }, 404);

  // A guest must hold the order token; a signed-in customer must own the order.
  let authorised = Boolean(token && order.guest_token && String(token) === String(order.guest_token));
  const jwt = bearer(req);
  if (!authorised && jwt && order.user_id) {
    const { data: userData, error: userError } = await admin.auth.getUser(jwt);
    if (userError) {
      console.error("Could not verify customer session for payment verification", userError.message);
    }
    if (userData?.user?.id && userData.user.id === order.user_id) authorised = true;
  }
  if (!authorised) return json({ ok: false, error: "ORDER_NOT_FOUND" }, 404);

  // Verify the Checkout HMAC before using the supplied provider identifiers.
  const expected = await hmacHex(keySecret, rzpOrderId + "|" + rzpPaymentId);
  if (!safeEqual(expected, signature)) return json({ ok: false, error: "SIGNATURE_MISMATCH" }, 400);

  // A provider order ID is only meaningful inside its provider namespace.
  const { data: attempt, error: attemptError } = await admin.from("payments")
    .select("id, provider_payment_id, amount_paise, currency, status")
    .eq("order_id", order.id)
    .eq("provider", "razorpay")
    .eq("provider_order_id", rzpOrderId)
    .maybeSingle();

  if (attemptError) {
    console.error("Could not load Razorpay payment attempt", attemptError.message);
    return json({ ok: false, error: "PAYMENT_ATTEMPT_LOOKUP_FAILED" }, 503);
  }
  if (!attempt) return json({ ok: false, error: "PAYMENT_ORDER_MISMATCH" }, 400);
  if (attempt.provider_payment_id && attempt.provider_payment_id !== rzpPaymentId) {
    return json({ ok: false, error: "PAYMENT_ID_MISMATCH" }, 409);
  }
  if (attempt.amount_paise !== order.total_paise || attempt.currency !== "INR") {
    return json({ ok: false, error: "PAYMENT_ATTEMPT_AMOUNT_MISMATCH" }, 409);
  }

  const authHeader = "Basic " + btoa(keyId + ":" + keySecret);
  const getCurrentPayment = async () => {
    const response = await fetch(
      RAZORPAY_API + "/payments/" + encodeURIComponent(rzpPaymentId),
      { headers: { Authorization: authHeader } },
    );
    const payment = await response.json().catch(() => ({}));
    if (!response.ok || !payment?.id) {
      throw new Error("PAYMENT_LOOKUP_FAILED_" + response.status);
    }
    return payment;
  };

  let payment: any;
  try {
    payment = await getCurrentPayment();
    if (
      payment.id !== rzpPaymentId ||
      payment.order_id !== rzpOrderId ||
      payment.amount !== order.total_paise ||
      payment.currency !== "INR"
    ) {
      return json({ ok: false, error: "PAYMENT_MISMATCH" }, 400);
    }

    if (payment.status === "authorized") {
      // The capture POST response can be stale or ambiguous. Always GET the
      // provider payment again and accept only the current captured state.
      try {
        await fetch(
          RAZORPAY_API + "/payments/" + encodeURIComponent(rzpPaymentId) + "/capture",
          {
            method: "POST",
            headers: { Authorization: authHeader, "Content-Type": "application/json" },
            body: JSON.stringify({ amount: order.total_paise, currency: "INR" }),
          },
        );
      } catch (captureError) {
        console.error(
          "Razorpay capture request outcome is uncertain",
          captureError instanceof Error ? captureError.message : String(captureError),
        );
      }
      payment = await getCurrentPayment();
    }
  } catch (error) {
    console.error(
      "Could not verify current Razorpay payment state",
      error instanceof Error ? error.message : String(error),
    );
    return json({ ok: false, error: "PAYMENT_STATUS_UNCONFIRMED", retry: true }, 503);
  }

  if (payment.id !== rzpPaymentId || payment.order_id !== rzpOrderId ||
      payment.amount !== order.total_paise || payment.currency !== "INR") {
    return json({ ok: false, error: "PAYMENT_MISMATCH" }, 400);
  }
  if (payment.status === "refunded") {
    return json({ ok: false, error: "PAYMENT_ALREADY_REFUNDED", status: payment.status }, 409);
  }
  if (payment.status !== "captured") {
    return json({ ok: false, error: "PAYMENT_NOT_CAPTURED", status: payment.status || "unknown" }, 409);
  }

  // Re-read ASH state only after Razorpay confirms capture. This handles the
  // expiry cron winning the race while the customer was completing Checkout.
  const { data: latestOrder, error: latestOrderError } = await admin.from("orders")
    .select("id, total_paise, payment_status, status, reservation_expires_at")
    .eq("id", order.id)
    .maybeSingle();

  if (latestOrderError || !latestOrder) {
    console.error("Could not re-check ASH order after provider capture", latestOrderError?.message || "Order missing");
    return json({ ok: false, error: "ORDER_STATE_UNCONFIRMED", retry: true }, 503);
  }
  if (latestOrder.total_paise !== Number(payment.amount)) {
    return json({ ok: false, error: "PAYMENT_MISMATCH" }, 409);
  }

  const alreadySettled = ["paid", "partially_refunded", "refunded"].includes(latestOrder.payment_status);
  const reservationExpired = Boolean(latestOrder.reservation_expires_at) &&
    Date.parse(latestOrder.reservation_expires_at) <= Date.now();
  const expired = !alreadySettled && (latestOrder.status === "Cancelled" || reservationExpired);

  if (expired) {
    const { data: lateResult, error: lateError } = await admin.rpc("record_late_payment_capture", {
      p_order_id: latestOrder.id,
      p_provider_order_id: rzpOrderId,
      p_payment_id: rzpPaymentId,
      p_amount_paise: Number(payment.amount),
      p_currency: payment.currency,
      p_summary: {
        method: payment.method || null,
        status: payment.status,
        source: "checkout_verify",
        signature_verified: true,
      },
    });
    if (lateError) {
      console.error("Could not record captured payment for owner review", lateError.message);
      return json({ ok: false, error: "LATE_PAYMENT_REVIEW_FAILED", retry: true }, 503);
    }
    return json(lateResult);
  }

  const { data: result, error: confirmError } = await admin.rpc("confirm_payment", {
    p_order_id: order.id,
    p_provider_order_id: rzpOrderId,
    p_payment_id: rzpPaymentId,
    p_amount_paise: Number(payment.amount),
    p_signature_verified: true,
    p_summary: {
      method: payment.method || null,
      status: payment.status,
      source: "checkout_verify",
    },
    p_source: "verify",
  });

  if (confirmError) {
    // Close the narrow read/confirm race: if the reservation expired after
    // latestOrder was read but before confirm_payment acquired its row lock,
    // record the real capture for owner review instead of losing the signal.
    const { data: racedOrder, error: racedOrderError } = await admin.from("orders")
      .select("id, payment_status, status, reservation_expires_at")
      .eq("id", order.id)
      .maybeSingle();

    const settledDuringRace = racedOrder &&
      ["paid", "partially_refunded", "refunded"].includes(racedOrder.payment_status);
    const expiredDuringRace = racedOrder && !settledDuringRace && (
      racedOrder.status === "Cancelled" ||
      (Boolean(racedOrder.reservation_expires_at) &&
        Date.parse(racedOrder.reservation_expires_at) <= Date.now())
    );

    if (!racedOrderError && expiredDuringRace) {
      const { data: lateResult, error: lateError } = await admin.rpc("record_late_payment_capture", {
        p_order_id: order.id,
        p_provider_order_id: rzpOrderId,
        p_payment_id: rzpPaymentId,
        p_amount_paise: Number(payment.amount),
        p_currency: payment.currency,
        p_summary: {
          method: payment.method || null,
          status: payment.status,
          source: "checkout_verify",
          signature_verified: true,
          recovered_after_confirm_race: true,
        },
      });
      if (!lateError) return json(lateResult);
      console.error("Could not record late capture after confirm race", lateError.message);
    }

    console.error("confirm_payment failed", confirmError.message);
    return json({ ok: false, error: "CONFIRMATION_FAILED", retry: true }, 503);
  }

  return json(result);
});
