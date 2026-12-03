/**
 * Conditions at a charger: weather (Open-Meteo) and elevation (Open-Elevation, with
 * Open-Meteo's elevation API as fallback). Both are free and keyless. Server-side only.
 */

export interface Weather {
  tempC: number;
  feelsC: number;
  code: number; // WMO weather code
  label: string;
  precipMm: number;
  windKmh: number;
  isDay: boolean;
  time: string; // local ISO time at the station
}

const OPEN_METEO = process.env.OPEN_METEO_URL ?? 'https://api.open-meteo.com/v1/forecast';
const OPEN_METEO_ELEV = process.env.OPEN_METEO_ELEVATION_URL ?? 'https://api.open-meteo.com/v1/elevation';
const OPEN_ELEVATION = process.env.OPEN_ELEVATION_URL ?? 'https://api.open-elevation.com/api/v1/lookup';

// WMO weather interpretation codes (https://open-meteo.com/en/docs)
const WMO: Record<number, string> = {
  0: 'Clear', 1: 'Mostly clear', 2: 'Partly cloudy', 3: 'Overcast', 45: 'Fog', 48: 'Freezing fog',
  51: 'Light drizzle', 53: 'Drizzle', 55: 'Heavy drizzle', 56: 'Freezing drizzle', 57: 'Freezing drizzle',
  61: 'Light rain', 63: 'Rain', 65: 'Heavy rain', 66: 'Freezing rain', 67: 'Freezing rain',
  71: 'Light snow', 73: 'Snow', 75: 'Heavy snow', 77: 'Snow grains',
  80: 'Light showers', 81: 'Showers', 82: 'Violent showers', 85: 'Snow showers', 86: 'Snow showers',
  95: 'Thunderstorm', 96: 'Thunderstorm, hail', 99: 'Thunderstorm, hail',
};

export async function fetchWeather(lat: number, lng: number): Promise<Weather> {
  const url = new URL(OPEN_METEO);
  url.searchParams.set('latitude', lat.toFixed(3));
  url.searchParams.set('longitude', lng.toFixed(3));
  url.searchParams.set('current', 'temperature_2m,apparent_temperature,weather_code,precipitation,wind_speed_10m,is_day');
  url.searchParams.set('timezone', 'auto');
  const res = await fetch(url, { signal: AbortSignal.timeout(6000), cache: 'no-store' });
  if (!res.ok) throw new Error(`open-meteo ${res.status}`);
  const c = (await res.json()).current;
  if (!c) throw new Error('open-meteo: no current weather');
  const code = Number(c.weather_code);
  return {
    tempC: Number(c.temperature_2m),
    feelsC: Number(c.apparent_temperature),
    code,
    label: WMO[code] ?? 'Unknown',
    precipMm: Number(c.precipitation) || 0,
    windKmh: Number(c.wind_speed_10m) || 0,
    isDay: c.is_day === 1,
    time: String(c.time),
  };
}

/** Elevations in metres for up to 10 points. Open-Elevation first; Open-Meteo if it's slow or down. */
export async function fetchElevations(points: { lat: number; lng: number }[]): Promise<{ m: number[]; source: string }> {
  try {
    const url = `${OPEN_ELEVATION}?locations=${points.map((p) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`).join('|')}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(5000), cache: 'no-store' });
    if (!res.ok) throw new Error(`open-elevation ${res.status}`);
    const rows = (await res.json()).results as { elevation: number }[];
    if (!Array.isArray(rows) || rows.length !== points.length) throw new Error('open-elevation: bad response');
    return { m: rows.map((r) => Math.round(Number(r.elevation))), source: 'open-elevation' };
  } catch {
    const url = new URL(OPEN_METEO_ELEV);
    url.searchParams.set('latitude', points.map((p) => p.lat.toFixed(5)).join(','));
    url.searchParams.set('longitude', points.map((p) => p.lng.toFixed(5)).join(','));
    const res = await fetch(url, { signal: AbortSignal.timeout(6000), cache: 'no-store' });
    if (!res.ok) throw new Error(`open-meteo elevation ${res.status}`);
    const m = (await res.json()).elevation as number[];
    if (!Array.isArray(m) || m.length !== points.length) throw new Error('open-meteo elevation: bad response');
    return { m: m.map((x) => Math.round(Number(x))), source: 'open-meteo' };
  }
}
