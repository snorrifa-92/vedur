// „Útilega“: velur daga og skilyrði, gefur hverju tjaldsvæði einkunn út frá spánni (kl. 10–21)
// og sýnir bestu tjaldsvæðin og landshlutana. Allt reiknað í vafranum úr spánetinu – engin gervigreind.
(() => {
'use strict';
const $ = id => document.getElementById(id);
const DAY = 864e5, HOUR = 36e5;
const WEEKDAYS = ['Sun', 'Mán', 'Þri', 'Mið', 'Fim', 'Fös', 'Lau'];
const MONTHS = ['jan.', 'feb.', 'mar.', 'apr.', 'maí', 'jún.', 'júl.', 'ágú.', 'sep.', 'okt.', 'nóv.', 'des.'];
const KEY = 'vedur.utilega';
const RAIN = [['litid', 'Skiptir litlu', 15, 0.15], ['midlungs', 'Skiptir máli', 6, 0.3], ['mikid', 'Mjög mikilvægt', 3, 0.45]];
const fmt = (v, d = 0) => v == null || !Number.isFinite(v) ? '—' : (Math.round(v * 10 ** d) / 10 ** d).toString().replace('.', ',').replace(/^-0$/, '0');
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const clamp01 = v => Math.max(0, Math.min(1, v));

let st = { dagar: [], minT: 8, maxW: 8, rigning: 'midlungs', sturtur: false, rafmagn: false, adeinsFav: false, svaedi: '' };
try { Object.assign(st, JSON.parse(localStorage.getItem(KEY)) || {}); } catch {}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch {} };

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
  const [, , rainLimit, rainW] = RAIN.find(r => r[0] === st.rigning) || RAIN[1];
  const wT = 0.3, wW = 0.3, wS = 0.1, total = wT + wW + rainW + wS;
  const perDay = days.map(d => {
    const tS = clamp01((d.tMean - (st.minT - 4)) / 8), wS_ = clamp01(((st.maxW + 4) - d.wMax) / 7);
    const pS = clamp01(1 - d.pSum / rainLimit), sS = clamp01(1 - (d.sky ?? 50) / 100);
    const score = 100 * (wT * tS + wW * wS_ + rainW * pS + wS * sS) / total;
    const ok = d.tMean >= st.minT && d.wMax <= st.maxW && d.pSum <= rainLimit / 2;
    return { ...d, score, ok };
  });
  return { c, days: perDay, score: perDay.reduce((s, d) => s + d.score, 0) / perDay.length, ok: perDay.every(d => d.ok) };
}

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
  $('utMinT').value = st.minT; $('utMaxW').value = st.maxW; $('utRain').value = st.rigning;
  $('utSturtur').checked = st.sturtur; $('utRafmagn').checked = st.rafmagn; $('utFav').checked = st.adeinsFav;
  if (!$('utArea').options.length) {
    $('utArea').add(new Option('Allt landið', ''));
    for (const [k, n] of app.AREAS) $('utArea').add(new Option(n, k));
  }
  $('utArea').value = st.svaedi;

  // Einkunnir
  let list = camps.filter(c => (!st.sturtur || c.sturtur) && (!st.rafmagn || c.rafmagn) && (!st.adeinsFav || app.favs.has(c.id)))
    .map(c => scoreCamp(app, c)).filter(Boolean);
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
  const nOk = list.filter(r => r.ok).length;
  const dayTxt = st.dagar.map(d => WEEKDAYS[new Date(d).getUTCDay()]).join(', ');
  $('utStatus').textContent = `${dayTxt} · ${nOk} af ${list.length} tjaldsvæðum uppfylla öll skilyrði`;
  $('utList').innerHTML = list.slice(0, 20).map((r, i) => cardHtml(app, r, i)).join('') ||
    '<p class="note">Engin tjaldsvæði passa við valið.</p>';
}
const color = s => s >= 75 ? '#2f9e44' : s >= 55 ? '#94c11f' : s >= 35 ? '#f59f00' : '#e03131';
const skyIcon = s => s == null ? '' : s < 30 ? '☀️' : s < 70 ? '⛅' : '☁️';
function cardHtml(app, r, i) {
  const c = r.c, fav = app.favs.has(c.id);
  const days = r.days.map(d => `<span class="ut-dd${d.ok ? '' : ' bad'}"><b>${WEEKDAYS[new Date(d.day).getUTCDay()]}</b> ` +
    `${fmt(d.tMin)}–${fmt(d.tMax)}° · ${fmt(d.wMax)} m/s · ${fmt(d.pSum, 1)} mm ${skyIcon(d.sky)}</span>`).join('');
  const far = r.days.some(d => d.day > Date.now() + 4 * DAY);
  return `<div class="ut-card">
    <div class="ut-rank" style="background:${color(r.score)}">${Math.round(r.score)}</div>
    <div class="ut-body">
      <div class="ut-name">${i + 1}. ${esc(c.nafn)}${fav ? ' <span title="Eftirlæti">★</span>' : ''}${c.nytt ? ' <span class="tjald-new">Nýtt</span>' : ''}</div>
      <div class="ut-meta">${esc(c.landshluti)}${r.ok ? ' · ✅ uppfyllir skilyrðin' : ''}${far ? ' · óvissari spá' : ''}</div>
      <div class="ut-daysrow">${days}</div>
      <div class="tjald-btns">
        <button class="tjald-btn" data-show="${esc(c.id)}">Sýna á korti</button>
        <button class="tjald-btn" data-fav="${esc(c.id)}">${fav ? '★ Í eftirlæti' : '☆ Eftirlæti'}</button>
        ${c.vefur && /^https?:\/\//.test(c.vefur) ? `<a class="tjald-btn" href="${esc(c.vefur)}" target="_blank" rel="noopener">Vefur ↗</a>` : ''}
      </div>
    </div></div>`;
}

// Atburðir
$('view-utilega').addEventListener('click', e => {
  const day = e.target.closest('[data-day]');
  if (day) {
    const d = +day.dataset.day;
    st.dagar = st.dagar.includes(d) ? st.dagar.filter(x => x !== d) : [...st.dagar, d].sort((a, b) => a - b);
    if (!st.dagar.length) st.dagar = [d];
    save(); render();
  }
  const area = e.target.closest('[data-area]');
  if (area) { st.svaedi = st.svaedi === area.dataset.area ? '' : area.dataset.area; save(); render(); }
  const show = e.target.closest('[data-show]');
  if (show) window.vedurApp.focusCamp(show.dataset.show, st.dagar[0] + 14 * HOUR);
});
$('view-utilega').addEventListener('input', e => {
  const t = e.target;
  if (t.id === 'utMinT') st.minT = +t.value;
  else if (t.id === 'utMaxW') st.maxW = +t.value;
  else if (t.id === 'utRain') st.rigning = t.value;
  else if (t.id === 'utSturtur') st.sturtur = t.checked;
  else if (t.id === 'utRafmagn') st.rafmagn = t.checked;
  else if (t.id === 'utFav') st.adeinsFav = t.checked;
  else if (t.id === 'utArea') st.svaedi = t.value;
  else return;
  save(); render();
});
window.addEventListener('tjald-favs', () => { if (!$('view-utilega').hidden) render(); });
for (const [k, n] of RAIN) $('utRain').add(new Option(n, k));

window.viewHooks = window.viewHooks || {};
window.viewHooks.utilega = async () => {
  render();
  await Promise.all([window.vedurApp.ensureCamps(), window.vedurApp.ensureGrid()]);
  render();
};
})();
