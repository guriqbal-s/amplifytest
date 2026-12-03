-- AmpAtlas: user accounts (Supabase Auth, email + password). Safe to run more than once.
-- Credits reports/photos to the signed-in user and stores synced bookmarks.

-- Credit contributions. "on delete set null" keeps reports/photos if an account is deleted.
alter table public.station_reports add column if not exists user_id uuid references auth.users(id) on delete set null;
alter table public.station_photos  add column if not exists user_id uuid references auth.users(id) on delete set null;
create index if not exists station_reports_user_idx on public.station_reports (user_id, station_id, created_at desc) where user_id is not null;
create index if not exists station_photos_user_idx  on public.station_photos  (user_id) where user_id is not null;

-- Bookmarks synced across a user's devices.
create table if not exists public.bookmarks (
  user_id     uuid not null references auth.users(id) on delete cascade,
  station_id  text not null,
  name        text not null,
  lat         double precision not null,
  lng         double precision not null,
  max_kw      numeric(7,1) not null default 0,
  created_at  timestamptz not null default now(),
  primary key (user_id, station_id)
);

-- The Next.js server writes with the service role. RLS also lets a signed-in user touch only
-- their own rows, should the browser ever query this table directly with the publishable key.
alter table public.bookmarks enable row level security;
drop policy if exists "own bookmarks" on public.bookmarks;
create policy "own bookmarks" on public.bookmarks
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

grant all on public.bookmarks to service_role;
grant select, insert, update, delete on public.bookmarks to authenticated;
