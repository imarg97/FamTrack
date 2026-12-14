import { GpsFix } from '../types';

export function getCurrentPhoneGps(): Promise<GpsFix | null> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return Promise.resolve(null);
  }

  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracyM: pos.coords.accuracy ?? null,
          recordedAt: new Date(pos.timestamp).toISOString(),
        });
      },
      () => {
        resolve(null);
      },
      {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 15000,
      }
    );
  });
}

export function startLiveGpsWatch(
  onFix: (fix: GpsFix) => void
): () => void {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return () => {};
  }

  let lastLat: number | null = null;
  let lastLon: number | null = null;
  let lastTs = 0;

  const watchId = navigator.geolocation.watchPosition(
    (pos) => {
      const now = Date.now();
      const lat = pos.coords.latitude;
      const lon = pos.coords.longitude;
      const movedEnough =
        lastLat === null ||
        lastLon === null ||
        Math.abs(lat - lastLat) > 0.00015 || // ~15m
        Math.abs(lon - lastLon) > 0.00015;

      if (movedEnough || now - lastTs > 30_000) {
        lastLat = lat;
        lastLon = lon;
        lastTs = now;
        onFix({
          latitude: lat,
          longitude: lon,
          accuracyM: pos.coords.accuracy ?? null,
          recordedAt: new Date(pos.timestamp).toISOString(),
        });
      }
    },
    () => {
      // Ignore transient watch errors
    },
    {
      enableHighAccuracy: true,
      maximumAge: 10000,
      timeout: 15000,
    }
  );

  return () => {
    navigator.geolocation.clearWatch(watchId);
  };
}
