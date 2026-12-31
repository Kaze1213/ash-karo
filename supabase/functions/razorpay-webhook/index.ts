// Razorpay webhook receiver. Verifies raw-body HMAC signatures and atomically
// claims each event before payment processing, with retry-safe lease recovery.
import { adminClient, env, hmacHex, json, safeEqual, sha256Hex } from "../_shared/util.ts";

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ ok: false, error: "Method not allowed" }, 405);

  const webhookSecret = env("RAZORPAY_WEBHOOK_SECRET");
  if (!webhookSecret) return json({ ok: false, error: "WEBHOOK_NOT_CONFIGURED" }, 503);
  const razorpayKeyId = env("RAZORPAY_KEY_ID");
  if (razorpayKeyId?.startsWith("rzp_live_") && env("RAZORPAY_LIVE_APPROVED") !== "true") {
    return json({ ok: false, error: "LIVE_PAYMENTS_NOT_APPROVED" }, 503);
  }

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
    const keyId = env("RAZORPAY_KEY_ID");
    const keySecret = env("RAZORPAY_KEY_SECRET");
    const apiAuth = keyId && keySecret ? "Basic " + btoa(`${keyId}:${keySecret}`) : "";
    const apiGetPayment = async (paymentId: string) => {
      if (!apiAuth) throw new Error("RAZORPAY_API_NOT_CONFIGURED");
      const response = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}`, {
        headers: { Authorization: apiAuth },
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body?.id) throw new Error("RAZORPAY_PAYMENT_LOOKUP_FAILED");
      return body;
    };
    const apiGetRefund = async (refundId: string) => {
      if (!apiAuth) throw new Error("RAZORPAY_API_NOT_CONFIGURED");
      const response = await fetch(`https://api.razorpay.com/v1/refunds/${encodeURIComponent(refundId)}`, {
        headers: { Authorization: apiAuth },
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body?.id) throw new Error("RAZORPAY_REFUND_LOOKUP_FAILED");
      return body;
    };

    const reconcileCapturedPayment = async (
      orderId: string,
      rzpOrderId: string,
      paymentId: string,
      payment: any,
      sourceEvent: string,
    ) => {
      // Always refresh the ASH order immediately before reconciliation. The
      // order may have been cancelled by the expiry cron while Razorpay was
      // processing an authorization/capture request.
      const { data: order, error: orderError } = await admin.from("orders")
        .select("id, total_paise, payment_status, status, reservation_expires_at")
        .eq("id", orderId)
        .maybeSingle();
      if (orderError) throw new Error(orderError.message);
      if (!order) throw new Error("ORDER_NOT_FOUND");
      if (
        payment.order_id !== rzpOrderId ||
        payment.id !== paymentId ||
        Number(payment.amount) !== order.total_paise ||
        payment.currency !== "INR" ||
        payment.status !== "captured"
      ) {
        throw new Error("PAYMENT_MISMATCH");
      }

      const paymentAlreadySettled = ["paid", "partially_refunded", "refunded"].includes(order.payment_status);
      const expiredNow = !paymentAlreadySettled && (
        order.status === "Cancelled" ||
        (Boolean(order.reservation_expires_at) &&
          Date.parse(order.reservation_expires_at) <= Date.now())
      );

      if (expiredNow) {
        const { data, error } = await admin.rpc("record_late_payment_capture", {
          p_order_id: order.id,
          p_provider_order_id: rzpOrderId,
          p_payment_id: paymentId,
          p_amount_paise: Number(payment.amount),
          p_currency: payment.currency,
          p_summary: {
            method: payment.method || null,
            status: "captured",
            source: "webhook",
            event: sourceEvent,
          },
        });
        if (error) throw new Error(error.message);
        return data;
      }

      const { data, error } = await admin.rpc("confirm_payment", {
        p_order_id: order.id,
        p_provider_order_id: rzpOrderId,
        p_payment_id: paymentId,
        p_amount_paise: Number(payment.amount),
        p_signature_verified: false,
        p_summary: {
          method: payment.method || null,
          status: "captured",
          source: "webhook",
          event: sourceEvent,
        },
        p_source: "webhook",
      });
      if (!error) return data;

      // The order can be cancelled between the fresh read and confirm_payment's
      // row lock. Re-read once. If expiry won the race, record the captured
      // payment as an owner-review item instead of leaving a paid orphan.
      const { data: latest, error: latestError } = await admin.from("orders")
        .select("id, payment_status, status, reservation_expires_at")
        .eq("id", orderId)
        .maybeSingle();
      if (latestError) throw new Error(latestError.message);
      const latestPaymentAlreadySettled =
        latest && ["paid", "partially_refunded", "refunded"].includes(latest.payment_status);
      const expiredAfterCapture =
        latest && !latestPaymentAlreadySettled && (
          latest.status === "Cancelled" ||
          (Boolean(latest.reservation_expires_at) &&
            Date.parse(latest.reservation_expires_at) <= Date.now())
        );
      if (!expiredAfterCapture) throw new Error(error.message);

      const { data: lateData, error: lateError } = await admin.rpc("record_late_payment_capture", {
        p_order_id: orderId,
        p_provider_order_id: rzpOrderId,
        p_payment_id: paymentId,
        p_amount_paise: Number(payment.amount),
        p_currency: payment.currency,
        p_summary: {
          method: payment.method || null,
          status: "captured",
          source: "webhook",
          event: sourceEvent,
          recovered_after_confirm_race: true,
        },
      });
      if (lateError) throw new Error(lateError.message);
      return lateData;
    };

    if (eventType === "payment.captured" || eventType === "order.paid" || eventType === "payment.authorized") {
      const rzpOrderId = entity.order_id;
      const paymentId = entity.id;
      if (rzpOrderId && paymentId) {
        const { data: attempt, error: attemptError } = await admin.from("payments")
          .select("order_id, amount_paise")
          .eq("provider", "razorpay")
          .eq("provider_order_id", rzpOrderId)
          .limit(1)
          .maybeSingle();
        if (attemptError) throw new Error(attemptError.message);

        const orderId = attempt?.order_id
          || payload?.payload?.payment?.entity?.notes?.order_id
          || payload?.payload?.order?.entity?.notes?.order_id;

        const { data: order, error: orderError } = orderId
          ? await admin.from("orders")
              .select("id, total_paise, payment_status, status, reservation_expires_at")
              .eq("id", orderId)
              .maybeSingle()
          : { data: null, error: null };
        if (orderError) throw new Error(orderError.message);

        if (!order) {
          result = { unmatched_order: true };
        } else {
          // Re-fetch current provider status: webhook payloads are event snapshots
          // and can be older than the payment's current state.
          let payment = await apiGetPayment(paymentId);
          if (
            payment.order_id !== rzpOrderId ||
            payment.amount !== order.total_paise ||
            payment.currency !== "INR"
          ) {
            throw new Error("PAYMENT_MISMATCH");
          }

          const reservationExpired =
            Boolean(order.reservation_expires_at) &&
            Date.parse(order.reservation_expires_at) <= Date.now();
          const paymentAlreadySettled = ["paid", "partially_refunded", "refunded"].includes(order.payment_status);
          const orderExpired = !paymentAlreadySettled && (
            order.status === "Cancelled" ||
            reservationExpired
          );
          if (orderExpired) {
            if (payment.status === "authorized") {
              // Never capture an authorization after the ASH reservation expires.
              // Razorpay handles an uncaptured authorization according to its own expiry rules.
              result = {
                late_authorization_not_captured: true,
                provider_status: payment.status,
              };
            } else if (payment.status === "captured") {
              // A late capture is recorded as money received and placed in the
              // owner review queue. ASH must never initiate a refund automatically.
              const { data: recorded, error: recordError } = await admin.rpc(
                "record_late_payment_capture",
                {
                  p_order_id: order.id,
                  p_provider_order_id: rzpOrderId,
                  p_payment_id: paymentId,
                  p_amount_paise: Number(payment.amount),
                  p_currency: payment.currency,
                  p_summary: {
                    method: payment.method || entity.method || null,
                    status: payment.status,
                    source: "webhook",
                    event: eventType,
                  },
                },
              );
              if (recordError) throw new Error(recordError.message);
              result = recorded;
            } else {
              result = { expired_order_payment_not_captured: true, provider_status: payment.status };
            }
          } else {
            // If the bank authorises a payment but the browser callback was lost,
            // capture it only while the original ASH order is still valid.
            if (payment.status === "authorized") {
              // A capture response can be stale, malformed, or race with automatic
              // capture. Always read the payment again and reconcile the provider's
              // authoritative current state rather than trusting this POST response.
              await fetch(
                `https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}/capture`,
                {
                  method: "POST",
                  headers: { Authorization: apiAuth, "Content-Type": "application/json" },
                  body: JSON.stringify({ amount: order.total_paise, currency: "INR" }),
                },
              );
              payment = await apiGetPayment(paymentId);
            }

            if (payment.status === "captured") {
              result = await reconcileCapturedPayment(order.id, rzpOrderId, paymentId, payment, eventType);
            } else if (payment.status === "authorized") {
              // Do not permanently acknowledge an authorization whose capture
              // has not succeeded. A 500 response keeps provider retries enabled.
              throw new Error("PAYMENT_CAPTURE_NOT_CONFIRMED");
            } else if (payment.status === "failed") {
              const { data, error } = await admin.rpc("fail_payment", {
                p_order_id: order.id,
                p_provider_order_id: rzpOrderId,
                p_payment_id: paymentId,
                p_reason: payment.error_description || "Payment failed",
              });
              if (error) throw new Error(error.message);
              result = data;
            } else {
              result = { payment_pending: true, provider_status: payment.status };
            }
          }
        }
      }
    } else if (eventType === "payment.failed") {
      // Webhook payloads are snapshots. Re-fetch the current provider state so
      // an old failure event cannot overwrite a later captured/authorized state.
      const paymentId = String(entity.id || "");
      if (paymentId) {
        const current = await apiGetPayment(paymentId);
        const rzpOrderId = String(current.order_id || entity.order_id || "");
        if (current.id !== paymentId || !rzpOrderId || current.currency !== "INR") {
          throw new Error("PAYMENT_EVENT_IDENTITY_MISMATCH");
        }

        const { data: attempt, error: attemptError } = await admin.from("payments")
          .select("order_id, status, provider_payment_id")
          .eq("provider", "razorpay")
          .eq("provider_order_id", rzpOrderId)
          .limit(1)
          .maybeSingle();
        if (attemptError) throw new Error(attemptError.message);

        if (attempt?.provider_payment_id && attempt.provider_payment_id !== paymentId) {
          // A Razorpay order can report an older failed attempt after another
          // payment ID has already been bound. Never let that stale event
          // overwrite the newer payment record.
          result = { stale_payment_attempt_ignored: true };
        } else if (attempt?.order_id) {
          const { data: order, error: orderError } = await admin.from("orders")
            .select("id, total_paise, payment_status, status, reservation_expires_at")
            .eq("id", attempt.order_id)
            .maybeSingle();
          if (orderError) throw new Error(orderError.message);
          if (!order || current.order_id !== rzpOrderId || current.amount !== order.total_paise) {
            throw new Error("PAYMENT_MISMATCH");
          }

          if (current.status === "failed") {
            const { data, error } = await admin.rpc("fail_payment", {
              p_order_id: attempt.order_id,
              p_provider_order_id: rzpOrderId,
              p_payment_id: paymentId,
              p_reason: current.error_description || current.error_reason || "Payment failed",
            });
            if (error) throw new Error(error.message);
            result = data;
          } else if (current.status === "captured") {
            result = await reconcileCapturedPayment(
              order.id, rzpOrderId, paymentId, current, eventType
            );
          } else {
            result = { stale_failure_event_ignored: true, provider_status: current.status };
          }
        } else {
          result = { unmatched_payment: true };
        }
      }
    } else if (
      eventType === "refund.created" ||
      eventType === "refund.processed" ||
      eventType === "refund.failed"
    ) {
      const refundEntity = payload?.payload?.refund?.entity || {};
      const refundId = String(refundEntity.id || "");
      const paymentId = String(refundEntity.payment_id || "");
      if (!refundId || !paymentId) throw new Error("REFUND_EVENT_IDENTITY_MISSING");

      // Trust the current provider resource, not the webhook's event snapshot.
      const refund = await apiGetRefund(refundId);
      const currentPayment = await apiGetPayment(paymentId);
      if (
        refund.id !== refundId ||
        refund.payment_id !== paymentId ||
        currentPayment.id !== paymentId ||
        !["captured", "refunded"].includes(currentPayment.status) ||
        currentPayment.currency !== "INR" ||
        refund.currency !== "INR" ||
        !Number.isInteger(Number(refund.amount)) ||
        Number(refund.amount) < 1 ||
        Number(refund.amount) > Number(currentPayment.amount) ||
        !["pending", "processed", "failed"].includes(String(refund.status))
      ) {
        throw new Error("REFUND_PROVIDER_MISMATCH");
      }

      const rzpOrderId = String(currentPayment.order_id || "");
      const { data: attempt, error: attemptError } = await admin.from("payments")
        .select("order_id, provider_payment_id")
        .eq("provider", "razorpay")
        .eq("provider_order_id", rzpOrderId)
        .limit(1)
        .maybeSingle();
      if (attemptError) throw new Error(attemptError.message);
      if (!attempt?.order_id) throw new Error("REFUND_PAYMENT_NOT_FOUND");

      const { data: order, error: orderError } = await admin.from("orders")
        .select("id, total_paise, payment_status, status, reservation_expires_at")
        .eq("id", attempt.order_id)
        .maybeSingle();
      if (orderError) throw new Error(orderError.message);
      if (!order || Number(currentPayment.amount) !== order.total_paise) {
        throw new Error("REFUND_ORDER_MISMATCH");
      }

      if (attempt.provider_payment_id && attempt.provider_payment_id !== paymentId) {
        throw new Error("REFUND_PAYMENT_ID_MISMATCH");
      }

      // Always run the idempotent binder: an existing payment ID does not
      // prove that the ASH order transition or late-payment review committed.
      // Captured payments are confirmed/reviewed; already-refunded payments
      // flow directly into provider refund reconciliation without a fake review.
      const { data: bound, error: bindError } = await admin.rpc(
        "bind_razorpay_refund_payment",
        {
          p_order_id: attempt.order_id,
          p_provider_order_id: rzpOrderId,
          p_payment_id: paymentId,
          p_payment_total_paise: Number(currentPayment.amount),
          p_currency: currentPayment.currency,
          p_provider_status: currentPayment.status,
        },
      );
      if (bindError) throw new Error(bindError.message);
      if (!bound?.ok) throw new Error(bound?.code || "REFUND_PAYMENT_BIND_FAILED");

      const { data: reconciled, error: reconcileError } = await admin.rpc(
        "reconcile_razorpay_refund",
        {
          p_refund_id: refundId,
          p_payment_id: paymentId,
          p_amount_paise: Number(refund.amount),
          p_currency: refund.currency,
          p_provider_status: refund.status,
          p_raw: refund,
        },
      );
      if (reconcileError) throw new Error(reconcileError.message);
      result = reconciled;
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
