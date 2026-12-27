// Turns the browser's callback API into one result object. It never throws.
export function locate({ geolocation = navigator.geolocation, secure = globalThis.isSecureContext, now = Date.now, timeout = 15000, giveUpAfter = 45000 } = {}) {
  if (!secure) return Promise.resolve({ ok: false, code: 'insecure' });
  if (!geolocation) return Promise.resolve({ ok: false, code: 'unsupported' });
  return new Promise((finish) => {
    // The browser's own timeout does not run while its permission prompt is open.
    const patience = setTimeout(() => finish({ ok: false, code: 'unanswered' }), giveUpAfter);
    const resolve = (result) => { clearTimeout(patience); finish(result); };
    geolocation.getCurrentPosition(
      ({ coords, timestamp }) => resolve({
        ok: true,
        fix: { lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy, ageMs: Math.max(0, now() - timestamp) },
      }),
      (error) => resolve({ ok: false, code: { 1: 'denied', 2: 'unavailable', 3: 'timeout' }[error.code] || 'unavailable' }),
      { enableHighAccuracy: true, timeout, maximumAge: 0 },
    );
  });
}

const metres = (m) => (m >= 1000 ? (m / 1000).toFixed(1) + ' km' : m + ' m');
export function locationMessage(code, detail = {}) {
  switch (code) {
    case 'denied': return ['Location is blocked for this site', 'Allow location in your browser’s site settings, then check again. On iPhone, also look in Settings, Privacy, Location Services.'];
    case 'unavailable': return ['Your device could not find its position', 'Turn on location services, step outside or away from tall walls, then check again.'];
    case 'timeout': return ['Finding you took too long', 'Give it a clear view of the sky for a few seconds, then check again.'];
    case 'unanswered': return ['No answer from the location prompt', 'Check again and choose Allow. If no prompt appears, look in your browser’s site settings.'];
    case 'unsupported': return ['This browser has no location support', 'Open the hunt in a current version of Safari, Chrome, Firefox or Edge.'];
    case 'insecure': return ['Location needs a secure page', 'Open this site with https, then check again.'];
    case 'inaccurate': return ['The signal is too rough', 'Your position is only good to about ' + metres(detail.accuracy) + '. Turn on precise location, wait a moment, then check again.'];
    case 'stale': return ['That position was out of date', 'Check again to get a fresh one.'];
    case 'far': return ['Not there yet', 'You are about ' + metres(detail.distance) + ' from the marker.'];
    default: return ['That position could not be read', 'Check again. If it keeps failing, reload the page.'];
  }
}
