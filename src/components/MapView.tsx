import { useEffect, useRef } from 'react';
import L from 'leaflet';
import { formatTravelModeLabel, recordGpsCheckin } from '../services/famtrackApi';
import { Journey, MemberLocation, RoutePoint, UserProfile } from '../types';

interface MapViewProps {
  profile: UserProfile;
  locations: MemberLocation[];
  routePoints: RoutePoint[];
  journeys: Journey[];
  onRefresh: () => Promise<void>;
}

const ROUTE_COLORS = ['#a6d0b3', '#d4a373', '#9ccaff', '#d8b4fe'];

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

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const first = locations[0];
    const map = L.map(containerRef.current, {
      center: first ? [first.latitude, first.longitude] : [28.4595, 77.0266], // Gurugram/NCR default
      zoom: first ? 14 : 11,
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

    group.clearLayers();

    // Group route points by deviceId and draw each member's path
    const pathsByDevice = new Map<string, RoutePoint[]>();
    routePoints.forEach((pt) => {
      const list = pathsByDevice.get(pt.deviceId) ?? [];
      list.push(pt);
      pathsByDevice.set(pt.deviceId, list);
    });

    let colorIdx = 0;
    const colorByDevice = new Map<string, string>();

    pathsByDevice.forEach((pts, deviceId) => {
      const color = ROUTE_COLORS[colorIdx % ROUTE_COLORS.length];
      colorByDevice.set(deviceId, color);
      colorIdx += 1;

      if (pts.length > 1) {
        L.polyline(
          pts.map((p) => [p.latitude, p.longitude] as [number, number]),
          { color, weight: 4, opacity: 0.85 }
        ).addTo(group);
      }
    });

    locations.forEach((loc) => {
      const color = colorByDevice.get(loc.deviceId) ?? '#a6d0b3';
      const activeTrip = journeys.find(
        (j) => j.userId === loc.userId && j.status === 'active'
      );
      const marker = L.circleMarker([loc.latitude, loc.longitude], {
        radius: 10,
        color,
        fillColor: color,
        fillOpacity: 0.9,
        weight: 2,
      }).addTo(group);

      const time = new Date(loc.recordedAt).toLocaleTimeString([], {
        hour: 'numeric',
        minute: '2-digit',
      });
      const tripLine = activeTrip
        ? `<br/>${formatTravelModeLabel(activeTrip.travelMode)} to ${activeTrip.destinationLabel}`
        : '';
      marker.bindPopup(`<strong>${loc.displayName}</strong>${tripLine}<br/>Updated ${time}`);
    });

    if (locations[0]) {
      map.setView([locations[0].latitude, locations[0].longitude], 14);
    }
  }, [locations, routePoints, journeys]);

  async function handleShareLocationNow() {
    await recordGpsCheckin(profile);
    await onRefresh();
  }

  return (
    <div style={{ position: 'relative', height: 'calc(100vh - 64px)', width: '100%' }}>
      <div ref={containerRef} style={{ height: '100%', width: '100%' }} />

      <div
        style={{
          position: 'absolute',
          bottom: 16,
          left: 16,
          right: 16,
          zIndex: 900,
          background: 'rgba(26, 28, 32, 0.96)',
          border: '1px solid var(--border)',
          borderRadius: 20,
          padding: 16,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
        }}
      >
        <div>
          <div style={{ fontWeight: 700, fontSize: 15 }}>
            {locations.length > 0
              ? `${locations.length} family member${locations.length > 1 ? 's' : ''} on map`
              : 'No GPS check-in yet'}
          </div>
          <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 2 }}>
            {routePoints.length > 1
              ? `Drawing ${routePoints.length} path points`
              : 'Live path draws automatically during trips'}
          </div>
        </div>
        <button
          type="button"
          onClick={handleShareLocationNow}
          style={{
            background: 'var(--primary)',
            color: 'var(--on-primary)',
            border: 'none',
            borderRadius: 9999,
            padding: '10px 18px',
            fontWeight: 700,
            fontSize: 14,
            cursor: 'pointer',
          }}
        >
          Update GPS
        </button>
      </div>
    </div>
  );
}
