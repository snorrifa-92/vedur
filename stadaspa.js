// Staðaspákort: sjálfvirkar staðaspár Veðurstofu Íslands fyrir yfirlitsstöðvar, á korti með tímalínu.
(() => {
'use strict';

// Yfirlitsstöðvar Veðurstofunnar (auðkenni, nafn, breidd, lengd).
const STATIONS = [
  [6420, 'Árnes', 64.0405, -20.2521], [4455, 'Skjaldþingsstaðir', 65.7036, -14.8208],
  [3317, 'Blönduós', 65.658, -20.2925], [571, 'Egilsstaðaflugvöllur', 65.283, -14.4025],
  [6272, 'Kirkjubæjarklaustur', 63.793, -18.0119], [1, 'Reykjavík', 64.1289, -21.9082],
  [178, 'Stykkishólmur', 65.074, -22.7339], [2738, 'Bolungarvík', 66.161, -23.2538],
  [3471, 'Akureyri', 65.6961, -18.1113], [4828, 'Raufarhöfn', 66.456, -15.9527],
  [5544, 'Höfn í Hornafirði', 64.2691, -15.2135], [6935, 'Hveravellir', 64.8668, -19.5622],
  [4323, 'Grímsstaðir á Fjöllum', 65.6422, -16.1284], [2481, 'Hólmavík', 65.6873, -21.6813],
  [5933, 'Kárahnjúkar', 64.9284, -15.7771], [1781, 'Stafholtsey', 64.643, -21.5893],
  [3696, 'Húsavík', 66.0418, -17.3281], [35315, 'Kvísker', 63.9596, -16.4244],
  [32097, 'Holtavörðuheiði', 64.9899, -21.0576], [2319, 'Patreksfjörður', 65.5951, -23.9748],
  [6017, 'Stórhöfði', 63.3996, -20.2882], [3752, 'Siglufjörður', 66.1349, -18.919],
  [6657, 'Veiðivatnahraun', 64.3951, -18.5048], [293, 'Litla-Ávík', 66.0211, -21.4247],
  [3292, 'Svartárkot', 65.3419, -17.2465],
].map(([id, name, lat, lon]) => ({ id, name, lat, lon }));

const DATA_URL = 'https://xmlweather.vedur.is/?' + new URLSearchParams({
  op_w: 'xml', type: 'forec', lang: 'is', view: 'xml', ids: STATIONS.map(s => s.id).join(';'), params: 'T;F;D;W;R;N',
});
// Grunnkort af eldri vef Veðurstofunnar og sama vörpun og þar (pólstereógrafísk).
const MAP = { src: 'https://eldri.vedur.is/wmap/wmap_isl.gif', w: 540, h: 390, ll: [63.19, -24.15], tr: [66.59, -12.95], lon0: -19 };
const HOUR = 36e5, NS = 'http://www.w3.org/2000/svg', rad = Math.PI / 180;
const WEEKDAYS_LONG = ['Sunnudagur', 'Mánudagur', 'Þriðjudagur', 'Miðvikudagur', 'Fimmtudagur', 'Föstudagur', 'Laugardagur'];
const WEEKDAYS = ['Sun', 'Mán', 'Þri', 'Mið', 'Fim', 'Fös', 'Lau'];
const MONTHS = ['jan.', 'feb.', 'mar.', 'apr.', 'maí', 'jún.', 'júl.', 'ágú.', 'sep.', 'okt.', 'nóv.', 'des.'];
const COMPASS = ['N', 'NNA', 'NA', 'ANA', 'A', 'ASA', 'SA', 'SSA', 'S', 'SSV', 'SV', 'VSV', 'V', 'VNV', 'NV', 'NNV'];
const pad = n => String(n).padStart(2, '0');
const $ = id => document.getElementById(id);

function project(lat, lon) {
  const t = la => Math.tan((45 - la / 2) * rad);
  const px = (la, lo) => 2 * t(la) * Math.sin((-lo + MAP.lon0) * rad);
  const py = (la, lo) => -2 * t(la) * Math.cos((-lo + MAP.lon0) * rad);
  const x1 = px(...MAP.ll), y1 = py(...MAP.ll), x2 = px(...MAP.tr);
  const x = 1 + (MAP.w - 1) * (px(lat, lon) - x1) / (x2 - x1);
  const y = 1 + (MAP.w - 1) * (y1 - py(lat, lon)) / (x2 - x1);
  return { x: MAP.w - Math.abs(x - MAP.w), y: Math.abs(y - MAP.h) };   // speglað lárétt miðað við upprunalega kóðann
}

// Er sól á lofti? (einföld stjörnufræðileg nálgun, nóg til að velja sól eða tungl)
function sunUp(lat, lon, ms) {
  const d = ms / 864e5 - 10957.5;
  const g = (357.529 + 0.98560028 * d) * rad;
  const L = (280.459 + 0.98564736 * d + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * rad;
  const e = (23.439 - 0.00000036 * d) * rad;
  const dec = Math.asin(Math.sin(e) * Math.sin(L));
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
  const gmst = ((18.697374558 + 24.06570982441908 * d) % 24 + 24) % 24;
  const ha = (gmst * 15 + lon) * rad - ra;
  const alt = Math.asin(Math.sin(lat * rad) * Math.sin(dec) + Math.cos(lat * rad) * Math.cos(dec) * Math.cos(ha));
  return alt > -0.833 * rad;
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
function el(parent, tag, attrs = {}, text) {
  const n = document.createElementNS(NS, tag);
  for (const k in attrs) if (attrs[k] != null) n.setAttribute(k, attrs[k]);
  if (text != null) n.textContent = text;
  parent.appendChild(n);
  return n;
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
  const yb = 10, drops = [];
  const n = (k.rain || 0) + (k.snow || 0);
  for (let i = 0; i < n; i++) drops.push(-((n - 1) * 5) / 2 + i * 5 + (k.sun ? 3 : 0));
  drops.forEach((x, i) => {
    if (i < (k.rain || 0)) el(g, 'line', { x1: x + 1, y1: yb, x2: x - 0.5, y2: yb + 5, stroke: '#2f7fc1', 'stroke-width': 1.8, 'stroke-linecap': 'round' });
    else {
      const f = el(g, 'g', { stroke: '#3a8fb5', 'stroke-width': 1.1, 'stroke-linecap': 'round', transform: `translate(${x} ${yb + 3})` });
      for (let a = 0; a < 3; a++) el(f, 'line', { x1: 0, y1: -2.6, x2: 0, y2: 2.6, transform: `rotate(${a * 60})` });
    }
  });
  if (k.drizzle) for (let i = 0; i < 3; i++) el(g, 'circle', { cx: -4 + i * 4, cy: yb + 2 + (i % 2) * 2, r: 1, fill: '#2f7fc1' });
  if (k.thunder) el(g, 'path', { d: 'M1 8 L-3 15 L0 15 L-2 21 L4 13 L1 13 L3 8 Z', fill: '#f5c400', stroke: '#9a7a00', 'stroke-width': 0.6 });
}

// ---------- Gögn ----------
let data = null, times = [], idx = 0, loading = false, fetchedAt = 0;

async function load() {
  if (loading) return;
  loading = true;
  $('stadStatus').textContent = 'Sæki staðaspár…';
  try {
    const r = await fetch(DATA_URL, { cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const doc = new DOMParser().parseFromString(await r.text(), 'text/xml');
    const byId = {}, tset = new Set();
    let atime = null;
    for (const st of doc.querySelectorAll('station')) {
      if (st.getAttribute('valid') !== '1') continue;
      const rows = {};
      for (const f of st.querySelectorAll('forecast')) {
        const t = Date.parse(f.querySelector('ftime').textContent.trim().replace(' ', 'T') + 'Z');
        const get = n => f.querySelector(n)?.textContent.trim() ?? '';
        const num = n => { const v = parseFloat(get(n).replace(',', '.')); return Number.isFinite(v) ? v : null; };
        rows[t] = { T: num('T'), F: num('F'), D: get('D'), W: get('W'), R: num('R'), N: num('N') };
        tset.add(t);
      }
      byId[st.getAttribute('id')] = rows;
      const a = st.querySelector('atime')?.textContent.trim();
      if (a) atime = Date.parse(a.replace(' ', 'T') + 'Z');
    }
    if (!tset.size) throw new Error('Engin gögn');
    const keep = times.length ? times[idx] : null;
    data = { byId, atime };
    times = [...tset].sort((a, b) => a - b);
    fetchedAt = Date.now();
    $('stadSlider').max = (times[times.length - 1] - times[0]) / HOUR;
    buildTicks();
    show(keep && times.includes(keep) ? times.indexOf(keep) : nowIndex());
    $('stadStatus').textContent = atime ? `Sjálfvirk spá Veðurstofunnar gerð ${fmtDay(atime)} kl. ${pad(new Date(atime).getUTCHours())}:00` : '';
  } catch (e) {
    $('stadStatus').textContent = data ? 'Ekki tókst að uppfæra, sýni eldri spá.' : 'Ekki tókst að sækja staðaspár. Athugaðu nettengingu og reyndu aftur.';
  } finally {
    loading = false;
  }
}

const fmtDay = ms => { const d = new Date(ms); return `${d.getUTCDate()}. ${MONTHS[d.getUTCMonth()]}`; };
function nearestIndex(h) {
  let best = 0;
  times.forEach((t, i) => { if (Math.abs((t - times[0]) / HOUR - h) < Math.abs((times[best] - times[0]) / HOUR - h)) best = i; });
  return best;
}
const nowIndex = () => nearestIndex((Date.now() - times[0]) / HOUR);

// ---------- Teikning ----------
function show(i) {
  if (!times.length) return;
  idx = Math.max(0, Math.min(times.length - 1, i));
  const t = times[idx], d = new Date(t);
  const svg = $('stadMap');
  svg.replaceChildren();
  svg.setAttribute('viewBox', `0 0 ${MAP.w} ${MAP.h + 14}`);   // aukapláss neðst fyrir Stórhöfða
  el(svg, 'rect', { width: MAP.w, height: MAP.h + 14, fill: '#fff' });
  const bg = el(svg, 'image', { href: MAP.src, width: MAP.w, height: MAP.h });
  bg.addEventListener('error', () => bg.remove());

  // Táknin stækka í litlum skjám svo þau séu læsileg.
  const k = Math.max(1, Math.min(1.3, MAP.w / (svg.getBoundingClientRect().width || MAP.w)));
  for (const s of STATIONS) {
    const row = data.byId[s.id]?.[t];
    if (!row) continue;
    const p = project(s.lat, s.lon);
    const g = el(svg, 'g', { transform: `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) scale(${k})`, class: 'stad-st', 'data-id': s.id });
    el(g, 'title', {}, `${s.name}: ${row.W || '—'}, ${fmt(row.T)} °C, ${row.D || ''} ${fmt(row.F)} m/s` + (row.R ? `, úrkoma ${fmt(row.R)} mm` : ''));
    el(g, 'circle', { r: 16, fill: 'transparent' });
    const icon = el(g, 'g', { transform: 'translate(13 0)' });
    drawIcon(icon, weatherKind(row.W), sunUp(s.lat, s.lon, t));
    if (row.T !== null) {
      const tt = el(g, 'text', { x: -1, y: -4, 'text-anchor': 'end', class: 'stad-t', fill: row.T < 0 ? '#1d5fae' : '#c11d27' }, `${fmt(row.T, 0)}°`);
      tt.setAttribute('font-size', 13);
    }
    if (row.F !== null) {
      el(g, 'text', { x: -9, y: 13, 'text-anchor': 'end', class: 'stad-f', 'font-size': 12.5 }, fmt(row.F, 0));
      const deg = COMPASS.indexOf(row.D);
      if (deg >= 0 && row.F > 0) el(g, 'path', { d: 'M-1.6 5V-1.5H-4L0-6L4-1.5H1.6V5Z', fill: row.F >= 20 ? '#d0141e' : '#20262e',
        transform: `translate(-4 9) rotate(${deg * 22.5 + 180})` });
    }
  }
  $('stadTime').textContent = `${WEEKDAYS_LONG[d.getUTCDay()]} ${d.getUTCDate()}. ${MONTHS[d.getUTCMonth()]} kl. ${pad(d.getUTCHours())}:00`;
  $('stadLead').textContent = data.atime ? `+${Math.round((t - data.atime) / HOUR)} klst.` : '';
  $('stadSlider').value = (t - times[0]) / HOUR;
}
function fmt(v, d = 0) {
  if (v === null || !Number.isFinite(v)) return '—';
  const r = Math.round(v * 10 ** d) / 10 ** d;
  return (Object.is(r, -0) ? 0 : r).toString().replace('.', ',');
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

// ---------- Stjórnun ----------
function step(n) { show(idx + n); }
$('stadPrev').onclick = () => step(-1);
$('stadNext').onclick = () => step(1);
$('stadNow').onclick = () => { if (times.length) show(nowIndex()); };
$('stadSlider').oninput = e => show(nearestIndex(+e.target.value));
document.addEventListener('keydown', e => {
  if ($('view-stadaspa').hidden || e.target.matches('input, select, textarea')) return;
  if (e.key === 'ArrowLeft') { step(-1); e.preventDefault(); }
  if (e.key === 'ArrowRight') { step(1); e.preventDefault(); }
});
// Strjúka/draga yfir kortið: til vinstri = fram í tíma.
(() => {
  const box = $('stadMap');
  let drag = null;
  box.addEventListener('pointerdown', e => { if (e.button <= 0) drag = { x: e.clientX, start: idx, moved: false, id: e.pointerId }; });
  box.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x;
    if (!drag.moved && Math.abs(dx) > 8) { drag.moved = true; try { box.setPointerCapture(e.pointerId); } catch {} }
    if (drag.moved) { const target = drag.start - Math.round(dx / (e.pointerType === 'touch' ? 28 : 18)); if (target !== idx) show(target); }
  });
  // Smellur (án dráttar) á stöð opnar spárit fyrir hana.
  const end = e => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.moved && e.type === 'pointerup') {
      const st = e.target.closest?.('.stad-st');
      if (st) window.openSparitPlace?.(st.dataset.id);
    }
    drag = null;
  };
  box.addEventListener('pointerup', end);
  box.addEventListener('pointercancel', end);
})();
new ResizeObserver(() => { if (!$('view-stadaspa').hidden && times.length) { buildTicks(); show(idx); } }).observe($('stadMap'));

window.viewHooks = window.viewHooks || {};
window.viewHooks.stadaspa = () => {
  if (!data || Date.now() - fetchedAt > 30 * 60e3) load();
  else { buildTicks(); show(idx); }
};
})();
