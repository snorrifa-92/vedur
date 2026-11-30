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
  ['ho', 'Höfuðborgarsvæðið'], ['sn', 'Suðurnes'], ['fa', 'Faxaflói'], ['vl', 'Vesturland'], ['br', 'Breiðafjörður'],
  ['ve', 'Vestfirðir'], ['nv', 'Strandir og Norðurland vestra'], ['na', 'Norðurland eystra'], ['ag', 'Austurland að Glettingi'],
  ['af', 'Austfirðir'], ['sa', 'Suðausturland'], ['su', 'Suðurland'], ['mi', 'Miðhálendið'],
];
// Föst mörk fyrir svæði sem passa ekki við spásvæði Veðurstofunnar; önnur reiknast út frá stöðvum svæðisins.
const AREA_BOUNDS = {
  ho: [[-22.12, 63.98], [-21.5, 64.26]],
  sn: [[-22.78, 63.78], [-21.95, 64.1]],
  fa: [[-22.8, 63.85], [-21.3, 64.55]],
  vl: [[-24.1, 64.3], [-20.5, 65.35]],   // Borgarfjörður, Mýrar, Snæfellsnes og Dalir
};
const TIER_ZOOM = [0, 6.6, 7.8];   // aðdráttur sem þarf til að sýna stöðvar af hverju þrepi
const LAYERS_KEY = 'vedur.kort.log', VIEW_KEY = 'vedur.kort.sjonarhorn';
const LAYER_DEFS = [
  ['spa', 'Veðurspá á stöðvum', true], ['ornefni', 'Örnefni', true], ['vegir', 'Vegir', true],
  ['landslag', 'Landslag', true], ['faerd', 'Færð og vegaveður', false],
  ['umferd', 'Umferð (núna)', false], ['tjald', 'Tjaldsvæði', false], ['nordurljos', 'Norðurljósaspá', false],
];
// Litaðir veðurfletir úr spáneti (data/net.json). Aðeins einn í einu.
const FIELDS = [['', 'Enginn'], ['vindur', 'Vindur'], ['urkoma', 'Úrkoma'], ['hiti', 'Hiti'], ['sky', 'Skýjahula']];
const FIELD_KEY = 'vedur.kort.flotur';
const RAMPS = {
  hiti: { unit: '°C', title: 'Hiti', stops: [[-15, [75, 44, 145, 175]], [-8, [59, 111, 216, 165]], [-3, [127, 178, 240, 150]], [0, [220, 238, 246, 140]],
    [3, [246, 239, 181, 140]], [8, [245, 199, 106, 150]], [13, [239, 143, 61, 165]], [20, [212, 72, 43, 175]]] },
  urkoma: { unit: 'mm/klst', title: 'Úrkoma', stops: [[0.05, [190, 235, 170, 0]], [0.1, [185, 232, 165, 120]], [0.5, [140, 214, 120, 155]], [1, [63, 181, 74, 175]],
    [2, [30, 143, 110, 185]], [4, [43, 183, 209, 195]], [8, [42, 100, 214, 205]], [15, [138, 60, 201, 215]]] },
  // Vindur: sami litakvarði og á vindkortum Veðurstofunnar – grænt upp í 8 m/s, blágrænt 8–14, fjólublátt 16–22, bleikt/rautt yfir 24.
  vindur: { unit: 'm/s', title: 'Vindur', stops: [[0, [240, 246, 230, 60]], [2, [218, 234, 160, 150]], [4, [195, 218, 110, 175]], [6, [160, 192, 72, 190]],
    [8, [175, 236, 242, 200]], [10, [112, 214, 226, 210]], [12, [48, 176, 192, 215]], [14, [22, 132, 142, 220]],
    [16, [204, 176, 242, 222]], [18, [172, 124, 232, 226]], [20, [140, 72, 212, 230]], [22, [102, 34, 172, 234]],
    [25, [232, 64, 142, 238]], [30, [204, 22, 42, 242]]] },
  // Skýjahula í fjólubláum lit svo hún sjáist vel á ljósu kortinu; heiðskírt er gegnsætt.
  sky: { unit: '%', title: 'Skýjahula', stops: [[10, [88, 70, 150, 0]], [30, [88, 70, 150, 45]], [55, [92, 74, 152, 105]], [80, [96, 80, 150, 150]], [100, [100, 88, 148, 185]]] },
  // Sól og ský (Útilega): heiðskírt gult, skýjað grátt. Reiknað úr skýjahulunni.
  sol: { unit: '% skýjahula', title: 'Sól og ský', src: 'sky', stops: [[0, [255, 196, 30, 175]], [25, [255, 212, 80, 140]], [50, [236, 232, 205, 50]],
    [75, [150, 156, 168, 105]], [100, [112, 118, 132, 155]]] },
};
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
layers.vegavedur = false;   // vegaveður er nú sýnt með færðinni (mús yfir veg)

let field = '';
try { field = localStorage.getItem(FIELD_KEY) || ''; } catch {}
if (!RAMPS[field]) field = '';

