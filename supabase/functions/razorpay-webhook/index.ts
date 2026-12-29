// Razorpay webhook receiver. Verifies raw-body HMAC signatures and atomically
// claims each event before payment processing, with retry-safe lease recovery.
import { adminClient, env, hmacHex, json, safeEqual, sha256Hex } from "../_shared/util.ts";

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ ok: false, error: "Method not allowed" }, 405);

  const webhookSecret = env("RAZORPAY_WEBHOOK_SECRET");
  if (!webhookSecret) return json({ ok: false, error: "WEBHOOK_NOT_CONFIGURED" }, 503);

  const rawBody = await req.text(); // Keep raw: Razorpay signs the exact request bytes.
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
  const suppliedEventId = req.headers.get("x-razorpay-event-id")?.trim();
  const eventId = suppliedEventId || ("sha256:" + (await sha256Hex(rawBody)));
  const claimToken = crypto.randomUUID();
  const admin = adminClient();

  // The primary-key claim happens before any payment side effect. PostgreSQL's
  // ON CONFLICT update serializes simultaneous deliveries of the same event ID.
  const { data: claim, error: claimError } = await admin.rpc("claim_razorpay_webhook_event", {
    p_event_id: eventId,
    p_event_type: eventType,
    p_claim_token: claimToken,
    p_lease_seconds: 300,
  });

  if (claimError || !claim || typeof claim !== "object") {
    console.error("Webhook event claim failed", claimError?.message || "Invalid claim response");
    return json({ ok: false, error: "EVENT_CLAIM_FAILED" }, 500);
  }

  if (claim.claimed !== true) {
    // Do not acknowledge an event that another request is still processing.
    // A 503 keeps the provider retry path open if that request later fails.
    if (claim.status === "processing" || claim.status === "failed") {
      return json({ ok: false, error: "EVENT_PROCESSING", retry: true }, 503);
    }

    return json({
      ok: true,
      duplicate: true,
      status: claim.status,
    });
  }

  const entity = payload?.payload?.payment?.entity || payload?.payload?.order?.entity || {};
  let result: unknown = { ignored: true };

  try {
    if (eventType === "payment.captured" || eventType === "order.paid") {
      const rzpOrderId = entity.order_id;
      const paymentId = entity.id;

      if (rzpOrderId && paymentId) {
        const { data: attempt, error: attemptError } = await admin.from("payments")
          .select("order_id, amount_paise")
          .eq("provider_order_id", rzpOrderId)
          .limit(1)
          .maybeSingle();
        if (attemptError) throw new Error(attemptError.message);

        const orderId = attempt?.order_id
          || payload?.payload?.payment?.entity?.notes?.order_id
          || payload?.payload?.order?.entity?.notes?.order_id;

        const { data: order, error: orderError } = orderId
          ? await admin.from("orders")
              .select("id, total_paise, payment_status")
              .eq("id", orderId)
              .maybeSingle()
          : { data: null, error: null };
        if (orderError) throw new Error(orderError.message);

        if (order) {
          const { data, error } = await admin.rpc("confirm_payment", {
            p_order_id: order.id,
            p_provider_order_id: rzpOrderId,
            p_payment_id: paymentId,
            p_amount_paise: Number(entity.amount ?? order.total_paise),
            p_signature_verified: false,
            p_summary: {
              method: entity.method || null,
              status: entity.status || "captured",
              source: "webhook",
              event: eventType,
            },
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
      const { data: attempt, error: attemptError } = rzpOrderId
        ? await admin.from("payments")
            .select("order_id")
            .eq("provider_order_id", rzpOrderId)
            .limit(1)
            .maybeSingle()
        : { data: null, error: null };
      if (attemptError) throw new Error(attemptError.message);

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
    // Unknown/unmatched events are intentionally acknowledged after being recorded.

    const { data: completed, error: completeError } = await admin.rpc(
      "complete_razorpay_webhook_event",
      { p_event_id: eventId, p_claim_token: claimToken },
    );
    if (completeError) throw new Error(completeError.message);
    if (completed !== true) throw new Error("WEBHOOK_PROCESSING_LEASE_LOST");

    return json({ ok: true, event: eventType, result });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("Webhook processing error", eventType, message);

    // Mark only this claim as retryable. A stale worker cannot overwrite a
    // newer worker because every state transition is fenced by claimToken.
    try {
      const { data: markedFailed, error: failError } = await admin.rpc(
        "fail_razorpay_webhook_event",
        {
          p_event_id: eventId,
          p_claim_token: claimToken,
          p_error: message,
        },
      );
      if (failError) {
        console.error("Could not mark webhook event retryable", failError.message);
      } else if (markedFailed !== true) {
        console.error("Webhook failure state was not changed because claim is no longer current");
      }
    } catch (failErr) {
      console.error("Could not mark webhook event retryable", failErr instanceof Error ? failErr.message : String(failErr));
    }

    // A 500 response allows Razorpay to redeliver the event. Failed claims are
    // eligible for an atomic retry; processed events remain permanently fenced.
    return json({ ok: false, error: "PROCESSING_FAILED" }, 500);
  }
});
