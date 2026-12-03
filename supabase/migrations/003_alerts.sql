-- AmpAtlas: email alerts ("a station you saved was reported offline"). Safe to run more than once.

-- Fast lookup of who bookmarked a station.
create index if not exists bookmarks_station_idx on public.bookmarks (station_id);

-- One row per (user, station, alert kind): when we last emailed them. Used to cap alerts at 1 per day.
create table if not exists public.alert_log (
  user_id     uuid not null references auth.users(id) on delete cascade,
  station_id  text not null,
  kind        text not null,
  sent_at     timestamptz not null default now(),
  primary key (user_id, station_id, kind)
);
alter table public.alert_log enable row level security; -- no policies: server (service role) only
grant all on public.alert_log to service_role;

-- Atomically "claim" an alert: true only if none was sent since p_since (then records it now).
-- Two concurrent reports can't both email the same user.
create or replace function public.claim_alert(p_user uuid, p_station text, p_kind text, p_since timestamptz)
returns boolean
language plpgsql
as $$
declare n int;
begin
  insert into public.alert_log (user_id, station_id, kind, sent_at)
  values (p_user, p_station, p_kind, now())
  on conflict (user_id, station_id, kind) do update
    set sent_at = now()
    where public.alert_log.sent_at < p_since;
  get diagnostics n = row_count;
  return n > 0;
end;
$$;

-- Only the server may call it (functions are executable by everyone by default).
revoke execute on function public.claim_alert(uuid, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.claim_alert(uuid, text, text, timestamptz) to service_role;