let map = null, mapReady = false, libPromise = null;
const forecasts = {};                 // stöð -> { tími(ms): röð }
const fetched = new Set(), inflight = new Set();
let times = [], idx = 0, atime = null, fetchedAt = 0, vgInfo = { faerd: null, vedur: null, umferd: null }, newerRun = false;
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
  // Haldið er í valinn tíma nema hann sé liðinn; þá er farið á „núna“.
  idx = keep && keep >= Date.now() - HOUR && times.includes(keep) ? times.indexOf(keep) : nowIndex();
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
  renderField();
  if (layers.nordurljos) renderAurora();
  if (layers.tjald && map?.getSource('tjald')) map.getSource('tjald').setData(campCollection());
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
// Tími gagna, með viðvörun ef þau eru eldri en `maxMin` mínútna (t.d. ef sjálfvirka sóknin á GitHub hefur tafist).
function stamp(iso, maxMin) {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '—';
  const d = new Date(ms), age = (Date.now() - ms) / 60e3;
  let s = `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
  if (age > 20 * 60) s = `${d.getUTCDate()}. ${MONTHS[d.getUTCMonth()]} ${s}`;
  if (age > maxMin) s += ` <span class="stale">⚠ ${age < 120 ? Math.round(age) + ' mín.' : Math.round(age / 60) + ' klst.'} gamalt</span>`;
  return s;
}
function updateStatus() {
  const parts = [];
  if (atime) parts.push(`Staðaspá Veðurstofunnar gerð ${fmtDay(atime)} kl. ${pad(new Date(atime).getUTCHours())}:00`);
  if (layers.faerd && vgInfo.faerd) parts.push(`færð sótt ${stamp(vgInfo.faerd, 45)}`);
  if (layers.vegavedur && vgInfo.vedur) parts.push(`vegaveður sótt ${stamp(vgInfo.vedur, 45)}`);
  if (layers.umferd && vgInfo.umferd) parts.push(`umferð sótt ${stamp(vgInfo.umferd, 45)}`);
  $('stadStatus').innerHTML = parts.join(' · ');   // aðeins okkar eigin texti (tímar og föst orð)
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
  // Smellur á tóman stað lokar upplýsingaspjaldinu (á litlum skjá)
  map.on('click', e => {
    const ids = ['vv-hit', 'umf-hit', 'faerd-hit', 'tjald'].filter(id => map.getLayer(id) && map.getLayoutProperty(id, 'visibility') !== 'none');
    if (!ids.length || !map.queryRenderedFeatures(e.point, { layers: ids }).length) hideSheet();
  });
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
  if (layers.faerd) ensureFaerd();
  else {
    for (const id of ['faerd', 'faerd-hit', 'faerd-st', 'faerd-st-in']) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'none');
    document.querySelectorAll('.faerd-pop').forEach(n => n.remove());
  }
  if (layers.vegavedur) ensureVegavedur();
  else {
    for (const id of ['vv-dot', 'vv-hit']) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'none');
    document.querySelectorAll('.vv-pop').forEach(n => n.remove());
    hideSheet();
  }
  if (layers.umferd) ensureUmferd();
  else {
    for (const id of UMF_LAYERS) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'none');
    document.querySelectorAll('.umf-pop').forEach(n => n.remove());
    hideSheet();
  }
  $('faerdLegend').hidden = !layers.faerd;
  $('umfLegend').hidden = !layers.umferd;
  renderCamps();
  if (map.getLayer('umf-line')) map.setPaintProperty('umf-line', 'line-offset', layers.faerd ? ['interpolate', ['linear'], ['zoom'], 5, 2, 11, 5] : 0);
  declutter();
  updateStatus();
  renderField();
  renderAurora();
}

async function getData(name) {
  const r = await fetch(`data/${name}?t=${Math.floor(Date.now() / 3e5)}`);
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}

let faerdLoading = null;
async function ensureFaerd() {
  if (map.getLayer('faerd')) { for (const id of ['faerd', 'faerd-hit', 'faerd-st', 'faerd-st-in']) map.setLayoutProperty(id, 'visibility', 'visible'); return; }
  if (faerdLoading) return faerdLoading;
  faerdLoading = (async () => {
    try {
      const data = await getData('faerd.json');
      vgInfo.faerd = data.sott || null;
      faerdAt = Date.now();
      loadVvSaga();
      ensureGrid();   // spá fyrir veðurstöðvar (hiti og vindur næstu 2 daga)
      const firstSymbol = map.getStyle().layers.find(l => l.type === 'symbol')?.id;
      map.addSource('faerd', { type: 'geojson', data, attribution: 'Færð: <a href="https://umferdin.is">Vegagerðin</a>' });
      map.addLayer({ id: 'faerd', type: 'line', source: 'faerd', layout: { 'line-cap': 'round', 'line-join': 'round', visibility: layers.faerd ? 'visible' : 'none' },
        paint: {
          'line-color': ['match', ['get', 'astand'], ...FAERD.flatMap(([k, , c]) => [k, c]), '#ced4da'],
          'line-width': ['interpolate', ['linear'], ['zoom'], 5, 1.6, 8, 3, 11, 5],
        } }, firstSymbol);
      // Breiðari, ósýnileg lína svo auðvelt sé að hitta veginn; tákn sýnir hvar veðurstöðvar kaflans eru.
      map.addLayer({ id: 'faerd-hit', type: 'line', source: 'faerd', paint: { 'line-width': 16, 'line-opacity': 0 } });
      map.addSource('faerd-st', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addLayer({ id: 'faerd-st', type: 'circle', source: 'faerd-st', paint: {
        'circle-radius': 7, 'circle-color': '#fff', 'circle-stroke-color': '#20262e', 'circle-stroke-width': 3 } });
      map.addLayer({ id: 'faerd-st-in', type: 'circle', source: 'faerd-st', paint: { 'circle-radius': 2.5, 'circle-color': '#20262e' } });
      const pop = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 10, className: 'vv-pop faerd-pop', maxWidth: '290px' });
      const markStations = list => map.getSource('faerd-st')?.setData({ type: 'FeatureCollection',
        features: list.map(s => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [s.lon, s.lat] }, properties: {} })) });
      // Mús yfir veg: stuttur kubbur. Smellur: ítarlegt spjald með grafi (hægra megin í tölvu, neðst í síma).
      const showFaerd = (e, full) => {
        const p = e.features[0].properties;
        let st = [];
        try { st = typeof p.vedur === 'string' ? JSON.parse(p.vedur) : (p.vedur || []); } catch {}
        markStations(st);
        showInfo(pop, e.lngLat, faerdHtml(p, st, full), full);
      };
      const umfFirst = e => map.getLayer('umf-hit') && map.getLayoutProperty('umf-hit', 'visibility') !== 'none'
        && map.queryRenderedFeatures(e.point, { layers: ['umf-hit'] }).length;   // umferðarlína gengur fyrir þar sem báðar eru
      map.on('mousemove', 'faerd-hit', e => {
        map.getCanvas().style.cursor = 'pointer';
        if (!useSheet() && $('infoSheet').hidden && !umfFirst(e)) showFaerd(e, false);
      });
      map.on('mouseleave', 'faerd-hit', () => { map.getCanvas().style.cursor = ''; pop.remove(); markStations([]); });
      map.on('click', e => {
        const f = map.getLayoutProperty('faerd-hit', 'visibility') !== 'none' ? map.queryRenderedFeatures(e.point, { layers: ['faerd-hit'] }) : [];
        if (f.length && !umfFirst(e)) showFaerd({ features: f, lngLat: e.lngLat }, true);
        else { pop.remove(); markStations([]); }
      });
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

let vvLoading = null, faerdAt = 0, vvAt = 0, gridAt = 0;
const vvCollection = data => ({ type: 'FeatureCollection', features: data.stodvar.filter(s => s.vindur !== null || s.hiti !== null).map(s => ({
  type: 'Feature', geometry: { type: 'Point', coordinates: [s.lon, s.lat] },
  properties: { ...s, g: s.hvida ?? s.vindur ?? 0 } })) });

// Uppfærir öll gögn kortsins þegar komið er aftur að síðunni eða hún hefur staðið opin lengi:
// staðaspár eftir 30 mín., færð og vegaveður eftir 15 mín., veðurfletir eftir 30 mín., norðurljós eftir klst.
let refreshing = false;
async function refreshAll() {
  if (refreshing || document.hidden || $('view-stadaspa').hidden) return;
  refreshing = true;
  try {
    const now = Date.now();
    if (times.length && now - fetchedAt > 30 * 60e3) await loadForecasts(true);
    else if (times.length && times[idx] < now - HOUR) show(nowIndex());   // valinn tími liðinn: fara á „núna“
    if (!mapReady) return;
    if (map.getSource('faerd') && now - faerdAt > 15 * 60e3) {
      try { const d = await getData('faerd.json'); map.getSource('faerd').setData(d); vgInfo.faerd = d.sott || null; faerdAt = now; loadVvSaga(); } catch {}
    }
    if (map.getSource('vegavedur') && now - vvAt > 15 * 60e3) {
      try { const d = await getData('vegavedur.json'); map.getSource('vegavedur').setData(vvCollection(d)); vgInfo.vedur = d.sott || null; vvAt = now; } catch {}
    }
    if (grid && now - gridAt > 30 * 60e3) { grid = null; frameCache.clear(); renderField(); }
    if (map.getSource('umferd') && now - umfAt > 15 * 60e3) {
      try { const d = await getData('umferd.json'); if (d.features) map.getSource('umferd').setData(umfCollection(d)); vgInfo.umferd = d.sott || null; umfAt = now; getData('umferd_saga.json').then(s => { umfSaga = s; }).catch(() => {}); } catch {}
    }
    if (aurora && now - auroraAt > 60 * 60e3) { aurora = null; renderAurora(); }
    updateStatus();
  } finally {
    refreshing = false;
  }
}
document.addEventListener('visibilitychange', refreshAll);
setInterval(refreshAll, 5 * 60e3);
async function ensureVegavedur() {
  if (map.getLayer('vv-dot')) { for (const id of ['vv-dot', 'vv-hit']) map.setLayoutProperty(id, 'visibility', 'visible'); return; }
  if (vvLoading) return vvLoading;
  vvLoading = (async () => {
    try {
      const data = await getData('vegavedur.json');
      vgInfo.vedur = data.sott || null;
      vvAt = Date.now();
      const fc = vvCollection(data);
      map.addSource('vegavedur', { type: 'geojson', data: fc, attribution: 'Vegaveður: <a href="https://umferdin.is">Vegagerðin</a>' });
      map.addLayer({ id: 'vv-dot', type: 'circle', source: 'vegavedur', paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, 3.5, 10, 6],
        'circle-color': ['step', ['get', 'g'], '#2f9e44', 15, '#f59f00', 20, '#f76707', 25, '#e03131', 30, '#862e9c'],
        'circle-stroke-color': '#fff', 'circle-stroke-width': 1.2 } });
      // Ósýnilegur, stærri hringur svo auðvelt sé að hitta punktinn með mús eða fingri.
      map.addLayer({ id: 'vv-hit', type: 'circle', source: 'vegavedur', paint: { 'circle-radius': 13, 'circle-opacity': 0 } });
      // Kubbur með gildum birtist þegar músin fer yfir punkt (eða við snertingu í síma).
      const pop = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 12, className: 'vv-pop', maxWidth: '260px' });
      const showPop = e => { const f = e.features[0]; showInfo(pop, f.geometry.coordinates, vvHtml(f.properties)); };
      map.on('mousemove', 'vv-hit', e => { map.getCanvas().style.cursor = 'pointer'; if (!useSheet()) showPop(e); });
      map.on('mouseleave', 'vv-hit', () => { map.getCanvas().style.cursor = ''; pop.remove(); });
      map.on('click', e => {
        const f = map.getLayer('vv-hit') && map.getLayoutProperty('vv-hit', 'visibility') !== 'none'
          ? map.queryRenderedFeatures(e.point, { layers: ['vv-hit'] }) : [];
        if (f.length) showPop({ features: f }); else pop.remove();
      });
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

// ---------- Litaðir veðurfletir ----------
let grid = null, gridLoading = null;
const frameCache = new Map();
async function ensureGrid() {
  if (grid) return grid;
  if (!gridLoading) gridLoading = getData('net.json').then(g => {
    g.timeMs = g.times.map(t => Date.parse(t));
    gridAt = Date.now();
    return (grid = g);
  }).catch(() => null).finally(() => { gridLoading = null; });
  return gridLoading;
}
function gridFrame(name, gi) {
  const key = name + gi;
  if (!frameCache.has(key)) {
    const bin = atob(grid.vars[name][gi]), a = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i);
    frameCache.set(key, a);
  }
  return frameCache.get(key);
}
function rampColor(stops, v) {
  if (v <= stops[0][0]) return stops[0][1];
  for (let i = 1; i < stops.length; i++) {
    if (v <= stops[i][0]) {
      const [v0, c0] = stops[i - 1], [v1, c1] = stops[i], f = (v - v0) / (v1 - v0);
      return [0, 1, 2, 3].map(j => c0[j] + (c1[j] - c0[j]) * f);
    }
  }
  return stops[stops.length - 1][1];
}
const mercY = lat => Math.log(Math.tan(Math.PI / 4 + lat * rad / 2));
const invMercY = y => (2 * Math.atan(Math.exp(y)) - Math.PI / 2) / rad;
// Teiknar reglulegt breiddar/lengdar-net sem mynd í Mercator-vörpun kortsins, með tvílínulegri brúun.
function rasterize(g, values, scaleFn, stops, S = 8) {
  const W = (g.nlon - 1) * S, H = (g.nlat - 1) * S;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d'), img = ctx.createImageData(W, H);
  const latN = g.lat0 + (g.nlat - 1) * g.dlat, yN = mercY(latN), yS = mercY(g.lat0);
  const val = (i, k) => { const b = values[i * g.nlon + k]; return b === 255 ? NaN : scaleFn(b); };
  for (let py = 0; py < H; py++) {
    const lat = invMercY(yN + (yS - yN) * (py + 0.5) / H);
    const fi = Math.min(g.nlat - 1.0001, Math.max(0, (lat - g.lat0) / g.dlat)), i0 = Math.floor(fi), ti = fi - i0;
    for (let px = 0; px < W; px++) {
      const fk = Math.min(g.nlon - 1.0001, (px + 0.5) / S), k0 = Math.floor(fk), tk = fk - k0;
      const v = (val(i0, k0) * (1 - tk) + val(i0, k0 + 1) * tk) * (1 - ti) + (val(i0 + 1, k0) * (1 - tk) + val(i0 + 1, k0 + 1) * tk) * ti;
      if (Number.isNaN(v)) continue;
      const c = rampColor(stops, v), o = (py * W + px) * 4;
      img.data[o] = c[0]; img.data[o + 1] = c[1]; img.data[o + 2] = c[2]; img.data[o + 3] = c[3];
    }
  }
  ctx.putImageData(img, 0, 0);
  return { url: canvas.toDataURL(), coordinates: [[g.lon0, latN], [g.lon0 + (g.nlon - 1) * g.dlon, latN], [g.lon0 + (g.nlon - 1) * g.dlon, g.lat0], [g.lon0, g.lat0]] };
}
function setImageLayer(id, image, opacity) {
  if (map.getSource(id)) { map.getSource(id).updateImage(image); map.setLayoutProperty(id, 'visibility', 'visible'); return; }
  const firstSymbol = map.getStyle().layers.find(l => l.type === 'symbol')?.id;
  // Röð: norðurljós neðst, veðurflötur (t.d. ský) ofan á þeim, síðan færð og örnefni.
  const before = id === 'nordurljos' ? (map.getLayer('flotur') ? 'flotur' : map.getLayer('faerd') ? 'faerd' : firstSymbol)
    : (map.getLayer('faerd') ? 'faerd' : firstSymbol);
  map.addSource(id, { type: 'image', ...image });
  map.addLayer({ id, type: 'raster', source: id, paint: { 'raster-opacity': opacity, 'raster-resampling': 'linear', 'raster-fade-duration': 0 } }, before);
}
function hideLayer(...ids) { for (const id of ids) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'none'); }

function windArrowImage() {
  const c = document.createElement('canvas'); c.width = c.height = 32;
  const x = c.getContext('2d');
  x.translate(16, 16); x.strokeStyle = 'rgba(20,28,38,.85)'; x.fillStyle = 'rgba(20,28,38,.85)'; x.lineWidth = 2.2; x.lineCap = 'round';
  x.beginPath(); x.moveTo(0, 11); x.lineTo(0, -8); x.stroke();
  x.beginPath(); x.moveTo(0, -13); x.lineTo(-5, -5); x.lineTo(5, -5); x.closePath(); x.fill();
  return x.getImageData(0, 0, 32, 32);
}

let fieldBusy = false, fieldPending = false;
async function renderField() {
  if (!mapReady) return;
  const legend = $('fieldLegend');
  if (!field) { hideLayer('flotur', 'flotur-orvar'); legend.hidden = true; return; }
  if (fieldBusy) { fieldPending = true; return; }
  fieldBusy = true;
  try {
    const g = await ensureGrid();
    const ramp = RAMPS[field];
    if (!g) { hideLayer('flotur', 'flotur-orvar'); showLegend(ramp, 'Veðurfletir eru ekki tiltækir í augnablikinu.'); return; }
    const t = times[idx] ?? Date.now();
    let gi = -1, best = Infinity;
    g.timeMs.forEach((gt, i) => { const d = Math.abs(gt - t); if (d < best) { best = d; gi = i; } });
    // Eftir HARMONIE eru rammar á 3–6 klst. fresti (ECMWF), svo næsti rammi innan 3 klst. er notaður.
    if (gi < 0 || best > 3.1 * HOUR) {
      hideLayer('flotur', 'flotur-orvar');
      showLegend(ramp, t > g.timeMs[g.timeMs.length - 1]
        ? `Flöturinn nær aðeins til ${fmtTime(g.timeMs[g.timeMs.length - 1])}.` : 'Enginn flötur fyrir þennan tíma.');
      return;
    }
    const [scale, offset] = g.scale[field];
    setImageLayer('flotur', rasterize(g, gridFrame(field, gi), b => (b - offset) / scale, ramp.stops), field === 'sky' || field === 'vindur' ? 1 : 0.85);
    if (field === 'vindur') renderArrows(g, gi); else hideLayer('flotur-orvar');
    const model = g.models?.[gi] || 'HARMONIE';
    const age = (Date.now() - Date.parse(g.sott)) / HOUR;
    showLegend(ramp, `${model === 'HARMONIE' ? 'HARMONIE (DMI, 2 km)' : 'ECMWF (9 km)'} · ${fmtTime(g.timeMs[gi])}` +
      (age > 6 ? ` · ⚠ spánet sótt fyrir ${Math.round(age)} klst.` : ''));
  } finally {
    fieldBusy = false;
    if (fieldPending) { fieldPending = false; renderField(); }
  }
}
function renderArrows(g, gi) {
  const spd = gridFrame('vindur', gi), dir = gridFrame('att', gi), [ss, so] = g.scale.vindur, [ds, dso] = g.scale.att;
  const feats = [];
  for (let i = 1; i < g.nlat; i += 3) for (let k = 1; k < g.nlon; k += 3) {
    const s = spd[i * g.nlon + k], d = dir[i * g.nlon + k];
    if (s === 255 || d === 255) continue;
    feats.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [g.lon0 + k * g.dlon, g.lat0 + i * g.dlat] },
      properties: { rot: ((d - dso) / ds + 180) % 360, s: (s - so) / ss } });
  }
  const data = { type: 'FeatureCollection', features: feats };
  if (map.getSource('orvar')) { map.getSource('orvar').setData(data); map.setLayoutProperty('flotur-orvar', 'visibility', 'visible'); return; }
  if (!map.hasImage('vindor')) map.addImage('vindor', windArrowImage());
  map.addSource('orvar', { type: 'geojson', data });
  const firstSymbol = map.getStyle().layers.find(l => l.type === 'symbol')?.id;
  map.addLayer({ id: 'flotur-orvar', type: 'symbol', source: 'orvar', layout: {
    'icon-image': 'vindor', 'icon-rotate': ['get', 'rot'], 'icon-rotation-alignment': 'map', 'icon-allow-overlap': true, 'icon-ignore-placement': true,
    'icon-size': ['interpolate', ['linear'], ['get', 's'], 0, 0.45, 10, 0.7, 25, 1] },
    paint: { 'icon-opacity': 0.55 } }, firstSymbol);
}
function showLegend(ramp, note) {
  const legend = $('fieldLegend');
  legend.innerHTML = legendHtml(ramp, note);
  legend.hidden = false;
}
function legendHtml(ramp, note) {
  const stops = ramp.stops.filter(s => s[1][3] > 0 || s === ramp.stops[ramp.stops.length - 1]);
  const grad = stops.map((s, i) => `rgba(${s[1][0]},${s[1][1]},${s[1][2]},${Math.max(0.35, s[1][3] / 255)}) ${(i / (stops.length - 1) * 100).toFixed(0)}%`).join(',');
  // Kvarðinn sýnir öll litaskil, staðsett í réttu hlutfalli.
  const lo = stops[0][0], hi = stops[stops.length - 1][0];
  const grad2 = stops.map(s => `rgba(${s[1][0]},${s[1][1]},${s[1][2]},${Math.max(0.35, s[1][3] / 255)}) ${((s[0] - lo) / (hi - lo) * 100).toFixed(0)}%`).join(',');
  // Ef litaskil eru mörg er aðeins önnur hver tala sýnd svo þær skarist ekki.
  const every = stops.length > 8 ? 2 : 1;
  const labels = stops.map((s, i) => (i % every && i !== stops.length - 1) ? ''
    : `<span style="left:${((s[0] - lo) / (hi - lo) * 100).toFixed(1)}%">${fmt(s[0], 1)}${i === stops.length - 1 ? '+' : ''}</span>`).join('');
  return `<div class="fl-title">${ramp.title} <small>(${ramp.unit})</small></div>` +
    `<div class="fl-bar" style="background:linear-gradient(90deg,${grad2 || grad})"></div>` +
    `<div class="fl-lbl">${labels}</div><div class="fl-note">${esc(note)}</div>`;
}
// Mynd af veðurfleti fyrir annað kort (Útilega)
function fieldImage(name, gi) {
  const ramp = RAMPS[name], v = ramp.src || name, [scale, offset] = grid.scale[v];
  return rasterize(grid, gridFrame(v, gi), b => (b - offset) / scale, ramp.stops);
}
const fmtTime = ms => { const d = new Date(ms); return `${WEEKDAYS[d.getUTCDay()].toLowerCase()}. ${d.getUTCDate()}. ${MONTHS[d.getUTCMonth()]} kl. ${pad(d.getUTCHours())}:00`; };

// ---------- Norðurljós (NOAA SWPC) ----------
// Norðurljósaspá eins og hjá Veðurstofunni: virkni á kvarðanum 0–9 fyrir valinn tíma + skýjahula á kortinu.
// Virkni: 3 daga Kp-spá NOAA (3 klst. bil); lengra fram: 27 daga horfur NOAA (hæsta Kp dagsins).
let aurora = null, auroraLoading = null, auroraAt = 0;
async function ensureAurora() {
  if (aurora) return aurora;
  if (!auroraLoading) auroraLoading = (async () => {
    const [kp, outlook] = await Promise.all([
      fetch('https://services.swpc.noaa.gov/products/noaa-planetary-k-index-forecast.json', { cache: 'no-store' }).then(r => r.json()).catch(() => []),
      fetch('https://services.swpc.noaa.gov/text/27-day-outlook.txt', { cache: 'no-store' }).then(r => r.text()).catch(() => ''),
    ]);
    const rows = (Array.isArray(kp) ? kp : []).map(r => Array.isArray(r) ? { time_tag: r[0], kp: +r[1], observed: r[2] } : r)
      .filter(r => r && r.time_tag && Number.isFinite(+r.kp)).map(r => ({ t: Date.parse(r.time_tag + 'Z'), kp: +r.kp, obs: r.observed }));
    const daily = {};   // 'YYYY-MM-DD' -> hæsta Kp dagsins
    const MON = { Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06', Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12' };
    for (const line of outlook.split('\n')) {
      const m = line.match(/^(\d{4}) (\w{3}) (\d{2})\s+\d+\s+\d+\s+(\d+)/);
      if (m && MON[m[2]]) daily[`${m[1]}-${MON[m[2]]}-${m[3]}`] = +m[4];
    }
    if (!rows.length && !Object.keys(daily).length) throw new Error('engin gögn');
    auroraAt = Date.now();
    return (aurora = { kp: rows, daily });
  })().catch(() => null).finally(() => { auroraLoading = null; });
  return auroraLoading;
}
const KP_LEVELS = [[3, 'Lítil virkni'], [5, 'Meðalvirkni'], [7, 'Mikil virkni'], [10, 'Mjög mikil virkni']];
async function renderAurora() {
  if (!mapReady) return;
  const badge = $('kpBadge');
  if (!layers.nordurljos) { badge.hidden = true; return; }
  const a = await ensureAurora();
  if (!a) { badge.hidden = false; badge.textContent = 'Norðurljósaspá NOAA er ekki tiltæk í augnablikinu.'; return; }
  const t = times[idx] ?? Date.now();
  const last = a.kp[a.kp.length - 1];
  let kp = null, source = '';
  if (last && t >= a.kp[0].t && t < last.t + 3 * HOUR) {
    const row = a.kp.filter(r => r.t <= t).pop();
    kp = row.kp; source = row.obs === 'observed' ? 'mælt (NOAA)' : 'spá NOAA';
  } else {
    const d = new Date(t).toISOString().slice(0, 10);
    if (a.daily[d] != null) { kp = a.daily[d]; source = 'langtímahorfur NOAA – hæsta gildi dagsins'; }
  }
  const dark = !sunUp(64.9, -19, t);
  const d = new Date(t);
  const head = `${WEEKDAYS_LONG[d.getUTCDay()]} kl. ${pad(d.getUTCHours())}:00`;
  if (kp == null) {
    badge.innerHTML = `<div class="kp-head">Norðurljós · ${head}</div><small>Engin spá um norðurljós nær til þessa tíma.</small>`;
  } else {
    const k = Math.max(0, Math.min(9, Math.round(kp)));
    const label = KP_LEVELS.find(([max]) => k < max)[1];
    const scale = Array.from({ length: 10 }, (_, i) => `<span class="${i === k ? 'on' : ''}">${i}</span>`).join('');
    badge.innerHTML = `<div class="kp-head">Spá um norðurljós · ${head}</div><div class="kp-scale">${scale}</div>` +
      `<div class="kp-label">${label}</div>` +
      `<small>${dark ? '🌙 Dimmt' : '☀️ Bjart – norðurljós sjást ekki'} · ${field === 'sky' ? 'fjólublátt á korti = skýjað' : 'veldu skýjahulu til að sjá hvar heiðskírt er'}` +
      `<br>Kp ${fmt(kp, 1)}, ${source}</small>`;
  }
  badge.hidden = false;
}

// ---------- Birting upplýsinga: fljótandi kubbur eða spjald neðst á litlum skjá ----------
const useSheet = () => { const c = map?.getContainer(); return !!c && (c.clientWidth < 640 || c.clientHeight < 480); };
function showInfo(pop, lngLat, html, sheet = false) {
  if (sheet || useSheet()) {
    pop.remove();
    $('infoSheetBody').innerHTML = html;
    $('infoSheet').hidden = false;
  } else {
    $('infoSheet').hidden = true;
    pop.setLngLat(lngLat).setHTML(html).addTo(map);
  }
}
function hideSheet() {
  $('infoSheet').hidden = true;
  map?.getSource('faerd-st')?.setData({ type: 'FeatureCollection', features: [] });
}

// ---------- Umferð (talningar Vegagerðarinnar, litaðir vegkaflar) ----------
let umfLoading = null, umfAt = 0, umfSaga = null;
const UMF_LAYERS = ['umf-line', 'umf-hit'];
// Eiginleikar í GeoJSON á korti verða að vera einföld gildi, svo talningastaðirnir eru geymdir sem JSON-strengur.
const umfCollection = data => ({ type: 'FeatureCollection', features: (data.features || []).map(f => ({
  type: 'Feature', geometry: f.geometry,
  properties: { vegur: f.properties.vegur || '', klst: f.properties.klst ?? -1, teljarar: JSON.stringify(f.properties.teljarar || []) } })) });
async function ensureUmferd() {
  if (map.getLayer('umf-line')) { for (const id of UMF_LAYERS) map.setLayoutProperty(id, 'visibility', 'visible'); return; }
  if (umfLoading) return umfLoading;
  umfLoading = (async () => {
    try {
      const data = await getData('umferd.json');
      if (!data.features) throw new Error('eldra snið');
      vgInfo.umferd = data.sott || null;
      getData('umferd_saga.json').then(s => { umfSaga = s; }).catch(() => {});
      umfAt = Date.now();
      const firstSymbol = map.getStyle().layers.find(l => l.type === 'symbol')?.id;
      map.addSource('umferd', { type: 'geojson', data: umfCollection(data), attribution: 'Umferð: <a href="https://umferdin.is">Vegagerðin</a>' });
      // Vegur litaður eftir bílum á klst.: ljósblátt (lítil umferð) → dökkblátt → fjólublátt → vínrautt (mikil). Óvirkur teljari: grár.
      map.addLayer({ id: 'umf-line', type: 'line', source: 'umferd', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: {
        'line-color': ['case', ['<', ['get', 'klst'], 0], '#b8bec7',
          ['step', ['get', 'klst'], '#9ec5ea', 60, '#5b9bd8', 300, '#2f63c4', 1000, '#5b34b0', 2500, '#a01d72']],
        'line-width': ['interpolate', ['linear'], ['zoom'], 5, 2.2, 8, 3.5, 11, 6],
        'line-opacity': 0.9,
        // Ef færð er líka sýnd er umferðin dregin aðeins til hliðar svo báðar sjáist
        'line-offset': layers.faerd ? ['interpolate', ['linear'], ['zoom'], 5, 2, 11, 5] : 0,
      } }, firstSymbol);
      map.addLayer({ id: 'umf-hit', type: 'line', source: 'umferd', paint: { 'line-width': 16, 'line-opacity': 0 } });
      const pop = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 10, className: 'vv-pop umf-pop', maxWidth: '290px' });
      const showPop = (e, full) => showInfo(pop, e.lngLat, umfHtml(e.features[0].properties, full), full);
      map.on('mousemove', 'umf-hit', e => { map.getCanvas().style.cursor = 'pointer'; if (!useSheet() && $('infoSheet').hidden) showPop(e, false); });
      map.on('mouseleave', 'umf-hit', () => { map.getCanvas().style.cursor = ''; pop.remove(); });
      map.on('click', e => {
        const f = map.getLayer('umf-hit') && map.getLayoutProperty('umf-hit', 'visibility') !== 'none'
          ? map.queryRenderedFeatures(e.point, { layers: ['umf-hit'] }) : [];
        if (f.length) showPop({ features: f, lngLat: e.lngLat }, true); else pop.remove();
      });
    } catch (e) {
      vgInfo.umferd = null;
      $('stadStatus').textContent = 'Umferðargögn eru ekki tiltæk í augnablikinu.';
    } finally {
      umfLoading = null;
      updateStatus();
    }
  })();
  return umfLoading;
}
// Kubbur fyrir vegkafla: bílar á klst. núna á hverjum talningastað, stefnur og súlurit síðustu 7 daga.
function umfHtml(p, full = true) {
  let teljarar = [];
  try { teljarar = JSON.parse(p.teljarar); } catch {}
  let html = `<div class="vv-meta" style="border:0;margin:0;padding:0"><strong>${esc(p.vegur)}</strong></div>`;
  const active = teljarar.filter(t => t.klst != null).sort((a, b) => b.klst - a.klst);
  const main = active[0] || teljarar[0];
  if (!active.length) html += `<div class="umf-off">Teljarinn á þessum kafla hefur ekki sent gögn nýlega.</div>`;
  else {
    // Fjölfarnasti teljarinn í smáatriðum, í þéttu formi
    const att = (main.att || []).filter(a => a.virkur);
    const dirs = att.map(a => `${esc((a.stefna || '').replace(/^Til /, ''))} ${a.m15 ?? '—'}`).join(' · ');
    const speeds = att.map(a => a.hradi).filter(v => v != null);
    const today = att.map(a => a.idag).filter(v => v != null);
    html += `<div class="vv-row" style="margin-top:3px">${thousands(main.klst)} <small style="font-size:12.5px;font-weight:600">bílar/klst · ${esc(main.nafn)}</small></div>`;
    html += `<div class="umf-dir">${dirs} á 15 mín.${speeds.length ? ` · ${Math.round(speeds.reduce((x, y) => x + y, 0) / speeds.length)} km/klst` : ''}` +
      `${today.length ? ` · ${thousands(today.reduce((x, y) => x + y, 0))} í dag` : ''}</div>`;
    // Aðrir teljarar á sama kafla: ein lína
    if (active.length > 1) html += `<div class="umf-dir">Einnig: ${active.slice(1).map(t => `${esc(t.nafn)} <b>${thousands(t.klst)}</b>`).join(' · ')} bílar/klst</div>`;
  }
  // Línugraf: umferð á klst. í dag, í gær og sama vikudag fyrir viku (sem bendir til þess sem búast má við næstu klst.)
  if (main && full) html += umfChart(main);
  if (main && !full) html += `<div class="umf-hint" style="font-weight:500">Smelltu á veginn til að sjá umferð dagsins á grafi.</div>`;
  const t = Date.parse(main?.timi);
  if (Number.isFinite(t)) html += `<div class="vv-meta">Talið til ${pad(new Date(t).getUTCHours())}:${pad(new Date(t).getUTCMinutes())} · Vegagerðin</div>`;
  return html;
}

function umfChart(teljari) {
  const ids = (teljari.ids || []).map(String).filter(id => umfSaga?.ids?.[id]);
  if (!ids.length) return umfSaga ? '' : '<div class="umf-week"><small>Sæki umferðarsögu…</small></div>';
  const iso = ms => new Date(ms).toISOString().slice(0, 10);
  const now = Date.now(), today = iso(now), hourNow = new Date(now).getUTCHours();
  const series = day => Array.from({ length: 24 }, (_, h) => {
    const vals = ids.map(id => umfSaga.ids[id]?.[day]?.[h]).filter(v => v != null);
    return vals.length ? vals.reduce((x, y) => x + y, 0) : null;
  });
  const lastWeekDay = iso(now - 7 * 864e5), yesterday = iso(now - 864e5);
  // Aðeins fulltaldir klukkutímar: þeir sem voru liðnir þegar sagan var sótt
  const sott = Date.parse(umfSaga.sott), lastFull = iso(sott) === today ? new Date(sott).getUTCHours() : hourNow;
  const sToday = series(today).map((v, h) => h < Math.min(hourNow, lastFull) ? v : null);
  const sWeek = series(lastWeekDay), sYest = series(yesterday);
  const all = [...sToday, ...sWeek, ...sYest].filter(v => v != null);
  if (!all.length) return '';
  const max = Math.max(10, ...all);
  const W = 260, H = 92, L = 30, R = 6, T = 6, B = 16, x = h => L + h * (W - L - R) / 23, y = v => T + (H - T - B) * (1 - v / max);
  const path = s => { let d = '', pen = false; s.forEach((v, h) => { if (v == null) { pen = false; return; } d += (pen ? 'L' : 'M') + x(h).toFixed(1) + ' ' + y(v).toFixed(1); pen = true; }); return d; };
  const wd = ms => WEEKDAYS[new Date(ms).getUTCDay()];
  let svg = `<svg class="umf-chart" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">`;
  for (const f of [0, 0.5, 1]) svg += `<line x1="${L}" x2="${W - R}" y1="${y(max * f)}" y2="${y(max * f)}" stroke="#e3e6ea"/><text x="${L - 3}" y="${y(max * f) + 3}" text-anchor="end">${thousands(Math.round(max * f))}</text>`;
  for (const h of [0, 6, 12, 18, 23]) svg += `<text x="${x(h)}" y="${H - 3}" text-anchor="middle">${h === 23 ? '23' : pad(h)}</text>`;
  svg += `<line x1="${x(hourNow)}" x2="${x(hourNow)}" y1="${T}" y2="${H - B}" stroke="#20262e" stroke-dasharray="2 2"/>`;
  svg += `<path d="${path(sYest)}" fill="none" stroke="#b8bec7" stroke-width="1.5"/>`;
  // Í dag fyrst, síðan vikulínan ofan á (brotalína) svo báðar sjáist þar sem þær falla saman
  svg += `<path d="${path(sToday)}" fill="none" stroke="#d9480f" stroke-width="2.6" stroke-linejoin="round"/>`;
  svg += `<path d="${path(sWeek)}" fill="none" stroke="#3b4fc4" stroke-width="2" stroke-dasharray="4 3"/></svg>`;
  // Hvers má vænta næstu 3 klst., miðað við sama dag í síðustu viku
  const next = sWeek.slice(hourNow, hourNow + 3).filter(v => v != null);
  const hint = next.length ? `Fyrir viku kl. ${pad(hourNow)}–${pad(Math.min(24, hourNow + 3))}: ${thousands(Math.min(...next))}–${thousands(Math.max(...next))} bílar/klst.` : '';
  return `<div class="umf-week"><small>Bílar á klst. · ${esc(teljari.nafn)}</small>${svg}` +
    `<div class="umf-leg"><span style="color:#d9480f">━ Í dag</span><span style="color:#5b6fd1">╍ ${wd(now - 7 * 864e5)} fyrir viku</span><span style="color:#9aa1ab">━ Í gær</span></div>` +
    (hint ? `<div class="umf-hint">${hint}</div>` : '') + '</div>';
}

