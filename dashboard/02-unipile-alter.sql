-- Run this ONCE if you already created the table before switching to Unipile.
-- Unipile keeps the Instagram token on its side, so we no longer store one.
alter table public.instagram_connections
  alter column access_token drop not null;
