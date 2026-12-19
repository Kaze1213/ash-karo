// Razorpay webhook receiver. Verifies the raw-body HMAC signature, de-duplicates
// events by x-razorpay-event-id, and confirms/fails payments idempotently.
import { adminClient, env, hmacHex, json, safeEqual, sha256Hex } from "../_shared/util.ts";

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ ok: false, error: "Method not allowed" }, 405);
  const webhookSecret = env("RAZORPAY_WEBHOOK_SECRET");
  if (!webhookSecret) return json({ ok: false, error: "WEBHOOK_NOT_CONFIGURED" }, 503);

  const rawBody = await req.text(); // must stay raw — do not parse before verifying
  const signature = req.headers.get("x-razorpay-signature") || "";
  const expected = await hmacHex(webhookSecret, rawBody);
  if (!signature || !safeEqual(expected, signature)) {
    return json({ ok: false, error: "INVALID_SIGNATURE" }, 401);
  }

  let payload: any;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return json({ ok: false, error: "INVALID_JSON" }, 400);
  }
  const eventType = String(payload?.event || "unknown");
  const eventId = req.headers.get("x-razorpay-event-id") || ("sha256:" + (await sha256Hex(rawBody)));
  const admin = adminClient();

  const { data: seen } = await admin.from("webhook_events").select("event_id").eq("event_id", eventId).maybeSingle();
  if (seen) return json({ ok: true, duplicate: true });

  const entity = payload?.payload?.payment?.entity || payload?.payload?.order?.entity || {};
  let result: unknown = { ignored: true };

  try {
    if (eventType === "payment.captured" || eventType === "order.paid") {
      const rzpOrderId = entity.order_id;
      const paymentId = entity.id;
      if (rzpOrderId && paymentId) {
        const { data: attempt } = await admin.from("payments")
          .select("order_id, amount_paise").eq("provider_order_id", rzpOrderId).limit(1).maybeSingle();
        const orderId = attempt?.order_id || payload?.payload?.payment?.entity?.notes?.order_id || payload?.payload?.order?.entity?.notes?.order_id;
        const { data: order } = orderId
          ? await admin.from("orders").select("id, total_paise, payment_status").eq("id", orderId).maybeSingle()
          : { data: null } as any;
        if (order) {
          const { data, error } = await admin.rpc("confirm_payment", {
            p_order_id: order.id,
            p_provider_order_id: rzpOrderId,
            p_payment_id: paymentId,
            p_amount_paise: Number(entity.amount ?? order.total_paise),
            p_signature_verified: false,
            p_summary: { method: entity.method || null, status: entity.status || "captured", source: "webhook", event: eventType },
            p_source: "webhook",
          });
          if (error) throw new Error(error.message);
          result = data;
        } else {
          result = { unmatched_order: true };
        }
      }
    } else if (eventType === "payment.failed") {
      const rzpOrderId = entity.order_id;
      const { data: attempt } = rzpOrderId
        ? await admin.from("payments").select("order_id").eq("provider_order_id", rzpOrderId).limit(1).maybeSingle()
        : { data: null } as any;
      if (attempt?.order_id) {
        const { data, error } = await admin.rpc("fail_payment", {
          p_order_id: attempt.order_id,
          p_provider_order_id: rzpOrderId,
          p_payment_id: entity.id || "",
          p_reason: entity.error_description || entity.error_reason || "Payment failed",
        });
        if (error) throw new Error(error.message);
        result = data;
      }
    }
    // Unhandled event types are acknowledged and recorded only.
    await admin.from("webhook_events").insert({ event_id: eventId, provider: "razorpay", event_type: eventType }).then(() => {}, () => {});
    return json({ ok: true, event: eventType, result });
  } catch (err) {
    console.error("Webhook processing error", eventType, err instanceof Error ? err.message : String(err));
    // Returning 500 lets Razorpay retry; processing is idempotent.
    return json({ ok: false, error: "PROCESSING_FAILED" }, 500);
  }
});
