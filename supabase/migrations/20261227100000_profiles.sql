-- Per-user profile with phone verification state (Twilio Verify).
-- Written ONLY by the service_role (phone-start / phone-verify Edge Functions);
-- end users may only read their own row.
create table if not exists public.profiles (
  user_id        uuid primary key references auth.users (id) on delete cascade,
  phone          text,
  phone_verified boolean not null default false,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists "Users can read own profile" on public.profiles;
create policy "Users can read own profile"
  on public.profiles
  for select
  to authenticated
  using (auth.uid() = user_id);

-- No INSERT/UPDATE policy for end users on purpose: with RLS on and no policy,
-- clients cannot write. The service_role (Edge Functions) bypasses RLS.
