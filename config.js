// -----------------------------------------------------------------------------
// Public web app configuration.
//
// These values are PUBLIC and safe to commit / expose in the browser:
//   - The Supabase anon key is designed to be public; Row Level Security
//     protects your data.
//   - INSTAGRAM_APP_SECRET is NEVER here — it lives only in the Edge Function
//     environment on the server.
//
// Fill these in with your own project values, then commit.
// -----------------------------------------------------------------------------
window.APP_CONFIG = {
  // From Supabase dashboard -> Project Settings -> API
  SUPABASE_URL: "https://baravttvrhjqynznffxk.supabase.co",
  SUPABASE_ANON_KEY: "YOUR-SUPABASE-ANON-KEY", // <-- Project Settings -> API -> "anon public"

  // Instagram permissions to request.
  SCOPES:
    "instagram_business_basic,instagram_business_content_publish,instagram_business_manage_messages,instagram_business_manage_comments",
};
