// Creates a Razorpay order for an existing ASH order and returns hosted
// Checkout parameters. Secrets never leave this function.
import { adminClient, bearer, env, isUuid, json, preflight } from "../_shared/util.ts";

const RAZORPAY_API = "https://api.razorpay.com/v1";

Deno.serve(async (req) => {
  const early = preflight(req);
  if (early) return early;

  const keyId = env("RAZORPAY_KEY_ID");
  const keySecret = env("RAZORPAY_KEY_SECRET");
  if (!keyId || !keySecret) {
    return json({ ok: false, error: "PAYMENT_NOT_CONFIGURED", message: "Online payments are not configured yet." }, 503);
  }
  // Test-mode guard: live keys require explicit owner approval recorded in env.
  const liveApproved = env("RAZORPAY_LIVE_APPROVED") === "true";
  if (keyId.startsWith("rzp_live_") && !liveApproved) {
    return json({ ok: false, error: "LIVE_PAYMENTS_NOT_APPROVED", message: "Live payments are not enabled." }, 503);
  }

  let body: any;
  try {
    body = await req.json();
  } catch {
    return json({ ok: false, error: "INVALID_JSON" }, 400);
  }
  const orderId = body?.order_id;
  const token = body?.token;
  if (!isUuid(orderId)) return json({ ok: false, error: "INVALID_ORDER" }, 400);

  const admin = adminClient();
  const { data: order, error } = await admin.from("orders")
    .select("id, order_number, user_id, guest_token, status, payment_status, total_paise, customer_name, customer_email, customer_phone, shipping_name, shipping_phone, reservation_expires_at")
    .eq("id", orderId).maybeSingle();
  if (error || !order) return json({ ok: false, error: "ORDER_NOT_FOUND" }, 404);

  // Authorisation: signed-in owner, or guest holding the secret order token.
  let authorised = Boolean(token && order.guest_token && String(token) === String(order.guest_token));
  const jwt = bearer(req);
  if (!authorised && jwt && order.user_id) {
    const { data: userData } = await admin.auth.getUser(jwt);
    if (userData?.user?.id && userData.user.id === order.user_id) authorised = true;
  }
  if (!authorised) return json({ ok: false, error: "ORDER_NOT_FOUND" }, 404);

  if (order.payment_status !== "pending" || order.status !== "Pending") {
    return json({ ok: false, error: "NOT_PAYABLE", message: "This order is not awaiting payment." }, 409);
  }
  if (order.reservation_expires_at && new Date(order.reservation_expires_at).getTime() < Date.now()) {
    return json({ ok: false, error: "RESERVATION_EXPIRED", message: "The payment window for this order has expired. Please place a new order." }, 409);
  }
  if (order.total_paise < 100) return json({ ok: false, error: "AMOUNT_TOO_LOW" }, 400);

  // Claim order creation atomically. Concurrent requests cannot create two
  // provider orders for the same ASH order.
  const claimToken = crypto.randomUUID();
  const { data: claim, error: claimError } = await admin.rpc("claim_razorpay_order_creation", {
    p_order_id: order.id,
    p_claim_token: claimToken,
    p_lease_seconds: 180,
  });
  if (claimError || !claim || typeof claim !== "object") {
    console.error("Could not claim Razorpay order creation", claimError?.message || "Invalid claim response");
    return json({ ok: false, error: "ORDER_CREATION_CLAIM_FAILED", message: "Could not safely start payment. Please try again." }, 503);
  }

  if (claim.ok !== true) {
    if (claim.code === "ORDER_CREATION_IN_PROGRESS") {
      return json({ ok: false, error: claim.code, message: "Payment setup is already in progress. Please wait a moment and retry." }, 409);
    }
    if (claim.code === "ORDER_CREATION_RECOVERY_REQUIRED") {
      return json({ ok: false, error: claim.code, message: "Payment setup needs store review before another payment can be started." }, 503);
    }
    if (claim.code === "NOT_PAYABLE") {
      return json({ ok: false, error: claim.code, message: "This order is no longer awaiting payment." }, 409);
    }
    return json({ ok: false, error: claim.code || "ORDER_NOT_FOUND" }, 404);
  }

  let rzpOrderId: string | null = claim.reuse === true
    ? String(claim.provider_order_id || "")
    : null;

  if (claim.reuse !== true) {
    let rzpRes: Response;
    try {
      rzpRes = await fetch(`${RAZORPAY_API}/orders`, {
        method: "POST",
        headers: {
          "Authorization": "Basic " + btoa(`${keyId}:${keySecret}`),
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          amount: order.total_paise,
          currency: "INR",
          receipt: `${order.order_number}-${claimToken.slice(0, 8)}`,
          notes: { order_id: order.id, order_number: order.order_number },
        }),
      });
    } catch (err) {
      // A network timeout is ambiguous: Razorpay may have created the order.
      // Keep the claim locked and fail closed instead of risking a second order.
      console.error("Razorpay order creation outcome is uncertain", err instanceof Error ? err.message : String(err));
      return json({
        ok: false,
        error: "PAYMENT_PROVIDER_UNCERTAIN",
        message: "Payment setup could not be confirmed. Do not retry immediately; the store needs to reconcile this attempt.",
      }, 503);
    }

    const rzp = await rzpRes.json().catch(() => ({}));
    if (!rzpRes.ok || typeof rzp?.id !== "string" || !rzp.id) {
      console.error("Razorpay order creation failed", rzpRes.status, rzp?.error?.description || "unknown");
      // A provider 5xx or malformed success body can be ambiguous. Only a
      // definite 4xx rejection releases the claim for a safe retry.
      if (rzpRes.status >= 400 && rzpRes.status < 500 && rzpRes.status !== 408) {
        const { error: releaseError } = await admin.rpc("fail_razorpay_order_creation", {
          p_order_id: order.id,
          p_claim_token: claimToken,
          p_error: `Razorpay rejected order creation with HTTP ${rzpRes.status}`,
        });
        if (releaseError) console.error("Could not release rejected order-creation claim", releaseError.message);
      }
      return json({
        ok: false,
        error: rzpRes.status >= 500 || rzpRes.status === 408
          ? "PAYMENT_PROVIDER_UNCERTAIN"
          : "PAYMENT_PROVIDER_ERROR",
        message: "Could not safely start payment. Please contact the store before trying again.",
      }, 502);
    }
    rzpOrderId = rzp.id;

    // Persist the provider order ID in the same DB transaction that completes
    // the claim. Retry the idempotent RPC once in case the response was lost.
    let completed: any = null;
    let completeError: any = null;
    for (let attemptNo = 0; attemptNo < 2; attemptNo++) {
      const response = await admin.rpc("complete_razorpay_order_creation", {
        p_order_id: order.id,
        p_claim_token: claimToken,
        p_provider_order_id: rzpOrderId,
      });
      completed = response.data;
      completeError = response.error;
      if (!completeError && completed?.ok === true) break;
    }

    if (completeError || completed?.ok !== true) {
      // A timeout may have happened after the transaction committed. Confirm
      // persistence by provider order ID before deciding that it failed.
      const { data: persisted, error: persistedError } = await admin.from("payments")
        .select("id")
        .eq("order_id", order.id)
        .eq("provider", "razorpay")
        .eq("provider_order_id", rzpOrderId)
        .maybeSingle();
      if (persistedError || !persisted) {
        console.error("Provider order was created but ASH could not persist it", completeError?.message || "RPC returned no success");
        return json({
          ok: false,
          error: "PAYMENT_ORDER_PERSISTENCE_FAILED",
          message: "Payment setup could not be saved safely. Do not retry; contact the store for reconciliation.",
        }, 503);
      }
      completed = { ok: true, checkout_ready: order.status === "Pending" && order.payment_status === "pending" };
    }

    if (completed.checkout_ready !== true) {
      return json({ ok: false, error: "NOT_PAYABLE", message: "The payment window expired while payment was being prepared. Please place a new order." }, 409);
    }
  }

  if (!rzpOrderId) {
    console.error("Razorpay order claim returned no provider order ID");
    return json({ ok: false, error: "ORDER_CREATION_STATE_INVALID" }, 503);
  }

  // Final read-after-write guard: never return Checkout parameters unless the
  // current ASH order is still payable and the exact provider order ID is
  // durably attached to its payment record.
  const { data: finalOrder, error: finalOrderError } = await admin.from("orders")
    .select("id, status, payment_status, total_paise, reservation_expires_at")
    .eq("id", order.id)
    .maybeSingle();
  if (finalOrderError || !finalOrder) {
    console.error("Could not verify final ASH order state", finalOrderError?.message || "Order missing");
    return json({ ok: false, error: "ORDER_STATE_VERIFICATION_FAILED" }, 503);
  }
  if (
    finalOrder.status !== "Pending" ||
    finalOrder.payment_status !== "pending" ||
    finalOrder.total_paise !== order.total_paise ||
    (finalOrder.reservation_expires_at && new Date(finalOrder.reservation_expires_at).getTime() <= Date.now())
  ) {
    return json({ ok: false, error: "NOT_PAYABLE", message: "The order payment window has expired. Please place a new order." }, 409);
  }

  const { data: finalPayment, error: finalPaymentError } = await admin.from("payments")
    .select("id")
    .eq("order_id", order.id)
    .eq("provider", "razorpay")
    .eq("provider_order_id", rzpOrderId)
    .eq("status", "created")
    .maybeSingle();
  if (finalPaymentError || !finalPayment) {
    console.error("Checkout blocked because the provider order is not linked to an ASH payment row", finalPaymentError?.message || "Payment attempt missing");
    return json({ ok: false, error: "PAYMENT_ORDER_PERSISTENCE_FAILED" }, 503);
  }

  return json({
    ok: true,
    key_id: keyId,
    razorpay_order_id: rzpOrderId,
    amount: order.total_paise,
    currency: "INR",
    name: "Ashcollection",
    description: "Order " + order.order_number,
    reservation_expires_at: finalOrder.reservation_expires_at,
    prefill: {
      name: order.shipping_name || order.customer_name || "",
      email: order.customer_email || "",
      contact: order.shipping_phone || order.customer_phone || "",
    },
    notes: { order_id: order.id, order_number: order.order_number },
  });
});
