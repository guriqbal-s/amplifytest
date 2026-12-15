# AmpAtlas

 EV charger locator. Next.js (App Router) + TypeScript + Tailwind, Leaflet by default with an opt-in "Smooth map" (MapLibre vector), optional Google Maps, Supabase/PostGIS, Cloudinary photos.

Runs with **zero keys** on built-in demo data (14 placeholder stations — not real chargers). Add keys to go live.

## Quick start

```bash
cp .env.example .env.local     # fill in what you have; everything is optional
npm install
npm run dev                    # http://localhost:3000
```

| You add | You get |
|---|---|
| nothing | Demo stations, Leaflet map, status reports held in memory |
| `OCM_API_KEY` | Live chargers worldwide from Open Charge Map |
| `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` (+ run `supabase/schema.sql`) | Persistent crowd reports/photos, PostGIS viewport queries, your own seeded dataset, persistent Google usage counters |
| `NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME`, `NEXT_PUBLIC_CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Signed photo uploads |
| `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` (+ optional `GOOGLE_MAPS_SERVER_KEY`) | "Google Maps" engine + Places autocomplete, quota-guarded |

## Architecture

```
app/api/stations      OCM + DB merge → crowd overlay → filter/sort. 10-min server cache per snapped bbox, CDN s-maxage=30
app/api/geocode       Photon → Nominatim → Open-Meteo Geocoding fallback, 1 h cache. ?provider=google → Places (New) session autocomplete, gated
app/api/route         OSRM driving distance/ETA (falls back to a flagged straight-line estimate)
app/api/report        Verify Operational / Report Busy / Report Offline (IP-hash rate limit, 1 per station per 10 min)
app/api/photos        Records a Cloudinary public_id (must be inside that station's folder)
app/api/cloudinary/sign  Signs uploads; pinned to ampatlas/stations/<id>, rejects presets/transformations
app/api/amenities     Overpass POIs around a station (OSM, ODbL), 24 h cache
app/api/conditions    Weather now (Open-Meteo, 15 min cache) + elevation & climb from you (Open-Elevation → Open-Meteo fallback)
app/api/bookmarks     Signed-in users' synced bookmarks
app/api/usage         Monthly Google SKU counters (GET) + map-load reservation (POST)
components/map/       MapEngine → LeafletMap (default) | VectorMap ("Smooth map": MapLibre, opt-in, hardware WebGL only) | GoogleMapAdapter; same MapAdapterProps contract
lib/useStations.ts    Loads stations for the current view (debounce, cancel, cache)
lib/urlState.ts       Shareable URL: open station + map position
lib/areaCache.ts      Padded, grid-snapped station areas + recent-area LRU (small pans need no request)
app/manifest.ts, public/sw.js   Installable PWA: manifest, icons, offline shell (API data never cached)
lib/store.ts          The ONLY file that talks to the database
lib/ocpi.ts           Typed OCPI 2.2.1 / CPO webhook stubs (not wired to any operator)
supabase/schema.sql   PostGIS tables, GiST index, stations_in_bbox (ST_Distance), stations_near (ST_DWithin), RLS
scripts/seed-india.ts OCM India tiling + CSV adapter (data/india/*.csv)
```

**Status logic.** A community report overrides the feed status for 6 h. "Verified Working" = an *operational* report in the last 72 h with no newer *offline* report.

**Google guard.** Each SKU (`maps_dynamic`, `places_autocomplete`, `places_details_essentials`) is counted server-side per month. Once a SKU hits `GOOGLE_FREE_CAP × GOOGLE_SAFETY_RATIO` (default 8,000 of 10,000) or the key is missing, the app switches back to Leaflet + Photon automatically and tells the user. Map loads are counted once per browser session; autocomplete once per session token.

**Palette.** Ink `#09090B` / paper `#FAFAFA`, hairline borders, and a single brass accent (`--accent-rgb`) for ≥50 kW DC figures, the active filter and your location. Status is tonal, not rainbow: operational = solid ink/paper dot, busy = burnt ochre, offline = oxblood. The selected pin inverts. All tokens are CSS variables in `app/globals.css`.

**Amenities.** The station drawer's "Nearby while you charge" lists food, cafés, restrooms, shops, pharmacy, ATM/bank, lodging and fuel within 400/800 m, with distance and walking time. Source: OpenStreetMap via the Overpass API (`/api/amenities`, cached 24 h, no key). Coverage depends on OSM mapping in that area; the public Overpass servers are fair-use, set `OVERPASS_URL` to self-host.

## User accounts (optional)

Email + password sign-in via Supabase Auth. Accounts are optional: anyone can still browse and report. Signed-in users get reports/photos credited to them (rate-limited per account instead of per IP), bookmarks synced across devices (this device's bookmarks merge in on first sign-in), and an `/account` page with contribution counts, display name and password change.

Setup:
1. Run `supabase/migrations/002_accounts.sql` in the Supabase SQL editor (adds `user_id` columns and a `bookmarks` table; already included in `schema.sql`).
2. Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (Project Settings → API Keys → *Publishable* key). Rebuild Docker after changing them.
3. Supabase → Authentication → URL Configuration: **Site URL** `https://ampatlas.live`; **Redirect URLs** `https://ampatlas.live/**` and `http://localhost:3000/**`.
4. Supabase's built-in email sender is capped at a few emails per hour, which is fine for testing. For launch, add your own SMTP (Authentication → Emails → SMTP Settings): see "Email (Resend)" below.

Pages: `/login` (sign in / create account), `/forgot-password`, `/account`, `/account/password`. Email links land on `/auth/callback`. `middleware.ts` keeps sessions fresh. Leave the publishable key blank and every account feature hides itself.

## Email (Resend)

One Resend account (free: 3,000 emails/month, 100/day, 1 domain) sends both kinds of mail over SMTP:
- **Auth emails** (confirm sign-up, reset password): Supabase → Authentication → Emails → SMTP Settings → host `smtp.resend.com`, port `465`, username `resend`, password = your Resend API key, sender = an address on your verified domain.
- **App alerts** (`lib/alerts.ts`): when a station is reported offline, users who bookmarked it get one email (max 1 per station per day; opt out on `/account`). Set `RESEND_API_KEY`, `MAIL_FROM`, `SITE_URL`, and run `supabase/migrations/003_alerts.sql`.

Verify `ampatlas.live` in Resend (Domains → Add domain → add the DKIM/SPF DNS records it shows) and send from an address on it; until then Resend only delivers to your own account email. Check the settings with `npm run mail:test` (login only) or `npm run mail:test -- you@example.com` (sends a test email). Any other SMTP provider works via `SMTP_HOST`/`SMTP_PORT`/`SMTP_USER`/`SMTP_PASS`.

## Data seeding

```bash
npm run seed:india                 # OCM India (tiled) + data/india/*.csv
npm run seed:india -- --csv path/  # custom CSV folder
```
`data/india/sample-stations.csv` shows the expected columns. I did not verify that e-AMRIT or state EV portals offer a public bulk API, so the adapter is CSV-based: export or scrape per the portal's terms, map columns, drop the file in. `SYNC_OCM_TO_DB=true` also copies OCM results into your DB as users browse.

## Deploy

**Netlify** — connect the repo; `netlify.toml` is ready. Add the env vars in the Netlify UI. (`output: 'standalone'` is switched off automatically on Netlify.)

**Docker** (Node 24 Alpine image, Compose v2.20+; target v5.x)
```bash
cp .env.example .env && docker compose up -d --build   # http://localhost:3000
```
`NEXT_PUBLIC_*` values are baked in at build time (compose passes them as build args), so rebuild after changing them. Env files are excluded from the image by `.dockerignore`; secrets reach the container only at runtime via `env_file`. Health probe: `GET /api/health`. Optional: `HOST_PORT` (default 3000), `NODE_VERSION` (default 24).

**EC2** (Amazon Linux 2023 or Ubuntu, x86_64 or Graviton)
```bash
sudo bash scripts/ec2-setup.sh    # Docker Engine + Compose v5.8.1 + buildx v0.39.1 (+2 GB swap on small instances)
# log out and back in, then:
cp .env.example .env              # fill in your keys
docker compose up -d --build
docker compose logs -f            # watch it start; `docker compose ps` shows health
```
**HTTPS** is built in: the `caddy` service serves `https://$SITE_DOMAIN` (default `ampatlas.live`) with an automatic Let's Encrypt certificate and redirects `www.` to it. Before the first start:
1. Attach an **Elastic IP** to the instance and point the domain's DNS **A record** (`@`) at it; `www` as a CNAME to the apex (or a second A record). Remove any registrar parking/forwarding.
2. Security group: allow inbound **80** and **443** (TCP, plus UDP 443 for HTTP/3) from anywhere; port 3000 no longer needs to be open (the app listens on `127.0.0.1:3000` only).
3. `docker compose up -d --build`, then `docker compose logs -f caddy` should show "certificate obtained successfully".

Set `SITE_URL=https://ampatlas.live` in `.env` (email links) and add the domain in Supabase Auth URL configuration and your tile provider. Update: `git pull && docker compose up -d --build`. Bump Compose/buildx with `sudo COMPOSE_VERSION=vX.Y.Z bash scripts/ec2-setup.sh`.

**Jenkins** (on the same Ubuntu EC2 host, app checked out at `/home/ubuntu/AmpAtlas`). The `Jenkinsfile` runs typecheck → Docker build → smoke test (`/api/health`) → deploy on `main`. Deploy calls `scripts/deploy.sh` as `ubuntu`, which fast-forwards to the tested commit and runs `docker compose up -d --build --wait` (`.env` and volumes are never touched). One-time server setup (Docker access for both users, then a sudoers rule that lets `jenkins` run only that script, only as `ubuntu`):
```bash
sudo usermod -aG docker jenkins && sudo usermod -aG docker ubuntu && sudo systemctl restart jenkins
cd ~/AmpAtlas && git pull && sudo bash jenkins-setup.sh
```

**Monitoring** (`monitoring/`, a separate compose project; Jenkins deploys don't touch it). Prometheus scrapes Caddy (requests, status codes, latency), a blackbox probe of `/api/health` (public URL incl. TLS expiry, and `web:3000` directly), node-exporter (host CPU/memory/disk), cAdvisor (per-container) and optionally Jenkins (Prometheus metrics plugin). Grafana comes provisioned with the "AmpAtlas overview" dashboard; alert rules live in `monitoring/prometheus/alerts.yml`. Both listen on `127.0.0.1` only.
```bash
cd ~/AmpAtlas/monitoring && cp .env.example .env    # set GRAFANA_ADMIN_PASSWORD
docker compose up -d
# from your laptop: ssh -L 3001:localhost:3001 -L 9090:localhost:9090 ubuntu@<elastic-ip>
# Grafana http://localhost:3001 · Prometheus http://localhost:9090 (Status → Targets)
```

## Licensing & fair-use notes (read before launching publicly)

- **Open Charge Map**: CC BY 4.0 — the attribution line in the UI must stay.
- **CARTO basemaps** (default tiles): free use is intended for non-commercial / low-volume use; a commercial product needs a CARTO licence or another tile source. Set `NEXT_PUBLIC_TILE_DARK/LIGHT` (MapTiler, Stadia, self-hosted Protomaps…). Do not point at `tile.openstreetmap.org` for production traffic.
- **Photon / Nominatim / OSRM public servers** are fair-use demos with no SLA. Nominatim requires an identifying `NOMINATIM_USER_AGENT`. For real traffic self-host (`PHOTON_BASE_URL`, `NOMINATIM_BASE_URL`, `OSRM_BASE_URL`); the 1 h geocode cache and 5 min route cache soften load, nothing more.
- **Google Maps Platform** needs a billing account even within free caps. Its terms restrict displaying Google-sourced data on non-Google maps, which is why Places is used only for search → coordinates → fly the map. Cap your budget in Cloud Console as a second guard. Use a separate server key restricted to Places API (New).
- **Zero lock-in, honestly**: Supabase is only used through `lib/store.ts` (plain SQL schema). Moving to another Postgres means rewriting that one file, since it uses supabase-js/PostgREST, not raw SQL.

## Known limits

- Google engine shows up to 150 unclustered pins; Leaflet clusters all.
- In-memory caches/counters are per server instance; use the database for accurate multi-instance counts.
- Reports are anonymous (IP-hash rate limited) unless the user is signed in; there is no moderation yet. Signed-out bookmarks live in `localStorage`.
- OCM tariffs are parsed from free text (`₹`/Rs/INR); most Indian stations will show `—`.
- OCM has no "Bharat AC001/DC001" connector type; those pills appear only when the connector title says "Bharat" or via your own seed data.