// ---------- Saga og spá fyrir veðurstöðvar Vegagerðarinnar ----------
let vvSaga = null;
function loadVvSaga() { getData('vegavedur_saga.json').then(s => { vvSaga = s; }).catch(() => {}); }
// Gildi úr spánetinu á tilteknum stað (tvílínuleg brúun)
function gridValueAt(name, gi, lat, lon) {
  const g = grid, vals = gridFrame(name, gi), [sc, off] = g.scale[name];
  const fi = (lat - g.lat0) / g.dlat, fk = (lon - g.lon0) / g.dlon;
  if (fi < 0 || fk < 0 || fi > g.nlat - 1 || fk > g.nlon - 1) return null;
  const i0 = Math.min(g.nlat - 2, Math.floor(fi)), k0 = Math.min(g.nlon - 2, Math.floor(fk)), ti = fi - i0, tk = fk - k0;
  const v = (i, k) => { const b = vals[i * g.nlon + k]; return b === 255 ? NaN : (b - off) / sc; };
  const r = (v(i0, k0) * (1 - tk) + v(i0, k0 + 1) * tk) * (1 - ti) + (v(i0 + 1, k0) * (1 - tk) + v(i0 + 1, k0 + 1) * tk) * ti;
  return Number.isFinite(r) ? r : null;
}
// Graf: hiti og vindur síðustu 3 daga (mælt, heil lína) og næstu 2 daga (spá, brotalína), með 0 °C línu.
function vvChart(s) {
  const now = Date.now(), t1 = now + 48 * HOUR;
  const past = Object.entries(vvSaga?.st?.[String(s.nr)] || {}).map(([h, v]) => ({ t: Date.parse(h + ':00:00Z'), air: v[0], road: v[1], wind: v[2], gust: v[3] }))
    .filter(p => p.t >= now - 72 * HOUR && p.t <= now).sort((a, b) => a.t - b.t);
  // Nýjasta mæling (úr færðargögnunum) bætist við ef hún er ekki komin í söguna
  const mt = (() => { const m = String(s.timi || '').match(/^(\d\d)\.(\d\d)\.(\d{4}) (\d\d):(\d\d)/); return m ? Date.UTC(+m[3], +m[2] - 1, +m[1], +m[4], +m[5]) : null; })();
  if (mt && (!past.length || mt > past[past.length - 1].t + 10 * 60e3)) past.push({ t: mt, air: s.hiti, road: s.veghiti, wind: s.vindur, gust: s.hvida });
  // Kvarðinn byrjar þar sem mælingarnar byrja (að lágmarki 6 klst., að hámarki 3 dagar aftur)
  const t0 = Math.min(now - 6 * HOUR, Math.max(now - 72 * HOUR, (past[0]?.t ?? now) - HOUR));
  const fc = [];
  if (grid) grid.timeMs.forEach((t, gi) => { if (t > now - HOUR && t <= t1) fc.push({ t, air: gridValueAt('hiti', gi, s.lat, s.lon), wind: gridValueAt('vindur', gi, s.lat, s.lon) }); });
  if (!past.length && !fc.length) return grid ? '' : '<div class="umf-week"><small>Sæki spá…</small></div>';
  const W = 260, L = 26, R = 6, x = t => L + (t - t0) * (W - L - R) / (t1 - t0);
  const dots = (pts, key, y, c) => pts.filter(p => p[key] != null).map(p => `<circle cx="${x(p.t).toFixed(1)}" cy="${y(p[key]).toFixed(1)}" r="${pts.length < 4 ? 3 : 1.4}" fill="${c}"/>`).join('');
  const pathOf = (pts, key, y) => { let d = '', pen = false; pts.forEach(p => { const v = p[key]; if (v == null) { pen = false; return; } d += (pen ? 'L' : 'M') + x(p.t).toFixed(1) + ' ' + y(v).toFixed(1); pen = true; }); return d; };
  // Dagaheiti við miðnætti; fyrsti (hluta)dagurinn fær líka heiti við upphaf kvarðans
  const axisDays = (H, B) => {
    let a = '';
    const firstMid = Math.ceil(t0 / 864e5) * 864e5;
    if (x(firstMid) - L > 22) a += `<text x="${L + 2}" y="${H - 3}">${WEEKDAYS[new Date(t0).getUTCDay()]}</text>`;
    for (let t = firstMid; t <= t1; t += 864e5) a += `<line x1="${x(t)}" x2="${x(t)}" y1="4" y2="${H - B}" stroke="#e3e6ea"/><text x="${x(t) + 2}" y="${H - 3}">${WEEKDAYS[new Date(t).getUTCDay()]}</text>`;
    return a;
  };
  // Svæðismerkingar efst: mælt (vinstra megin við núna) og spá (hægra megin)
  const regions = () => `<text x="${x(now) - 3}" y="11" text-anchor="end" class="reg">◂ Mælt</text>` +
    `<text x="${x(now) + 3}" y="11" class="reg">Spá ▸</text>`;
  // Hiti
  const temps = [...past.flatMap(p => [p.air, p.road]), ...fc.map(p => p.air)].filter(v => v != null);
  const lo = Math.min(-2, Math.floor(Math.min(...temps) - 1)), hi = Math.max(2, Math.ceil(Math.max(...temps) + 1));
  const H1 = 90, B1 = 14, yT = v => 15 + (H1 - 15 - B1) * (hi - v) / (hi - lo);
  let svg = `<svg class="umf-chart" viewBox="0 0 ${W} ${H1}" width="${W}" height="${H1}">${axisDays(H1, B1)}`;
  for (const v of [lo, 0, hi]) svg += `<text x="${L - 3}" y="${yT(v) + 3}" text-anchor="end">${v}°</text>`;
  svg += `<line x1="${L}" x2="${W - R}" y1="${yT(0)}" y2="${yT(0)}" stroke="#1d5fae" stroke-width="1.2" stroke-dasharray="3 2"/>`;
  svg += `<line x1="${x(now)}" x2="${x(now)}" y1="4" y2="${H1 - B1}" stroke="#20262e" stroke-dasharray="2 2"/>`;
  svg += regions();
  svg += `<path d="${pathOf(past, 'road', yT)}" fill="none" stroke="#7048e8" stroke-width="1.6"/>`;
  svg += `<path d="${pathOf(past, 'air', yT)}" fill="none" stroke="#d0141e" stroke-width="2.2"/>`;
  svg += dots(past, 'air', yT, '#d0141e') + dots(past, 'road', yT, '#7048e8');   // veghiti ofan á svo hann sjáist
  svg += `<path d="${pathOf(fc, 'air', yT)}" fill="none" stroke="#d0141e" stroke-width="2" stroke-dasharray="4 3"/></svg>`;
  // Vindur
  const winds = [...past.flatMap(p => [p.wind, p.gust]), ...fc.map(p => p.wind)].filter(v => v != null);
  const wmax = Math.max(10, Math.ceil(Math.max(...winds, 0) / 5) * 5);
  const H2 = 58, B2 = 14, yW = v => 4 + (H2 - 4 - B2) * (1 - v / wmax);
  let svg2 = `<svg class="umf-chart" viewBox="0 0 ${W} ${H2}" width="${W}" height="${H2}">${axisDays(H2, B2)}`;
  for (const v of [0, wmax]) svg2 += `<text x="${L - 3}" y="${yW(v) + 3}" text-anchor="end">${v}</text>`;
  svg2 += `<line x1="${x(now)}" x2="${x(now)}" y1="4" y2="${H2 - B2}" stroke="#20262e" stroke-dasharray="2 2"/>`;
  svg2 += `<text x="${x(now)}" y="${H2 - 3}" text-anchor="middle" class="reg">Núna</text>`;
  svg2 += `<path d="${pathOf(past, 'gust', yW)}" fill="none" stroke="#8ccf9a" stroke-width="1.4" stroke-dasharray="1.5 2"/>`;
  svg2 += `<path d="${pathOf(past, 'wind', yW)}" fill="none" stroke="#16844a" stroke-width="2"/>`;
  svg2 += dots(past, 'wind', yW, '#16844a');
  svg2 += `<path d="${pathOf(fc, 'wind', yW)}" fill="none" stroke="#16844a" stroke-width="2" stroke-dasharray="4 3"/></svg>`;
  // Hvers má vænta: frost/hláka og mesti vindur næsta sólarhring (spá á lofthita, ekki veghita)
  const next = fc.filter(p => p.t <= now + 24 * HOUR && p.air != null);
  const cur = s.hiti != null ? s.hiti : next[0]?.air;
  const hints = [];
  if (cur != null && next.length) {
    const fmtT = t => `${WEEKDAYS[new Date(t).getUTCDay()].toLowerCase()}. kl. ${pad(new Date(t).getUTCHours())}`;
    if (cur >= 0.5) { const f = next.find(p => p.air < 0); if (f) hints.push(`❄ Spáð frosti um ${fmtT(f.t)}`); }
    else if (cur < 0) { const f = next.find(p => p.air > 0.5); hints.push(f ? `💧 Spáð hláku um ${fmtT(f.t)}` : '❄ Spáð frosti áfram næsta sólarhring'); }
    const wm = next.filter(p => p.wind != null).sort((a, b) => b.wind - a.wind)[0];
    if (wm) hints.push(`Mesti vindur næsta sólarhring: ${fmt(wm.wind)} m/s (${fmtT(wm.t)})`);
  }
  return `<div class="umf-week"><small>Hiti og vindur · síðustu 3 dagar og spá 2 daga</small>${svg}${svg2}` +
    `<div class="umf-leg"><span style="color:#d0141e">━ Lofthiti</span><span style="color:#7048e8">━ Veghiti</span><span style="color:#16844a">━ Vindur</span><span style="color:#6b7280">╍ Spá</span></div>` +
    (past.length && past[0].t > now - 60 * HOUR ? `<div class="vv-meta" style="border:0;padding:0">Mælingar ná aftur til ${WEEKDAYS[new Date(past[0].t).getUTCDay()].toLowerCase()}. kl. ${pad(new Date(past[0].t).getUTCHours())}; sagan lengist upp í 3 daga.</div>` : '') +
    (hints.length ? `<div class="umf-hint">${hints.join('<br>')}</div>` : '') + '</div>';
}

