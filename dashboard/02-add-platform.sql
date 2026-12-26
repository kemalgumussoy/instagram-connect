-- Run this ONCE on an existing table to support multiple platforms per user
-- (Instagram + YouTube + ...). It adds a platform column and makes the unique
-- key (user_id, platform) instead of (user_id).
alter table public.instagram_connections
  add column if not exists platform text not null default 'instagram';

alter table public.instagram_connections
  drop constraint if exists instagram_connections_user_id_key;

alter table public.instagram_connections
  add constraint instagram_connections_user_id_platform_key unique (user_id, platform);
