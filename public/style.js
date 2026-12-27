// Original map style for tiles in the OpenMapTiles schema. The player version
// names streets only: labels for parks and buildings would give answers away.
export const colors = {
  land: '#e8e2f7', park: '#a9deb2', wood: '#8fd0a0', water: '#7cc8ee', building: '#d0c4f2',
  road: '#ffffff', casing: '#c3b5e8', main: '#ffd899', mainCasing: '#eeaa5e', path: '#f7f2ff', ink: '#2d1b4e',
};
const width = (base) => ['interpolate', ['exponential', 1.6], ['zoom'], 11, base * 0.12, 15, base * 0.7, 18, base * 4];
const MAIN = ['motorway', 'trunk', 'primary', 'secondary'];
const SMALL = ['tertiary', 'minor', 'service'];
const cls = (names) => ['match', ['get', 'class'], names, true, false];
const NAME = ['coalesce', ['get', 'name:latin'], ['get', 'name']];

export function orchardStyle({ tilesUrl, glyphsUrl, attribution, labels }) {
  const c = colors;
  const layer = (id, type, sourceLayer, paint, extra) => ({ id, type, source: 'tiles', 'source-layer': sourceLayer, paint, ...extra });
  const line = (id, names, color, w, extra) => layer(id, 'line', 'transportation', { 'line-color': color, 'line-width': width(w), ...extra },
    { filter: cls(names), layout: { 'line-cap': 'round', 'line-join': 'round' } });
  const halo = { 'text-color': c.ink, 'text-halo-color': '#ffffff', 'text-halo-width': 1.6 };
  const layers = [
    { id: 'land', type: 'background', paint: { 'background-color': c.land } },
    layer('landcover', 'fill', 'landcover', { 'fill-color': ['match', ['get', 'class'], 'wood', c.wood, 'grass', c.park, c.land] }),
    layer('green', 'fill', 'landuse', { 'fill-color': c.park }, { filter: cls(['park', 'cemetery', 'pitch', 'playground', 'stadium']) }),
    layer('park', 'fill', 'park', { 'fill-color': c.park }),
    layer('water', 'fill', 'water', { 'fill-color': c.water }),
    layer('stream', 'line', 'waterway', { 'line-color': c.water, 'line-width': width(4) }),
    line('path', ['path', 'pedestrian', 'track'], c.path, 3),
    line('rail', ['rail', 'transit'], c.casing, 2, { 'line-dasharray': [2, 2] }),
    line('small-casing', SMALL, c.casing, 8.5),
    line('main-casing', MAIN, c.mainCasing, 13),
    line('small', SMALL, c.road, 6.5),
    line('main', MAIN, c.main, 10.5),
    layer('buildings', 'fill-extrusion', 'building', {
      'fill-extrusion-color': c.building, 'fill-extrusion-opacity': 0.82,
      'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 6], 'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
    }, { minzoom: 14 }),
    layer('street-names', 'symbol', 'transportation_name', halo, {
      minzoom: 14, filter: cls([...MAIN, 'tertiary', 'minor']),
      layout: { 'symbol-placement': 'line', 'text-field': NAME, 'text-font': ['Noto Sans Bold'], 'text-size': 13 },
    }),
    layer('towns', 'symbol', 'place', halo, {
      maxzoom: 14, filter: cls(['city', 'town', 'village', 'suburb']),
      layout: { 'text-field': NAME, 'text-font': ['Noto Sans Bold'], 'text-size': 15 },
    }),
  ];
  if (labels) {
    layers.push(layer('places', 'symbol', 'poi', halo, {
      minzoom: 15, layout: { 'text-field': NAME, 'text-font': ['Noto Sans Regular'], 'text-size': 12, 'text-max-width': 8 },
    }));
  }
  return {
    version: 8, glyphs: glyphsUrl, layers,
    light: { anchor: 'viewport', color: '#ffffff', intensity: 0.18 },
    sources: { tiles: { type: 'vector', url: tilesUrl, ...(attribution ? { attribution } : {}) } },
  };
}