// ---------- Tjaldsvæði (OpenStreetMap) ----------
// Lag á kortinu: tjaldtákn, kubbur með aðstöðu og veðri á völdum tíma, og sía eftir hita, vindi og úrkomu.
const FAV_KEY = 'vedur.tjald.eftirlaeti', CAMP_FILTER_KEY = 'vedur.tjald.skilyrdi';
let camps = null, campsLoading = null, campInfo = null;
let campFilter = { minT: 5, maxW: 10, thurrt: false, adeinsFav: false, virkt: false };
try { Object.assign(campFilter, JSON.parse(localStorage.getItem(CAMP_FILTER_KEY)) || {}); } catch {}
const favs = new Set((() => { try { return JSON.parse(localStorage.getItem(FAV_KEY)) || []; } catch { return []; } })());
const saveFavs = () => { try { localStorage.setItem(FAV_KEY, JSON.stringify([...favs])); } catch {} };
const AREA_NAME = Object.fromEntries(AREAS);

async function ensureCamps() {
  if (camps) return camps;
  if (!campsLoading) campsLoading = getData('tjaldsvaedi.json').then(d => {
    campInfo = d;
    // Landshluti: spásvæði næstu stöðvar Veðurstofunnar
    camps = d.svaedi.map(c => {
      let best = null, bd = Infinity;
      for (const s of STATIONS) { const dd = (s.lat - c.lat) ** 2 + ((s.lon - c.lon) * 0.43) ** 2; if (dd < bd) { bd = dd; best = s; } }
      const nafn = c.nafn === 'Tjaldsvæði' && best ? `Tjaldsvæði við ${best.name}` : c.nafn;
      return { ...c, nafn, area: best?.area, landshluti: AREA_NAME[best?.area] || '', nytt: !!d.nytt?.[c.id] };
    });
    return camps;
  }).catch(() => null).finally(() => { campsLoading = null; });
  return campsLoading;
}
// Veður á tjaldsvæði á tilteknum tíma, úr spánetinu (næsti rammi innan 3 klst.)
function campWeather(c, t) {
  if (!grid) return null;
  let gi = -1, best = Infinity;
  grid.timeMs.forEach((gt, i) => { const d = Math.abs(gt - t); if (d < best) { best = d; gi = i; } });
  if (gi < 0 || best > 3.1 * HOUR) return null;
  return { t: grid.timeMs[gi], hiti: gridValueAt('hiti', gi, c.lat, c.lon), vindur: gridValueAt('vindur', gi, c.lat, c.lon),
    urkoma: gridValueAt('urkoma', gi, c.lat, c.lon), sky: gridValueAt('sky', gi, c.lat, c.lon) };
}
const meetsFilter = w => w && w.hiti != null && w.vindur != null && w.hiti >= campFilter.minT && w.vindur <= campFilter.maxW && (!campFilter.thurrt || (w.urkoma ?? 0) < 0.2);

