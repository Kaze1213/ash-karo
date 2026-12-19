// Scheduled cleanup: releases stock reserved by orders whose payment window
// expired. Invoke from Supabase Cron / pg_cron / any scheduler with either
// `x-cron-secret: <CRON_SECRET>` or `Authorization: Bearer <service_role_key>`.
import { adminClient, bearer, env, json, safeEqual } from "../_shared/util.ts";

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ ok: false, error: "Method not allowed" }, 405);
  const secret = env("CRON_SECRET");
  const serviceKey = env("SUPABASE_SERVICE_ROLE_KEY");
  const headerSecret = req.headers.get("x-cron-secret") || "";
  const token = bearer(req);
  const allowed = (secret && safeEqual(secret, headerSecret)) || (serviceKey && safeEqual(serviceKey, token));
  if (!allowed) return json({ ok: false, error: "UNAUTHORIZED" }, 401);

  const admin = adminClient();
  const { data, error } = await admin.rpc("release_expired_reservations");
  if (error) {
    console.error("release_expired_reservations failed", error.message);
    return json({ ok: false, error: "CLEANUP_FAILED" }, 500);
  }
  return json({ ok: true, released: data ?? 0 });
});
