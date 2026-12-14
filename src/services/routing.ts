import { RoutePoint, TravelMode } from '../types';

const routeCache = new Map<string, [number, number][]>();

export function approxDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6_371_000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function hasSparseGap(
  points: Pick<RoutePoint, 'latitude' | 'longitude'>[],
  thresholdMeters = 300
): boolean {
  for (let i = 1; i < points.length; i += 1) {
    const dist = approxDistanceMeters(
      points[i - 1].latitude,
      points[i - 1].longitude,
      points[i].latitude,
      points[i].longitude
    );
    if (dist > thresholdMeters) return true;
  }
  return false;
}

/**
 * Fetches a free OpenStreetMap OSRM road route between sparse GPS points.
 * Used only as a visual fallback when intermediate GPS points are missing
 * (e.g., when a phone was locked during a trip).
 */
export async function fetchOsrmFallbackRoute(
  points: Pick<RoutePoint, 'latitude' | 'longitude'>[],
  travelMode?: TravelMode
): Promise<[number, number][] | null> {
  if (points.length < 2) return null;

  // Cap waypoints to keep URL compact
  const sampled =
    points.length <= 12
      ? points
      : [
          points[0],
          ...points.filter((_, idx) => idx > 0 && idx < points.length - 1 && idx % Math.ceil(points.length / 10) === 0),
          points[points.length - 1],
        ];

  const coordsParam = sampled
    .map((p) => `${p.longitude.toFixed(5)},${p.latitude.toFixed(5)}`)
    .join(';');
  const profile = travelMode === 'walk' ? 'foot' : 'driving';
  const cacheKey = `${profile}:${coordsParam}`;

  const cached = routeCache.get(cacheKey);
  if (cached) return cached;

  try {
    const res = await fetch(
      `https://router.project-osrm.org/route/v1/${profile}/${coordsParam}?overview=full&geometries=geojson`
    );
    if (!res.ok) return null;
    const json = (await res.json()) as {
      routes?: Array<{ geometry?: { coordinates?: [number, number][] } }>;
    };
    const rawCoords = json.routes?.[0]?.geometry?.coordinates;
    if (!rawCoords || rawCoords.length < 2) return null;

    const latLngs: [number, number][] = rawCoords.map(([lon, lat]) => [lat, lon]);
    routeCache.set(cacheKey, latLngs);
    return latLngs;
  } catch {
    return null;
  }
}