function tentImage(fill, stroke) {
  const c = document.createElement('canvas'); c.width = c.height = 28;
  const x = c.getContext('2d');
  x.beginPath(); x.moveTo(14, 3); x.lineTo(26, 23); x.lineTo(2, 23); x.closePath();
  x.fillStyle = fill; x.strokeStyle = stroke; x.lineWidth = 2; x.fill(); x.stroke();
  x.beginPath(); x.moveTo(14, 11); x.lineTo(18, 23); x.lineTo(10, 23); x.closePath(); x.fillStyle = '#fff'; x.fill();
  return x.getImageData(0, 0, 28, 28);
}
function campCollection() {
  const t = times[idx] ?? Date.now();
  return { type: 'FeatureCollection', features: (camps || []).filter(c => !campFilter.adeinsFav || favs.has(c.id)).map(c => {
    const w = campWeather(c, t);
    const ok = !campFilter.virkt || meetsFilter(w);
    return { type: 'Feature', geometry: { type: 'Point', coordinates: [c.lon, c.lat] },
      properties: { id: c.id, nafn: c.nafn, ok, fav: favs.has(c.id), img: favs.has(c.id) ? 'tjald-fav' : ok ? 'tjald-ok' : 'tjald-no', rod: favs.has(c.id) ? 0 : ok ? 1 : 2 } };
  }) };
}
async function renderCamps() {
  if (!mapReady) return;
  const on = layers.tjald;
  $('campFilter').hidden = !on;
  if (!on) { for (const id of ['tjald']) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'none'); return; }
  await Promise.all([ensureCamps(), ensureGrid()]);
  if (!camps) { $('stadStatus').textContent = 'Tjaldsvæðalisti er ekki tiltækur í augnablikinu.'; return; }
  const data = campCollection();
  if (map.getSource('tjald')) { map.getSource('tjald').setData(data); map.setLayoutProperty('tjald', 'visibility', 'visible'); return; }
  map.addImage('tjald-ok', tentImage('#2f9e44', '#1b5e2a'));
  map.addImage('tjald-no', tentImage('#c3c8cf', '#868e96'));
  map.addImage('tjald-fav', tentImage('#f59f00', '#a35f00'));
  map.addSource('tjald', { type: 'geojson', data, attribution: 'Tjaldsvæði: © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' });
  map.addLayer({ id: 'tjald', type: 'symbol', source: 'tjald', layout: {
    'icon-image': ['get', 'img'], 'icon-size': ['interpolate', ['linear'], ['zoom'], 5, 0.6, 9, 0.9],
    'icon-allow-overlap': true, 'symbol-sort-key': ['get', 'rod'],
    'text-field': ['step', ['zoom'], '', 8.5, ['get', 'nafn']], 'text-size': 11, 'text-offset': [0, 1.2], 'text-anchor': 'top',
    'text-font': ['Noto Sans Regular'], 'text-optional': true },
    paint: { 'icon-opacity': ['case', ['get', 'ok'], 1, 0.55], 'text-color': '#1b5e2a', 'text-halo-color': '#fff', 'text-halo-width': 1.5 } });
  const pop = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 14, className: 'vv-pop tjald-pop', maxWidth: '280px' });
  const showCamp = (e, full) => {
    const c = camps.find(x => x.id === e.features[0].properties.id);
    if (c) showInfo(pop, [c.lon, c.lat], campHtml(c, full), full);
  };
  map.on('mousemove', 'tjald', e => { map.getCanvas().style.cursor = 'pointer'; if (!useSheet() && $('infoSheet').hidden) showCamp(e, false); });
  map.on('mouseleave', 'tjald', () => { map.getCanvas().style.cursor = ''; pop.remove(); });
  map.on('click', 'tjald', e => showCamp(e, true));
}
const FAC = [['salerni', 'Salerni'], ['sturtur', 'Sturtur'], ['vatn', 'Drykkjarvatn'], ['rafmagn', 'Rafmagn'], ['hjolhysi', 'Hjólhýsi/húsbílar'], ['tjold', 'Tjöld'], ['net', 'Netsamband']];
function campHtml(c, full) {
  const t = times[idx] ?? Date.now();
  const w = campWeather(c, t);
  let html = `<div class="vv-meta" style="border:0;margin:0;padding:0"><strong>${esc(c.nafn)}</strong>${c.nytt ? ' <span class="tjald-new">Nýtt</span>' : ''}` +
    `${favs.has(c.id) ? ' <span title="Eftirlæti">★</span>' : ''}<br>${esc(c.landshluti)}</div>`;
  if (w) {
    const d = new Date(w.t);
    html += `<div class="vv-row" style="margin-top:4px"><span class="vv-t${w.hiti < 0 ? ' neg' : ''}">${fmt(w.hiti)}°</span>` +
      `<span class="vv-w">${fmt(w.vindur)} <small>m/s</small></span><small style="font-size:12px;font-weight:600">` +
      `${w.urkoma >= 0.1 ? fmt(w.urkoma, 1) + ' mm/klst' : 'þurrt'} · ${w.sky < 30 ? 'léttskýjað' : w.sky < 70 ? 'skýjað' : 'alskýjað'}</small></div>` +
      `<div class="vv-meta" style="border:0;margin:0;padding:0">Spá ${WEEKDAYS[d.getUTCDay()].toLowerCase()}. kl. ${pad(d.getUTCHours())}</div>`;
    if (campFilter.virkt) html += `<div class="umf-dir">${meetsFilter(w) ? '✅ Uppfyllir skilyrðin' : '✖ Uppfyllir ekki skilyrðin'}</div>`;
  }
  const fac = FAC.filter(([k]) => c[k] === true).map(([, n]) => n);
  if (fac.length) html += `<div class="umf-dir">${fac.join(' · ')}</div>`;
  if (!full) return html + `<div class="umf-hint" style="font-weight:500">Smelltu til að sjá nánar og næstu daga.</div>`;
  if (c.opid) html += `<div class="umf-dir">Opið: ${esc(c.opid)}</div>`;
  if (c.gjald === false) html += `<div class="umf-dir">Ókeypis</div>`;
  if (c.rekstur) html += `<div class="umf-dir">Rekstraraðili: ${esc(c.rekstur)}</div>`;
  if (c.simi) html += `<div class="umf-dir">Sími: <a href="tel:${esc(c.simi.replace(/\s/g, ''))}">${esc(c.simi)}</a></div>`;
  html += campDays(c);
  html += `<div class="tjald-btns">` +
    (c.vefur && /^https?:\/\//.test(c.vefur) ? `<a class="tjald-btn" href="${esc(c.vefur)}" target="_blank" rel="noopener">Vefur ↗</a>` : '') +
    `<button class="tjald-btn" data-fav="${esc(c.id)}">${favs.has(c.id) ? '★ Í eftirlæti' : '☆ Eftirlæti'}</button>` +
    `<button class="tjald-btn" data-sparit="${esc(c.id)}">Spárit</button></div>` +
    `<div class="vv-meta">Upplýsingar: OpenStreetMap · veður: spánet (HARMONIE/ECMWF)</div>`;
  return html;
}
// Yfirlit næstu daga á tjaldsvæði (dagtími kl. 10–21)
function campDays(c) {
  const days = campDaySummary(c, 5);
  if (!days.length) return '';
  return `<table class="tjald-days"><tr><th></th><th>Hiti</th><th>Vindur</th><th>Úrkoma</th></tr>` + days.map(d =>
    `<tr><td>${WEEKDAYS[new Date(d.day).getUTCDay()]}</td><td>${fmt(d.tMin)}–${fmt(d.tMax)}°</td><td>${fmt(d.wMax)} m/s</td><td>${fmt(d.pSum, 1)} mm</td></tr>`).join('') + '</table>';
}
// Samantekt eftir dögum (dagtími kl. 10–21) – notað bæði í kubbnum og í „Útilega“-flipanum
function campDaySummary(c, nDays, dayList) {
  if (!grid) return [];
  const byDay = new Map();
  grid.timeMs.forEach((t, gi) => {
    const h = new Date(t).getUTCHours();
    if (h < 10 || h > 21 || t < Date.now() - 6 * HOUR) return;
    const day = Math.floor(t / 864e5) * 864e5;
    if (dayList && !dayList.includes(day)) return;
    const v = { t: gridValueAt('hiti', gi, c.lat, c.lon), w: gridValueAt('vindur', gi, c.lat, c.lon),
      p: gridValueAt('urkoma', gi, c.lat, c.lon), s: gridValueAt('sky', gi, c.lat, c.lon) };
    if (v.t == null) return;
    // Sól: heiðskír hluti (1 − skýjahula) þegar sól er á lofti. Upplifaður hiti: í sól og litlum vindi
    // finnst hitinn allt að 4° hærri; álagið minnkar með vindi (horfið við 10 m/s) og lægri sól.
    const el = sunElev(c.lat, c.lon, t);
    v.up = el > 2;
    v.clear = v.s == null ? 0.5 : Math.max(0, Math.min(1, 1 - v.s / 100));
    const windF = Math.max(0, Math.min(1, 1 - ((v.w ?? 0) - 2) / 8)), elF = Math.max(0, Math.min(1, Math.sin(el * rad) / 0.5));
    v.feel = v.t + (v.up ? 4 * v.clear * windF * elF : 0);
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day).push(v);
  });
  return [...byDay.entries()].sort((a, b) => a[0] - b[0]).slice(0, nDays || 99).map(([day, vs]) => {
    const avg = k => vs.reduce((s, v) => s + (v[k] ?? 0), 0) / vs.length;
    const lit = vs.filter(v => v.up), sunFrac = lit.length ? lit.reduce((s, v) => s + v.clear, 0) / lit.length : 0;
    return { day, n: vs.length, tMin: Math.min(...vs.map(v => v.t)), tMax: Math.max(...vs.map(v => v.t)), tMean: avg('t'), tFeel: avg('feel'),
      wMax: Math.max(...vs.map(v => v.w ?? 0)), wMean: avg('w'), pSum: avg('p') * 12, sky: avg('s'),
      sunFrac, sunHours: sunFrac * dayLength(c.lat, day + 12 * 36e5) };
  });
}
// Hæð sólar (gráður) – nálgun sem dugar hér (UTC = íslenskur tími)
function solarDecl(t) { const n = (t - Date.UTC(new Date(t).getUTCFullYear(), 0, 0)) / 864e5; return 23.44 * Math.sin(2 * Math.PI * (284 + n) / 365); }
function sunElev(lat, lon, t) {
  const d = solarDecl(t) * rad, f = lat * rad, h = ((t / 36e5) % 24 + lon / 15 - 12) * 15 * rad;
  return Math.asin(Math.sin(f) * Math.sin(d) + Math.cos(f) * Math.cos(d) * Math.cos(h)) / rad;
}
// Birtutími dagsins (klst. frá sólarupprás til sólarlags)
function dayLength(lat, t) {
  const d = solarDecl(t) * rad, f = lat * rad;
  const x = (Math.sin(-0.833 * rad) - Math.sin(f) * Math.sin(d)) / (Math.cos(f) * Math.cos(d));
  return x <= -1 ? 24 : x >= 1 ? 0 : 2 * Math.acos(x) / rad / 15;
}
// Hnappar í tjaldspjaldinu (eftirlæti, spárit)
document.addEventListener('click', e => {
  const fb = e.target.closest?.('[data-fav]');
  if (fb) {
    const id = fb.dataset.fav;
    if (favs.has(id)) favs.delete(id); else favs.add(id);
    saveFavs();
    const c = camps?.find(x => x.id === id);
    if (c && !$('infoSheet').hidden) $('infoSheetBody').innerHTML = campHtml(c, true);
    renderCamps();
    window.dispatchEvent(new Event('tjald-favs'));
  }
  const sb = e.target.closest?.('[data-sparit]');
  if (sb) {
    const c = camps?.find(x => x.id === sb.dataset.sparit);
    if (c) window.openSparitStation?.({ id: 'tjald-' + c.id, name: c.nafn, lat: c.lat, lon: c.lon });
  }
});
function buildCampFilter() {
  const box = $('campFilter');
  box.innerHTML = `<h3>Tjaldsvæði – skilyrði</h3>
    <label><input type="checkbox" data-cf="virkt"> Sýna hvar skilyrði eru uppfyllt</label>
    <label class="cf-row">Lágmarkshiti <input type="range" min="-5" max="20" step="1" data-cf="minT"><b data-cfv="minT"></b></label>
    <label class="cf-row">Hámarksvindur <input type="range" min="3" max="20" step="1" data-cf="maxW"><b data-cfv="maxW"></b></label>
    <label><input type="checkbox" data-cf="thurrt"> Þurrt</label>
    <label><input type="checkbox" data-cf="adeinsFav"> Aðeins eftirlæti</label>`;
  const sync = () => {
    box.querySelectorAll('[data-cf]').forEach(i => { if (i.type === 'checkbox') i.checked = !!campFilter[i.dataset.cf]; else i.value = campFilter[i.dataset.cf]; });
    box.querySelector('[data-cfv="minT"]').textContent = `${campFilter.minT}°`;
    box.querySelector('[data-cfv="maxW"]').textContent = `${campFilter.maxW} m/s`;
  };
  box.addEventListener('input', e => {
    const k = e.target.dataset.cf;
    if (!k) return;
    campFilter[k] = e.target.type === 'checkbox' ? e.target.checked : +e.target.value;
    try { localStorage.setItem(CAMP_FILTER_KEY, JSON.stringify(campFilter)); } catch {}
    sync();
    renderCamps();
  });
  sync();
}
// Fyrir „Útilega“-flipann: sýna tjaldsvæði á kortinu á tilteknum tíma
window.vedurApp = {
  ensureCamps, ensureGrid, getGrid: () => grid, getCamps: () => camps, campDaySummary, favs, saveFavs, AREAS,
  loadLib, STYLE_URL, RAMPS, fieldImage, legendHtml, fmtTime, setupSpeed: (...a) => setupSpeed(...a),
  focusCamp: async (id, t) => {
    window.setView?.('stadaspa');
    if (!layers.tjald) { layers.tjald = true; try { localStorage.setItem(LAYERS_KEY, JSON.stringify(layers)); } catch {} const cb = document.querySelector('#layerList input[data-layer="tjald"]'); if (cb) cb.checked = true; }
    for (let i = 0; i < 50 && !mapReady; i++) await new Promise(r => setTimeout(r, 200));
    if (t && times.length) show(nearestIndex((t - times[0]) / HOUR));
    await renderCamps();
    const c = camps?.find(x => x.id === id);
    if (!c) return;
    map.flyTo({ center: [c.lon, c.lat], zoom: 9 });
    $('infoSheetBody').innerHTML = campHtml(c, true);
    $('infoSheet').hidden = false;
  },
};

