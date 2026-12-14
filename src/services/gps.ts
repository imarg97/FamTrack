import { GpsFix } from '../types';

export interface GpsResult {
  fix: GpsFix | null;
  error: string | null;
}

export function getCurrentPhoneGps(): Promise<GpsResult> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return Promise.resolve({
      fix: null,
      error: 'GPS is not supported in this browser.',
    });
  }

  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          fix: {
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
            accuracyM: pos.coords.accuracy ?? null,
            recordedAt: new Date(pos.timestamp).toISOString(),
          },
          error: null,
        });
      },
      (err) => {
        const msg =
          err.code === 1
            ? 'Location permission denied. Allow Location in browser settings.'
            : err.code === 3
            ? 'GPS timed out. Step outside or check Location is turned on.'
            : 'Unable to read GPS location.';
        resolve({ fix: null, error: msg });
      },
      {
        enableHighAccuracy: true,
        timeout: 12000,
        maximumAge: 0,
      }
    );
  });
}

export function startLiveGpsWatch(
  onFix: (fix: GpsFix) => void,
  onError?: (message: string) => void
): () => void {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    onError?.('GPS not supported in this browser.');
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
        Math.abs(lat - lastLat) > 0.00005 || // ~5 meters
        Math.abs(lon - lastLon) > 0.00005;

      if (movedEnough || now - lastTs > 5_000) {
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
    (err) => {
      if (err.code === 1) {
        onError?.('Location permission denied in browser.');
      }
    },
    {
      enableHighAccuracy: true,
      maximumAge: 0,
      timeout: 12000,
    }
  );

  return () => {
    navigator.geolocation.clearWatch(watchId);
  };
}
