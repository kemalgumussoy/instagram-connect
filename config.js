// -----------------------------------------------------------------------------
// Public web app configuration (Instagram API with Facebook Login).
//
// All values here are PUBLIC and safe in the browser. There is NO Meta app
// secret anywhere — this flow (response_type=token) uses no secret at all.
// The Supabase anon key is designed to be public; Row Level Security protects
// your data.
// -----------------------------------------------------------------------------
window.APP_CONFIG = {
  // Supabase (Project Settings -> API)
  SUPABASE_URL: "https://baravttvrhjqynznffxk.supabase.co",
  SUPABASE_ANON_KEY: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJhcmF2dHR2cmhqcXluem5mZnhrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTgyMTQ3NzEsImV4cCI6MjExMzc5MDc3MX0.2jKOGFrMEwEYtAqTQgBSvbaic1OicecMCB7Gblltgc4",

  // Meta app that has BOTH "Facebook Login for Business" and
  // "Instagram > API setup with Facebook login" products added.
  // Put ONLY the app id here (public). No secret.
  FB_APP_ID: "1505035255099860",

  // Optional Graph API version, e.g. "v23.0". Empty = latest.
  FB_GRAPH_VERSION: "",

  // Permissions requested on the Facebook Login dialog.
  SCOPES:
    "instagram_basic,instagram_content_publish,instagram_manage_comments,instagram_manage_messages,pages_show_list,pages_read_engagement",
};