// Kubbur fyrir vegkafla: færð og veður á veðurstöðvum kaflans.
function faerdHtml(p, st, full = true) {
  const color = (FAERD.find(([k]) => k === p.astand) || [, , '#ced4da'])[2];
  const vid = p.vidbot && p.vidbot !== 'null' ? ' · ' + esc(p.vidbot) : '';
  const t = Date.parse(p.skrad);
  let html = `<div class="vv-meta" style="border:0;margin:0;padding:0"><strong>${esc(p.nafn)}</strong></div>` +
    `<div class="faerd-state"><i style="background:${color}"></i>${esc(p.lysing || '—')}${vid}</div>` +
    `<div class="vv-meta" style="border:0;margin:0;padding:0">Færð skráð ${Number.isFinite(t) ? `${new Date(t).getUTCDate()}. ${MONTHS[new Date(t).getUTCMonth()]} kl. ${pad(new Date(t).getUTCHours())}:${pad(new Date(t).getUTCMinutes())}` : '—'}</div>`;
  // Stöðvar með veðurmælingum fyrst
  st = [...st].sort((a, b) => (b.hiti != null || b.vindur != null) - (a.hiti != null || a.vindur != null));
  if (st.length) st.forEach((s, i) => { html += `<div class="faerd-st">${vvHtml(s)}${full && i === 0 && (s.hiti != null || s.vindur != null) ? vvChart(s) : ''}</div>`; });
  if (!st.length) html += `<div class="umf-off" style="margin-top:4px">Engin veðurstöð á þessum kafla.</div>`;
  else if (!full) html += `<div class="umf-hint" style="font-weight:500">Smelltu á veginn til að sjá þróun hita og vinds.</div>`;
  return html;
}

