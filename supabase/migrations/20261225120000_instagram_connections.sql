-- Instagram Business Login - connections table
-- Stores one long-lived (60 day) Instagram access token per Supabase user.
-- Writes/updates happen ONLY through the service_role (Edge Functions);
-- end users may only read and delete their own row.

create table if not exists public.instagram_connections (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null references auth.users (id) on delete cascade,
  platform           text not null default 'instagram', -- 'instagram' | 'youtube' | ...
  instagram_user_id  text not null, -- SocialAPI account id (our handle for API calls)
  username           text,
  access_token       text,          -- SocialAPI: NULL (they hold it). YouTube: Google access token.
  refresh_token      text,          -- YouTube (direct Google OAuth) only.
  token_expires_at   timestamptz,
  scopes             text[],
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (user_id, platform)         -- one connection per user per platform
);

comment on table public.instagram_connections is
  'Per-user Instagram access tokens (Unified Login system-user tokens). Written only by service_role Edge Functions.';

-- Index used by the instagram-refresh-token function to find tokens near expiry.
create index if not exists instagram_connections_token_expires_at_idx
  on public.instagram_connections (token_expires_at);

-- Keep updated_at fresh on every update.
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists instagram_connections_set_updated_at on public.instagram_connections;
create trigger instagram_connections_set_updated_at
  before update on public.instagram_connections
  for each row
  execute function public.set_updated_at();

-- Row Level Security -------------------------------------------------------
alter table public.instagram_connections enable row level security;

-- Users can read ONLY their own connection.
drop policy if exists "Users can read own instagram connection"
  on public.instagram_connections;
create policy "Users can read own instagram connection"
  on public.instagram_connections
  for select
  to authenticated
  using (auth.uid() = user_id);

-- Users can delete ONLY their own connection (disconnect).
drop policy if exists "Users can delete own instagram connection"
  on public.instagram_connections;
create policy "Users can delete own instagram connection"
  on public.instagram_connections
  for delete
  to authenticated
  using (auth.uid() = user_id);

-- NOTE: No INSERT or UPDATE policy is defined for end users on purpose.
-- With RLS enabled and no matching policy, authenticated/anon clients cannot
-- INSERT or UPDATE. The service_role key (used inside the Edge Functions)
-- bypasses RLS entirely, so only the server can write tokens.
