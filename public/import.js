// Reads checkpoints from CSV, GeoJSON or plain "lat, lng" lines.
const LAT = ['lat', 'latitude', 'y'];
const LNG = ['lng', 'lon', 'long', 'longitude', 'x'];
const NAME = ['name', 'title', 'label'];

export function parsePoint(text) {
  const parts = String(text).trim().replace(/^\(|\)$/g, '').split(/[\s,;]+/);
  if (parts.length !== 2) return null;
  return point(parts[0], parts[1]);
}
function point(a, b) {
  const clean = (v) => (typeof v === 'string' && v.trim() === '' ? NaN : Number(v));
  const lat = clean(a);
  const lng = clean(b);
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}

function splitRow(line, separator) {
  const cells = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted && ch === '"' && line[i + 1] === '"') { cell += '"'; i++; }
    else if (ch === '"') quoted = !quoted;
    else if (ch === separator && !quoted) { cells.push(cell.trim()); cell = ''; }
    else cell += ch;
  }
  return [...cells, cell.trim()];
}

function parseGeoJson(text) {
  let data;
  try { data = JSON.parse(text); } catch { return { points: [], errors: ['The file is not valid JSON.'] }; }
  const features = data?.type === 'FeatureCollection' && Array.isArray(data.features) ? data.features : [data];
  const points = [];
  const errors = [];
  features.forEach((f, i) => {
    const geometry = f?.type === 'Feature' ? f.geometry : f;
    const found = geometry?.type === 'Point' && Array.isArray(geometry.coordinates) ? point(geometry.coordinates[1], geometry.coordinates[0]) : null;
    if (found) points.push({ ...found, name: String(f.properties?.name ?? f.properties?.title ?? '').slice(0, 80) });
    else errors.push('Feature ' + (i + 1) + ' is not a point with valid coordinates.');
  });
  return { points, errors };
}

export function parseCoordinates(input) {
  const text = String(input).replace(/^\uFEFF/, '').trim();
  if (!text) return { points: [], errors: ['There is nothing to read yet.'] };
  if (text[0] === '{' || text[0] === '[') return parseGeoJson(text);
  const rows = text.split(/\r?\n/).map((line, i) => ({ line, number: i + 1 })).filter((r) => r.line.trim());
  const separator = ['\t', ';', ','].find((s) => rows[0].line.includes(s)) || ',';
  const header = splitRow(rows[0].line, separator).map((c) => c.toLowerCase());
  const col = (names) => header.findIndex((c) => names.includes(c));
  let columns = { lat: col(LAT), lng: col(LNG), name: col(NAME) };
  const hasHeader = columns.lat >= 0 && columns.lng >= 0;
  if (hasHeader) rows.shift();
  const points = [];
  const errors = [];
  for (const row of rows) {
    const cells = splitRow(row.line, separator);
    if (!hasHeader) {
      // Without a header, accept "lat, lng, name" or "name, lat, lng".
      columns = point(cells[0], cells[1]) ? { lat: 0, lng: 1, name: 2 } : { lat: 1, lng: 2, name: 0 };
    }
    const found = point(cells[columns.lat] ?? '', cells[columns.lng] ?? '');
    if (found) points.push({ ...found, name: (cells[columns.name] || '').slice(0, 80) });
    else errors.push('Line ' + row.number + ' needs a latitude from -90 to 90 and a longitude from -180 to 180.');
  }
  return { points, errors };
}
