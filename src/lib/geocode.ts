/**
 * Turns GPS coordinates into a readable address using OpenStreetMap's public Nominatim service.
 * Its usage policy: at most 1 request/second, an identifying User-Agent, and no bulk use. So lookups run one at a
 * time with a gap between them, results are cached by place (~11 m grid), and it never throws: a failure is just "no address".
 * Only the rounded coordinates are sent - no names, no employee ids.
 */
const URL_BASE = "https://nominatim.openstreetmap.org/reverse";
const GAP_MS = 1100;
const TIMEOUT_MS = 5000;
const CACHE_MAX = 500;

const cache = new Map<string, string | null>();
let chain: Promise<unknown> = Promise.resolve();
let lastCall = 0;

interface NominatimAddress { [k: string]: string | undefined }

/** "Gandhi Market, Model Town, Ludhiana, Punjab 141002" from Nominatim's address parts. */
export function formatAddress(a: NominatimAddress | undefined, displayName?: string): string | null {
  if (a) {
    const parts = [
      a.house_number && a.road ? `${a.house_number} ${a.road}` : (a.road ?? a.pedestrian ?? a.amenity ?? a.shop ?? a.building),
      a.neighbourhood ?? a.suburb ?? a.quarter ?? a.residential,
      a.city ?? a.town ?? a.village ?? a.city_district ?? a.county,
      a.state_district && !a.city && !a.town ? a.state_district : undefined,
      a.state,
    ].filter((p): p is string => !!p);
    const unique = parts.filter((p, i) => parts.indexOf(p) === i);
    if (unique.length) return unique.join(", ") + (a.postcode ? ` ${a.postcode}` : "");
  }
  return displayName ? displayName.split(",").slice(0, 5).join(",").trim() : null;
}

async function lookup(lat: number, lng: number): Promise<string | null> {
  const wait = lastCall + GAP_MS - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastCall = Date.now();
  try {
    const res = await fetch(`${URL_BASE}?format=jsonv2&addressdetails=1&zoom=18&lat=${lat}&lon=${lng}`, {
      headers: { "user-agent": "ShowroomCRM-Attendance/1.0", "accept-language": "en" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    if (!res.ok) return null;
    const j = (await res.json()) as { address?: NominatimAddress; display_name?: string };
    return formatAddress(j.address, j.display_name);
  } catch {
    return null;
  }
}

/** Best-effort address for a point, or null. Never throws. */
export function reverseGeocode(lat: number, lng: number): Promise<string | null> {
  const key = `${lat.toFixed(4)},${lng.toFixed(4)}`;
  if (cache.has(key)) return Promise.resolve(cache.get(key) ?? null);
  const job = chain.then(async () => {
    if (cache.has(key)) return cache.get(key) ?? null;
    const addr = await lookup(lat, lng);
    if (addr) {
      if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value as string);
      cache.set(key, addr); // failures are not cached, so a later attempt can succeed
    }
    return addr;
  });
  chain = job.catch(() => undefined);
  return job;
}
