/* Runtime configuration. `node scripts/build.mjs` overwrites this file in dist/
   from environment variables (SUPABASE_URL, SUPABASE_ANON_KEY, SITE_URL).
   The Supabase anon/publishable key is safe for browsers; never put a
   service_role / secret key or Razorpay secret here. */
window.ASH_CONFIG = {
  supabaseUrl: "",
  supabaseAnonKey: "",
  siteUrl: "",
  backend: "supabase"
};
