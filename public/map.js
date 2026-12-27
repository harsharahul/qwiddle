// The only file that knows which map library is in use. Screens talk to the
// object returned by createMap, and still work if the map cannot be drawn.
import { h } from './ui.js';
import { orchardStyle, colors } from './style.js';

const LIB = 'https://unpkg.com/maplibre-gl@5.24.2/dist/maplibre-gl';
const HASH = {
  js: 'sha384-X6kbdejl82fAIaiA17OIV7LfhWyT6rQvwuUjE6h1+vcrMM+DMjVkzy6lgHDrNksF',
  css: 'sha384-uTttxo/aOKbdE5RlD/SPzSDoDmNvGlUYPjONi2MN/b7c9HPSvW07OIuyP7uL6jxK',
};
let library;
function loadLibrary() {
  const add = (el) => new Promise((resolve, reject) => { el.onload = resolve; el.onerror = reject; document.head.append(el); });
  library ??= Promise.all([
    add(h('link', { rel: 'stylesheet', href: LIB + '.css', integrity: HASH.css, crossorigin: 'anonymous' })),
    add(h('script', { src: LIB + '.js', integrity: HASH.js, crossorigin: 'anonymous' })),
  ]).then(() => window.maplibregl, (error) => { library = undefined; throw error; });
  return library;
}

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function ring(lat, lng, radius) {
  const points = [];
  for (let i = 0; i <= 48; i++) {
    const angle = (i / 48) * 2 * Math.PI;
    points.push([
      lng + (radius * Math.cos(angle)) / (111320 * Math.max(0.01, Math.cos((lat * Math.PI) / 180))),
      lat + (radius * Math.sin(angle)) / 110574,
    ]);
  }
  return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [points] } };
}

export function token(kind, label) { return h('span', { class: 'token ' + kind }, h('span', { class: 'face' }, label)); }

export async function createMap(container, config, { studio = false, center, padding = () => ({}), onPick } = {}) {
  let map;
  let lib;
  try {
    lib = await loadLibrary();
    map = new lib.Map({
      container,
      style: config.styleUrl || orchardStyle({ ...config, labels: studio }),
      center: [center.lng, center.lat], zoom: 15, pitch: studio ? 0 : 55, bearing: studio ? 0 : -18,
      attributionControl: { compact: false },
    });
  } catch (error) {
    console.error(error);
    container.replaceChildren(h('p', { class: 'map-off' }, 'The map could not load. You can still use everything else on this page.'));
    const nothing = () => {};
    return { setMarkers: nothing, setAreas: nothing, focus: nothing, destroy: nothing };
  }
  map.addControl(new lib.NavigationControl({ visualizePitch: true }), 'top-right');
  map.getCanvas().setAttribute('aria-label', studio ? 'Checkpoint map' : 'Hunt map');
  if (onPick) map.on('click', (e) => onPick({ lat: e.lngLat.lat, lng: e.lngLat.lng }));

  let areas = [];
  const drawAreas = () => {
    const data = { type: 'FeatureCollection', features: areas.map((a) => { const f = ring(a.lat, a.lng, a.radius); f.properties.color = a.you ? '#1769d2' : colors.ink; return f; }) };
    const source = map.getSource('areas');
    if (source) return source.setData(data);
    map.addSource('areas', { type: 'geojson', data });
    map.addLayer({ id: 'areas-fill', type: 'fill', source: 'areas', paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.14 } });
    map.addLayer({ id: 'areas-line', type: 'line', source: 'areas', paint: { 'line-color': ['get', 'color'], 'line-width': 2.5, 'line-dasharray': [2, 1.5] } });
  };
  let styled = false;
  map.on('load', () => { styled = true; drawAreas(); });

  let markers = [];
  return {
    setMarkers(items) {
      markers.forEach((m) => m.remove());
      markers = items.map((item) => {
        const face = token(item.kind, item.label);
        const el = item.onClick
          ? h('button', { type: 'button', class: 'pin', 'aria-label': item.title, onclick: (e) => { e.stopPropagation(); item.onClick(); } }, face)
          : h('div', { class: 'pin', role: 'img', 'aria-label': item.title }, face);
        const marker = new lib.Marker({ element: el, anchor: item.kind === 'you' ? 'center' : 'bottom', draggable: Boolean(item.onMove) })
          .setLngLat([item.lng, item.lat]).addTo(map);
        el.setAttribute('aria-label', item.title);
        if (item.onMove) marker.on('dragend', () => { const p = marker.getLngLat(); item.onMove({ lat: p.lat, lng: p.lng }); });
        return marker;
      });
    },
    setAreas(items) { areas = items; if (styled) drawAreas(); },
    focus(points, zoom = 16.6) {
      if (!points.length) return;
      map.resize();
      map.setPadding({ top: 0, right: 0, bottom: 0, left: 0, ...padding() });
      const duration = calm() ? 0 : 1100;
      if (points.length === 1) map.easeTo({ center: [points[0].lng, points[0].lat], zoom, duration });
      else {
        const bounds = new lib.LngLatBounds();
        points.forEach((p) => bounds.extend([p.lng, p.lat]));
        map.fitBounds(bounds, { padding: 70, maxZoom: zoom, duration, pitch: map.getPitch(), bearing: map.getBearing() });
      }
    },
    destroy() { map.remove(); },
  };
}
