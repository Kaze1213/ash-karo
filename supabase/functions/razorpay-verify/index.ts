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

  let body: any;
  try {
    body = await req.json();
  } catch {
    return json({ ok: false, error: "INVALID_JSON" }, 400);
  }
  const { order_id: orderId, token, razorpay_order_id: rzpOrderId, razorpay_payment_id: rzpPaymentId, razorpay_signature: signature } = body || {};
  if (!isUuid(orderId) || typeof rzpOrderId !== "string" || typeof rzpPaymentId !== "string" || typeof signature !== "string") {
    return json({ ok: false, error: "INVALID_INPUT" }, 400);
  }

  const admin = adminClient();
  const { data: order } = await admin.from("orders")
    .select("id, order_number, user_id, guest_token, status, payment_status, total_paise")
    .eq("id", orderId).maybeSingle();
  if (!order) return json({ ok: false, error: "ORDER_NOT_FOUND" }, 404);

  let authorised = Boolean(token && order.guest_token && String(token) === String(order.guest_token));
  const jwt = bearer(req);
  if (!authorised && jwt && order.user_id) {
    const { data: userData } = await admin.auth.getUser(jwt);
    if (userData?.user?.id && userData.user.id === order.user_id) authorised = true;
  }
  if (!authorised) return json({ ok: false, error: "ORDER_NOT_FOUND" }, 404);

  // 1. Verify checkout signature: HMAC_SHA256(order_id + "|" + payment_id, key_secret)
  const expected = await hmacHex(keySecret, `${rzpOrderId}|${rzpPaymentId}`);
  if (!safeEqual(expected, signature)) return json({ ok: false, error: "SIGNATURE_MISMATCH" }, 400);

  // 2. The Razorpay order must belong to this ASH order.
  const { data: attempt } = await admin.from("payments")
    .select("id").eq("order_id", order.id).eq("provider_order_id", rzpOrderId).maybeSingle();
  if (!attempt) return json({ ok: false, error: "PAYMENT_ORDER_MISMATCH" }, 400);

  if (order.payment_status === "paid") return json({ ok: true, already_processed: true, order_status: order.status, payment_status: "paid" });
  if (order.payment_status !== "pending" || order.status !== "Pending") {
    return json({ ok: false, error: "NOT_PAYABLE", message: "This order is not awaiting payment." }, 409);
  }

  // 3. Confirm amount/currency/status directly with Razorpay.
  const authHeader = "Basic " + btoa(`${keyId}:${keySecret}`);
  let payRes = await fetch(`${RAZORPAY_API}/payments/${encodeURIComponent(rzpPaymentId)}`, { headers: { Authorization: authHeader } });
  let payment = await payRes.json().catch(() => ({}));
  if (!payRes.ok || !payment?.id) return json({ ok: false, error: "PAYMENT_NOT_FOUND" }, 400);
  if (payment.order_id !== rzpOrderId || payment.amount !== order.total_paise || payment.currency !== "INR") {
    return json({ ok: false, error: "PAYMENT_MISMATCH" }, 400);
  }
  if (payment.status === "authorized") {
    payRes = await fetch(`${RAZORPAY_API}/payments/${encodeURIComponent(rzpPaymentId)}/capture`, {
      method: "POST",
      headers: { Authorization: authHeader, "Content-Type": "application/json" },
      body: JSON.stringify({ amount: order.total_paise, currency: "INR" }),
    });
    payment = await payRes.json().catch(() => payment);
  }
  if (!payRes.ok || payment.status !== "captured") {
    // An authorised payment is not money captured by the store. Keep the ASH
    // order pending; the webhook or a later retry can confirm after capture.
    return json({ ok: false, error: "PAYMENT_NOT_CAPTURED", status: payment.status || "unknown" }, 409);
  }

  const { data: result, error } = await admin.rpc("confirm_payment", {
    p_order_id: order.id,
    p_provider_order_id: rzpOrderId,
    p_payment_id: rzpPaymentId,
    p_amount_paise: order.total_paise,
    p_signature_verified: true,
    p_summary: { method: payment.method || null, status: payment.status, source: "checkout_verify" },
    p_source: "verify",
  });
  if (error) {
    console.error("confirm_payment failed", error.message);
    return json({ ok: false, error: "CONFIRMATION_FAILED" }, 500);
  }
  return json(result);
});
