// Staðaspákort: gagnvirkt kort (MapLibre + OpenStreetMap) með staðaspám Veðurstofu Íslands,
// færð á vegum og vegaveðri frá Vegagerðinni. Fleiri stöðvar birtast eftir því sem farið er nær.
(() => {
'use strict';

const HOUR = 36e5, NS = 'http://www.w3.org/2000/svg', rad = Math.PI / 180;
const WEEKDAYS_LONG = ['Sunnudagur', 'Mánudagur', 'Þriðjudagur', 'Miðvikudagur', 'Fimmtudagur', 'Föstudagur', 'Laugardagur'];
const WEEKDAYS = ['Sun', 'Mán', 'Þri', 'Mið', 'Fim', 'Fös', 'Lau'];
const MONTHS = ['jan.', 'feb.', 'mar.', 'apr.', 'maí', 'jún.', 'júl.', 'ágú.', 'sep.', 'okt.', 'nóv.', 'des.'];
const COMPASS = ['N', 'NNA', 'NA', 'ANA', 'A', 'ASA', 'SA', 'SSA', 'S', 'SSV', 'SV', 'VSV', 'V', 'VNV', 'NV', 'NNV'];
const pad = n => String(n).padStart(2, '0');
const $ = id => document.getElementById(id);

const MAPLIBRE = 'https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl';
const STYLE_URL = 'https://tiles.openfreemap.org/styles/positron';
const DEM_TILES = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
const ICELAND = [[-24.6, 63.25], [-13.4, 66.6]];
const AREAS = [
  ['ho', 'Höfuðborgarsvæðið'], ['fa', 'Faxaflói'], ['br', 'Breiðafjörður'], ['ve', 'Vestfirðir'],
  ['nv', 'Strandir og Norðurland vestra'], ['na', 'Norðurland eystra'], ['ag', 'Austurland að Glettingi'],
  ['af', 'Austfirðir'], ['sa', 'Suðausturland'], ['su', 'Suðurland'], ['mi', 'Miðhálendið'],
];
const AREA_BOUNDS = { ho: [[-22.12, 63.98], [-21.5, 64.26]] };
const TIER_ZOOM = [0, 6.6, 7.8];   // aðdráttur sem þarf til að sýna stöðvar af hverju þrepi
const LAYERS_KEY = 'vedur.kort.log', VIEW_KEY = 'vedur.kort.sjonarhorn';
const LAYER_DEFS = [
  ['spa', 'Veðurspá á stöðvum', true], ['ornefni', 'Örnefni', true], ['vegir', 'Vegir', true],
  ['landslag', 'Landslag', true], ['faerd', 'Færð á vegum', false], ['vegavedur', 'Vegaveður (mælingar núna)', false],
];
const FAERD = [
  ['GREIDFAERT', 'Greiðfært', '#2f9e44'], ['HALKUBLETTIR', 'Hálkublettir', '#4dabf7'], ['HALKA', 'Hált', '#1c5fd1'],
  ['FLUGHALT', 'Flughált', '#9c36b5'], ['SNJOTHEKJA', 'Snjóþekja', '#7c8fa6'], ['KRAP', 'Krap', '#12b886'],
  ['THUNGFAERT', 'Þungfært', '#f76707'], ['OFAERT_VEDUR', 'Ófært', '#e03131'], ['OFAERT_ANNAD', 'Ófært', '#e03131'],
  ['LOKAD', 'Lokað', '#212529'], ['EKKI_I_THJONUSTU', 'Ekki í þjónustu', '#adb5bd'], ['OTHEKKT', 'Vantar upplýsingar', '#ced4da'],
];

const STATIONS = (window.VI_STATIONS || []).map(([id, name, lat, lon, area, tier, road]) => ({ id, name, lat, lon, area, tier, road }));
const byId = new Map(STATIONS.map(s => [s.id, s]));

let layers = Object.fromEntries(LAYER_DEFS.map(([k, , d]) => [k, d]));
try { Object.assign(layers, JSON.parse(localStorage.getItem(LAYERS_KEY)) || {}); } catch {}

let map = null, mapReady = false, libPromise = null;
const forecasts = {};                 // stöð -> { tími(ms): röð }
const fetched = new Set(), inflight = new Set();
let times = [], idx = 0, atime = null, fetchedAt = 0, vgInfo = { faerd: null, vedur: null }, newerRun = false;
const markers = new Map();            // stöð -> { marker, el }

// ---------- Hjálparföll ----------
function sunUp(lat, lon, ms) {
  const d = ms / 864e5 - 10957.5;
  const g = (357.529 + 0.98560028 * d) * rad;
  const L = (280.459 + 0.98564736 * d + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * rad;
  const e = (23.439 - 0.00000036 * d) * rad;
  const dec = Math.asin(Math.sin(e) * Math.sin(L)), ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
  const gmst = ((18.697374558 + 24.06570982441908 * d) % 24 + 24) % 24;
  const ha = (gmst * 15 + lon) * rad - ra;
  return Math.asin(Math.sin(lat * rad) * Math.sin(dec) + Math.cos(lat * rad) * Math.cos(dec) * Math.cos(ha)) > -0.833 * rad;
}
function fmt(v, d = 0) {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const r = Math.round(v * 10 ** d) / 10 ** d;
  return (Object.is(r, -0) ? 0 : r).toString().replace('.', ',');
}
const fmtDay = ms => { const d = new Date(ms); return `${d.getUTCDate()}. ${MONTHS[d.getUTCMonth()]}`; };
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function el(parent, tag, attrs = {}, text) {
  const n = document.createElementNS(NS, tag);
  for (const k in attrs) if (attrs[k] != null) n.setAttribute(k, attrs[k]);
  if (text != null) n.textContent = text;
  parent.appendChild(n);
  return n;
}

// ---------- Veðurtákn ----------
function weatherKind(w) {
  w = (w || '').toLowerCase();
  const light = w.includes('lítils háttar');
  if (w.includes('þrumu')) return { cloud: 'dark', thunder: true, rain: 2 };
  if (w.includes('þoka')) return { fog: true };
  if (w.includes('slydduél')) return { sun: true, cloud: 'gray', rain: 1, snow: 1 };
  if (w.includes('snjóél')) return { sun: true, cloud: 'gray', snow: 2 };
  if (w.includes('skúr')) return { sun: true, cloud: 'gray', rain: 2 };
  if (w.includes('slydd')) return { cloud: 'gray', rain: light ? 1 : 2, snow: light ? 1 : 2 };
  if (w.includes('snjó') || w.includes('skafrenn')) return { cloud: 'gray', snow: light ? 2 : 4 };
  if (w.includes('súld')) return { cloud: 'gray', drizzle: true };
  if (w.includes('rigning')) return { cloud: 'gray', rain: light ? 2 : 4 };
  if (w.includes('úrkoma')) return { cloud: 'gray', rain: 1 };
  if (w.includes('heiðskírt')) return { sun: true, big: true };
  if (w.includes('léttskýjað')) return { sun: true, cloud: 'small' };
  if (w.includes('alskýjað')) return { cloud: 'gray' };
  if (w.includes('skýjað')) return { sun: true, cloud: 'white' };
  return { cloud: 'gray' };
}
const CLOUD = 'M-10 6 a6 6 0 0 1 1-11.8 a8 8 0 0 1 15-1.6 a6 6 0 0 1 8.5 6 a4 4 0 0 1-0.5 7.4 Z';
function drawIcon(g, k, day) {
  const sunAt = (cx, cy, r) => {
    if (day) {
      const rays = el(g, 'g', { stroke: '#f5a300', 'stroke-width': 1.6, 'stroke-linecap': 'round' });
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4;
        el(rays, 'line', { x1: cx + Math.cos(a) * (r + 2), y1: cy + Math.sin(a) * (r + 2), x2: cx + Math.cos(a) * (r + 5), y2: cy + Math.sin(a) * (r + 5) });
      }
      el(g, 'circle', { cx, cy, r, fill: '#ffd21f', stroke: '#e9a400', 'stroke-width': 1 });
    } else {
      el(g, 'path', { d: `M${cx + r * 0.3} ${cy - r} a${r} ${r} 0 1 0 ${r * 0.7} ${r * 1.7} a${r * 0.8} ${r * 0.8} 0 0 1 -${r * 0.7} -${r * 1.7} Z`,
        fill: '#e7e9ee', stroke: '#5b616b', 'stroke-width': 1 });
    }
  };
  if (k.fog) {
    for (let i = 0; i < 4; i++) el(g, 'line', { x1: -11 + (i % 2) * 3, x2: 11 - (i % 2) * 3, y1: -6 + i * 4, y2: -6 + i * 4, stroke: '#8a9099', 'stroke-width': 2, 'stroke-linecap': 'round' });
    return;
  }
  if (k.sun) {
    if (!k.cloud) sunAt(0, 0, k.big ? 8 : 7);
    else sunAt(k.cloud === 'small' ? -2 : -4, k.cloud === 'small' ? -3 : -5, 6.5);
  }
  if (k.cloud) {
    const fill = k.cloud === 'dark' ? '#9aa0a8' : k.cloud === 'gray' ? '#d9dce1' : '#fff';
    const tr = k.cloud === 'small' ? 'translate(5 3) scale(0.7)' : k.sun ? 'translate(3 1)' : 'translate(0 -2)';
    el(g, 'path', { d: CLOUD, fill, stroke: '#4f555e', 'stroke-width': k.cloud === 'small' ? 1.4 : 1, transform: tr });
  }
  const yb = 10, n = (k.rain || 0) + (k.snow || 0);
  for (let i = 0; i < n; i++) {
    const x = -((n - 1) * 5) / 2 + i * 5 + (k.sun ? 3 : 0);
    if (i < (k.rain || 0)) el(g, 'line', { x1: x + 1, y1: yb, x2: x - 0.5, y2: yb + 5, stroke: '#2f7fc1', 'stroke-width': 1.8, 'stroke-linecap': 'round' });
    else {
      const f = el(g, 'g', { stroke: '#3a8fb5', 'stroke-width': 1.1, 'stroke-linecap': 'round', transform: `translate(${x} ${yb + 3})` });
      for (let a = 0; a < 3; a++) el(f, 'line', { x1: 0, y1: -2.6, x2: 0, y2: 2.6, transform: `rotate(${a * 60})` });
    }
  }
  if (k.drizzle) for (let i = 0; i < 3; i++) el(g, 'circle', { cx: -4 + i * 4, cy: yb + 2 + (i % 2) * 2, r: 1, fill: '#2f7fc1' });
  if (k.thunder) el(g, 'path', { d: 'M1 8 L-3 15 L0 15 L-2 21 L4 13 L1 13 L3 8 Z', fill: '#f5c400', stroke: '#9a7a00', 'stroke-width': 0.6 });
}

// ---------- Staðaspár Veðurstofunnar ----------
async function fetchForecasts(ids) {
  ids = ids.filter(id => !fetched.has(id) && !inflight.has(id));
  if (!ids.length) return false;
  ids.forEach(id => inflight.add(id));
  const batches = [];
  for (let i = 0; i < ids.length; i += 40) batches.push(ids.slice(i, i + 40));
  let changed = false;
  await Promise.all(batches.map(async batch => {
    try {
      const url = 'https://xmlweather.vedur.is/?' + new URLSearchParams({
        op_w: 'xml', type: 'forec', lang: 'is', view: 'xml', ids: batch.join(';'), params: 'T;F;D;W;R' });
      const r = await fetch(url, { cache: 'no-store' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const doc = new DOMParser().parseFromString(await r.text(), 'text/xml');
      for (const st of doc.querySelectorAll('station')) {
        const id = Number(st.getAttribute('id'));
        fetched.add(id);
        if (st.getAttribute('valid') !== '1') continue;
        const rows = {};
        for (const f of st.querySelectorAll('forecast')) {
          const t = Date.parse(f.querySelector('ftime').textContent.trim().replace(' ', 'T') + 'Z');
          const get = n => f.querySelector(n)?.textContent.trim() ?? '';
          const num = n => { const v = parseFloat(get(n).replace(',', '.')); return Number.isFinite(v) ? v : null; };
          rows[t] = { T: num('T'), F: num('F'), D: get('D'), W: get('W'), R: num('R') };
        }
        forecasts[id] = rows;
        const a = st.querySelector('atime')?.textContent.trim();
        if (a) {
          const run = Date.parse(a.replace(' ', 'T') + 'Z');
          if (atime !== null && run > atime) newerRun = true;   // ný spákeyrsla komin út
          if (atime === null || run > atime) atime = run;
        }
        changed = true;
      }
    } catch (e) {
      console.warn('Staðaspár:', e);
    } finally {
      batch.forEach(id => { inflight.delete(id); fetched.add(id); });
    }
  }));
  return changed;
}

function rebuildTimes() {
  const keep = times[idx];
  const set = new Set();
  for (const id in forecasts) for (const t in forecasts[id]) set.add(+t);
  times = [...set].sort((a, b) => a - b);
  if (!times.length) return;
  $('stadSlider').max = (times[times.length - 1] - times[0]) / HOUR;
  buildTicks();
  idx = keep && times.includes(keep) ? times.indexOf(keep) : nowIndex();
}
function nearestIndex(h) {
  let best = 0;
  times.forEach((t, i) => { if (Math.abs((t - times[0]) / HOUR - h) < Math.abs((times[best] - times[0]) / HOUR - h)) best = i; });
  return best;
}
const nowIndex = () => nearestIndex((Date.now() - times[0]) / HOUR);

async function loadForecasts(reset) {
  if (reset) { for (const k in forecasts) delete forecasts[k]; fetched.clear(); atime = null; newerRun = false; }
  $('stadStatus').textContent = 'Sæki staðaspár…';
  await fetchForecasts(STATIONS.filter(s => s.tier === 0).map(s => s.id));
  fetchedAt = Date.now();
  if (!Object.keys(forecasts).length) { $('stadStatus').textContent = 'Ekki tókst að sækja staðaspár. Athugaðu nettengingu og reyndu aftur.'; return; }
  rebuildTimes();
  updateStatus();
  show(idx);
  lazyLoad();
}

// ---------- Teikning á merkjum ----------
function markerSvg(s, row, t) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('width', 66); svg.setAttribute('height', 46); svg.setAttribute('viewBox', '-30 -21 66 46');
  drawIcon(el(svg, 'g', { transform: 'translate(15 0)' }), weatherKind(row.W), sunUp(s.lat, s.lon, t));
  if (row.T !== null) el(svg, 'text', { x: 1, y: -5, 'text-anchor': 'end', class: 'mk-t', fill: row.T < 0 ? '#1d5fae' : '#c11d27' }, `${fmt(row.T)}°`);
  if (row.F !== null) {
    el(svg, 'text', { x: -8, y: 14, 'text-anchor': 'end', class: 'mk-f' }, fmt(row.F));
    const deg = COMPASS.indexOf(row.D);
    if (deg >= 0 && row.F > 0) el(svg, 'path', { d: 'M-1.6 5V-1.5H-4L0-6L4-1.5H1.6V5Z', fill: row.F >= 20 ? '#d0141e' : '#20262e',
      transform: `translate(-3 10) rotate(${deg * 22.5 + 180})` });
  }
  return svg;
}
function ensureMarker(s) {
  let m = markers.get(s.id);
  if (m || !map) return m;
  const node = document.createElement('div');
  node.className = 'stad-mk' + (s.tier === 0 ? ' t0' : '');
  node.style.display = 'none';
  node.addEventListener('click', ev => { ev.stopPropagation(); window.openSparitStation?.(s); });
  const marker = new maplibregl.Marker({ element: node, anchor: 'center' }).setLngLat([s.lon, s.lat]).addTo(map);
  markers.set(s.id, m = { marker, el: node });
  return m;
}
function renderMarkers() {
  if (!mapReady || !times.length) return;
  const t = times[idx];
  for (const s of STATIONS) {
    const row = forecasts[s.id]?.[t];
    if (!row) { const m = markers.get(s.id); if (m) { m.el.style.display = 'none'; m.el.dataset.has = ''; } continue; }
    const m = ensureMarker(s);
    m.el.replaceChildren(markerSvg(s, row, t));
    m.el.title = `${s.name}: ${row.W || '—'}, ${fmt(row.T)} °C, ${row.D || ''} ${fmt(row.F)} m/s` + (row.R ? `, úrkoma ${fmt(row.R, 1)} mm` : '') + '\nSmelltu til að opna spárit';
    m.el.dataset.has = '1';
  }
  declutter();
}
// Sýnir stöðvar eftir aðdrætti og felur þær sem myndu skarast (yfirlitsstöðvar ganga fyrir).
function declutter() {
  if (!mapReady) return;
  const show = layers.spa, z = map.getZoom(), cont = map.getContainer(), W = cont.clientWidth, H = cont.clientHeight;
  const boxes = [];
  const list = STATIONS.filter(s => markers.has(s.id)).sort((a, b) => a.tier - b.tier);
  for (const s of list) {
    const m = markers.get(s.id);
    let visible = show && m.el.dataset.has === '1' && z >= TIER_ZOOM[s.tier];
    if (visible) {
      const p = map.project([s.lon, s.lat]);
      const b = { x0: p.x - 30, x1: p.x + 34, y0: p.y - 20, y1: p.y + 22 };
      if (p.x < -40 || p.y < -30 || p.x > W + 40 || p.y > H + 30) visible = false;
      else if (boxes.some(o => b.x0 < o.x1 && b.x1 > o.x0 && b.y0 < o.y1 && b.y1 > o.y0)) visible = false;
      else boxes.push(b);
    }
    m.el.style.display = visible ? '' : 'none';
  }
}
// Sækir spár fyrir stöðvar sem eru sýnilegar á núverandi aðdrætti en hafa ekki verið sóttar.
async function lazyLoad() {
  if (!mapReady || !layers.spa) return;
  const z = map.getZoom(), b = map.getBounds();
  const ids = STATIONS.filter(s => z >= TIER_ZOOM[s.tier] && b.contains([s.lon, s.lat]) && !fetched.has(s.id)).map(s => s.id);
  if (ids.length && await fetchForecasts(ids)) {
    // Ef ný spákeyrsla birtist á meðan er allt sótt aftur svo ekki blandist saman tvær keyrslur.
    if (newerRun) return loadForecasts(true);
    rebuildTimes(); renderMarkers();
  }
}

// ---------- Tímalína ----------
function show(i) {
  if (!times.length) return;
  idx = Math.max(0, Math.min(times.length - 1, i));
  const t = times[idx], d = new Date(t);
  $('stadTime').textContent = `${WEEKDAYS_LONG[d.getUTCDay()]} ${d.getUTCDate()}. ${MONTHS[d.getUTCMonth()]} kl. ${pad(d.getUTCHours())}:00`;
  $('stadLead').textContent = atime ? `+${Math.round((t - atime) / HOUR)} klst.` : '';
  $('stadSlider').value = (t - times[0]) / HOUR;
  renderMarkers();
}
function buildTicks() {
  const ticks = $('stadTicks');
  ticks.replaceChildren();
  if (!times.length) return;
  const start = times[0], end = times[times.length - 1], total = (end - start) / HOUR;
  const narrow = ticks.clientWidth < 600;
  for (let t = Math.ceil(start / (6 * HOUR)) * 6 * HOUR; t <= end; t += 6 * HOUR) {
    const h = new Date(t).getUTCHours(), s = document.createElement('span');
    s.style.left = ((t - start) / HOUR / total * 100) + '%';
    if (h === 0) { s.className = 'day'; s.textContent = WEEKDAYS[new Date(t).getUTCDay()]; }
    else if (!narrow && h === 12) { s.className = 'hr'; s.textContent = '12'; }
    else continue;
    ticks.appendChild(s);
  }
}
function updateStatus() {
  const parts = [];
  if (atime) parts.push(`Staðaspá Veðurstofunnar gerð ${fmtDay(atime)} kl. ${pad(new Date(atime).getUTCHours())}:00`);
  if (layers.faerd && vgInfo.faerd) parts.push(`færð sótt ${vgInfo.faerd}`);
  if (layers.vegavedur && vgInfo.vedur) parts.push(`vegaveður sótt ${vgInfo.vedur}`);
  $('stadStatus').textContent = parts.join(' · ');
}

// ---------- Kortið ----------
function loadLib() {
  if (window.maplibregl) return Promise.resolve();
  if (libPromise) return libPromise;
  libPromise = new Promise((resolve, reject) => {
    const css = document.createElement('link');
    css.rel = 'stylesheet'; css.href = MAPLIBRE + '.css';
    document.head.appendChild(css);
    const js = document.createElement('script');
    js.src = MAPLIBRE + '.js'; js.onload = resolve; js.onerror = () => { libPromise = null; reject(new Error('MapLibre hlóðst ekki')); };
    document.head.appendChild(js);
  });
  return libPromise;
}
function savedView() { try { return JSON.parse(localStorage.getItem(VIEW_KEY)); } catch { return null; } }

async function initMap() {
  try { await loadLib(); } catch {
    $('stadMap').innerHTML = '<p class="map-msg">Ekki tókst að hlaða kortinu. Athugaðu nettengingu og endurhlaðaðu síðuna.</p>';
    return;
  }
  const sv = savedView();
  map = new maplibregl.Map({
    container: 'stadMap', style: STYLE_URL,
    ...(sv ? { center: sv.center, zoom: sv.zoom } : { bounds: ICELAND, fitBoundsOptions: { padding: 10 } }),
    minZoom: 4.5, maxZoom: 13, maxBounds: [[-32, 60.5], [-5, 69.5]],
    dragRotate: false, pitchWithRotate: false, touchPitch: false, attributionControl: { compact: true },
  });
  map.touchZoomRotate.disableRotation();
  map.on('error', e => console.warn('Kort:', e.error?.message || e));
  window.vedurKort = map;   // til villuleitar í vafranum
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
  map.on('load', () => {
    const styleLayers = map.getStyle().layers;
    const firstSymbol = styleLayers.find(l => l.type === 'symbol')?.id;
    // Skygging fer undir hafið svo sjórinn haldi lit sínum.
    const waterLayer = styleLayers.find(l => l['source-layer'] === 'water' && l.type === 'fill')?.id || firstSymbol;
    map.addSource('dem', { type: 'raster-dem', tiles: [DEM_TILES], encoding: 'terrarium', tileSize: 256, maxzoom: 12,
      attribution: 'Hæðargögn: <a href="https://registry.opendata.aws/terrain-tiles/">AWS Terrain Tiles</a>' });
    map.addLayer({ id: 'landslag', type: 'hillshade', source: 'dem',
      paint: { 'hillshade-exaggeration': 0.75, 'hillshade-shadow-color': '#3f4752',
        'hillshade-highlight-color': '#ffffff', 'hillshade-accent-color': '#5d6773', 'hillshade-illumination-anchor': 'map' } }, waterLayer);
    // Íslensk nöfn þar sem þau eru til í OpenStreetMap (annars sjálfgefið nafn).
    for (const l of map.getStyle().layers) {
      if (l.type === 'symbol' && l.layout?.['text-field'] && l['source-layer'] !== 'transportation_name') {
        try { map.setLayoutProperty(l.id, 'text-field', ['coalesce', ['get', 'name:is'], ['get', 'name']]); } catch {}
      }
    }
    mapReady = true;
    applyLayers();
    renderMarkers();
    lazyLoad();
    setTimeout(() => { map.resize(); map.triggerRepaint(); declutter(); }, 300);   // ef stærð flipans var ekki komin þegar kortið var búið til
  });
  let frame = 0;
  map.on('move', () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(declutter); });
  map.on('moveend', () => { declutter(); lazyLoad(); });
}

// Kveikir/slekkur á lögum. Örnefni og vegir eru lög úr grunnkortinu (OpenStreetMap).
function applyLayers() {
  if (!mapReady) return;
  for (const l of map.getStyle().layers) {
    const sl = l['source-layer'];
    let key = null;
    if (sl === 'transportation' || sl === 'transportation_name') key = 'vegir';
    else if (l.type === 'symbol') key = 'ornefni';
    if (key) map.setLayoutProperty(l.id, 'visibility', layers[key] ? 'visible' : 'none');
  }
  if (map.getLayer('landslag')) map.setLayoutProperty('landslag', 'visibility', layers.landslag ? 'visible' : 'none');
  if (layers.faerd) ensureFaerd(); else if (map.getLayer('faerd')) map.setLayoutProperty('faerd', 'visibility', 'none');
  if (layers.vegavedur) ensureVegavedur();
  else for (const id of ['vv-dot', 'vv-text']) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'none');
  $('faerdLegend').hidden = !layers.faerd;
  declutter();
  updateStatus();
}

const hhmmLocal = iso => { const d = new Date(iso); return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`; };
async function getData(name) {
  const r = await fetch(`data/${name}?t=${Math.floor(Date.now() / 3e5)}`);
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}

let faerdLoading = null;
async function ensureFaerd() {
  if (map.getLayer('faerd')) { map.setLayoutProperty('faerd', 'visibility', 'visible'); return; }
  if (faerdLoading) return faerdLoading;
  faerdLoading = (async () => {
    try {
      const data = await getData('faerd.json');
      vgInfo.faerd = data.sott ? hhmmLocal(data.sott) : null;
      const firstSymbol = map.getStyle().layers.find(l => l.type === 'symbol')?.id;
      map.addSource('faerd', { type: 'geojson', data, attribution: 'Færð: <a href="https://umferdin.is">Vegagerðin</a>' });
      map.addLayer({ id: 'faerd', type: 'line', source: 'faerd', layout: { 'line-cap': 'round', 'line-join': 'round', visibility: layers.faerd ? 'visible' : 'none' },
        paint: {
          'line-color': ['match', ['get', 'astand'], ...FAERD.flatMap(([k, , c]) => [k, c]), '#ced4da'],
          'line-width': ['interpolate', ['linear'], ['zoom'], 5, 1.6, 8, 3, 11, 5],
        } }, firstSymbol);
      map.on('click', 'faerd', e => {
        const p = e.features[0].properties;
        new maplibregl.Popup({ maxWidth: '280px' }).setLngLat(e.lngLat).setHTML(
          `<strong>${esc(p.nafn)}</strong><br>${esc(p.lysing)}${p.vidbot && p.vidbot !== 'null' ? ' · ' + esc(p.vidbot) : ''}` +
          `<br><small>Skráð ${p.skrad ? esc(new Date(p.skrad).toLocaleString('is-IS', { timeZone: 'UTC' })) : '—'} · Vegagerðin</small>`).addTo(map);
      });
      map.on('mouseenter', 'faerd', () => { map.getCanvas().style.cursor = 'pointer'; });
      map.on('mouseleave', 'faerd', () => { map.getCanvas().style.cursor = ''; });
    } catch (e) {
      vgInfo.faerd = null;
      $('stadStatus').textContent = 'Færðargögn eru ekki tiltæk í augnablikinu.';
    } finally {
      faerdLoading = null;
      updateStatus();
    }
  })();
  return faerdLoading;
}

let vvLoading = null;
async function ensureVegavedur() {
  if (map.getLayer('vv-dot')) { for (const id of ['vv-dot', 'vv-text']) map.setLayoutProperty(id, 'visibility', 'visible'); return; }
  if (vvLoading) return vvLoading;
  vvLoading = (async () => {
    try {
      const data = await getData('vegavedur.json');
      vgInfo.vedur = data.sott ? hhmmLocal(data.sott) : null;
      const fc = { type: 'FeatureCollection', features: data.stodvar.filter(s => s.vindur !== null || s.hiti !== null).map(s => ({
        type: 'Feature', geometry: { type: 'Point', coordinates: [s.lon, s.lat] },
        properties: { ...s, lbl: `${fmt(s.vindur)} (${fmt(s.hvida)})`, g: s.hvida ?? s.vindur ?? 0 } })) };
      map.addSource('vegavedur', { type: 'geojson', data: fc, attribution: 'Vegaveður: <a href="https://umferdin.is">Vegagerðin</a>' });
      map.addLayer({ id: 'vv-dot', type: 'circle', source: 'vegavedur', paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, 3.5, 10, 6],
        'circle-color': ['step', ['get', 'g'], '#2f9e44', 15, '#f59f00', 20, '#f76707', 25, '#e03131', 30, '#862e9c'],
        'circle-stroke-color': '#fff', 'circle-stroke-width': 1.2 } });
      map.addLayer({ id: 'vv-text', type: 'symbol', source: 'vegavedur', minzoom: 6.3,
        layout: { 'text-field': ['get', 'lbl'], 'text-size': 11, 'text-offset': [0, 1.1], 'text-anchor': 'top', 'text-font': ['Noto Sans Regular'] },
        paint: { 'text-color': '#20262e', 'text-halo-color': '#fff', 'text-halo-width': 1.5 } });
      map.on('click', 'vv-dot', e => {
        const p = e.features[0].properties;
        new maplibregl.Popup({ maxWidth: '260px' }).setLngLat(e.lngLat).setHTML(
          `<strong>${esc(p.nafn)}</strong> <small>(${esc(p.haed)} m)</small><br>` +
          `Vindur ${fmt(+p.vindur)} m/s ${esc(p.attTxt || '')} · hviður ${fmt(+p.hvida)} m/s<br>` +
          `Hiti ${fmt(+p.hiti, 1)} °C · veghiti ${fmt(+p.veghiti, 1)} °C<br><small>Mælt ${esc(p.timi)} · Vegagerðin</small>`).addTo(map);
      });
      map.on('mouseenter', 'vv-dot', () => { map.getCanvas().style.cursor = 'pointer'; });
      map.on('mouseleave', 'vv-dot', () => { map.getCanvas().style.cursor = ''; });
    } catch (e) {
      vgInfo.vedur = null;
      $('stadStatus').textContent = 'Vegaveður er ekki tiltækt í augnablikinu.';
    } finally {
      vvLoading = null;
      updateStatus();
    }
  })();
  return vvLoading;
}

// ---------- Stjórntæki: lög, svæði, sjónarhorn ----------
function buildControls() {
  const box = $('layerList');
  for (const [key, label] of LAYER_DEFS) {
    const lab = document.createElement('label');
    lab.innerHTML = `<input type="checkbox" data-layer="${key}"> ${label}`;
    const cb = lab.querySelector('input');
    cb.checked = !!layers[key];
    cb.onchange = () => {
      layers[key] = cb.checked;
      try { localStorage.setItem(LAYERS_KEY, JSON.stringify(layers)); } catch {}
      applyLayers();
      if (key === 'spa' && cb.checked) lazyLoad();
    };
    box.appendChild(lab);
  }
  const legend = $('faerdLegend'), grid = legend.querySelector('.lg') || legend;
  const seen = new Set();
  for (const [, label, color] of FAERD) {
    if (seen.has(label)) continue;
    seen.add(label);
    const s = document.createElement('span');
    s.innerHTML = `<i style="background:${color}"></i>${label}`;
    grid.appendChild(s);
  }
  legend.open = window.innerWidth > 600;   // lokuð í síma svo hún þeki ekki kortið
  $('layerBtn').onclick = () => { const p = $('layerPanel'); p.hidden = !p.hidden; $('layerBtn').setAttribute('aria-expanded', String(!p.hidden)); };

  const sel = $('areaSel');
  sel.add(new Option('Allt landið', 'island'));
  for (const [k, name] of AREAS) sel.add(new Option(name, k));
  sel.add(new Option('Mitt sjónarhorn', 'mitt'));
  sel.querySelector('option[value="mitt"]').hidden = !savedView();
  sel.onchange = () => {
    if (!mapReady) return;
    const v = sel.value;
    if (v === 'mitt') { const sv = savedView(); if (sv) map.flyTo({ center: sv.center, zoom: sv.zoom }); return; }
    map.fitBounds(v === 'island' ? ICELAND : areaBounds(v), { padding: 30, maxZoom: 9.5 });
  };
  $('saveView').onclick = () => {
    if (!mapReady) return;
    const c = map.getCenter();
    try { localStorage.setItem(VIEW_KEY, JSON.stringify({ center: [c.lng, c.lat], zoom: map.getZoom() })); } catch {}
    sel.querySelector('option[value="mitt"]').hidden = false;
    sel.value = 'mitt';
    const btn = $('saveView'), html = btn.innerHTML;
    btn.textContent = 'Vistað ✓';
    setTimeout(() => { btn.innerHTML = html; }, 1800);
  };
}
function areaBounds(area) {
  if (AREA_BOUNDS[area]) return AREA_BOUNDS[area];
  const pts = STATIONS.filter(s => s.area === area);
  const lons = pts.map(s => s.lon), lats = pts.map(s => s.lat);
  return [[Math.min(...lons) - 0.15, Math.min(...lats) - 0.08], [Math.max(...lons) + 0.15, Math.max(...lats) + 0.08]];
}

// ---------- Ræsing ----------
$('stadPrev').onclick = () => show(idx - 1);
$('stadNext').onclick = () => show(idx + 1);
$('stadNow').onclick = () => { if (times.length) show(nowIndex()); };
$('stadSlider').oninput = e => show(nearestIndex(+e.target.value));
document.addEventListener('keydown', e => {
  if ($('view-stadaspa').hidden || e.target.matches('input, select, textarea')) return;
  if (e.key === 'ArrowLeft') { show(idx - 1); e.preventDefault(); }
  if (e.key === 'ArrowRight') { show(idx + 1); e.preventDefault(); }
});
new ResizeObserver(() => { if (!$('view-stadaspa').hidden) { buildTicks(); map?.resize(); declutter(); } }).observe($('stadMap'));
buildControls();

window.viewHooks = window.viewHooks || {};
window.viewHooks.stadaspa = () => {
  if (!map) initMap();
  else map.resize();
  if (!times.length || Date.now() - fetchedAt > 30 * 60e3) loadForecasts(Date.now() - fetchedAt > 30 * 60e3 && times.length > 0);
  else { buildTicks(); show(idx); }
};
})();
