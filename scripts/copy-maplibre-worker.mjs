// Copies MapLibre's web worker into public/vendor/ (versioned name), because a bundled MapLibre can't
// locate its sibling worker file by itself. Runs automatically before `npm run dev` / `npm run build`.
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const pkgPath = require.resolve('maplibre-gl/package.json');
const { version } = JSON.parse(readFileSync(pkgPath, 'utf8'));
const src = join(dirname(pkgPath), 'dist', 'maplibre-gl-worker.mjs');
const outDir = join(process.cwd(), 'public', 'vendor');
const name = `maplibre-gl-worker-${version}.mjs`;

mkdirSync(outDir, { recursive: true });
for (const f of readdirSync(outDir)) if (f.startsWith('maplibre-gl-worker-') && f !== name) rmSync(join(outDir, f));
copyFileSync(src, join(outDir, name));
console.log(`• MapLibre worker → public/vendor/${name}`);
