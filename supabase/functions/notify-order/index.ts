// Sends order status notifications through configured providers (Resend email,
// WhatsApp Cloud API). Admin-only. Never reports "sent" unless the provider
// accepted the message. Every attempt is recorded in admin_activity_logs.
import { adminClient, bearer, env, formatInr, json, preflight } from "../_shared/util.ts";

function esc(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));
}

const STATUS_COPY: Record<string, { subject: string; line: string }> = {
  confirmed: { subject: "Payment received — your ASH order is confirmed", line: "We have received your payment and confirmed your order." },
  processing: { subject: "Your ASH order is being prepared", line: "Your order is now being prepared." },
  packed: { subject: "Your ASH order is packed", line: "Your order has been packed and is awaiting dispatch." },
  shipped: { subject: "Your ASH order has shipped", line: "Your order has been handed over to the courier." },
  delivered: { subject: "Your ASH order was delivered", line: "Your order has been marked as delivered." },
  cancelled: { subject: "Your ASH order was cancelled", line: "Your order has been cancelled." },
  return_requested: { subject: "Return request received", line: "We have received your return request and will review it." },
  returned: { subject: "Return received", line: "Your returned item has been received. Refund processing will follow." },
  refund_pending: { subject: "Refund processing started", line: "Your refund is being processed." },
  refunded: { subject: "Refund completed", line: "Your refund has been completed." },
};

Deno.serve(async (req) => {
  const early = preflight(req);
  if (early) return early;

  const admin = adminClient();
  const jwt = bearer(req);
  if (!jwt) return json({ ok: false, error: "UNAUTHORIZED" }, 401);
  const { data: userData } = await admin.auth.getUser(jwt);
  const uid = userData?.user?.id;
  if (!uid) return json({ ok: false, error: "UNAUTHORIZED" }, 401);
  const { data: role } = await admin.from("user_roles").select("role").eq("user_id", uid).in("role", ["admin", "super_admin"]).limit(1).maybeSingle();
  if (!role) return json({ ok: false, error: "FORBIDDEN" }, 403);

  let body: any;
  try { body = await req.json(); } catch { return json({ ok: false, error: "INVALID_JSON" }, 400); }
  const orderId = body?.order_id;
  if (typeof orderId !== "string") return json({ ok: false, error: "INVALID_INPUT" }, 400);

  const { data: order } = await admin.from("orders")
    .select("id, order_number, customer_name, customer_email, customer_phone, shipping_name, shipping_phone, total_paise, status, courier_name, tracking_number, tracking_url, cancel_reason")
    .eq("id", orderId).maybeSingle();
  if (!order) return json({ ok: false, error: "ORDER_NOT_FOUND" }, 404);

  const recipientName = order.shipping_name || order.customer_name || "";
  const recipientEmail = order.customer_email || "";
  const recipientPhone = order.shipping_phone || order.customer_phone || "";
  const event = String(body?.event || order.status).toLowerCase();
  const copy = STATUS_COPY[event];
  if (!copy) return json({ ok: false, error: "UNKNOWN_EVENT" }, 400);

  const storeUrl = env("STORE_URL").replace(/\/$/, "");
  const fromEmail = env("NOTIFY_FROM_EMAIL");
  const resendKey = env("RESEND_API_KEY");
  const waToken = env("WHATSAPP_TOKEN");
  const waPhoneId = env("WHATSAPP_PHONE_NUMBER_ID");
  const waTemplate = env("WHATSAPP_TEMPLATE_NAME");
  const waLang = env("WHATSAPP_TEMPLATE_LANG") || "en";
  const results: any[] = [];

  const details = event === "shipped" && order.courier_name
    ? `Courier: ${order.courier_name}${order.tracking_number ? ` · Tracking: ${order.tracking_number}` : ""}${order.tracking_url ? ` · ${order.tracking_url}` : ""}`
    : event === "cancelled" && order.cancel_reason ? `Reason: ${order.cancel_reason}` : "";

  // ---- Email (Resend) ------------------------------------------------------
  if (resendKey && fromEmail && recipientEmail) {
    const html = `<!doctype html><html><body style="font-family:Arial,sans-serif;color:#0c0c0d;line-height:1.6">
      <h2 style="margin:0 0 8px">ASHCOLLECTION</h2>
      <p>${esc(copy.line)}</p>
      <table style="border-collapse:collapse;margin:12px 0">
        <tr><td style="padding:2px 12px 2px 0;color:#6a6b70">Order</td><td><strong>${esc(order.order_number)}</strong></td></tr>
        <tr><td style="padding:2px 12px 2px 0;color:#6a6b70">Status</td><td>${esc(event.replace(/_/g, " "))}</td></tr>
        <tr><td style="padding:2px 12px 2px 0;color:#6a6b70">Total</td><td>${esc(formatInr(order.total_paise))}</td></tr>
      </table>
      ${details ? `<p>${esc(details)}</p>` : ""}
      ${storeUrl ? `<p><a href="${esc(storeUrl)}/track.html">Track your order</a></p>` : ""}
      <p style="color:#6a6b70;font-size:13px">Questions? Reply to this email or use the contact details on our website.</p>
    </body></html>`;
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from: fromEmail, to: [recipientEmail], subject: `${copy.subject} · ${order.order_number}`, html }),
      });
      const data = await res.json().catch(() => ({}));
      results.push({ channel: "email", provider: "resend", status: res.ok && data?.id ? "sent" : "failed", provider_id: data?.id || null, error: res.ok ? null : (data?.message || `HTTP ${res.status}`) });
    } catch (err) {
      results.push({ channel: "email", provider: "resend", status: "failed", error: err instanceof Error ? err.message : "network error" });
    }
  } else {
    results.push({ channel: "email", status: "not_configured" });
  }

  // ---- WhatsApp (Meta Cloud API) ------------------------------------------
  if (waToken && waPhoneId && waTemplate) {
    const phone = "91" + String(recipientPhone || "").replace(/\D/g, "");
    try {
      const res = await fetch(`https://graph.facebook.com/v20.0/${encodeURIComponent(waPhoneId)}/messages`, {
        method: "POST",
        headers: { Authorization: `Bearer ${waToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to: phone,
          type: "template",
          template: {
            name: waTemplate,
            language: { code: waLang },
            components: [{ type: "body", parameters: [
              { type: "text", text: order.order_number },
              { type: "text", text: event.replace(/_/g, " ") },
              { type: "text", text: formatInr(order.total_paise) },
            ] }],
          },
        }),
      });
      const data = await res.json().catch(() => ({}));
      const msgId = data?.messages?.[0]?.id || null;
      results.push({ channel: "whatsapp", provider: "meta", status: res.ok && msgId ? "sent" : "failed", provider_id: msgId, error: res.ok ? null : (data?.error?.message || `HTTP ${res.status}`) });
    } catch (err) {
      results.push({ channel: "whatsapp", provider: "meta", status: "failed", error: err instanceof Error ? err.message : "network error" });
    }
  } else {
    results.push({ channel: "whatsapp", status: "not_configured" });
  }

  await admin.from("admin_activity_logs").insert({
    admin_id: uid, action: "notification.send", entity_type: "order", entity_id: order.id,
    details: { order_number: order.order_number, event, results },
  }).then(() => {}, () => {});

  return json({ ok: true, event, results, any_sent: results.some((r) => r.status === "sent") });
});
