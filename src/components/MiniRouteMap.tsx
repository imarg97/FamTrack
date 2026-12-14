import { useEffect, useRef } from 'react';
import L from 'leaflet';
import { approxDistanceMeters, fetchOsrmFallbackRoute } from '../services/routing';
import { RoutePoint, TravelMode } from '../types';

interface MiniRouteMapProps {
  points: RoutePoint[];
  travelMode?: TravelMode;
  fallbackLat?: number | null;
  fallbackLon?: number | null;
}

export function MiniRouteMap({
  points,
  travelMode,
  fallbackLat,
  fallbackLon,
}: MiniRouteMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const coords: [number, number][] = points.map((p) => [p.latitude, p.longitude]);
    if (coords.length === 0 && fallbackLat != null && fallbackLon != null) {
      coords.push([fallbackLat, fallbackLon]);
    }
    if (coords.length === 0) return;

    const map = L.map(el, {
      center: coords[0],
      zoom: 16,
      zoomControl: false,
      attributionControl: false,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
    }).addTo(map);

    let cancelled = false;

    async function draw() {
      if (points.length >= 2) {
        let solidRun: [number, number][] = [
          [points[0].latitude, points[0].longitude],
        ];

        for (let i = 1; i < points.length; i += 1) {
          const prev = points[i - 1];
          const curr = points[i];
          const dist = approxDistanceMeters(
            prev.latitude,
            prev.longitude,
            curr.latitude,
            curr.longitude
          );
          if (dist <= 500) {
            solidRun.push([curr.latitude, curr.longitude]);
          } else {
            if (solidRun.length >= 2) {
              L.polyline(solidRun, { color: '#FFFFFF', weight: 7 }).addTo(map);
              L.polyline(solidRun, { color: '#2563EB', weight: 4 }).addTo(map);
            }
            solidRun = [[curr.latitude, curr.longitude]];
            const osrm = await fetchOsrmFallbackRoute([prev, curr], travelMode);
            if (cancelled) return;
            L.polyline(
              osrm ?? [
                [prev.latitude, prev.longitude],
                [curr.latitude, curr.longitude],
              ],
              { color: '#2563EB', weight: 4, dashArray: '6, 8' }
            ).addTo(map);
          }
        }

        if (solidRun.length >= 2) {
          L.polyline(solidRun, { color: '#FFFFFF', weight: 7 }).addTo(map);
          L.polyline(solidRun, { color: '#2563EB', weight: 4 }).addTo(map);
        }
      }

      L.circleMarker(coords[0], {
        radius: 6,
        color: '#FFFFFF',
        fillColor: '#2563EB',
        fillOpacity: 1,
        weight: 2,
      }).addTo(map);

      if (coords.length > 1) {
        L.circleMarker(coords[coords.length - 1], {
          radius: 7,
          color: '#111317',
          fillColor: '#EA580C',
          fillOpacity: 1,
          weight: 2,
        }).addTo(map);
        map.fitBounds(L.latLngBounds(coords), { padding: [24, 24], maxZoom: 17 });
      } else {
        map.setView(coords[0], 16);
      }
    }

    void draw();

    return () => {
      cancelled = true;
      map.remove();
    };
  }, [points, travelMode, fallbackLat, fallbackLon]);

  if (points.length === 0 && (fallbackLat == null || fallbackLon == null)) {
    return null;
  }

  return (
    <div
      ref={containerRef}
      style={{
        height: 170,
        width: '100%',
        borderRadius: 12,
        overflow: 'hidden',
        marginTop: 8,
        border: '1px solid var(--border)',
      }}
    />
  );
}
