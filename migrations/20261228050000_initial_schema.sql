-- AmpAtlas schema: Postgres + PostGIS.
-- Amplify applies the files in migrations/ on every deployment, each one once. Never edit an applied file:
-- add a new one named <UTC yyyymmddhhmmss>_<description>.sql. Other databases: `npm run db:setup`.

-- Amplify serves the `public` schema to browsers through its data API. Everything lives in `app` instead,
-- which only the server can reach.
create schema if not exists app;
create schema if not exists extensions;
create extension if not exists postgis with schema extensions cascade;

-- ───────────────────────────── stations ─────────────────────────────
create table if not exists app.stations (
  id          text primary key,                 -- 'ocm-1234' | 'in-<slug>' | 'cpo-<id>'
  name        text not null,
  operator    text,
  address     text,
  city        text,
  state       text,
  country     text,                             -- ISO-3166 alpha-2
  lat         double precision not null check (lat between -90 and 90),
  lng         double precision not null check (lng between -180 and 180),
  location    geography(point, 4326) generated always as (st_setsrid(st_makepoint(lng, lat), 4326)::geography) stored,
  status      text not null default 'unknown' check (status in ('operational','busy','offline','unknown')),
  max_kw      numeric(7,1) not null default 0,
  source      text not null default 'seed',     -- ocm | seed | csv | cpo
  synced_at   timestamptz not null default now(),
  created_at  timestamptz not null default now()
);
create index if not exists stations_location_gix on app.stations using gist (location);
create index if not exists stations_country_idx  on app.stations (country);
create index if not exists stations_max_kw_idx   on app.stations (max_kw desc);

-- ───────────────────────────── connectors ─────────────────────────────
create table if not exists app.connectors (
  id                  bigint generated always as identity primary key,
  station_id          text not null references app.stations(id) on delete cascade,
  plug                text not null check (plug in ('CCS2','Type2AC','BharatAC001','BharatDC001','CHAdeMO','GBT','Other')),
  power_kw            numeric(7,1) not null default 0,
  bays                int not null default 1 check (bays > 0),
  tariff_inr_per_kwh  numeric(7,2),
  current_type        text not null default 'AC' check (current_type in ('AC','DC'))
);
create index if not exists connectors_station_idx on app.connectors (station_id);

-- ───────────────────── crowdsourced reports & photos ─────────────────────
-- Soft reference on station_id: stations fetched live from OCM may not be stored yet.
create table if not exists app.station_reports (
  id          bigint generated always as identity primary key,
  station_id  text not null,
  kind        text not null check (kind in ('operational','busy','offline')),
  ip_hash     text,
  created_at  timestamptz not null default now()
);
create index if not exists station_reports_lookup on app.station_reports (station_id, created_at desc);

create table if not exists app.station_photos (
  id          bigint generated always as identity primary key,
  station_id  text not null,
  public_id   text not null unique,             -- Cloudinary public_id
  created_at  timestamptz not null default now()
);
create index if not exists station_photos_lookup on app.station_photos (station_id, created_at desc);

-- ───────────────────── Google free-tier request counters ─────────────────────
create table if not exists app.api_usage (
  month  text not null,                         -- 'YYYY-MM'
  sku    text not null,
  count  bigint not null default 0,
  primary key (month, sku)
);

create or replace function app.increment_usage(p_sku text, p_month text)
returns bigint
language sql
as $$
  insert into app.api_usage (month, sku, count) values (p_month, p_sku, 1)
  on conflict (month, sku) do update set count = app.api_usage.count + 1
  returning count;
$$;

