-- Run this ONCE to support direct Google OAuth for YouTube, which stores a
-- refresh token (SocialAPI/Instagram rows leave it NULL).
alter table public.instagram_connections
  add column if not exists refresh_token text;
