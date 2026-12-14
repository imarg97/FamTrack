import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import {
  clearDemoHistory,
  formatTravelModeLabel,
  recordGpsCheckin,
} from '../services/famtrackApi';
import { approxDistanceMeters, fetchOsrmFallbackRoute } from '../services/routing';
import { Journey, MemberLocation, RoutePoint, UserProfile } from '../types';

interface MapViewProps {
  profile: UserProfile;
  locations: MemberLocation[];
  routePoints: RoutePoint[];
  journeys: Journey[];
  onRefresh: () => Promise<void>;
}

// High-contrast, colorblind-friendly colors that pop on light OpenStreetMap tiles
const TRIP_COLORS = ['#2563EB', '#EA580C', '#7C3AED', '#0D9488'];
const GAP_THRESHOLD_M = 500;

interface TripGroup {
  key: string;
  label: string;
  color: string;
  points: RoutePoint[];
  journey?: Journey;
}

export function MapView({
  profile,
  locations,
  routePoints,
  journeys,
  onRefresh,
}: MapViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const [selectedTripKey, setSelectedTripKey] = useState<string>('all');
  const [routeModeLabel, setRouteModeLabel] = useState<string>(
    'Tap Update GPS or start a trip'
  );

  // Group routePoints into distinct trips (by journeyId, or by >20 min time gap)
  const tripGroups: TripGroup[] = useMemo(() => {
    const groups: TripGroup[] = [];
    const byKey = new Map<string, RoutePoint[]>();

    let autoIdx = 0;
    let prevPt: RoutePoint | null = null;

    for (const pt of routePoints) {
      let key = pt.journeyId;
      if (!key) {
        if (
          prevPt &&
          (prevPt.deviceId !== pt.deviceId ||
            Date.parse(pt.recordedAt) - Date.parse(prevPt.recordedAt) >
              20 * 60 * 1000)
        ) {
          autoIdx += 1;
        }
        key = `${pt.deviceId}-seg-${autoIdx}`;
      }
      prevPt = pt;

      const list = byKey.get(key) ?? [];
      list.push(pt);
      byKey.set(key, list);
    }

    let idx = 0;
    byKey.forEach((pts, key) => {
      const linkedJourney = journeys.find((j) => j.id === key);
      const startTime = new Date(pts[0].recordedAt).toLocaleTimeString([], {
        hour: 'numeric',
        minute: '2-digit',
      });
      const label = linkedJourney
        ? `To ${linkedJourney.destinationLabel} (${startTime})`
        : `${pts[0].displayName} (${startTime})`;

      groups.push({
        key,
        label,
        color: TRIP_COLORS[idx % TRIP_COLORS.length],
        points: pts,
        journey: linkedJourney,
      });
      idx += 1;
    });

    return groups;
  }, [routePoints, journeys]);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const first = locations[0];
    const map = L.map(containerRef.current, {
      center: first ? [first.latitude, first.longitude] : [28.4595, 77.0266],
      zoom: first ? 16 : 12,
      zoomControl: false,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '© OpenStreetMap',
      maxZoom: 19,
    }).addTo(map);

    layerGroupRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    let cancelled = false;

    async function renderPathsAndMarkers() {
      if (!group || !map) return;
      group.clearLayers();

      const visibleGroups =
        selectedTripKey === 'all'
          ? tripGroups
          : tripGroups.filter((g) => g.key === selectedTripKey);

      const allBoundsCoords: [number, number][] = [];
      let totalVisiblePts = 0;
      let hasDashedGap = false;

      for (const trip of visibleGroups) {
        const pts = trip.points;
        totalVisiblePts += pts.length;
        pts.forEach((p) => allBoundsCoords.push([p.latitude, p.longitude]));

        if (pts.length >= 2) {
          // Preserve all real dense GPS segments as SOLID lines; only bridge individual gaps > 500m
          let solidRun: [number, number][] = [
            [pts[0].latitude, pts[0].longitude],
          ];

          for (let i = 1; i < pts.length; i += 1) {
            const prev = pts[i - 1];
            const curr = pts[i];
            const dist = approxDistanceMeters(
              prev.latitude,
              prev.longitude,
              curr.latitude,
              curr.longitude
            );

            if (dist <= GAP_THRESHOLD_M) {
              solidRun.push([curr.latitude, curr.longitude]);
            } else {
              if (solidRun.length >= 2) {
                L.polyline(solidRun, {
                  color: '#FFFFFF',
                  weight: 8,
                  opacity: 0.9,
                }).addTo(group);
                L.polyline(solidRun, {
                  color: trip.color,
                  weight: 5,
                  opacity: 1,
                }).addTo(group);
              }
              solidRun = [[curr.latitude, curr.longitude]];

              hasDashedGap = true;
              const osrm = await fetchOsrmFallbackRoute(
                [prev, curr],
                trip.journey?.travelMode
              );
              if (cancelled) return;
              const gapCoords = osrm ?? [
                [prev.latitude, prev.longitude] as [number, number],
                [curr.latitude, curr.longitude] as [number, number],
              ];
              L.polyline(gapCoords, {
                color: trip.color,
                weight: 4,
                opacity: 0.85,
                dashArray: '8, 8',
              }).addTo(group);
            }
          }

          if (solidRun.length >= 2) {
            L.polyline(solidRun, {
              color: '#FFFFFF',
              weight: 8,
              opacity: 0.9,
            }).addTo(group);
            L.polyline(solidRun, {
              color: trip.color,
              weight: 5,
              opacity: 1,
            }).addTo(group);
          }
        }

        // Start & End markers for this trip
        const startPt = pts[0];
        const endPt = pts[pts.length - 1];
        L.circleMarker([startPt.latitude, startPt.longitude], {
          radius: 7,
          color: '#FFFFFF',
          fillColor: trip.color,
          fillOpacity: 1,
          weight: 2,
        })
          .bindPopup(
            `<strong>Start: ${trip.label}</strong><br/>${new Date(
              startPt.recordedAt
            ).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
          )
          .addTo(group);

        if (pts.length > 1) {
          L.circleMarker([endPt.latitude, endPt.longitude], {
            radius: 8,
            color: '#111317',
            fillColor: trip.color,
            fillOpacity: 1,
            weight: 3,
          })
            .bindPopup(
              `<strong>End: ${trip.label}</strong><br/>${new Date(
                endPt.recordedAt
              ).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
            )
            .addTo(group);
        }
      }

      if (cancelled) return;

      locations.forEach((loc) => {
        allBoundsCoords.push([loc.latitude, loc.longitude]);
        const activeTrip = journeys.find(
          (j) => j.userId === loc.userId && j.status === 'active'
        );
        const marker = L.circleMarker([loc.latitude, loc.longitude], {
          radius: 10,
          color: '#FFFFFF',
          fillColor: '#111317',
          fillOpacity: 0.95,
          weight: 3,
        }).addTo(group);

        const time = new Date(loc.recordedAt).toLocaleTimeString([], {
          hour: 'numeric',
          minute: '2-digit',
        });
        const tripLine = activeTrip
          ? `<br/>${formatTravelModeLabel(activeTrip.travelMode)} to ${activeTrip.destinationLabel}`
          : '';
        marker.bindPopup(
          `<strong>${loc.displayName}</strong>${tripLine}<br/>Updated ${time}`
        );
      });

      if (allBoundsCoords.length > 1) {
        map.fitBounds(L.latLngBounds(allBoundsCoords), {
          padding: [65, 65],
          maxZoom: 18,
        });
      } else if (allBoundsCoords.length === 1) {
        map.setView(allBoundsCoords[0], 17);
      }

      if (totalVisiblePts > 1) {
        setRouteModeLabel(
          hasDashedGap
            ? `Solid = real GPS · Dashed = bridged gap (${totalVisiblePts} pts)`
            : `Solid = exact GPS path (${totalVisiblePts} pts)`
        );
      } else if (totalVisiblePts === 1) {
        setRouteModeLabel('1 GPS point recorded — move 5m+ for path');
      } else {
        setRouteModeLabel('Tap Update GPS or start a trip');
      }
    }

    void renderPathsAndMarkers();

    return () => {
      cancelled = true;
    };
  }, [locations, tripGroups, selectedTripKey, journeys]);

  async function handleShareLocationNow() {
    setRouteModeLabel('Reading phone GPS...');
    const res = await recordGpsCheckin(profile);
    if (res.error) {
      setRouteModeLabel(res.error);
      return;
    }
    await onRefresh();
  }

  async function handleClear() {
    await clearDemoHistory();
    setSelectedTripKey('all');
    await onRefresh();
    setRouteModeLabel('History cleared');
  }

  return (
    <div
      style={{
        position: 'relative',
        height: 'calc(100dvh - 68px)',
        width: '100%',
        overflow: 'hidden',
      }}
    >
      <div ref={containerRef} style={{ height: '100%', width: '100%' }} />

      {/* Top Controls Stack: Status + Update GPS always visible at top */}
      <div
        style={{
          position: 'absolute',
          top: 12,
          left: 12,
          right: 12,
          zIndex: 900,
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
          pointerEvents: 'none',
        }}
      >
        <div
          style={{
            pointerEvents: 'auto',
            background: 'rgba(26, 28, 32, 0.96)',
            border: '1px solid var(--border)',
            borderRadius: 18,
            padding: '12px 14px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 10,
            boxShadow: '0 8px 24px rgba(0,0,0,0.35)',
          }}
        >
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 700, fontSize: 15 }}>
              {locations.length > 0
                ? `${locations.length} family member${
                    locations.length > 1 ? 's' : ''
                  } on map`
                : 'No GPS check-in yet'}
            </div>
            <div
              style={{
                fontSize: 12,
                color: 'var(--text-secondary)',
                marginTop: 2,
              }}
            >
              {routeModeLabel}
            </div>
          </div>

          <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
            {profile.isDemo && routePoints.length > 0 && (
              <button
                type="button"
                onClick={handleClear}
                style={{
                  background: 'var(--surface-high)',
                  color: 'var(--text-secondary)',
                  border: '1px solid var(--border)',
                  borderRadius: 9999,
                  padding: '9px 12px',
                  fontWeight: 600,
                  fontSize: 12,
                  cursor: 'pointer',
                }}
              >
                Clear
              </button>
            )}
            <button
              type="button"
              onClick={handleShareLocationNow}
              style={{
                background: 'var(--primary)',
                color: 'var(--on-primary)',
                border: 'none',
                borderRadius: 9999,
                padding: '9px 15px',
                fontWeight: 700,
                fontSize: 13,
                cursor: 'pointer',
              }}
            >
              Update GPS
            </button>
          </div>
        </div>

        {/* Interactive Trip Filter & Color Legend */}
        {tripGroups.length > 0 && (
          <div
            style={{
              pointerEvents: 'auto',
              display: 'flex',
              gap: 8,
              overflowX: 'auto',
              paddingBottom: 2,
            }}
          >
            <button
              type="button"
              onClick={() => setSelectedTripKey('all')}
              style={{
                flexShrink: 0,
                background:
                  selectedTripKey === 'all'
                    ? '#111317'
                    : 'rgba(26, 28, 32, 0.92)',
                color: '#E2E2E7',
                border: `1px solid ${
                  selectedTripKey === 'all'
                    ? '#D4A373'
                    : 'rgba(255,255,255,0.18)'
                }`,
                borderRadius: 9999,
                padding: '7px 14px',
                fontSize: 12,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              All trips ({tripGroups.length})
            </button>
            {tripGroups.map((trip) => {
              const active = selectedTripKey === trip.key;
              return (
                <button
                  key={trip.key}
                  type="button"
                  onClick={() => setSelectedTripKey(active ? 'all' : trip.key)}
                  style={{
                    flexShrink: 0,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 7,
                    background: active ? '#111317' : 'rgba(26, 28, 32, 0.92)',
                    color: '#E2E2E7',
                    border: `1px solid ${
                      active ? trip.color : 'rgba(255,255,255,0.18)'
                    }`,
                    borderRadius: 9999,
                    padding: '7px 12px',
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  <span
                    style={{
                      width: 10,
                      height: 10,
                      borderRadius: 5,
                      background: trip.color,
                    }}
                  />
                  <span>{trip.label}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
