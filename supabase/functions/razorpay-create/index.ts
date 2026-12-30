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

  // Reuse an existing pending Razorpay order for this order (idempotent retries).
  const { data: existing } = await admin.from("payments")
    .select("id, provider_order_id, status").eq("order_id", order.id).eq("status", "created")
    .not("provider_order_id", "is", null).order("created_at", { ascending: false }).limit(1).maybeSingle();

  let rzpOrderId: string | null = existing?.provider_order_id || null;
  if (!rzpOrderId) {
    const rzpRes = await fetch(`${RAZORPAY_API}/orders`, {
      method: "POST",
      headers: {
        "Authorization": "Basic " + btoa(`${keyId}:${keySecret}`),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        amount: order.total_paise,
        currency: "INR",
        receipt: order.order_number,
        notes: { order_id: order.id, order_number: order.order_number },
      }),
    });
    const rzp = await rzpRes.json().catch(() => ({}));
    if (!rzpRes.ok || !rzp?.id) {
      console.error("Razorpay order creation failed", rzpRes.status, rzp?.error?.description || "unknown");
      return json({ ok: false, error: "PAYMENT_PROVIDER_ERROR", message: "Could not start payment. Please try again." }, 502);
    }
    rzpOrderId = rzp.id;

    // Attach to the latest 'created' payment attempt, otherwise insert a new attempt.
    const { data: attempt } = await admin.from("payments")
      .select("id").eq("order_id", order.id).eq("status", "created")
      .order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (attempt?.id) {
      await admin.from("payments").update({ provider_order_id: rzpOrderId, status: "created" }).eq("id", attempt.id);
    } else {
      await admin.from("payments").insert({
        order_id: order.id, provider_order_id: rzpOrderId, amount_paise: order.total_paise, status: "created",
      });
    }
  }

  return json({
    ok: true,
    key_id: keyId,
    razorpay_order_id: rzpOrderId,
    amount: order.total_paise,
    currency: "INR",
    name: "Ashcollection",
    description: "Order " + order.order_number,
    reservation_expires_at: order.reservation_expires_at,
    prefill: {
      name: order.shipping_name || order.customer_name || "",
      email: order.customer_email || "",
      contact: order.shipping_phone || order.customer_phone || "",
    },
    notes: { order_id: order.id, order_number: order.order_number },
  });
});