-- ───────────────────────────── spatial queries ─────────────────────────────
-- Viewport query: bounding-box test uses the GiST index; distance via ST_Distance.
create or replace function app.stations_in_bbox(
  west double precision, south double precision, east double precision, north double precision,
  max_rows int default 300,
  ref_lat double precision default null,
  ref_lng double precision default null
) returns jsonb
language sql stable
set search_path = app, public, extensions
as $$
  with s as (
    select st.*,
      case when ref_lat is not null and ref_lng is not null
        then st_distance(st.location, st_setsrid(st_makepoint(ref_lng, ref_lat), 4326)::geography) / 1000.0
      end as dist_km
    from app.stations st
    where st.location && st_makeenvelope(west, south, east, north, 4326)::geography
    order by dist_km nulls last, st.max_kw desc
    limit least(max_rows, 500)
  )
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id', s.id, 'name', s.name, 'operator', s.operator, 'address', s.address,
      'city', s.city, 'state', s.state, 'country', s.country,
      'lat', s.lat, 'lng', s.lng, 'status', s.status, 'maxKw', s.max_kw,
      'distanceKm', round(s.dist_km::numeric, 1),
      'connectors', (
        select coalesce(jsonb_agg(jsonb_build_object(
          'plug', c.plug, 'powerKw', c.power_kw, 'bays', c.bays,
          'tariffInrPerKwh', c.tariff_inr_per_kwh, 'current', c.current_type
        ) order by c.power_kw desc), '[]'::jsonb)
        from app.connectors c where c.station_id = s.id
      )
    ) order by s.dist_km nulls last, s.max_kw desc
  ), '[]'::jsonb)
  from s;
$$;

-- Radius query (ST_DWithin) for "chargers within N km of a point".
create or replace function app.stations_near(
  p_lat double precision, p_lng double precision, radius_km double precision default 25, max_rows int default 100
) returns table (id text, name text, lat double precision, lng double precision, max_kw numeric, distance_km numeric)
language sql stable
set search_path = app, public, extensions
as $$
  select s.id, s.name, s.lat, s.lng, s.max_kw,
         round((st_distance(s.location, st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography) / 1000.0)::numeric, 1)
  from app.stations s
  where st_dwithin(s.location, st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography, radius_km * 1000)
  order by 6
  limit least(max_rows, 500);
$$;

-- ───────────────────────────── accounts ─────────────────────────────
-- Sign-in lives in Amazon Cognito; this holds the profile. id = the Cognito user's `sub`.
create table if not exists app.users (
  id            uuid primary key,
  email         text not null,
  display_name  text not null default '',
  email_alerts  boolean not null default true,
  created_at    timestamptz not null default now()
);

-- Credit contributions. "on delete set null" keeps reports/photos if an account is deleted.
alter table app.station_reports add column if not exists user_id uuid references app.users(id) on delete set null;
alter table app.station_photos  add column if not exists user_id uuid references app.users(id) on delete set null;
create index if not exists station_reports_user_idx on app.station_reports (user_id, station_id, created_at desc) where user_id is not null;
create index if not exists station_photos_user_idx  on app.station_photos  (user_id) where user_id is not null;

-- Bookmarks synced across a user's devices.
create table if not exists app.bookmarks (
  user_id     uuid not null references app.users(id) on delete cascade,
  station_id  text not null,
  name        text not null,
  lat         double precision not null,
  lng         double precision not null,
  max_kw      numeric(7,1) not null default 0,
  created_at  timestamptz not null default now(),
  primary key (user_id, station_id)
);

-- ───────────────────────────── alerts ─────────────────────────────
-- Fast lookup of who bookmarked a station.
create index if not exists bookmarks_station_idx on app.bookmarks (station_id);

-- One row per (user, station, alert kind): when we last emailed them. Used to cap alerts at 1 per day.
create table if not exists app.alert_log (
  user_id     uuid not null references app.users(id) on delete cascade,
  station_id  text not null,
  kind        text not null,
  sent_at     timestamptz not null default now(),
  primary key (user_id, station_id, kind)
);

-- Atomically "claim" an alert: true only if none was sent since p_since (then records it now).
-- Two concurrent reports can't both email the same user.
create or replace function app.claim_alert(p_user uuid, p_station text, p_kind text, p_since timestamptz)
returns boolean
language plpgsql
as $$
declare n int;
begin
  insert into app.alert_log (user_id, station_id, kind, sent_at)
  values (p_user, p_station, p_kind, now())
  on conflict (user_id, station_id, kind) do update
    set sent_at = now()
    where app.alert_log.sent_at < p_since;
  get diagnostics n = row_count;
  return n > 0;
end;
$$;
