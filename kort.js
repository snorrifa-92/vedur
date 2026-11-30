// Spákort Veðurstofu Íslands með sameiginlegri tímalínu.
(() => {
'use strict';

const BASE = 'https://eldri.vedur.is/photos/thattaspa_';
const TYPES = [
  { key: '10uv', title: 'Vindur', sub: 'm/s í 10 m hæð' },
  { key: '2t', title: 'Hiti', sub: '°C í 2 m hæð' },
  { key: 'urk-msl-10uv', title: 'Úrkoma', sub: 'mm/klst. og loftþrýstingur' },
];
const range = (a, b, s) => Array.from({ length: Math.floor((b - a) / s) + 1 }, (_, i) => a + i * s);
const MODELS = {
  ig:  { dir: 'ig_island', name: 'HARMONIE (2,5 km)', cycle: 3, steps: range(1, 72, 1) },
  ecm: { dir: 'ecm-is_island', name: 'ECMWF', cycle: 12, steps: [...range(81, 144, 3), ...range(150, 240, 6)] },
};
const HOUR = 36e5;
const WEEKDAYS = ['Sun', 'Mán', 'Þri', 'Mið', 'Fim', 'Fös', 'Lau'];
const MONTHS = ['jan.', 'feb.', 'mar.', 'apr.', 'maí', 'jún.', 'júl.', 'ágú.', 'sep.', 'okt.', 'nóv.', 'des.'];
const pad = (n, w = 2) => String(n).padStart(w, '0');
const $ = id => document.getElementById(id);

// Ísland er á UTC allt árið, svo UTC-tími er staðartími.
function url(model, type, run, step) {
  const d = new Date(run);
  const stamp = `${pad(d.getUTCFullYear() % 100)}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}_${pad(d.getUTCHours())}00`;
  return `${BASE}${model.dir}_${type.key}/${stamp}_${pad(step, 3)}.gif`;
}
function probe(src, timeout = 10000) {
  return new Promise(resolve => {
    const img = new Image();
    const t = setTimeout(() => { img.src = ''; resolve(false); }, timeout);
    img.onload = () => { clearTimeout(t); resolve(true); };
    img.onerror = () => { clearTimeout(t); resolve(false); };
    img.src = src;
  });
}
// Finnur nýjustu keyrslu líkans þar sem fyrsta og síðasta kort eru komin.
async function findRun(model) {
  let run = Math.floor(Date.now() / (model.cycle * HOUR)) * model.cycle * HOUR;
  for (let i = 0; i < 6; i++, run -= model.cycle * HOUR) {
    const t = TYPES[2], first = model.steps[0], last = model.steps[model.steps.length - 1];
    const [a, b] = await Promise.all([probe(url(model, t, run, first)), probe(url(model, t, run, last))]);
    if (a && b) return run;
  }
  return null;
}

let frames = [], idx = 0, loaded = false, loadedAt = 0, playTimer = null, cards = [];

function buildFrames(igRun, ecmRun) {
  const out = [];
  if (igRun !== null) for (const s of MODELS.ig.steps) out.push({ model: MODELS.ig, run: igRun, step: s, valid: igRun + s * HOUR });
  const lastIg = out.length ? out[out.length - 1].valid : -Infinity;
  if (ecmRun !== null) for (const s of MODELS.ecm.steps) {
    const valid = ecmRun + s * HOUR;
    if (valid > lastIg) out.push({ model: MODELS.ecm, run: ecmRun, step: s, valid });
  }
  return out;
}

function fmtTime(ms) {
  const d = new Date(ms);
  return `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()}. ${MONTHS[d.getUTCMonth()]} kl. ${pad(d.getUTCHours())}`;
}
function fmtRun(ms) {
  const d = new Date(ms);
  return `${d.getUTCDate()}. ${MONTHS[d.getUTCMonth()]} kl. ${pad(d.getUTCHours())}`;
}
const hoursFromStart = f => (f.valid - frames[0].valid) / HOUR;

function nearestIndex(h) {
  let best = 0;
  frames.forEach((f, i) => { if (Math.abs(hoursFromStart(f) - h) < Math.abs(hoursFromStart(frames[best]) - h)) best = i; });
  return best;
}
function nowIndex() { return nearestIndex((Date.now() - frames[0].valid) / HOUR); }

function preload(i) {
  const f = frames[i];
  if (f && !f.preloaded) { f.preloaded = true; for (const t of TYPES) new Image().src = url(f.model, t, f.run, f.step); }
}

function show(i) {
  if (!frames.length) return;
  idx = Math.max(0, Math.min(frames.length - 1, i));
  const f = frames[idx];
  cards.forEach(({ type, img, box }) => {
    box.classList.remove('missing');
    img.src = url(f.model, type, f.run, f.step);
  });
  $('kortTime').textContent = fmtTime(f.valid);
  $('kortModel').textContent = `${f.model.name} · +${f.step} klst.`;
  $('kortSlider').value = hoursFromStart(f);
  for (let k = 1; k <= 3; k++) { preload(idx + k); preload(idx - k); }
}

function buildTicks() {
  const ticks = $('kortTicks'), total = hoursFromStart(frames[frames.length - 1]);
  ticks.replaceChildren();
  const start = frames[0].valid, end = frames[frames.length - 1].valid;
  const narrow = ticks.clientWidth < 600;
  for (let t = Math.ceil(start / (6 * HOUR)) * 6 * HOUR; t <= end; t += 6 * HOUR) {
    const h = new Date(t).getUTCHours(), left = ((t - start) / HOUR / total * 100) + '%';
    if (h === 0) {
      const s = document.createElement('span');
      s.className = 'day'; s.style.left = left; s.textContent = WEEKDAYS[new Date(t).getUTCDay()];
      ticks.appendChild(s);
    } else if (!narrow && h === 12) {
      const s = document.createElement('span');
      s.className = 'hr'; s.style.left = left; s.textContent = '12';
      ticks.appendChild(s);
    }
  }
}

function buildCards() {
  const grid = $('kortGrid');
  grid.replaceChildren();
  cards = TYPES.map(type => {
    const fig = document.createElement('figure');
    fig.className = 'kort-card';
    fig.innerHTML = `<figcaption>${type.title} <small>${type.sub}</small></figcaption><div class="img"><img alt="${type.title}spá" draggable="false"></div>`;
    const img = fig.querySelector('img'), box = fig.querySelector('.img');
    img.onerror = () => { if (img.getAttribute('src')) box.classList.add('missing'); };
    grid.appendChild(fig);
    return { type, img, box, fig };
  });
  buildViewButtons();
}

// Strjúka/draga yfir kortin: til vinstri = fram í tíma.
function setupDrag() {
  const grid = $('kortGrid');
  let drag = null;
  grid.addEventListener('pointerdown', e => {
    if (e.button > 0) return;
    drag = { x: e.clientX, start: idx, moved: false, id: e.pointerId, card: e.target.closest('.kort-card') };
  });
  grid.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x;
    if (!drag.moved && Math.abs(dx) > 8) {
      drag.moved = true; grid.classList.add('dragging');
      try { grid.setPointerCapture(e.pointerId); } catch {}
      stop();
    }
    if (drag.moved) {
      const per = e.pointerType === 'touch' ? 28 : 18;
      const target = drag.start - Math.round(dx / per);
      if (target !== idx) show(target);
    }
  });
  const end = e => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.moved && e.type === 'pointerup' && drag.card) {
      const c = cards.find(c => c.fig === drag.card);
      setFocus(c && !c.fig.classList.contains('focus') ? c.type.key : null);
    }
    grid.classList.remove('dragging');
    drag = null;
  };
  grid.addEventListener('pointerup', end);
  grid.addEventListener('pointercancel', end);
}
// Sýna öll þrjú kortin (key = null) eða eitt stækkað. Hin kortin eru falin á meðan.
let focusKey = null;
function setFocus(key) {
  focusKey = key;
  cards.forEach(c => c.fig.classList.toggle('focus', c.type.key === key));
  $('kortGrid').classList.toggle('has-focus', !!key);
  document.querySelectorAll('#kortViews button').forEach(b => b.setAttribute('aria-pressed', String((b.dataset.key || null) === key)));
}
function buildViewButtons() {
  const box = $('kortViews');
  box.replaceChildren();
  for (const [key, label] of [[null, 'Öll kort'], ...TYPES.map(t => [t.key, t.title])]) {
    const b = document.createElement('button');
    b.textContent = label;
    if (key) b.dataset.key = key;
    b.onclick = () => setFocus(key);
    box.appendChild(b);
  }
  setFocus(focusKey);
}

