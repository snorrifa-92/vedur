// „Útilega“: velur daga og skilyrði, gefur hverju tjaldsvæði einkunn út frá spánni (kl. 10–21)
// og sýnir bestu tjaldsvæðin og landshlutana, bæði í lista og á korti þar sem hægt er að spila veðrið yfir valda daga.
// Allt reiknað í vafranum úr spánetinu – engin gervigreind.
(() => {
'use strict';
const $ = id => document.getElementById(id);
const DAY = 864e5, HOUR = 36e5;
const WEEKDAYS = ['Sun', 'Mán', 'Þri', 'Mið', 'Fim', 'Fös', 'Lau'];
const MONTHS = ['jan.', 'feb.', 'mar.', 'apr.', 'maí', 'jún.', 'júl.', 'ágú.', 'sep.', 'okt.', 'nóv.', 'des.'];
const KEY = 'vedur.utilega';
const ICELAND = [[-24.6, 63.25], [-13.4, 66.6]];
// Mikilvægi hvers þáttar: vægi í einkunn. Fyrir rigningu líka hve mörg mm teljast „of mikið“.
const LEVELS = [['litid', 'Skiptir litlu', 0.12], ['midlungs', 'Skiptir máli', 0.3], ['mikid', 'Mjög mikilvægt', 0.55]];
const RAIN_LIMIT = { litid: 15, midlungs: 6, mikid: 3 };
const FACTORS = [['hiti', 'Hiti'], ['vindur', 'Vindur'], ['rigning', 'Rigning'], ['sol', 'Sól']];
const PRESETS = {
  fjolskylda: { minT: 10, maxW: 6, mik: { hiti: 'mikid', vindur: 'mikid', rigning: 'mikid', sol: 'midlungs' } },
  sol: { minT: 8, maxW: 8, mik: { hiti: 'midlungs', vindur: 'midlungs', rigning: 'midlungs', sol: 'mikid' } },
  ganga: { minT: 4, maxW: 10, mik: { hiti: 'litid', vindur: 'mikid', rigning: 'mikid', sol: 'litid' } },
};
const fmt = (v, d = 0) => v == null || !Number.isFinite(v) ? '—' : (Math.round(v * 10 ** d) / 10 ** d).toString().replace('.', ',').replace(/^-0$/, '0');
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const clamp01 = v => Math.max(0, Math.min(1, v));

let st = { dagar: [], minT: 8, maxW: 8, mik: { hiti: 'midlungs', vindur: 'midlungs', rigning: 'midlungs', sol: 'midlungs' },
  sturtur: false, rafmagn: '', adeinsFav: false, svaedi: '', syna: '20', lag: '' };
try {
  const old = JSON.parse(localStorage.getItem(KEY)) || {};
  // Eldri stillingar: rigning var sér val og rafmagn já/nei
  if (old.rigning && !old.mik) old.mik = { ...st.mik, rigning: old.rigning };
  if (typeof old.rafmagn === 'boolean') old.rafmagn = old.rafmagn ? 'med' : '';
  delete old.rigning;
  Object.assign(st, old);
  st.mik = { hiti: 'midlungs', vindur: 'midlungs', rigning: 'midlungs', sol: 'midlungs', ...st.mik };
} catch {}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch {} };
const weight = k => (LEVELS.find(l => l[0] === st.mik[k]) || LEVELS[1])[2];

// Dagar sem spánetið nær yfir (dagtími)
function availableDays(grid) {
  const days = new Set();
  for (const t of grid.timeMs) if (new Date(t).getUTCHours() >= 10 && new Date(t).getUTCHours() <= 21 && t > Date.now() - 6 * HOUR) days.add(Math.floor(t / DAY) * DAY);
  return [...days].sort((a, b) => a - b).slice(0, 10);
}
function defaultDays(avail) {
  // Næsta helgi (fös–sun) ef hún er innan spárinnar, annars næstu tveir dagar
  const fri = avail.find(d => new Date(d).getUTCDay() === 5);
  if (fri != null) return avail.filter(d => d >= fri && d <= fri + 2 * DAY);
  return avail.slice(0, 2);
}

function scoreCamp(app, c) {
  const days = app.campDaySummary(c, 99, st.dagar);
  if (!days.length) return null;
  const rainLimit = RAIN_LIMIT[st.mik.rigning] || 6;
  const wT = weight('hiti'), wW = weight('vindur'), wP = weight('rigning'), wS = weight('sol'), total = wT + wW + wP + wS;
  const perDay = days.map(d => {
    // Hiti metinn sem upplifaður hiti (sól og logn hækka hann)
    const tS = clamp01((d.tFeel - (st.minT - 4)) / 8), wS_ = clamp01(((st.maxW + 4) - d.wMax) / 7);
    const pS = clamp01(1 - d.pSum / rainLimit), sS = clamp01(d.sunFrac);
    const score = 100 * (wT * tS + wW * wS_ + wP * pS + wS * sS) / total;
    const ok = d.tFeel >= st.minT && d.wMax <= st.maxW && d.pSum <= rainLimit / 2;
    return { ...d, score, ok };
  });
  return { c, days: perDay, score: perDay.reduce((s, d) => s + d.score, 0) / perDay.length, ok: perDay.every(d => d.ok) };
}
const passesFacilities = (app, c) => (!st.sturtur || c.sturtur) && (!st.adeinsFav || app.favs.has(c.id)) &&
  (st.rafmagn === 'med' ? c.rafmagn === true : st.rafmagn === 'an' ? c.rafmagn !== true : true);

let lastList = [], topN = 20;
function render() {
  const app = window.vedurApp, grid = app?.getGrid(), camps = app?.getCamps();
  if (!grid || !camps) { $('utStatus').textContent = 'Sæki spá og tjaldsvæði…'; return; }
  const avail = availableDays(grid);
  st.dagar = st.dagar.filter(d => avail.includes(d));
  if (!st.dagar.length) st.dagar = defaultDays(avail);
  // Dagaval
  $('utDays').innerHTML = avail.map(d => {
    const dt = new Date(d), far = d > Date.now() + 4 * DAY;
    return `<button class="ut-day${st.dagar.includes(d) ? ' on' : ''}" data-day="${d}" title="${far ? 'Óvissari spá' : ''}">` +
      `<b>${WEEKDAYS[dt.getUTCDay()]}</b><small>${dt.getUTCDate()}. ${MONTHS[dt.getUTCMonth()]}${far ? ' *' : ''}</small></button>`;
  }).join('');
  // Skilyrði
  $('utMinTv').textContent = `${st.minT}°`; $('utMaxWv').textContent = `${st.maxW} m/s`;
  $('utMinT').value = st.minT; $('utMaxW').value = st.maxW;
  $('utSturtur').checked = st.sturtur; $('utRafmagn').value = st.rafmagn; $('utFav').checked = st.adeinsFav;
  $('utShow').value = st.syna; $('utLayer').value = st.lag;
  for (const [k] of FACTORS) $('utMik_' + k).value = st.mik[k];
  if (!$('utArea').options.length) {
    $('utArea').add(new Option('Allt landið', ''));
    for (const [k, n] of app.AREAS) $('utArea').add(new Option(n, k));
  }
  $('utArea').value = st.svaedi;

  // Einkunnir
  let list = camps.filter(c => passesFacilities(app, c)).map(c => scoreCamp(app, c)).filter(Boolean);
  // Landshlutar: meðaltal þriggja bestu tjaldsvæða í hverjum landshluta
  const byArea = new Map();
  for (const r of list) { if (!byArea.has(r.c.area)) byArea.set(r.c.area, []); byArea.get(r.c.area).push(r.score); }
  const areas = [...byArea.entries()].map(([a, sc]) => {
    sc.sort((x, y) => y - x);
    const top = sc.slice(0, 3);
    return { a, name: app.AREAS.find(x => x[0] === a)?.[1] || a, score: top.reduce((s, v) => s + v, 0) / top.length, n: sc.length };
  }).sort((x, y) => y.score - x.score);
  $('utAreas').innerHTML = areas.map(r => `<button class="ut-area${st.svaedi === r.a ? ' on' : ''}" data-area="${esc(r.a)}">` +
    `<span>${esc(r.name)}</span><i style="width:${Math.round(r.score)}%;background:${color(r.score)}"></i><b>${Math.round(r.score)}</b></button>`).join('');

  if (st.svaedi) list = list.filter(r => r.c.area === st.svaedi);
  list.sort((x, y) => (y.ok - x.ok) || (y.score - x.score));
  lastList = list;
  topN = st.syna === '10' ? 10 : 20;
  const nOk = list.filter(r => r.ok).length;
  const dayTxt = st.dagar.map(d => WEEKDAYS[new Date(d).getUTCDay()]).join(', ');
  $('utStatus').textContent = `${dayTxt} · ${nOk} af ${list.length} tjaldsvæðum uppfylla öll skilyrði`;
  $('utList').innerHTML = list.slice(0, topN).map((r, i) => cardHtml(app, r, i)).join('') ||
    '<p class="note">Engin tjaldsvæði passa við valið.</p>';
  renderMap();
}
const color = s => s >= 75 ? '#2f9e44' : s >= 55 ? '#94c11f' : s >= 35 ? '#f59f00' : '#e03131';
const sunIcon = f => f == null ? '' : f >= 0.6 ? '☀️' : f >= 0.3 ? '⛅' : '☁️';
// Hvert gildi fær lit: rautt ef það stenst ekki skilyrðin, grænt ef það er vel umfram þau.
function dayLine(d) {
  const rainLimit = RAIN_LIMIT[st.mik.rigning] || 6;
  const cls = (bad, good) => bad ? ' class="v-bad"' : good ? ' class="v-good"' : '';
  const feel = d.tFeel - d.tMean >= 1 ? ` <small title="Upplifaður hiti að meðaltali yfir daginn">(≈${fmt(d.tFeel)}° í sól)</small>` : '';
  return `<span class="ut-dd"><b>${WEEKDAYS[new Date(d.day).getUTCDay()]}</b> ` +
    `<span${cls(d.tFeel < st.minT, d.tFeel >= st.minT + 4)}>${fmt(d.tMin)}–${fmt(d.tMax)}°${feel}</span> · ` +
    `<span${cls(d.wMax > st.maxW, d.wMax <= Math.max(2, st.maxW - 4))}>${fmt(d.wMax)} m/s</span> · ` +
    `<span${cls(d.pSum > rainLimit / 2, d.pSum < 0.2)}>${fmt(d.pSum, 1)} mm</span> · ` +
    `<span${cls(false, d.sunFrac >= 0.6)}>${sunIcon(d.sunFrac)} ≈${fmt(d.sunHours)} klst.</span></span>`;
}
function powerNote(c) {
  if (st.rafmagn !== 'an') return '';
  return c.rafmagn === false ? ' · 🔌 án rafmagns' : ' · <span title="Ekki skráð í OpenStreetMap hvort rafmagn er í boði">⚡? óvíst um rafmagn</span>';
}
function cardHtml(app, r, i) {
  const c = r.c, fav = app.favs.has(c.id);
  const far = r.days.some(d => d.day > Date.now() + 4 * DAY);
  return `<div class="ut-card" data-card="${esc(c.id)}">
    <div class="ut-rank" data-pin="${esc(c.id)}" title="Sýna á kortinu hér" style="background:${color(r.score)}">${Math.round(r.score)}</div>
    <div class="ut-body">
      <div class="ut-name">${i + 1}. ${esc(c.nafn)}${fav ? ' <span title="Eftirlæti">★</span>' : ''}${c.nytt ? ' <span class="tjald-new">Nýtt</span>' : ''}</div>
      <div class="ut-meta">${esc(c.landshluti)}${r.ok ? ' · ✅ uppfyllir skilyrðin' : ''}${far ? ' · óvissari spá' : ''}${powerNote(c)}</div>
      <div class="ut-daysrow">${r.days.map(dayLine).join('')}</div>
      <div class="tjald-btns">
        <button class="tjald-btn" data-show="${esc(c.id)}">Sýna á Veðurspá-korti</button>
        <button class="tjald-btn" data-fav="${esc(c.id)}">${fav ? '★ Í eftirlæti' : '☆ Eftirlæti'}</button>
        ${c.vefur && /^https?:\/\//.test(c.vefur) ? `<a class="tjald-btn" href="${esc(c.vefur)}" target="_blank" rel="noopener">Vefur ↗</a>` : ''}
      </div>
    </div></div>`;
}

// ---------- Kortið ----------
let umap = null, umapReady = false, mapStarting = false, pins = [], popup = null, fitKey = null;
async function ensureMap() {
  if (umap || mapStarting) return;
  mapStarting = true;
  const app = window.vedurApp;
  try { await app.loadLib(); } catch { $('utMap').innerHTML = '<p class="map-msg">Ekki tókst að hlaða kortinu.</p>'; mapStarting = false; return; }
  umap = new maplibregl.Map({ container: 'utMap', style: app.STYLE_URL, bounds: ICELAND, fitBoundsOptions: { padding: 10 },
    minZoom: 4.5, maxZoom: 12, maxBounds: [[-32, 60.5], [-5, 69.5]], dragRotate: false, pitchWithRotate: false, touchPitch: false,
    attributionControl: { compact: true } });
  umap.touchZoomRotate.disableRotation();
  umap.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
  umap.on('error', e => console.warn('Útilegukort:', e.error?.message || e));
  umap.on('load', () => {
    for (const l of umap.getStyle().layers) {
      if (l.type === 'symbol' && l.layout?.['text-field'] && l['source-layer'] !== 'transportation_name') {
        try { umap.setLayoutProperty(l.id, 'text-field', ['coalesce', ['get', 'name:is'], ['get', 'name']]); } catch {}
      }
    }
    umap.addSource('ut', { type: 'geojson', data: { type: 'FeatureCollection', features: [] },
      attribution: 'Tjaldsvæði: © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' });
    umap.addLayer({ id: 'ut-small', type: 'circle', source: 'ut', filter: ['==', ['get', 'k'], 's'],
      paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, 3.5, 9, 6.5], 'circle-color': ['get', 'col'],
        'circle-stroke-color': '#fff', 'circle-stroke-width': 1, 'circle-opacity': 0.9 } });
    // Rétt staðsetning efstu svæðanna (sést ef talan hefur verið færð til hliðar vegna þrengsla)
    umap.addLayer({ id: 'ut-anchor', type: 'circle', source: 'ut', filter: ['==', ['get', 'k'], 't'],
      paint: { 'circle-radius': 2.5, 'circle-color': '#343a40' } });
    umap.on('click', 'ut-small', e => openPopup(e.features[0].properties.id));
    umap.on('mouseenter', 'ut-small', () => { umap.getCanvas().style.cursor = 'pointer'; });
    umap.on('mouseleave', 'ut-small', () => { umap.getCanvas().style.cursor = ''; });
    umap.on('zoomend', spread);
    umapReady = true;
    renderMap();
  });
  new ResizeObserver(() => { if (!$('view-utilega').hidden) umap.resize(); }).observe($('utMap'));
}
function renderMap() {
  if (!umapReady) { ensureMap(); return; }
  const list = lastList, top = list.slice(0, topN), rest = list.slice(topN).filter(r => r.ok);
  const feat = (r, k, rank) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [r.c.lon, r.c.lat] },
    properties: { id: r.c.id, k, rank, col: color(r.score) } });
  umap.getSource('ut').setData({ type: 'FeatureCollection', features: [...rest.map(r => feat(r, 's', 0)), ...top.map((r, i) => feat(r, 't', i + 1))] });
  // Aukapunktar: alltaf með „Öll sem standast“, annars aðeins þegar þysjað er inn
  umap.setLayerZoomRange('ut-small', st.syna === 'oll' ? 0 : 7, 24);
  // Efstu svæðin sem tölusettir hringir (HTML) – þau hverfa aldrei, en færast til hliðar ef þau skarast
  for (const p of pins) p.marker.remove();
  pins = top.slice().reverse().map(r => {
    const el = document.createElement('div');
    el.className = 'ut-pin'; el.style.background = color(r.score); el.textContent = list.indexOf(r) + 1;
    el.title = `${r.c.nafn} – einkunn ${Math.round(r.score)}`;
    el.addEventListener('click', ev => { ev.stopPropagation(); openPopup(r.c.id); });
    return { id: r.c.id, ll: [r.c.lon, r.c.lat], el, marker: new maplibregl.Marker({ element: el }).setLngLat([r.c.lon, r.c.lat]).addTo(umap) };
  }).reverse();
  // Þysja að landshluta þegar hann er valinn
  const key = st.svaedi + '|' + (top.length ? 1 : 0);
  if (key !== fitKey) {
    fitKey = key;
    if (st.svaedi && list.length) {
      const lons = list.map(r => r.c.lon), lats = list.map(r => r.c.lat);
      umap.fitBounds([[Math.min(...lons) - 0.3, Math.min(...lats) - 0.15], [Math.max(...lons) + 0.3, Math.max(...lats) + 0.15]], { padding: 30, maxZoom: 9, duration: 600 });
    } else if (!st.svaedi) umap.fitBounds(ICELAND, { padding: 10, duration: 600 });
  }
  spread();
  renderLayer();
}
// Færir tölusetta hringi frá hver öðrum ef þeir skarast (betri sæti fá að vera á réttum stað)
function spread() {
  if (!umapReady) return;
  const placed = [], R = 25;
  for (const p of pins) {
    const pt = umap.project(p.ll);
    let off = [0, 0];
    for (let k = 0; k < 24; k++) {
      const q = [pt.x + off[0], pt.y + off[1]];
      if (placed.every(o => Math.hypot(o[0] - q[0], o[1] - q[1]) >= R)) break;
      const ring = 1 + Math.floor(k / 8), a = (k % 8) * Math.PI / 4 - Math.PI / 2;
      off = [Math.cos(a) * R * ring, Math.sin(a) * R * ring];
    }
    placed.push([pt.x + off[0], pt.y + off[1]]);
    p.marker.setOffset(off);
    p.el.classList.toggle('moved', off[0] !== 0 || off[1] !== 0);
  }
}
function openPopup(id) {
  const i = lastList.findIndex(r => r.c.id === id);
  if (i < 0) return;
  const r = lastList[i], c = r.c;
  popup?.remove();
  popup = new maplibregl.Popup({ offset: 14, className: 'vv-pop ut-pop', maxWidth: '300px' }).setLngLat([c.lon, c.lat])
    .setHTML(`<strong>${i + 1}. ${esc(c.nafn)}</strong> <span class="ut-rank" style="display:inline-grid;width:26px;height:26px;font-size:12px;background:${color(r.score)}">${Math.round(r.score)}</span>` +
      `<div class="ut-meta">${esc(c.landshluti)}${r.ok ? ' · ✅ uppfyllir skilyrðin' : ''}${powerNote(c)}</div>` +
      r.days.map(dayLine).join('') +
      `<div class="tjald-btns"><button class="tjald-btn" data-show="${esc(c.id)}">Sýna á Veðurspá-korti</button></div>`)
    .addTo(umap);
  // Lýsa upp í listanum
  document.querySelectorAll('.ut-card.hl, .ut-pin.hl').forEach(e => e.classList.remove('hl'));
  pins.find(p => p.id === id)?.el.classList.add('hl');
  const card = document.querySelector(`.ut-card[data-card="${CSS.escape(id)}"]`);
  if (card) { card.classList.add('hl'); if (window.innerWidth > 900) card.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
}

// ---------- Veðurlag og spilun yfir valda daga (dagtími kl. 8–22) ----------
let frames = [], fi = 0, framesKey = '', timer = null;
function buildFrames() {
  const g = window.vedurApp.getGrid();
  if (!g) return;
  const key = st.dagar.join(',') + '|' + g.sott;
  if (key === framesKey) return;
  framesKey = key;
  frames = [];
  g.timeMs.forEach((t, gi) => {
    const h = new Date(t).getUTCHours();
    if (h >= 8 && h <= 22 && st.dagar.includes(Math.floor(t / DAY) * DAY)) frames.push(gi);
  });
  // Byrjar kl. 14 fyrsta valda dags
  const want = st.dagar[0] + 14 * HOUR;
  fi = Math.max(0, frames.reduce((b, gi, i) => Math.abs(g.timeMs[gi] - want) < Math.abs(g.timeMs[frames[b]] - want) ? i : b, 0));
}
function renderLayer() {
  const app = window.vedurApp, g = app.getGrid();
  $('utPlayBar').hidden = !st.lag;
  if (!umapReady) return;
  if (!st.lag || !g) {
    if (umap.getLayer('ut-flotur')) umap.setLayoutProperty('ut-flotur', 'visibility', 'none');
    $('utLegend').hidden = true;
    stop();
    return;
  }
  buildFrames();
  if (!frames.length) return;
  fi = Math.min(fi, frames.length - 1);
  const gi = frames[fi], img = app.fieldImage(st.lag, gi);
  if (umap.getSource('ut-flotur')) { umap.getSource('ut-flotur').updateImage(img); umap.setLayoutProperty('ut-flotur', 'visibility', 'visible'); }
  else {
    umap.addSource('ut-flotur', { type: 'image', ...img });
    const firstSymbol = umap.getStyle().layers.find(l => l.type === 'symbol')?.id;
    umap.addLayer({ id: 'ut-flotur', type: 'raster', source: 'ut-flotur',
      paint: { 'raster-opacity': st.lag === 'hiti' || st.lag === 'urkoma' ? 0.85 : 1, 'raster-fade-duration': 0 } }, firstSymbol);
  }
  umap.setPaintProperty('ut-flotur', 'raster-opacity', st.lag === 'hiti' || st.lag === 'urkoma' ? 0.85 : 1);
  const model = g.models?.[gi] || 'HARMONIE';
  $('utTime').textContent = app.fmtTime(g.timeMs[gi]);
  $('utLegend').innerHTML = app.legendHtml(app.RAMPS[st.lag], model === 'HARMONIE' ? 'HARMONIE (DMI, 2 km)' : 'ECMWF (9 km)');
  $('utLegend').hidden = false;
}
const speed = window.vedurApp.setupSpeed('ut', () => { if (timer) { stop(); play(); } });
function stop() { if (timer) { clearInterval(timer); timer = null; $('utPlay').textContent = 'Spila'; } }
function play() {
  if (timer) return stop();
  if (!frames.length) return;
  if (fi >= frames.length - 1) fi = 0;
  $('utPlay').textContent = 'Stöðva';
  renderLayer();
  timer = setInterval(() => {
    if ($('view-utilega').hidden || fi >= frames.length - 1) return stop();
    fi++; renderLayer();
  }, 900 / speed());
}
$('utPlay').onclick = play;
$('utPrev').onclick = () => { stop(); fi = Math.max(0, fi - 1); renderLayer(); };
$('utNext').onclick = () => { stop(); fi = Math.min(frames.length - 1, fi + 1); renderLayer(); };

// ---------- Atburðir ----------
$('utMik').innerHTML = FACTORS.map(([k, n]) => `<label class="ut-ctl">${n} <select id="utMik_${k}">` +
  LEVELS.map(([v, t]) => `<option value="${v}">${t}</option>`).join('') + '</select></label>').join('');
$('view-utilega').addEventListener('click', e => {
  const day = e.target.closest('[data-day]');
  if (day) {
    const d = +day.dataset.day;
    st.dagar = st.dagar.includes(d) ? st.dagar.filter(x => x !== d) : [...st.dagar, d].sort((a, b) => a - b);
    if (!st.dagar.length) st.dagar = [d];
    stop(); save(); render();
  }
  const area = e.target.closest('[data-area]');
  if (area) { st.svaedi = st.svaedi === area.dataset.area ? '' : area.dataset.area; save(); render(); }
  const preset = e.target.closest('[data-preset]');
  if (preset) { const p = PRESETS[preset.dataset.preset]; st.minT = p.minT; st.maxW = p.maxW; st.mik = { ...p.mik }; save(); render(); }
  const pin = e.target.closest('[data-pin]');
  if (pin && umapReady) {
    const r = lastList.find(x => x.c.id === pin.dataset.pin);
    if (r) {
      if (window.innerWidth <= 900) $('utMap').scrollIntoView({ behavior: 'smooth', block: 'center' });
      umap.flyTo({ center: [r.c.lon, r.c.lat], zoom: Math.max(umap.getZoom(), 8) });
      umap.once('moveend', () => { spread(); openPopup(r.c.id); });
    }
  }
  const show = e.target.closest('[data-show]');
  if (show) window.vedurApp.focusCamp(show.dataset.show, (st.dagar[0] ?? Math.floor(Date.now() / DAY) * DAY) + 14 * HOUR);
});
$('view-utilega').addEventListener('input', e => {
  const t = e.target;
  if (t.id === 'utMinT') st.minT = +t.value;
  else if (t.id === 'utMaxW') st.maxW = +t.value;
  else if (t.id === 'utSturtur') st.sturtur = t.checked;
  else if (t.id === 'utRafmagn') st.rafmagn = t.value;
  else if (t.id === 'utFav') st.adeinsFav = t.checked;
  else if (t.id === 'utArea') st.svaedi = t.value;
  else if (t.id === 'utShow') st.syna = t.value;
  else if (t.id === 'utLayer') { st.lag = t.value; save(); renderLayer(); return; }
  else if (t.id.startsWith('utMik_')) st.mik[t.id.slice(6)] = t.value;
  else return;
  save(); render();
});
window.addEventListener('tjald-favs', () => { if (!$('view-utilega').hidden) render(); });

window.viewHooks = window.viewHooks || {};
window.viewHooks.utilega = async () => {
  render();
  await Promise.all([window.vedurApp.ensureCamps(), window.vedurApp.ensureGrid()]);
  render();
  umap?.resize();
};
})();
