export const MAX_ACCURACY_M = 100;
export const MAX_AGE_MS = 30000;
export const MAX_GRACE_M = 20;

export function validCoordinates(lat, lng) {
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
}

export function distanceMeters(a, b) {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(s)));
}

// Decides whether a browser-reported fix opens a checkpoint. The browser can be
// told to report anything, so this is a game rule and not proof of presence.
export function checkFix(fix, target) {
  const { lat, lng, accuracy, ageMs } = fix ?? {};
  if (!validCoordinates(lat, lng) || !Number.isFinite(accuracy) || accuracy < 0 || !Number.isFinite(ageMs)) {
    return { ok: false, reason: 'invalid' };
  }
  if (ageMs > MAX_AGE_MS) return { ok: false, reason: 'stale' };
  if (accuracy > MAX_ACCURACY_M) return { ok: false, reason: 'inaccurate', accuracy: Math.round(accuracy) };
  const distance = distanceMeters({ lat, lng }, target);
  if (distance <= target.radius + Math.min(accuracy, MAX_GRACE_M)) return { ok: true, distance: Math.round(distance) };
  return { ok: false, reason: 'far', distance: Math.round(distance) };
}