// Kubbur fyrir veðurstöð Vegagerðarinnar: hiti, vindur (hviður), umferð og nánari upplýsingar.
const thousands = n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
function vvHtml(p) {
  const num = v => (v === null || v === undefined || v === '' || v === 'null') ? NaN : +v;
  const temp = num(p.hiti), wind = num(p.vindur), gust = num(p.hvida), att = num(p.att), road = num(p.veghiti);
  const level = gust >= 25 ? 'g3' : gust >= 20 ? 'g2' : gust >= 15 ? 'g1' : '';
  const arrow = Number.isFinite(att)
    ? `<svg class="vv-arr" viewBox="-6 -8 12 16" style="transform:rotate(${(att + 180) % 360}deg)"><path d="M-1.6 6V-1.5H-4L0-7L4-1.5H1.6V6Z"/></svg>` : '';
  // Sumar stöðvar telja aðeins umferð; þá er veðurlínunni sleppt
  let html = (Number.isFinite(temp) || Number.isFinite(wind)) ? `<div class="vv-row">${Number.isFinite(temp) ? `<span class="vv-t${temp < 0 ? ' neg' : ''}">${fmt(temp)}°</span>` : ''}${arrow}` +
    `${Number.isFinite(wind) ? `<span class="vv-w ${level}">${fmt(wind)}${Number.isFinite(gust) ? ` <small>(${fmt(gust)})</small>` : ''}</span>` : ''}</div>` : '';
  const u10 = num(p.umf10), usum = num(p.umfSum);
  if (Number.isFinite(usum)) html += `<div class="vv-row vv-umf" title="Bílar síðustu 10 mínútur / það sem af er degi">` +
    `<svg viewBox="0 0 24 24"><path d="M5 11l1.5-4.5A2 2 0 0 1 8.4 5h7.2a2 2 0 0 1 1.9 1.5L19 11v6h-2v2h-2v-2H9v2H7v-2H5zM7 12.5a1.2 1.2 0 1 0 0 .1zm10 0a1.2 1.2 0 1 0 0 .1zM7.2 10h9.6l-1-3H8.2z"/></svg>` +
    `${Number.isFinite(u10) ? u10 : '—'} / ${thousands(usum)}</div>`;
  html += `<div class="vv-meta"><strong>${esc(p.nafn)}</strong>${p.haed ? ` · ${esc(p.haed)} m` : ''}` +
    `${Number.isFinite(road) ? `<br>Veghiti ${fmt(road, 1)}°` : ''}<br>Mælt ${esc(String(p.timi || '').slice(11, 16))} · Vegagerðin</div>`;
  return html;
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
      // Norðurljós eru gagnslaus án skýjahulu, svo hún kviknar með ef enginn flötur er valinn.
      if (key === 'nordurljos' && cb.checked && !field) setField('sky');
      applyLayers();
      if (key === 'spa' && cb.checked) lazyLoad();
    };
    box.appendChild(lab);
  }
  const fl = $('fieldList');
  for (const [key, label] of FIELDS) {
    const lab = document.createElement('label');
    lab.innerHTML = `<input type="radio" name="flotur" value="${key}"> ${label}`;
    lab.querySelector('input').checked = key === field;
    lab.querySelector('input').onchange = () => setField(key);
    fl.appendChild(lab);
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
function setField(key) {
  field = RAMPS[key] ? key : '';
  try { localStorage.setItem(FIELD_KEY, field); } catch {}
  const r = document.querySelector(`#fieldList input[value="${field}"]`);
  if (r) r.checked = true;
  renderField();
  if (layers.nordurljos) renderAurora();
}
function areaBounds(area) {
  if (AREA_BOUNDS[area]) return AREA_BOUNDS[area];
  const pts = STATIONS.filter(s => s.area === area);
  const lons = pts.map(s => s.lon), lats = pts.map(s => s.lat);
  return [[Math.min(...lons) - 0.15, Math.min(...lats) - 0.08], [Math.max(...lons) + 0.15, Math.max(...lats) + 0.08]];
}

// ---------- Ræsing ----------

// ---------- Hraði spilunar (sameiginlegt fyrir Veðurspá og Spákort) ----------
const SPEEDS = [0.5, 1, 2, 4];
function setupSpeed(prefix, onChange) {
  const input = $(prefix + 'Speed'), out = $(prefix + 'SpeedVal');
  let v = 1;
  try { const s = localStorage.getItem('vedur.hradi.' + prefix); if (s != null && SPEEDS[+s] != null) v = +s; } catch {}
  const apply = () => { out.textContent = SPEEDS[v] === 0.5 ? '½×' : SPEEDS[v] + '×'; };
  input.value = v; apply();
  input.oninput = () => { v = +input.value; apply(); try { localStorage.setItem('vedur.hradi.' + prefix, v); } catch {} onChange?.(); };
  return () => SPEEDS[v];
}

// Spila: tímalínan, staðaspár og veðurfletir hreyfast saman
let stadTimer = null;
const stadSpeed = setupSpeed('stad', () => { if (stadTimer) { stadStop(); stadPlay(); } });
function stadStop() { if (stadTimer) { clearInterval(stadTimer); stadTimer = null; $('stadPlay').textContent = 'Spila'; } }
function stadPlay() {
  if (stadTimer) return stadStop();
  if (!times.length) return;
  if (idx >= times.length - 1) show(0);
  $('stadPlay').textContent = 'Stöðva';
  stadTimer = setInterval(() => {
    if ($('view-stadaspa').hidden || idx >= times.length - 1) stadStop(); else show(idx + 1);
  }, 900 / stadSpeed());
}
$('stadPlay').onclick = stadPlay;
$('stadPrev').onclick = () => { stadStop(); show(idx - 1); };
$('stadNext').onclick = () => { stadStop(); show(idx + 1); };
$('stadNow').onclick = () => { stadStop(); if (times.length) show(nowIndex()); };
$('stadSlider').oninput = e => { stadStop(); show(nearestIndex(+e.target.value)); };
document.addEventListener('keydown', e => {
  if ($('view-stadaspa').hidden || e.target.matches('input, select, textarea')) return;
  if (e.key === 'ArrowLeft') { stadStop(); show(idx - 1); e.preventDefault(); }
  if (e.key === 'ArrowRight') { stadStop(); show(idx + 1); e.preventDefault(); }
});
new ResizeObserver(() => { if (!$('view-stadaspa').hidden) { buildTicks(); map?.resize(); declutter(); } }).observe($('stadMap'));
buildControls();
buildCampFilter();
$('infoSheetClose').onclick = hideSheet;

window.viewHooks = window.viewHooks || {};
window.viewHooks.stadaspa = () => {
  if (!map) initMap();
  else map.resize();
  if (!times.length) loadForecasts(false);
  else { buildTicks(); show(idx); refreshAll(); }
};
})();
