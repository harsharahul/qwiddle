import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCoordinates, parsePoint } from '../public/import.js';
import { locate, locationMessage } from '../public/locate.js';

const failing = (code) => ({ getCurrentPosition: (_, no) => no({ code }) });

test('coordinates import from CSV in any column order, with quotes', () => {
  const { points, errors } = parseCoordinates('\uFEFFName,Longitude,Latitude\r\n"Palms, circle",-121.88967,37.33344\r\nBad,-500,10\r\n');
  assert.deepEqual(points, [{ lat: 37.33344, lng: -121.88967, name: 'Palms, circle' }]);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /Line 3/);
});
test('plain lines work with the name first, last or missing', () => {
  assert.deepEqual(parseCoordinates('1,2\n3,4,Tower\nGate,5,6').points, [
    { lat: 1, lng: 2, name: '' }, { lat: 3, lng: 4, name: 'Tower' }, { lat: 5, lng: 6, name: 'Gate' }]);
});
test('GeoJSON uses longitude first and reports shapes that are not points', () => {
  const file = { type: 'FeatureCollection', features: [
    { type: 'Feature', properties: { name: 'A' }, geometry: { type: 'Point', coordinates: [-121.9, 37.3] } },
    { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [] } }] };
  const { points, errors } = parseCoordinates(JSON.stringify(file));
  assert.deepEqual(points, [{ lat: 37.3, lng: -121.9, name: 'A' }]);
  assert.equal(errors.length, 1);
  assert.equal(parseCoordinates('{oops').errors.length, 1);
});
test('blank cells are not read as zero', () => {
  assert.equal(parseCoordinates('lat,lng\n,5').points.length, 0);
  assert.equal(parsePoint('37.3'), null);
  assert.deepEqual(parsePoint('(37.3, -121.9)'), { lat: 37.3, lng: -121.9 });
});

test('location failures map to codes with recovery advice', async () => {
  assert.equal((await locate({ geolocation: failing(1), secure: true })).code, 'denied');
  assert.equal((await locate({ geolocation: failing(2), secure: true })).code, 'unavailable');
  assert.equal((await locate({ geolocation: failing(3), secure: true })).code, 'timeout');
  assert.equal((await locate({ geolocation: null, secure: true })).code, 'unsupported');
  assert.equal((await locate({ geolocation: failing(1), secure: false })).code, 'insecure');
  for (const code of ['denied', 'unavailable', 'timeout', 'unsupported', 'insecure', 'stale', 'invalid']) assert.ok(locationMessage(code).every(Boolean));
  assert.match(locationMessage('far', { distance: 1500 })[1], /1\.5 km/);
  assert.match(locationMessage('inaccurate', { accuracy: 300 })[1], /300 m/);
});
test('an ignored permission prompt does not wait for ever', async () => {
  const silent = { getCurrentPosition: () => {} };
  assert.equal((await locate({ geolocation: silent, secure: true, giveUpAfter: 5 })).code, 'unanswered');
});
test('a fix carries its age and accuracy', async () => {
  const geolocation = { getCurrentPosition: (yes) => yes({ coords: { latitude: 1, longitude: 2, accuracy: 9 }, timestamp: 900 }) };
  assert.deepEqual(await locate({ geolocation, secure: true, now: () => 1000 }), { ok: true, fix: { lat: 1, lng: 2, accuracy: 9, ageMs: 100 } });
});
