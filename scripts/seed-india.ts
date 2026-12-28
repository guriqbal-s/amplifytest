/**
 * India seed / sync script.
 *
 *   npm run seed:india                    # Open Charge Map, India-wide, tiled
 *   npm run seed:india -- --csv data/india # + any CSV datasets in a folder
 *
 * CSV adapter: drop public datasets (state EV portals, e-AMRIT exports, BEE lists…) into
 * data/india/*.csv with the columns of sample-stations.csv and they are normalised into
 * the same schema. Column mapping for a specific portal's export is a few lines in `rowToStation`.
 *
 * Needs DATABASE_URL (or PGHOST…) in .env.local, plus OCM_API_KEY for the OCM pass. Run `npm run db:setup` first.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fetchOcmBbox } from '../lib/ocm';
import { getPool } from '../lib/db';
import { dbEnabled, dbUpsertStations } from '../lib/store';
import type { Connector, PlugType, Station } from '../lib/types';

// India incl. islands, tiled so no tile hits OCM's per-request cap.
const INDIA = { west: 68, south: 6, east: 98, north: 37 };
const STEP = 1.5;

async function seedFromOcm() {
  if (!process.env.OCM_API_KEY) return console.log('• OCM_API_KEY not set — skipping Open Charge Map pass');
  const all = new Map<string, Station>();
  for (let s = INDIA.south; s < INDIA.north; s += STEP) {
    for (let w = INDIA.west; w < INDIA.east; w += STEP) {
      const tile = { west: w, south: s, east: w + STEP, north: s + STEP };
      try {
        const list = await fetchOcmBbox(tile, { maxResults: 5000 });
        for (const st of list) if (st.country === 'IN') all.set(st.id, st);
        if (list.length) process.stdout.write(`\r  OCM tile ${w},${s}: +${list.length} (total ${all.size})   `);
      } catch (e) {
        console.warn(`\n  tile ${w},${s} failed: ${(e as Error).message}`);
      }
      await new Promise((r) => setTimeout(r, 250)); // be polite
    }
  }
  console.log(`\n• Upserting ${all.size} OCM stations…`);
  await dbUpsertStations([...all.values()]);
}

/* ─────────────── CSV adapter ─────────────── */

function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let cur: string[] = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') (cell += '"'), i++;
      else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') (cur.push(cell), (cell = ''));
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      cur.push(cell);
      cell = '';
      if (cur.some((c) => c.trim())) rows.push(cur);
      cur = [];
    } else cell += ch;
  }
  if (cell || cur.length) (cur.push(cell), rows.push(cur));
  const [head, ...body] = rows;
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? '').trim()])));
}

const PLUGS: PlugType[] = ['CCS2', 'Type2AC', 'BharatAC001', 'BharatDC001', 'CHAdeMO', 'GBT', 'Other'];
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);

function rowsToStations(rows: Record<string, string>[]): Station[] {
  const byKey = new Map<string, Station>();
  for (const r of rows) {
    const lat = Number(r.lat);
    const lng = Number(r.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || !r.name) continue;
    const key = `${slug(r.name)}-${lat.toFixed(4)}-${lng.toFixed(4)}`;
    let st = byKey.get(key);
    if (!st) {
      st = {
        id: `in-${key}`,
        name: r.name,
        operator: r.operator || null,
        address: r.address || null,
        city: r.city || null,
        state: r.state || null,
        country: 'IN',
        lat,
        lng,
        status: 'unknown',
        connectors: [],
        maxKw: 0,
        verified: false,
        photos: [],
        source: 'db',
      };
      byKey.set(key, st);
    }
    const plug = (PLUGS.includes(r.plug as PlugType) ? r.plug : 'Other') as PlugType;
    const powerKw = Number(r.power_kw) || 0;
    const c: Connector = {
      plug,
      powerKw,
      bays: Number(r.bays) > 0 ? Number(r.bays) : 1,
      tariffInrPerKwh: r.tariff_inr_per_kwh ? Number(r.tariff_inr_per_kwh) : null,
      current: ['CCS2', 'CHAdeMO', 'BharatDC001', 'GBT'].includes(plug) && powerKw >= 7.5 ? 'DC' : 'AC',
    };
    st.connectors.push(c);
    st.maxKw = Math.max(st.maxKw, powerKw);
  }
  return [...byKey.values()];
}

async function seedFromCsv(dir: string) {
  const files = readdirSync(dir).filter((f) => f.endsWith('.csv'));
  let total = 0;
  for (const f of files) {
    const stations = rowsToStations(parseCsv(readFileSync(join(dir, f), 'utf8')));
    await dbUpsertStations(stations);
    total += stations.length;
    console.log(`• ${f}: ${stations.length} stations`);
  }
  if (!files.length) console.log(`• no .csv files in ${dir}`);
  return total;
}

async function main() {
  if (!dbEnabled()) {
    console.error('DATABASE_URL (or PGHOST, PGUSER, …) missing: put it in .env.local.');
    process.exit(1);
  }
  const csvIdx = process.argv.indexOf('--csv');
  await seedFromOcm();
  await seedFromCsv(csvIdx > -1 ? process.argv[csvIdx + 1] : 'data/india');
  await (await getPool())?.end();
  console.log('Done.');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