function stop() {
  if (playTimer) { clearInterval(playTimer); playTimer = null; $('kortPlay').textContent = 'Spila'; }
}
function play() {
  if (playTimer) return stop();
  if (idx >= frames.length - 1) show(0);
  $('kortPlay').textContent = 'Stöðva';
  playTimer = setInterval(() => { if (idx >= frames.length - 1) stop(); else show(idx + 1); }, 800 / kortSpeed());
}

async function load() {
  loaded = true;
  loadedAt = Date.now();
  stop();
  $('kortStatus').textContent = 'Leita að nýjustu kortum…';
  buildCards();
  const [igRun, ecmRun] = await Promise.all([findRun(MODELS.ig), findRun(MODELS.ecm)]);
  frames = buildFrames(igRun, ecmRun);
  if (!frames.length) {
    $('kortStatus').textContent = 'Ekki tókst að sækja kort frá Veðurstofunni. Athugaðu nettengingu eða hvort eldri vefurinn sé enn opinn.';
    loaded = false;
    return;
  }
  const parts = [];
  if (igRun !== null) parts.push(`HARMONIE keyrt ${fmtRun(igRun)}`);
  if (ecmRun !== null) parts.push(`ECMWF keyrt ${fmtRun(ecmRun)}`);
  $('kortStatus').textContent = parts.join(' · ');
  $('kortSlider').max = hoursFromStart(frames[frames.length - 1]);
  buildTicks();
  show(nowIndex());
}

