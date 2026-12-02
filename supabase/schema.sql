-- AmpAtlas schema — plain Postgres + PostGIS (runs on Supabase or any PostGIS host).
-- Apply via Supabase SQL editor, `psql -f supabase/schema.sql`, or `supabase db push`.

create extension if not exists postgis;

-- ───────────────────────────── stations ─────────────────────────────
create table if not exists public.stations (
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
create index if not exists stations_location_gix on public.stations using gist (location);
create index if not exists stations_country_idx  on public.stations (country);
create index if not exists stations_max_kw_idx   on public.stations (max_kw desc);

-- ───────────────────────────── connectors ─────────────────────────────
create table if not exists public.connectors (
  id                  bigint generated always as identity primary key,
  station_id          text not null references public.stations(id) on delete cascade,
  plug                text not null check (plug in ('CCS2','Type2AC','BharatAC001','BharatDC001','CHAdeMO','GBT','Other')),
  power_kw            numeric(7,1) not null default 0,
  bays                int not null default 1 check (bays > 0),
  tariff_inr_per_kwh  numeric(7,2),
  current_type        text not null default 'AC' check (current_type in ('AC','DC'))
);
create index if not exists connectors_station_idx on public.connectors (station_id);

-- ───────────────────── crowdsourced reports & photos ─────────────────────
-- Soft reference on station_id: stations fetched live from OCM may not be stored yet.
create table if not exists public.station_reports (
  id          bigint generated always as identity primary key,
  station_id  text not null,
  kind        text not null check (kind in ('operational','busy','offline')),
  ip_hash     text,
  created_at  timestamptz not null default now()
);
create index if not exists station_reports_lookup on public.station_reports (station_id, created_at desc);

create table if not exists public.station_photos (
  id          bigint generated always as identity primary key,
  station_id  text not null,
  public_id   text not null unique,             -- Cloudinary public_id
  created_at  timestamptz not null default now()
);
create index if not exists station_photos_lookup on public.station_photos (station_id, created_at desc);

-- ───────────────────── Google free-tier request counters ─────────────────────
create table if not exists public.api_usage (
  month  text not null,                         -- 'YYYY-MM'
  sku    text not null,
  count  bigint not null default 0,
  primary key (month, sku)
);

create or replace function public.increment_usage(p_sku text, p_month text)
returns bigint
language sql
as $$
  insert into public.api_usage (month, sku, count) values (p_month, p_sku, 1)
  on conflict (month, sku) do update set count = public.api_usage.count + 1
  returning count;
$$;

-- ───────────────────────────── spatial queries ─────────────────────────────
-- Viewport query: bounding-box test uses the GiST index; distance via ST_Distance.
create or replace function public.stations_in_bbox(
  west double precision, south double precision, east double precision, north double precision,
  max_rows int default 300,
  ref_lat double precision default null,
  ref_lng double precision default null
) returns jsonb
language sql stable
as $$
  with s as (
    select st.*,
      case when ref_lat is not null and ref_lng is not null
        then st_distance(st.location, st_setsrid(st_makepoint(ref_lng, ref_lat), 4326)::geography) / 1000.0
      end as dist_km
    from public.stations st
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
        from public.connectors c where c.station_id = s.id
      )
    ) order by s.dist_km nulls last, s.max_kw desc
  ), '[]'::jsonb)
  from s;
$$;

-- Radius query (ST_DWithin) for "chargers within N km of a point".
create or replace function public.stations_near(
  p_lat double precision, p_lng double precision, radius_km double precision default 25, max_rows int default 100
) returns table (id text, name text, lat double precision, lng double precision, max_kw numeric, distance_km numeric)
language sql stable
as $$
  select s.id, s.name, s.lat, s.lng, s.max_kw,
         round((st_distance(s.location, st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography) / 1000.0)::numeric, 1)
  from public.stations s
  where st_dwithin(s.location, st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography, radius_km * 1000)
  order by 6
  limit least(max_rows, 500);
$$;

-- ───────────────────────────── row level security ─────────────────────────────
-- The Next.js server uses the service-role key (bypasses RLS). The anon key may only read stations.
alter table public.stations        enable row level security;
alter table public.connectors      enable row level security;
alter table public.station_reports enable row level security;
alter table public.station_photos  enable row level security;
alter table public.api_usage       enable row level security;

drop policy if exists "public read stations"   on public.stations;
drop policy if exists "public read connectors" on public.connectors;
drop policy if exists "public read photos"     on public.station_photos;
create policy "public read stations"   on public.stations       for select using (true);
create policy "public read connectors" on public.connectors     for select using (true);
create policy "public read photos"     on public.station_photos for select using (true);
-- station_reports (contains ip_hash) and api_usage: no policies = server-only.

-- ───────────────────────────── privileges ─────────────────────────────
-- Newer Supabase projects don't auto-grant on tables created in SQL; grant explicitly.
grant usage on schema public to service_role, anon, authenticated;
grant all on all tables    in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
grant select on public.stations, public.connectors, public.station_photos to anon, authenticated;