// ---------- Flipar ----------
const VIEWS = [...document.querySelectorAll('.tabs button')].map(b => b.dataset.view);
function setView(view) {
  document.querySelectorAll('.tabs button').forEach(b => b.setAttribute('aria-selected', b.dataset.view === view));
  for (const v of VIEWS) $('view-' + v).hidden = v !== view;
  document.body.classList.toggle('wide', view === 'kort');
  if (view !== 'kort') stop();
  if (view === 'kort' && (!loaded || Date.now() - loadedAt > 30 * 60e3)) load();   // leita að nýrri keyrslu eftir 30 mín.
  else if (view === 'kort' && frames.length) buildTicks();
  window.viewHooks?.[view]?.();
  try { localStorage.setItem('sparit.view', view); } catch {}
  if (location.hash !== '#' + view) history.replaceState(null, '', '#' + view);
}

window.setView = setView;
document.querySelectorAll('.tabs button').forEach(b => b.onclick = () => setView(b.dataset.view));

// ---------- Hraði spilunar (sameiginlegt fyrir Veðurspá og Spákort) ----------
const SPEEDS_K = [0.5, 1, 2, 4];
function setupSpeedK(prefix, onChange) {
  const input = $(prefix + 'Speed'), out = $(prefix + 'SpeedVal');
  let v = 1;
  try { const s = localStorage.getItem('vedur.hradi.' + prefix); if (s != null && SPEEDS_K[+s] != null) v = +s; } catch {}
  const apply = () => { out.textContent = SPEEDS_K[v] === 0.5 ? '½×' : SPEEDS_K[v] + '×'; };
  input.value = v; apply();
  input.oninput = () => { v = +input.value; apply(); try { localStorage.setItem('vedur.hradi.' + prefix, v); } catch {} onChange?.(); };
  return () => SPEEDS_K[v];
}
// Hraðabreyting á meðan spilað er tekur gildi strax
const kortSpeed = setupSpeedK('kort', () => { if (playTimer) { stop(); play(); } });
$('kortPrev').onclick = () => { stop(); show(idx - 1); };
$('kortNext').onclick = () => { stop(); show(idx + 1); };
$('kortNow').onclick = () => { stop(); if (frames.length) show(nowIndex()); };
$('kortPlay').onclick = play;
$('kortSlider').oninput = e => { stop(); show(nearestIndex(+e.target.value)); };
document.addEventListener('keydown', e => {
  if ($('view-kort').hidden || e.target.matches('input, select, textarea')) return;
  if (e.key === 'ArrowLeft') { stop(); show(idx - 1); e.preventDefault(); }
  if (e.key === 'ArrowRight') { stop(); show(idx + 1); e.preventDefault(); }
  if (e.key === 'Escape') setFocus(null);
});
new ResizeObserver(() => { if (frames.length && !$('view-kort').hidden) buildTicks(); }).observe($('kortTicks'));
// Ef síðan hefur staðið opin er leitað að nýrri keyrslu þegar komið er aftur að henni.
const refreshKort = () => { if (!document.hidden && !$('view-kort').hidden && loaded && Date.now() - loadedAt > 30 * 60e3) load(); };
document.addEventListener('visibilitychange', refreshKort);
setInterval(refreshKort, 5 * 60e3);
setupDrag();

// Staðaspár (fyrsti flipinn) er aðalsíðan; slóð með #sparit eða #kort opnar þann flipa beint.
const initial = location.hash.slice(1);
setView(VIEWS.includes(initial) ? initial : VIEWS[0]);
})();
