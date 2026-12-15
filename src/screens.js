// Live screens: simulated SCADA, PLC online, retrofit, line, energy, health check and board repair.
// DOM + SVG only (no three.js), so the 3D page, the 2D page and a future video page share it.
// Every value that moves is simulated; case facts come from content.json (sourced from aas-engineering.com).
import { esc, linkOf } from './content.js?v=202612151637';

const TICK = 200;
const MYT = { timeZone: 'Asia/Kuala_Lumpur' };
const clockText = () => new Date().toLocaleTimeString('en-GB', MYT);
const n = (v, d = 1) => Number(v).toFixed(d);
const wob = (t, s = 1, ph = 0) => (Math.sin(t * .37 * s + ph) + .5 * Math.sin(t * 1.13 * s + ph * 2) + .25 * Math.sin(t * 2.9 * s + ph * 3)) / 1.75;
const mmss = s => { s = Math.max(0, Math.ceil(s)); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** Finds [data-v="key"] nodes once, then sets text, class or attributes cheaply on every tick. */
function binder(root) {
  const cache = new Map();
  const q = k => { if (!cache.has(k)) cache.set(k, [...root.querySelectorAll(`[data-v="${k}"]`)]); return cache.get(k); };
  return {
    txt(k, v) { v = String(v); for (const e of q(k)) if (e.textContent !== v) e.textContent = v; },
    cls(k, c) { for (const e of q(k)) if (e.dataset.c !== c) { for (const o of (e.dataset.c || '').split(' ').filter(Boolean)) e.classList.remove(o); for (const o of c.split(' ').filter(Boolean)) e.classList.add(o); e.dataset.c = c; } },
    attr(k, a, v) { for (const e of q(k)) e.setAttribute(a, v); },
    on(k, b) { this.cls(k, b ? 'on' : ''); }
  };
}

/* ---------- SVG pieces (strings) ---------- */
const uw = u => u ? Math.max(22, u.length * 7 + 6) : 0;
const vb = (x, y, key, unit, label, w = 96) => { w = Math.max(w, uw(unit) + 66);
  return `<g class="vb" transform="translate(${x},${y})">${label ? `<text class="lbl" x="0" y="-6">${label}</text>` : ''}<rect width="${w}" height="24" rx="3"/>` +
  `<text class="num" x="${w - uw(unit) - 6}" y="17" text-anchor="end" data-v="${key}">--</text>${unit ? `<text class="unit" x="${w - uw(unit) - 2}" y="17">${unit}</text>` : ''}</g>`; };
const vbi = (x, y, key, label, unit, w = 86) =>
  `<g class="vb" transform="translate(${x},${y})"><rect width="${w}" height="24" rx="3"/><text class="unit" x="6" y="16">${label}</text>` +
  `<text class="num" x="${w - (unit ? 26 : 6)}" y="17" text-anchor="end" data-v="${key}">--</text>${unit ? `<text class="unit" x="${w - 22}" y="17">${unit}</text>` : ''}</g>`;
const lamp = (x, y, key, r = 7) => `<circle class="lamp" cx="${x}" cy="${y}" r="${r}" data-v="${key}"/>`;
const pump = (x, y, key, label, r = 22) =>
  `<g class="pump" data-v="${key}" transform="translate(${x},${y})"><circle r="${r}"/><path d="M${-r * .45} ${-r * .62} L${r * .72} 0 L${-r * .45} ${r * .62} Z"/>${label ? `<text class="tag" y="${r + 16}" text-anchor="middle">${label}</text>` : ''}</g>`;
const line = (d, key, cls = '') => `<path class="pipe ${cls}" d="${d}"/><path class="flow ${cls}" d="${d}" data-v="${key}"/>`;
const trendSVG = (key, series) => `<svg class="trend" viewBox="0 0 600 90" preserveAspectRatio="none" aria-hidden="true">
  <rect class="tbg" width="600" height="90"/>${[0, 1, 2].map(i => `<line class="tgrid" x1="0" x2="600" y1="${15 + i * 30}" y2="${15 + i * 30}"/>`).join('')}
  ${series.map((s, i) => `<polyline class="tl tl${i}" data-v="${key}${i}" points=""/>`).join('')}</svg>`;
const pushHist = (arr, v, max = 120) => { arr.push(v); if (arr.length > max) arr.shift(); };
const poly = (arr, lo, hi, max = 120) => arr.map((v, i) => `${(i + (max - arr.length)) * (600 / (max - 1))},${90 - clamp((v - lo) / (hi - lo), 0, 1) * 80 - 5}`).join(' ');

/* ======================= SCADA ======================= */
function scadaScreen(api) {
  const el = document.createElement('div'); el.className = 'lv-screen';
  const S = { auto: true, duty: 'A', rotLen: 45, rotLeft: 45, fx: {}, nextAl: 18, alarms: [], h: { ph: [], hz: [], res: [] }, lastH: 0, naoh: 64, dosing: false };
  const now0 = Date.now();
  const stamp = (msAgo = 0) => new Date(Date.now() - msAgo).toLocaleTimeString('en-GB', MYT);
  S.alarms = [
    { time: stamp(14 * 60e3), pri: 'Low', tag: 'AL-031', msg: 'Compressor 2 service hours due', state: 'ACKED' },
    { time: stamp(42 * 60e3), pri: 'Medium', tag: 'AL-118', msg: 'Scrubber A spray pressure low', state: 'CLEARED' },
    { time: stamp(95 * 60e3), pri: 'High', tag: 'AL-305', msg: 'UPW loop resistivity below 17 MΩ·cm', state: 'CLEARED' }];
  const POOL = [
    { tag: 'AL-214', msg: 'Scrubber B sump level low', pri: 'Medium', fx: 'sumpLow' },
    { tag: 'AL-305', msg: 'UPW loop resistivity below 17 MΩ·cm', pri: 'High', fx: 'resLow' },
    { tag: 'AL-122', msg: 'Duty scrubber differential pressure high', pri: 'Medium', fx: 'dpHigh' },
    { tag: 'AL-040', msg: 'Compressed air header pressure low', pri: 'High', fx: 'airLow' }];
  let pi = 0;

  el.innerHTML = `
  <section data-tab="overview" class="lv-pane">
    <div class="lv-ctrl"><b class="hdr">PLANT UTILITIES · OVERVIEW</b><span class="sp"></span><span class="st" data-v="ovAl">0 active alarms</span></div>
    <div class="ov-grid">
      ${[['scrubber', 'Scrubber system', [['Duty group', 'ovDuty', ''], ['Differential pressure', 'ovDp', 'Pa'], ['pH (duty)', 'ovPh', ''], ['Fan', 'ovHz', 'Hz']]],
         ['upw', 'Ultrapure water', [['Loop resistivity', 'ovRes', 'MΩ·cm'], ['Storage tank', 'ovTank', '%'], ['Loop flow', 'ovFlow', 'm³/h']]],
         ['air', 'Compressed air', [['Header pressure', 'ovAir', 'bar'], ['Compressor load', 'ovLoad', '%']]],
         ['chiller', 'Chiller', [['Supply water', 'ovChs', '°C'], ['Return water', 'ovChr', '°C'], ['Load', 'ovChl', '%']]],
         ['power', 'Power', [['Plant demand', 'ovKw', 'kW'], ['Tariff period', 'ovPeak', '']]],
         ['solar', 'Rooftop solar', [['Solar output', 'ovPv', 'kW'], ['Irradiance', 'ovIrr', 'W/m²']]],
         ['alarms', 'Alarms', [['Active', 'ovAct', ''], ['Last', 'ovLast', '']]]
        ].map(([id, name, rows]) => `<button class="ov-tile" type="button" data-ov="${id}" aria-label="Open ${name}"><span class="ov-h"><i class="dot" data-v="ovL_${id}"></i>${name}<em>Open →</em></span>
          ${rows.map(([l, k, u]) => `<span class="ov-r"><span>${l}</span><b><span data-v="${k}">--</span> <small>${u}</small></b></span>`).join('')}</button>`).join('')}
    </div>
    <div class="al-wrap"><b class="mini-h">Recent alarms</b><table class="al"><tbody data-v="alMini"></tbody></table></div>
  </section>

  <section data-tab="scrubber" class="lv-pane">
    <div class="lv-ctrl"><b class="hdr">SCRUBBER SYSTEM · DUAL GROUP</b>
      <span class="grp"><button class="hb" type="button" data-act="auto">AUTO</button><button class="hb" type="button" data-act="man">MANUAL</button></span>
      <button class="hb" type="button" data-act="rotate">ROTATE NOW</button><span class="sp"></span>
      <span class="st">Duty <b data-v="dutyT">A</b></span><span class="st">Next rotation <b data-v="rotT">--</b></span></div>
    <div class="sx"><svg viewBox="0 0 1000 540" role="img" aria-label="Scrubber process graphic">
      <defs><pattern id="pk" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="10" stroke="#9aa3ab" stroke-width="3"/></pattern></defs>
      <text class="tag" x="20" y="488">PROCESS EXHAUST →</text>
      <path class="duct" d="M20 505 H535 V380 H560 M225 505 V380 H250"/><path class="duct-in" d="M20 505 H535 V380 H560 M225 505 V380 H250"/>
      ${line('M20 505 H225 V380 H250', 'gasA', 'gas')}${line('M225 505 H535 V380 H560', 'gasB', 'gas')}
      <g class="damper" data-v="dmpA" transform="translate(225,450)"><circle r="12"/><line x1="-11" y1="0" x2="11" y2="0"/></g>
      <g class="damper" data-v="dmpB" transform="translate(535,450)"><circle r="12"/><line x1="-11" y1="0" x2="11" y2="0"/></g>
      <path class="duct" d="M335 150 V95 H830 M645 150 V95 M892 95 H930"/><path class="duct-in" d="M335 150 V95 H830 M645 150 V95 M892 95 H930"/>
      ${line('M335 150 V95 H828', 'outA', 'gas')}${line('M645 150 V95', 'outB', 'gas')}${line('M892 95 H928', 'outF', 'gas')}
      ${['A', 'B'].map((g, i) => { const x = i ? 560 : 250; return `
        <rect class="eq" x="${x}" y="150" width="100" height="290" rx="10"/>
        <text class="tag" x="${x + 6}" y="142">TOWER ${g}</text><circle class="lamp" cx="${x + 92}" cy="137" r="6" data-v="tw${g}"/>
        <line class="spr" x1="${x + 10}" y1="185" x2="${x + 90}" y2="185"/>${[0, 1, 2, 3].map(k => `<path class="noz" d="M${x + 20 + k * 20} 185 l-6 12 h12 z"/>`).join('')}
        <rect x="${x + 10}" y="220" width="80" height="100" fill="url(#pk)" stroke="#6b747c"/><text class="unit" x="${x + 50}" y="214" text-anchor="middle">PACKING</text>
        ${vbi(x + 7, 330, 'dp' + g, 'ΔP', 'Pa')}${vbi(x + 7, 358, 'ph' + g, 'pH', '')}
        <rect class="eq2" x="${x}" y="392" width="100" height="48"/><rect class="lvl" data-v="lv${g}" x="${x + 2}" y="410" width="96" height="28"/>
        <text class="num sm" x="${x + 50}" y="430" text-anchor="middle" data-v="lvT${g}">--</text>`; }).join('')}
      ${line('M350 415 H378', 'suA')}${line('M422 415 H440 V185 H350', 'dsA')}${pump(400, 415, 'pA', 'P-101A')}
      ${line('M660 415 H688', 'suB')}${line('M732 415 H750 V185 H660', 'dsB')}${pump(710, 415, 'pB', 'P-101B')}
      <g class="fan" data-v="fan" transform="translate(860,95)"><circle r="32"/><g class="blades"><path d="M0 0 L-6 -26 L6 -26 Z M0 0 L26 -6 L26 6 Z M0 0 L6 26 L-6 26 Z M0 0 L-26 6 L-26 -6 Z"/></g><circle r="5" class="hub"/></g>
      <text class="tag" x="860" y="148" text-anchor="middle">EXHAUST FAN</text>
      <rect class="eq" x="930" y="30" width="40" height="490" rx="4"/><text class="tag" x="950" y="20" text-anchor="middle">STACK</text>
      ${vb(800, 178, 'hz', 'Hz', 'FAN VFD')}${vb(800, 228, 'kw', 'kW', 'FAN POWER')}${vb(790, 278, 'flow', 'm³/h', 'STACK FLOW', 116)}
      <rect class="eq" x="800" y="330" width="70" height="90" rx="6"/><rect class="lvl naoh" data-v="naohL" x="802" y="360" width="66" height="58"/>
      <text class="tag" x="835" y="350" text-anchor="middle">NaOH</text><text class="num sm" x="835" y="398" text-anchor="middle" data-v="naohT">--</text>
      ${line('M835 420 V440', 'dsx', 'chem')}${pump(835, 456, 'dose', '', 13)}<text class="tag" x="856" y="486">DOSING</text>
      ${line('M822 456 H680 V432 H660', 'doB', 'chem')}${line('M680 456 V470 H370 V432 H350', 'doA', 'chem')}
    </svg></div>
    <div class="lv-trend"><span class="tk"><i class="k0"></i>pH, duty tower (6–9)</span><span class="tk"><i class="k1"></i>Fan speed (30–50 Hz)</span>${trendSVG('trS', [0, 1])}</div>
  </section>

  <section data-tab="upw" class="lv-pane">
    <div class="lv-ctrl"><b class="hdr">ULTRAPURE WATER · RO / EDI / UV</b><span class="sp"></span><span class="st">Loop <b data-v="resT">--</b> MΩ·cm</span></div>
    <div class="sx"><svg viewBox="0 0 1000 540" role="img" aria-label="Ultrapure water process graphic">
      <rect class="eq" x="20" y="150" width="70" height="110" rx="6"/><text class="tag" x="55" y="140" text-anchor="middle">FEED</text>
      ${line('M90 230 H118', 'u1')}${pump(140, 230, 'uP1', 'P-01', 20)}${line('M160 230 H190', 'u2')}
      <rect class="eq" x="190" y="140" width="48" height="120" rx="20"/><text class="tag" x="214" y="132" text-anchor="middle">MMF</text>
      ${line('M238 230 H270', 'u3')}<rect class="eq" x="270" y="140" width="48" height="120" rx="20"/><text class="tag" x="294" y="132" text-anchor="middle">ACF</text>
      ${line('M318 230 H350', 'u4')}<rect class="eq" x="350" y="200" width="22" height="60" rx="4"/><text class="tag" x="361" y="192" text-anchor="middle">5µm</text>
      ${line('M372 230 H398', 'u5')}${pump(420, 230, 'uP2', 'HP PUMP', 20)}${line('M440 230 H458 V184 H470 M458 230 H470', 'u6')}
      <rect class="eq" x="470" y="170" width="170" height="28" rx="14"/><rect class="eq" x="470" y="216" width="170" height="28" rx="14"/><text class="tag" x="555" y="162" text-anchor="middle">REVERSE OSMOSIS</text>
      ${line('M640 184 H660 V205 H680 M640 230 H660', 'u7')}
      <rect class="eq" x="680" y="150" width="60" height="110" rx="4"/>${[0, 1, 2, 3, 4].map(k => `<line class="stk" x1="686" x2="734" y1="${165 + k * 20}" y2="${165 + k * 20}"/>`).join('')}<text class="tag" x="710" y="142" text-anchor="middle">EDI</text>
      ${line('M740 205 H770', 'u8')}<rect class="eq uv" data-v="uvG" x="770" y="190" width="80" height="30" rx="15"/><text class="tag" x="810" y="182" text-anchor="middle">UV</text>
      ${line('M850 205 H880', 'u9')}
      <rect class="eq" x="880" y="120" width="90" height="190" rx="10"/><rect class="lvl" data-v="tankL" x="883" y="170" width="84" height="137"/><text class="tag" x="925" y="112" text-anchor="middle">UPW TANK</text>
      <text class="num sm" x="925" y="250" text-anchor="middle" data-v="tankT">--</text>
      ${line('M925 310 V338', 'u10')}${pump(925, 360, 'uP3', '', 20)}<text class="tag" x="895" y="365" text-anchor="end">P-02</text>
      ${line('M925 382 V430 H80 V480 H985 V280 H970', 'loop')}
      ${[700, 500, 300].map((x, i) => `<line class="pipe thin" x1="${x}" y1="430" x2="${x}" y2="455"/><rect class="eq2" x="${x - 18}" y="455" width="36" height="16" rx="3"/><text class="tag" x="${x}" y="500" text-anchor="middle">POU-${i + 1}</text>`).join('')}
      ${vb(20, 296, 'feedC', 'µS/cm', 'FEED CONDUCTIVITY', 128)}${vb(480, 278, 'roC', 'µS/cm', 'RO PERMEATE', 116)}${vb(660, 300, 'ediR', 'MΩ·cm', 'EDI OUTLET', 116)}
      ${vb(780, 248, 'uvI', '%', 'UV INTENSITY', 90)}${vb(130, 384, 'loopR', 'MΩ·cm', 'LOOP RESISTIVITY', 128)}${vb(560, 384, 'loopF', 'm³/h', 'LOOP FLOW', 110)}${vb(760, 384, 'loopP', 'bar', 'LOOP PRESSURE', 100)}
    </svg></div>
    <div class="lv-trend"><span class="tk"><i class="k0"></i>Loop resistivity (15–18.5 MΩ·cm)</span>${trendSVG('trU', [0])}</div>
  </section>

  <section data-tab="alarms" class="lv-pane">
    <div class="lv-ctrl"><b class="hdr">ALARM SUMMARY</b><span class="sp"></span><button class="hb" type="button" data-act="ack">ACKNOWLEDGE ALL</button></div>
    <div class="al-wrap"><table class="al"><thead><tr><th>Time</th><th>Priority</th><th>Tag</th><th>Message</th><th>State</th></tr></thead><tbody data-v="alBody"></tbody></table></div>
  </section>
  <div class="al-banner" data-v="banner"><b data-v="banTag"></b> <span data-v="banMsg"></span><button class="hb sm" type="button" data-act="ack">ACK</button></div>`;
  const B = binder(el);
  const alBody = el.querySelector('[data-v="alBody"]');
  const alMini = el.querySelector('[data-v="alMini"]');
  const drawAlarms = () => {
    alMini.innerHTML = S.alarms.slice(0, 4).map(a => `<tr class="p-${a.pri.toLowerCase()} s-${a.state.toLowerCase()}"><td>${a.time}</td><td>${a.tag}</td><td>${esc(a.msg)}</td><td>${a.state}</td></tr>`).join('');
    alBody.innerHTML = S.alarms.map(a => `<tr class="p-${a.pri.toLowerCase()} s-${a.state.toLowerCase()}"><td>${a.time}</td><td>${a.pri}</td><td>${a.tag}</td><td>${esc(a.msg)}</td><td>${a.state}</td></tr>`).join('');
  };
  const rotate = why => { S.duty = S.duty === 'A' ? 'B' : 'A'; S.rotLeft = S.rotLen; api.toast(`Duty rotated to group ${S.duty}${why ? ` · ${why}` : ''}`); };
  el.addEventListener('click', e => {
    const a = e.target.closest('[data-act]')?.dataset.act; const ov = e.target.closest('[data-ov]')?.dataset.ov;
    if (a === 'auto') S.auto = true; if (a === 'man') S.auto = false; if (a === 'rotate') rotate('operator');
    if (a === 'ack') { for (const x of S.alarms) if (x.state === 'ACTIVE') x.state = 'ACKED'; drawAlarms(); }
    if (ov) ov === 'power' ? api.open('energy') : ov === 'solar' ? api.open('solar') : ov === 'air' || ov === 'chiller' ? api.toast('This demo has graphics for the scrubber and UPW systems.') : api.tab(ov);
  });
  drawAlarms();
  for (let k = -120; k < 0; k++) { pushHist(S.h.ph, 7.4 + .14 * wob(k, 1.4, 2)); pushHist(S.h.hz, 42 + 1.3 * wob(k, .8, 1)); pushHist(S.h.res, Math.min(18.2, 18.05 + .08 * wob(k, 2))); }

  function tick(t, dt) {
    const fx = k => (S.fx[k] || 0) > t;
    if (S.auto) { S.rotLeft -= dt; if (S.rotLeft <= 0) rotate('timer'); }
    if (t > S.nextAl) {
      const p = POOL[pi++ % POOL.length]; S.fx[p.fx] = t + 14; S.nextAl = t + 32;
      S.alarms.unshift({ time: stamp(), pri: p.pri, tag: p.tag, msg: p.msg, state: 'ACTIVE', until: t + 14 }); S.alarms = S.alarms.slice(0, 12); drawAlarms();
    }
    for (const a of S.alarms) if (a.until && a.until < t && a.state !== 'CLEARED') { a.state = 'CLEARED'; a.until = 0; drawAlarms(); }
    const A = S.duty === 'A';
    const dpD = 610 + 40 * wob(t) + (fx('dpHigh') ? 380 : 0), phD = 7.4 + .14 * wob(t, 1.4, 2), hz = 42 + 1.3 * wob(t, .8, 1) + (fx('dpHigh') ? 4 : 0);
    const lvD = 62 + 3 * wob(t, 1, 3), lvS = 70;
    const lvA = A ? lvD : lvS, lvB = A ? (fx('sumpLow') ? 26 : lvS) : (fx('sumpLow') ? 26 : lvD);
    S.dosing = phD < 7.36; if (S.dosing) S.naoh = Math.max(20, S.naoh - .01);
    B.txt('dutyT', S.duty); B.txt('rotT', S.auto ? mmss(S.rotLeft) : 'MANUAL');
    for (const g of ['A', 'B']) {
      const d = (g === 'A') === A;
      B.txt('dp' + g, d ? n(dpD, 0) : '0'); B.txt('ph' + g, d ? n(phD, 2) : '7.80');
      const lv = g === 'A' ? lvA : lvB; B.attr('lv' + g, 'y', 438 - lv * .44); B.attr('lv' + g, 'height', lv * .44); B.txt('lvT' + g, `${n(lv, 0)} %`);
      B.cls('tw' + g, (g === 'B' && fx('sumpLow')) || (d && fx('dpHigh')) ? 'warn' : d ? 'on' : '');
      B.cls('p' + g, d ? 'on' : ''); B.on('su' + g, d); B.on('ds' + g, d); B.on('gas' + g, d); B.on('out' + g, d);
      B.cls('dmp' + g, d ? 'open' : '');
    }
    B.on('outF', true); B.cls('fan', 'on');
    B.txt('hz', n(hz)); B.txt('kw', n(18.5 * Math.pow(hz / 50, 3))); B.txt('flow', n(12000 * hz / 50, 0));
    B.attr('naohL', 'y', 418 - S.naoh * .58); B.attr('naohL', 'height', S.naoh * .58); B.txt('naohT', `${n(S.naoh, 0)} %`);
    B.cls('dose', S.dosing ? 'on' : ''); for (const k of ['dsx', 'doA', 'doB']) B.on(k, S.dosing && (k !== 'doA' || A) && (k !== 'doB' || !A));
    el.querySelectorAll('[data-act=auto],[data-act=man]').forEach(b => b.setAttribute('aria-pressed', String((b.dataset.act === 'auto') === S.auto)));
    // UPW
    const res = fx('resLow') ? 16.4 + .1 * wob(t) : Math.min(18.2, 18.05 + .08 * wob(t, 2)), tank = 72 + 4 * wob(t, .5, 1);
    B.txt('feedC', n(182 + 9 * wob(t, .6), 0)); B.txt('roC', n(4.2 + .3 * wob(t, 1.1, 1), 2)); B.txt('ediR', n(Math.min(18.2, 17.6 + .25 * wob(t, .9, 2)), 2));
    B.txt('uvI', n(92 + wob(t, .7, 3), 0)); B.txt('loopR', n(res, 2)); B.txt('resT', n(res, 2)); B.txt('loopF', n(6.8 + .2 * wob(t, 1.3), 2)); B.txt('loopP', n(3.1 + .05 * wob(t, 1.7), 2));
    B.attr('tankL', 'y', 307 - tank * 1.37); B.attr('tankL', 'height', tank * 1.37); B.txt('tankT', `${n(tank, 0)} %`); B.cls('uvG', 'on');
    for (const k of ['u1', 'u2', 'u3', 'u4', 'u5', 'u6', 'u7', 'u8', 'u9', 'u10', 'loop']) B.on(k, true);
    for (const k of ['uP1', 'uP2', 'uP3']) B.cls(k, 'on');
    // overview
    const act = S.alarms.filter(a => a.state === 'ACTIVE'), air = fx('airLow') ? 5.9 : 6.9 + .1 * wob(t, 1.2), kw = 452 + 30 * wob(t, .4, 2);
    const peak = api.peak();
    B.txt('ovDuty', `Group ${S.duty}`); B.txt('ovDp', n(dpD, 0)); B.txt('ovPh', n(phD, 2)); B.txt('ovHz', n(hz));
    B.txt('ovRes', n(res, 2)); B.txt('ovTank', n(tank, 0)); B.txt('ovFlow', n(6.8 + .2 * wob(t, 1.3), 2));
    B.txt('ovAir', n(air, 2)); B.txt('ovLoad', n(68 + 9 * wob(t, .9), 0)); B.txt('ovChs', n(7 + .2 * wob(t, .5), 1)); B.txt('ovChr', n(12.1 + .3 * wob(t, .6, 1), 1)); B.txt('ovChl', n(64 + 6 * wob(t, .3), 0));
    const sol = solarNow(t); B.txt('ovPv', n(sol.ac, 0)); B.txt('ovIrr', n(sol.G, 0)); B.cls('ovL_solar', sol.ac > 1 ? 'on' : '');
    B.txt('ovKw', n(kw, 0)); B.txt('ovPeak', peak ? 'Peak' : 'Off-peak'); B.txt('ovAct', act.length); B.txt('ovLast', S.alarms[0]?.tag || '—');
    B.cls('ovL_scrubber', fx('dpHigh') || fx('sumpLow') ? 'warn' : 'on'); B.cls('ovL_upw', fx('resLow') ? 'alm' : 'on'); B.cls('ovL_air', fx('airLow') ? 'alm' : 'on');
    B.cls('ovL_chiller', 'on'); B.cls('ovL_power', peak ? 'warn' : 'on'); B.cls('ovL_alarms', act.length ? 'alm' : 'on');
    B.txt('ovAl', `${act.length} active alarm${act.length === 1 ? '' : 's'}`);
    B.cls('banner', act.length ? 'on' : ''); if (act[0]) { B.txt('banTag', act[0].tag); B.txt('banMsg', `${act[0].time} · ${act[0].msg}`); }
    if (t - S.lastH > 1 || !S.drawn) { S.lastH = t; S.drawn = 1; pushHist(S.h.ph, phD); pushHist(S.h.hz, hz); pushHist(S.h.res, res);
      B.attr('trS0', 'points', poly(S.h.ph, 6, 9)); B.attr('trS1', 'points', poly(S.h.hz, 30, 50)); B.attr('trU0', 'points', poly(S.h.res, 15, 18.5)); }
  }
  return { el, tick, show() {} };
}

/* ======================= PLC online + fault trace ======================= */
function plcScreen(api) {
  const el = document.createElement('div'); el.className = 'lv-screen';
  const P = { auto: true, fault: false, estop: true, et: 0, PT: 20, rot: false, flash: 0, dutyA: true, clearAt: 0, log: [] };
  const F = { tq: false, flt: false, step: -1, playing: 0 };
  const X0 = 40, X1 = 640;
  const ct = (x, y, name, key, nc = false, edge = '') => `<g class="lc" data-v="${key}"><rect class="hl" x="${x - 6}" y="${y - 17}" width="28" height="34" rx="3"/>` +
    `<line x1="${x}" y1="${y - 15}" x2="${x}" y2="${y + 15}"/><line x1="${x + 16}" y1="${y - 15}" x2="${x + 16}" y2="${y + 15}"/>` +
    `${nc ? `<line x1="${x - 2}" y1="${y + 12}" x2="${x + 18}" y2="${y - 12}"/>` : ''}${edge ? `<text class="edge" x="${x + 8}" y="${y + 5}" text-anchor="middle">${edge}</text>` : ''}<text class="nm" x="${x + 8}" y="${y - 24}" text-anchor="middle">${name}</text></g>`;
  const coil = (x, y, name, key) => `<g class="lc coil" data-v="${key}"><rect class="hl" x="${x - 4}" y="${y - 17}" width="34" height="34" rx="17"/>` +
    `<path d="M${x + 6} ${y - 14} Q${x - 4} ${y} ${x + 6} ${y + 14}"/><path d="M${x + 20} ${y - 14} Q${x + 30} ${y} ${x + 20} ${y + 14}"/><text class="nm" x="${x + 13}" y="${y - 24}" text-anchor="middle">${name}</text></g>`;
  const w = (x1, y1, x2, y2, key) => `<line class="lw" data-v="${key}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
  const rung = (no, y, cmt) => `<text class="rn" x="6" y="${y + 5}">${String(no).padStart(4, '0')}</text><text class="cmt" x="${X0 + 8}" y="${y - 40}">// ${cmt}</text>`;
  const ladder = `
    <svg class="ladder" viewBox="0 0 680 560" role="img" aria-label="Ladder logic, online">
      <rect width="680" height="560" class="lbg"/><line class="rail" x1="${X0}" y1="20" x2="${X0}" y2="545"/><line class="rail" x1="${X1}" y1="20" x2="${X1}" y2="545"/>
      ${rung(0, 75, 'Duty timer: counts while in auto')}
      ${w(X0, 75, 90, 75, 'r0a')}${ct(90, 75, 'Auto_Mode', 'c0a')}${w(106, 75, 200, 75, 'r0b')}${ct(200, 75, 'Rotate_Req', 'c0b', true)}${w(216, 75, 330, 75, 'r0c')}
      <g class="fb" data-v="ton"><rect x="330" y="50" width="150" height="58" rx="4"/><text class="fbt" x="405" y="66" text-anchor="middle">TON · Duty_Timer</text>
        <text class="fbp" x="340" y="86">PT  T#${P.PT}s</text><text class="fbp" x="340" y="101">ET  <tspan data-v="etT">0.0</tspan> s</text></g>
      ${rung(1, 185, 'Rotate when the duty timer is done OR the duty group has a fault')}
      ${w(X0, 185, 90, 185, 'r1a')}${ct(90, 185, 'Auto_Mode', 'c1a')}${w(106, 185, 170, 185, 'r1b')}
      ${w(170, 185, 170, 245, 'r1bv')}${w(170, 185, 240, 185, 'r1u1')}${ct(240, 185, 'Duty_Timer.Q', 'c1q')}${w(256, 185, 330, 185, 'r1u2')}
      ${w(170, 245, 240, 245, 'r1l1')}${ct(240, 245, 'Duty_Grp_Fault', 'c1f')}${w(256, 245, 330, 245, 'r1l2')}${w(330, 245, 330, 185, 'r1jv')}
      ${w(330, 185, 540, 185, 'r1c')}${coil(540, 185, 'Rotate_Req', 'k1')}${w(570, 185, X1, 185, 'r1d')}
      ${rung(2, 320, 'Toggle the duty group on each rotate request')}
      ${w(X0, 320, 90, 320, 'r2a')}${ct(90, 320, 'Rotate_Req', 'c2a', false, 'P')}${w(106, 320, 330, 320, 'r2b')}
      <g class="fb" data-v="tog"><rect x="330" y="298" width="150" height="44" rx="4"/><text class="fbt" x="405" y="315" text-anchor="middle">NOT · toggle</text><text class="fbp" x="340" y="333">OUT  Duty_Is_A</text></g>
      ${rung(3, 410, 'Group A pumps run when A is duty')}
      ${w(X0, 410, 90, 410, 'r3a')}${ct(90, 410, 'Duty_Is_A', 'c3a')}${w(106, 410, 220, 410, 'r3b')}${ct(220, 410, 'E_Stop_OK', 'c3b')}${w(236, 410, 540, 410, 'r3c')}${coil(540, 410, 'Pump_A_Run', 'k3')}${w(570, 410, X1, 410, 'r3d')}
      ${rung(4, 505, 'Group B pumps run when B is duty')}
      ${w(X0, 505, 90, 505, 'r4a')}${ct(90, 505, 'Duty_Is_A', 'c4a', true)}${w(106, 505, 220, 505, 'r4b')}${ct(220, 505, 'E_Stop_OK', 'c4b')}${w(236, 505, 540, 505, 'r4c')}${coil(540, 505, 'Pump_B_Run', 'k4')}${w(570, 505, X1, 505, 'r4d')}
    </svg>`;
  const io = [['Auto_Mode', '%I0.0', 'auto', true], ['Duty_Grp_Fault', '%I0.1', 'fault', true], ['E_Stop_OK', '%I0.2', 'estop', true],
    ['Rotate_Req', '%M0.1', 'rot'], ['Duty_Is_A', '%M0.0', 'dutyA'], ['Pump_A_Run', '%Q0.0', 'pa'], ['Pump_B_Run', '%Q0.1', 'pb']];
  const mini = (id, series) => `<svg class="ladder mini" viewBox="0 0 470 150" role="img" aria-label="${series ? 'Rung as found' : 'Rung after fix'}"><rect class="lbg" width="470" height="150"/>
      <line class="rail" x1="14" y1="10" x2="14" y2="140"/><line class="rail" x1="456" y1="10" x2="456" y2="140"/>
      ${w(14, 60, 50, 60, id + 'a')}${ct(50, 60, 'Auto_Mode', id + 'c1')}${w(66, 60, 110, 60, id + 'b')}
      ${series
        ? `${ct(140, 60, 'Duty_Timer.Q', id + 'c2')}${w(110, 60, 140, 60, id + 'b2')}${w(156, 60, 270, 60, id + 'c')}${ct(270, 60, 'Duty_Grp_Fault', id + 'c3')}${w(286, 60, 370, 60, id + 'd')}`
        : `${w(110, 60, 110, 112, id + 'v')}${w(110, 60, 160, 60, id + 'u1')}${ct(160, 60, 'Duty_Timer.Q', id + 'c2')}${w(176, 60, 260, 60, id + 'u2')}
           ${w(110, 112, 160, 112, id + 'l1')}${ct(160, 112, 'Duty_Grp_Fault', id + 'c3')}${w(176, 112, 260, 112, id + 'l2')}${w(260, 112, 260, 60, id + 'jv')}${w(260, 60, 370, 60, id + 'd')}`}
      ${coil(370, 60, 'Rotate_Req', id + 'k')}${w(400, 60, 456, 60, id + 'e')}</svg>`;
  const STEPS = [['Listen', 'Automatic rotation between the two scrubber groups had stopped.', ''],
    ['Power', 'Supply and control power checked.', 'OK'], ['Field I/O', 'Inputs and outputs tested at the terminals.', 'OK'],
    ['Pumps and motors', 'Run-tested in manual.', 'OK'], ['Program logic', 'The rotation condition was written as AND. It should be OR.', 'FAULT'],
    ['Fix and verify', 'One condition rewritten, controller kept. Auto and manual rotation restored.', 'FIXED']];
  el.innerHTML = `
  <section data-tab="online" class="lv-pane">
    <div class="lv-ctrl"><b class="hdr">PLC · ONLINE</b><span class="st"><i class="dot on blink"></i> RUN</span><span class="st">Scan <b data-v="scan">4</b> ms</span>
      <span class="st">Program <b>Scrubber_Rotation</b></span><span class="sp"></span><span class="st">Tip: force the inputs on the right</span></div>
    <div class="plc-grid"><div class="sx lad">${ladder}</div>
      <div class="io"><h4>Inputs and tags</h4><table>${io.map(([tag, addr, key, inp]) => `<tr><td><i class="dot" data-v="io_${key}"></i></td><td><b>${tag}</b><small>${addr}</small></td>
        <td>${inp ? `<button class="hb sm" type="button" data-force="${key}">Toggle</button>` : `<span class="vv" data-v="iov_${key}">0</span>`}</td></tr>`).join('')}</table>
        <h4>Event log</h4><ol class="log" data-v="log"></ol></div></div>
  </section>
  <section data-tab="fault" class="lv-pane">
    <div class="lv-ctrl"><b class="hdr">FAULT TRACE · DUAL-GROUP SCRUBBER</b><button class="hb" type="button" data-act="play">RUN THE TRACE</button><span class="sp"></span><span class="st">Real case · aas-engineering.com/results</span></div>
    <div class="ft-grid">
      <ol class="trace">${STEPS.map(([t, d, r], i) => `<li data-v="st${i}"><b>${t}</b><span>${d}</span>${r ? `<em class="r-${r.toLowerCase()}">${r}</em>` : ''}</li>`).join('')}</ol>
      <div class="cmp">
        <div class="ft-test"><span>Test the rung:</span><button class="hb" type="button" data-ft="tq" aria-pressed="false">Duty timer done</button><button class="hb" type="button" data-ft="flt" aria-pressed="false">Duty group fault</button></div>
        <div class="rcard"><h5>As found · <span class="bad">AND</span></h5>${mini('fa', true)}<p>Rotation: <b data-v="resA">NO</b></p></div>
        <div class="rcard"><h5>After AAS fix · <span class="good">OR</span></h5>${mini('fb', false)}<p>Rotation: <b data-v="resB">NO</b></p></div>
        <p class="foot">With AND, rotation needed the timer <i>and</i> a fault at the same time, so in normal running it never rotated.</p>
      </div></div>
  </section>`;
  const B = binder(el);
  const logEl = el.querySelector('[data-v="log"]');
  const log = m => { P.log.unshift(`${clockText()}  ${m}`); P.log = P.log.slice(0, 6); logEl.innerHTML = P.log.map(x => `<li>${esc(x)}</li>`).join(''); };
  log('Online with Scrubber_Rotation');
  el.addEventListener('click', e => {
    const f = e.target.closest('[data-force]')?.dataset.force; if (f) { P[f] = !P[f]; log(`Forced ${f === 'auto' ? 'Auto_Mode' : f === 'fault' ? 'Duty_Grp_Fault' : 'E_Stop_OK'} = ${P[f] ? 1 : 0}`); }
    const ft = e.target.closest('[data-ft]')?.dataset.ft; if (ft) { F[ft] = !F[ft]; e.target.closest('[data-ft]').setAttribute('aria-pressed', String(F[ft])); }
    if (e.target.closest('[data-act=play]')) { F.step = 0; F.playing = 1; }
  });
  let lastStep = 0;
  function tick(t, dt) {
    // fixed logic (as shipped by AAS)
    const tq = P.et >= P.PT; const rot = P.auto && (tq || P.fault);
    if (rot && !P.rot) { P.dutyA = !P.dutyA; P.flash = t + .8; log(`Rotate_Req → duty group ${P.dutyA ? 'A' : 'B'}${P.fault ? ' (fault)' : ''}`); if (P.fault) P.clearAt = t + 1.6; }
    P.rot = rot; if (P.auto && !rot) P.et = Math.min(P.PT, P.et + dt); else P.et = 0;
    if (P.clearAt && t > P.clearAt) { P.fault = false; P.clearAt = 0; log('Faulted group now on standby, fault cleared'); }
    const fl = t < P.flash, pa = P.dutyA && P.estop, pb = !P.dutyA && P.estop;
    B.txt('etT', n(P.et)); B.txt('scan', 4 + (Math.sin(t * 3) > .7 ? 1 : 0));
    B.on('r0a', 1); B.on('c0a', P.auto); B.on('r0b', P.auto); B.on('c0b', !rot); B.on('r0c', P.auto && !rot); B.on('ton', P.auto && !rot);
    B.on('r1a', 1); B.on('c1a', P.auto); B.on('r1b', P.auto); B.on('r1bv', P.auto); B.on('r1u1', P.auto); B.on('r1l1', P.auto);
    B.on('c1q', tq || fl && !P.fault); B.on('c1f', P.fault); B.on('r1u2', P.auto && (tq || fl && !P.fault)); B.on('r1l2', P.auto && P.fault); B.on('r1jv', P.auto && P.fault);
    B.on('r1c', rot || fl); B.on('k1', rot || fl); B.on('r1d', rot || fl);
    B.on('r2a', 1); B.on('c2a', fl); B.on('r2b', fl); B.on('tog', fl);
    B.on('r3a', 1); B.on('c3a', P.dutyA); B.on('r3b', P.dutyA); B.on('c3b', P.estop); B.on('r3c', pa); B.on('k3', pa); B.on('r3d', pa);
    B.on('r4a', 1); B.on('c4a', !P.dutyA); B.on('r4b', !P.dutyA); B.on('c4b', P.estop); B.on('r4c', pb); B.on('k4', pb); B.on('r4d', pb);
    const vals = { auto: P.auto, fault: P.fault, estop: P.estop, rot: rot || fl, dutyA: P.dutyA, pa, pb };
    for (const [k, v] of Object.entries(vals)) { B.cls('io_' + k, v ? 'on' : ''); B.txt('iov_' + k, v ? '1' : '0'); }
    // fault trace mini rungs
    const a = F.tq && F.flt, b = F.tq || F.flt;
    for (const [id, out, ser] of [['fa', a, true], ['fb', b, false]]) {
      B.on(id + 'a', 1); B.on(id + 'c1', 1); B.on(id + 'b', 1); B.on(id + 'c2', F.tq); B.on(id + 'c3', F.flt); B.on(id + 'k', out); B.on(id + 'd', out); B.on(id + 'e', out);
      if (ser) { B.on(id + 'b2', 1); B.on(id + 'c', F.tq); }
      else { B.on(id + 'v', 1); B.on(id + 'u1', 1); B.on(id + 'l1', 1); B.on(id + 'u2', F.tq); B.on(id + 'l2', F.flt); B.on(id + 'jv', F.flt); }
    }
    B.txt('resA', a ? 'YES' : 'NO'); B.cls('resA', a ? 'yes' : 'no'); B.txt('resB', b ? 'YES' : 'NO'); B.cls('resB', b ? 'yes' : 'no');
    if (F.playing && t - lastStep > 1.1) { lastStep = t; F.step++; if (F.step >= STEPS.length) F.playing = 0;
      if (F.step === 4) { F.tq = true; F.flt = false; el.querySelector('[data-ft=tq]').setAttribute('aria-pressed', 'true'); el.querySelector('[data-ft=flt]').setAttribute('aria-pressed', 'false'); } }
    STEPS.forEach((_, i) => B.cls('st' + i, F.step < 0 ? '' : i < F.step ? 'done' : i === F.step ? 'cur' : 'todo'));
  }
  return { el, tick, show(tab) { if (tab === 'fault' && F.step < 0) { F.step = 0; F.playing = 1; } } };
}

/* ======================= Retrofit ======================= */
function retrofitScreen(api) {
  const el = document.createElement('div'); el.className = 'lv-screen';
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const messy = Array.from({ length: 26 }, () => { const x1 = 230 + rnd() * 520, y1 = 190 + rnd() * 250, x2 = 230 + rnd() * 520, y2 = 190 + rnd() * 250;
    return `<path class="mw" stroke="${['#b03a2e', '#2c3e50', '#d35400', '#7f8c8d', '#b7950b', '#1f618d'][Math.floor(rnd() * 6)]}" d="M${x1} ${y1} C${x1 + 80} ${y1 - 90} ${x2 - 80} ${y2 + 90} ${x2} ${y2}"/>`; }).join('');
  const frame = `<rect class="cab" x="200" y="30" width="600" height="480" rx="6"/><rect class="plate" x="214" y="44" width="572" height="452"/>`;
  const before = `<g class="before">${frame}
      <rect x="232" y="64" width="190" height="104" fill="#bdb5a1" stroke="#5b5446"/><text class="ctag" x="327" y="100" text-anchor="middle">CPU</text><text class="ctag red" x="327" y="122" text-anchor="middle">DISCONTINUED</text>
      ${Array.from({ length: 10 }, (_, i) => `<circle cx="${248 + i * 17}" cy="150" r="4" fill="${i % 4 === 1 ? '#c0392b' : '#6e6a5e'}"/>`).join('')}
      ${Array.from({ length: 24 }, (_, i) => { const x = 236 + (i % 8) * 42, y = 196 + Math.floor(i / 8) * 64; return `<rect x="${x}" y="${y}" width="30" height="46" rx="3" fill="${i === 10 || i === 19 ? '#6b5a3c' : '#d8cfb6'}" stroke="#6b5a3c"/><circle cx="${x + 15}" cy="${y + 16}" r="8" fill="#efe9d6" stroke="#8a7f62"/>`; }).join('')}
      ${messy}
      <rect x="600" y="64" width="170" height="104" fill="#3b3b3b" stroke="#222"/><rect x="612" y="76" width="146" height="64" fill="#1b1f1b"/><text class="lcd" x="620" y="100">ERR 41</text><text class="lcd" x="620" y="122">NO RESPONSE</text>
      <path d="M640 78 L668 108 L652 120 L690 138" stroke="#9aa" stroke-width="1.5" fill="none"/>
      ${Array.from({ length: 22 }, (_, i) => `<rect x="${234 + i * 25}" y="452" width="20" height="30" fill="#cfc6ae" stroke="#7a705a"/>`).join('')}
      <g transform="translate(606,190)"><rect width="164" height="40" rx="4" fill="#fff4e5" stroke="#c2410c"/><text class="ctag red" x="82" y="25" text-anchor="middle">NO SPARE PARTS</text></g>
      <g transform="translate(606,244)"><rect width="164" height="40" rx="4" fill="#fff4e5" stroke="#c2410c"/><text class="ctag red" x="82" y="25" text-anchor="middle">NO PROGRAM BACKUP</text></g>
      <text class="big" x="216" y="22">BEFORE</text></g>`;
  const duct = (x, y, w2, h) => `<rect x="${x}" y="${y}" width="${w2}" height="${h}" fill="#9aa3ab" stroke="#6b747c"/>${Array.from({ length: Math.floor((w2 > h ? w2 : h) / 14) }, (_, i) => w2 > h ? `<line x1="${x + 7 + i * 14}" y1="${y}" x2="${x + 7 + i * 14}" y2="${y + 6}" stroke="#6b747c"/>` : `<line x1="${x}" y1="${y + 7 + i * 14}" x2="${x + 6}" y2="${y + 7 + i * 14}" stroke="#6b747c"/>`).join('')}`;
  const after = `<g class="after">${frame}
      ${duct(226, 52, 548, 18)}${duct(226, 176, 548, 16)}${duct(226, 312, 548, 16)}${duct(226, 430, 548, 16)}${duct(226, 52, 16, 394)}${duct(758, 52, 16, 394)}
      <rect x="250" y="80" width="330" height="8" fill="#b8bec4"/><rect x="250" y="82" width="44" height="88" rx="3" fill="#2b3036"/><rect x="258" y="92" width="28" height="18" fill="#4fbf7a"/>
      ${Array.from({ length: 8 }, (_, i) => `<rect x="${298 + i * 26}" y="82" width="22" height="88" rx="2" fill="#3a4047"/>${Array.from({ length: 6 }, (_, k) => `<circle cx="${305 + i * 26}" cy="${96 + k * 10}" r="2.6" class="led" style="animation-delay:${(i * 6 + k) * .13}s"/>`).join('')}`).join('')}
      <rect x="600" y="64" width="170" height="104" fill="#2b3036" stroke="#111"/><rect x="610" y="74" width="150" height="76" fill="#eef3f6"/><polyline points="616,136 640,120 664,126 688,104 712,112 736,96 754,100" fill="none" stroke="#1d6fd1" stroke-width="2"/>
      <rect x="616" y="80" width="40" height="12" fill="#1f9d55"/><rect x="662" y="80" width="40" height="12" fill="#9aa3ab"/><text class="ctag" x="685" y="163" text-anchor="middle" style="fill:#fff">NEW HMI</text>
      ${Array.from({ length: 12 }, (_, i) => `<rect x="${250 + i * 20}" y="200" width="16" height="44" rx="2" fill="#e9ebed" stroke="#6b747c"/><rect x="${254 + i * 20}" y="206" width="8" height="10" fill="${i % 3 ? '#1d6fd1' : '#f2a516'}"/>`).join('')}
      ${Array.from({ length: 4 }, (_, i) => `<rect x="${250 + i * 40}" y="254" width="34" height="48" rx="3" fill="#d9dde1" stroke="#6b747c"/>`).join('')}
      ${[0, 1].map(i => `<rect x="${440 + i * 74}" y="200" width="64" height="104" rx="4" fill="#2f353b"/><rect x="${450 + i * 74}" y="212" width="44" height="16" fill="#7ad39b"/>`).join('')}
      <rect x="600" y="200" width="150" height="40" rx="3" fill="#2f353b"/>${Array.from({ length: 8 }, (_, i) => `<rect x="${608 + i * 17}" y="214" width="12" height="10" fill="#9aa3ab"/>`).join('')}<text class="ctag" x="675" y="256" text-anchor="middle">ETHERNET</text>
      ${Array.from({ length: 24 }, (_, i) => `<rect x="${246 + i * 21}" y="350" width="17" height="56" fill="#dfe3e6" stroke="#6b747c"/><text class="tn" x="${254 + i * 21}" y="398" text-anchor="middle">${i + 1}</text>`).join('')}
      ${Array.from({ length: 24 }, (_, i) => `<line x1="${254 + i * 21}" y1="406" x2="${254 + i * 21}" y2="430" stroke="${['#1d6fd1', '#c0392b', '#2b2b2b', '#1d6fd1'][i % 4]}" stroke-width="2"/>`).join('')}
      <text class="big" x="784" y="22" text-anchor="end">AFTER</text></g>`;
  const MAP = [['IN 00', 'I0.0', 'Start_PB', 'Start push button'], ['IN 01', 'I0.1', 'Stop_PB', 'Stop push button'], ['IN 02', 'I0.2', 'Guard_Closed', 'Guard door interlock'],
    ['IN 05', 'I0.5', 'Heater_OK', 'Heater healthy'], ['OUT 10', 'Q0.0', 'Conveyor_Run', 'Conveyor motor'], ['OUT 11', 'Q0.1', 'Heater_On', 'Heater contactor'],
    ['OUT 12', 'Q0.2', 'Clamp_Close', 'Clamp valve'], ['REG 100', 'DB10.Temp_SP', 'Temp_SP', 'Temperature setpoint'], ['TMR 3', 'Cycle_Timer', 'TON', 'Cycle timer']];
  const STEPS = ['Assess what still works', 'Compare repair, retrofit and replace', 'Engineer the retrofit', 'Install and commission around production', 'Hand over drawings, backups and records'];
  el.innerHTML = `
  <section data-tab="compare" class="lv-pane">
    <div class="lv-ctrl"><b class="hdr">CONTROL CABINET · BEFORE / AFTER</b><span class="sp"></span><label class="slab">Drag to compare <input type="range" min="0" max="100" value="50" data-v="wipe" aria-label="Before and after slider"></label></div>
    <div class="wipe"><svg viewBox="0 0 1000 520" role="img" aria-label="Old and new control cabinet"><defs><clipPath id="clipAfter"><rect data-v="clipR" x="500" y="0" width="500" height="520"/></clipPath></defs>
      <rect width="1000" height="520" class="bg"/>${before}<g clip-path="url(#clipAfter)"><rect width="1000" height="520" class="bg"/>${after}</g><line data-v="wl" class="wl" x1="500" y1="0" x2="500" y2="520"/></svg></div>
    <div class="ba"><ul class="bad"><li>Controller discontinued</li><li>No spare parts</li><li>No program backup</li><li>No manufacturer support</li></ul>
      <ul class="good"><li>Current PLC and HMI</li><li>Program documented and backed up</li><li>Alarms and data logging added</li><li>Same sequence the operators know</li></ul></div>
  </section>
  <section data-tab="migrate" class="lv-pane">
    <div class="lv-ctrl"><b class="hdr">PLC MIGRATION · OLD CONTROLLER → CURRENT PLC</b><button class="hb" type="button" data-act="run">RUN MIGRATION</button><span class="sp"></span><span class="st">Mapped <b data-v="mapN">0</b> / ${MAP.length}</span></div>
    <ol class="steps5">${STEPS.map((s, i) => `<li data-v="ms${i}"><i>${i + 1}</i>${s}</li>`).join('')}</ol>
    <div class="al-wrap"><table class="al map"><thead><tr><th>Old address</th><th>New address</th><th>Tag</th><th>Description</th><th>Status</th></tr></thead>
      <tbody>${MAP.map((r, i) => `<tr data-v="mr${i}"><td>${r[0]}</td><td>${r[1]}</td><td><b>${r[2]}</b></td><td>${r[3]}</td><td data-v="mrs${i}">waiting</td></tr>`).join('')}</tbody></table></div>
    <div class="seq"><b>Sequence check</b>${['Clamp', 'Heat', 'Press', 'Release'].map((s, i) => `<span data-v="sq${i}">${i + 1}. ${s}</span>`).join('')}<em data-v="sqT">Old and new sequence compared step by step</em></div>
  </section>`;
  const B = binder(el);
  const M = { k: -1, last: 0 };
  el.addEventListener('input', e => { if (e.target.matches('[data-v=wipe]')) { const x = e.target.value * 10; B.attr('clipR', 'x', x); B.attr('clipR', 'width', 1000 - x); B.attr('wl', 'x1', x); B.attr('wl', 'x2', x); } });
  el.addEventListener('click', e => { if (e.target.closest('[data-act=run]')) { M.k = 0; M.last = 0; } });
  function tick(t) {
    if (M.k >= 0 && t - M.last > .45 && M.k <= MAP.length + 4) { M.last = t; M.k++; }
    const k = Math.max(0, M.k);
    MAP.forEach((_, i) => { B.cls('mr' + i, i < k ? 'ok' : ''); B.txt('mrs' + i, i < k ? 'mapped ✓' : 'waiting'); });
    B.txt('mapN', Math.min(k, MAP.length));
    const stage = M.k < 0 ? -1 : Math.min(4, Math.floor(k / 2.6));
    STEPS.forEach((_, i) => B.cls('ms' + i, i < stage ? 'done' : i === stage ? 'cur' : ''));
    [0, 1, 2, 3].forEach(i => B.cls('sq' + i, k > MAP.length + i ? 'ok' : ''));
    B.txt('sqT', k > MAP.length + 3 ? 'Sequence matches the original ✓' : 'Old and new sequence compared step by step');
  }
  return { el, tick, show(tab) { if (tab === 'migrate' && M.k < 0) { M.k = 0; } } };
}

/* ======================= Line dashboard ======================= */
function lineScreen(api) {
  const el = document.createElement('div'); el.className = 'lv-screen';
  const L = { after: true, parts: [], made: 0, acc: 0, fault: 0, nextFault: 6, ang: 0 };
  const cells = [260, 500, 740];
  el.innerHTML = `
  <section data-tab="line" class="lv-pane">
    <div class="lv-ctrl"><b class="hdr">ASSEMBLY LINE · MIRROR LINE</b>
      <span class="grp"><button class="hb" type="button" data-mode="before">BEFORE REBUILD</button><button class="hb" type="button" data-mode="after">AFTER REBUILD</button></span><span class="sp"></span>
      <span class="st">Line <b data-v="state">RUN</b></span><span class="st">Parts this session <b data-v="made">0</b></span></div>
    <div class="sx"><svg viewBox="0 0 1000 330" role="img" aria-label="Assembly line">
      <rect width="1000" height="330" class="bg"/>
      <circle class="eq" cx="70" cy="190" r="44"/><circle class="eq2" cx="70" cy="190" r="22"/><text class="tag" x="70" y="252" text-anchor="middle">FEEDER</text>
      <rect class="eq2" x="110" y="200" width="820" height="26" rx="4"/>${Array.from({ length: 41 }, (_, i) => `<line class="belt" x1="${114 + i * 20}" y1="202" x2="${114 + i * 20}" y2="224" data-v="belt"/>`).join('')}
      ${cells.map((x, i) => `<g><rect class="guard" x="${x - 75}" y="70" width="150" height="160" rx="4"/><text class="tag" x="${x}" y="60" text-anchor="middle">CELL ${i + 1}</text>
        <circle class="lamp" cx="${x + 62}" cy="56" r="7" data-v="cl${i}"/>
        <g data-v="arm${i}" transform="translate(${x},120)"><circle r="14" class="arm"/><line class="armL" x1="0" y1="0" x2="34" y2="40"/><circle class="arm" cx="34" cy="40" r="7"/></g>
        <text class="num sm" x="${x}" y="262" text-anchor="middle" data-v="cs${i}">RUN</text></g>`).join('')}
      <g data-v="parts"></g>
      <rect class="eq" x="940" y="170" width="50" height="70" rx="4"/><text class="tag" x="965" y="258" text-anchor="middle">OUT</text>
      <text class="num" x="965" y="210" text-anchor="middle" data-v="madeB">0</text>
    </svg></div>
    <div class="kpis">
      <div class="kpi"><span>Daily output before rebuild</span><b>700 <small>pcs/day</small></b><i class="bar"><i style="width:${700 / 12}%"></i></i></div>
      <div class="kpi"><span>Daily output after rebuild</span><b>1,200 <small>pcs/day</small></b><i class="bar"><i class="g" style="width:100%"></i></i></div>
      <div class="kpi"><span>Change</span><b>about +71%</b><small>Client-reported · 40-year-old automotive mirror line</small></div>
    </div>
    <p class="lv-note" data-v="lmsg"></p>
  </section>`;
  const B = binder(el); const partsG = el.querySelector('[data-v="parts"]');
  el.addEventListener('click', e => { const m = e.target.closest('[data-mode]')?.dataset.mode; if (m) { L.after = m === 'after'; L.fault = 0; } });
  function tick(t, dt) {
    const speed = L.after ? 120 : 70;
    if (!L.after && t > L.nextFault && !L.fault) { L.fault = t + 4.5; L.nextFault = t + 11; }
    const down = L.fault && t < L.fault; if (L.fault && t >= L.fault) L.fault = 0;
    L.acc += dt * (down ? 0 : speed / 60);
    if (L.acc >= 1 && L.parts.length < 14) { L.acc -= 1; L.parts.push(118); }
    L.parts = L.parts.map(x => x + (down ? 0 : speed * dt * 1.6)).filter(x => { if (x > 930) { L.made++; return false; } return true; });
    partsG.innerHTML = L.parts.map(x => `<rect class="part" x="${x}" y="190" width="18" height="10" rx="2"/>`).join('');
    cells.forEach((_, i) => {
      const f = down && i === 1; B.cls('cl' + i, f ? 'alm blink' : 'on'); B.txt('cs' + i, f ? 'FAULT' : 'RUN');
      const a = f ? 0 : Math.sin(t * (L.after ? 4 : 2.4) + i) * 28; B.attr('arm' + i, 'transform', `translate(${cells[i]},120) rotate(${a})`);
    });
    B.txt('state', down ? 'STOPPED' : 'RUN'); B.txt('made', L.made); B.txt('madeB', L.made);
    B.txt('lmsg', down ? 'Cell 2: heater fault. Power, heating and PLC parts on this line are no longer made.' : L.after ? 'Rebuilt electrical system, power stage, PLC/HMI, temperature control and production logic.' : 'Before the rebuild: ageing controls and parts no longer made.');
    el.querySelectorAll('[data-mode]').forEach(b => b.setAttribute('aria-pressed', String((b.dataset.mode === 'after') === L.after)));
  }
  return { el, tick, show() {} };
}

/* ======================= Energy ======================= */
function energyScreen(api) {
  const el = document.createElement('div'); el.className = 'lv-screen';
  const D = [['prod', 'Production', 220, 190, 15], ['qual', 'Quality', 60, 42, 4], ['fac', 'Facility', 180, 150, 18], ['ctl', 'Control & office', 40, 28, 3]];
  const E = { h: [], last: 0, bump: 0, nextBump: 8, alerts: [], over: false, kwh: 0 };
  el.innerHTML = `
  <section data-tab="depts" class="lv-pane">
    <div class="lv-ctrl"><b class="hdr">ENERGY MONITORING · BY DEPARTMENT</b><span class="st" data-v="peakB">--</span><span class="sp"></span>
      <span class="st">Plant now <b data-v="tot">--</b> kW</span><button class="hb" type="button" data-act="calc">WHAT IS 1 kW WORTH?</button></div>
    <div class="en-grid">${D.map(([id, name, lim]) => `<div class="en" data-v="en_${id}"><span class="en-h">${name}</span><b><span data-v="kw_${id}">--</span> <small>kW</small></b>
      <i class="bar"><i data-v="bar_${id}"></i><em style="left:${100 * lim / (lim * 1.25)}%"></em></i><span class="en-l">Limit ${lim} kW</span></div>`).join('')}</div>
    <div class="lv-trend"><span class="tk"><i class="k0"></i>Facility demand (kW)</span><span class="tk"><i class="k2"></i>Limit 180 kW</span>${trendSVG('trE', [0])}</div>
    <div class="en-low"><div><h4>Alerts sent</h4><ol class="log" data-v="alog"><li>Waiting for the first alert…</li></ol></div>
      <div><h4>What the client had before</h4><p>The client planned to buy a smart meter to see daily electricity use. That only shows a number after the fact. These alerts fire the moment a department or machine goes over its limit.</p></div></div>
  </section>`;
  el.querySelector('.lv-trend svg').insertAdjacentHTML('beforeend', `<line class="tlim" x1="0" x2="600" y1="${90 - (180 - 100) / 120 * 80 - 5}" y2="${90 - (180 - 100) / 120 * 80 - 5}"/>`);
  const B = binder(el); const alog = el.querySelector('[data-v="alog"]');
  for (let k = -120; k < 0; k++) pushHist(E.h, 150 + 18 * wob(k, .8, 3) + (k > -60 && k < -53 ? 38 * Math.sin(Math.PI * (k + 60) / 7) : 0));
  B.attr('trE0', 'points', poly(E.h, 100, 220));
  el.addEventListener('click', e => { if (e.target.closest('[data-act=calc]')) api.calc(); });
  function tick(t, dt) {
    if (t > E.nextBump) { E.bump = t + 7; E.nextBump = t + 26; }
    const bump = t < E.bump ? 38 * Math.sin(Math.PI * (E.bump - t) / 7) : 0;
    let tot = 0;
    for (const [id, , lim, base, amp] of D) {
      const kw = base + amp * wob(t, .8, id.length) + (id === 'fac' ? bump : 0); tot += kw;
      const over = kw > lim; B.txt('kw_' + id, n(kw, 0)); B.attr('bar_' + id, 'style', `width:${clamp(100 * kw / (lim * 1.25), 0, 100)}%`);
      B.cls('en_' + id, over ? 'over' : kw > lim * .9 ? 'near' : '');
      if (id === 'fac') { if (over && !E.over) { const m = `${clockText()}  Facility ${n(kw, 0)} kW, over the 180 kW limit · alert sent`; E.alerts.unshift(m); E.alerts = E.alerts.slice(0, 5); alog.innerHTML = E.alerts.map(x => `<li>${esc(x)}</li>`).join(''); api.toast('Alert sent: Facility over its 180 kW limit'); } E.over = over;
        if (t - E.last > 1) { E.last = t; pushHist(E.h, kw); B.attr('trE0', 'points', poly(E.h, 100, 220)); } }
    }
    B.txt('tot', n(tot, 0)); const pk = api.peak();
    B.txt('peakB', pk ? 'PEAK PERIOD · 2 pm – 10 pm, Mon–Fri' : 'OFF-PEAK'); B.cls('peakB', pk ? 'warnb' : '');
  }
  return { el, tick, show() {} };
}

/* ======================= Health check ======================= */
function healthScreen(api) {
  const el = document.createElement('div'); el.className = 'lv-screen';
  const ITEMS = [['Power supply, wiring and protection', 'Supply stable. Two loose terminals tightened.', 'OK'],
    ['PLC, HMI and program backup status', 'No program backup on site.', 'Risk'],
    ['Drives, motors and power electronics', 'Drive cooling fan noisy, DC bus capacitors ageing.', 'Watch'],
    ['Sensors, interlocks and safety circuits', 'One guard interlock bypassed.', 'Risk'],
    ['Mechanical wear and operating conditions', 'Normal wear for its age.', 'OK'],
    ['Alarm history and recurring faults', 'The same overload alarm repeats every week.', 'Watch']];
  const RISKS = [['No program backup', 'If the PLC fails, the line stays down until the program is rebuilt.', 95], ['Guard interlock bypassed', 'Safety risk and audit finding.', 80],
    ['Repeating overload alarm', 'Points to a mechanical or drive problem that will get worse.', 60], ['Ageing drive', 'Plan a replacement at the next shutdown.', 40]];
  const today = new Date().toLocaleDateString('en-GB', { ...MYT, day: 'numeric', month: 'short', year: 'numeric' });
  el.innerHTML = `
  <section data-tab="report" class="lv-pane">
    <div class="lv-ctrl"><b class="hdr">MACHINE HEALTH CHECK · SAMPLE REPORT</b><button class="hb" type="button" data-act="rescan">RE-RUN CHECK</button><span class="sp"></span><span class="st">${today}</span></div>
    <div class="hc">
      <div class="hc-h"><div><small>Machine</small><b>Sample production machine</b></div><div><small>Scope</small><b>One machine, on site</b></div><div><small>Progress</small><b data-v="prog">0 / 6</b></div></div>
      <table class="al hc-t"><thead><tr><th>Inspected</th><th>Finding</th><th>Status</th></tr></thead><tbody>
        ${ITEMS.map(([a, f, s], i) => `<tr data-v="hr${i}"><td>${a}</td><td data-v="hf${i}">checking…</td><td><span class="pill-s" data-v="hs${i}">…</span></td></tr>`).join('')}</tbody></table>
      <div class="hc-sum" data-v="sum"><div><h4>Condition</h4><p><b>Fair.</b> Runs today, but two risks could stop production.</p></div>
        <div><h4>Repair, retrofit or replace</h4><table class="al cmp3"><tr><th></th><th>Repair</th><th>Retrofit</th><th>Replace</th></tr>
          <tr><td>Downtime</td><td>Low</td><td>Medium</td><td>High</td></tr><tr><td>Upfront cost</td><td>Low</td><td>Medium</td><td>High</td></tr>
          <tr><td>Risk left</td><td>Medium</td><td>Low</td><td>Low</td></tr><tr><td>Lead time</td><td>Days</td><td>Weeks</td><td>Months</td></tr></table></div>
        <div><h4>Recommended next step</h4><p>Back up the program now, restore the interlock, and plan the drive retrofit for the next shutdown.</p></div></div>
    </div>
  </section>
  <section data-tab="risks" class="lv-pane">
    <div class="lv-ctrl"><b class="hdr">RISKS RANKED BY IMPACT ON PRODUCTION</b><span class="sp"></span><span class="st">Sample</span></div>
    <ol class="risks">${RISKS.map(([t, d, v]) => `<li><div><b>${t}</b><span>${d}</span></div><i class="bar"><i style="width:${v}%"></i></i></li>`).join('')}</ol>
    <div class="plan3"><div><h4>Fix now</h4><p>Program backup, guard interlock</p></div><div><h4>Watch</h4><p>Overload alarm, drive temperature</p></div><div><h4>Retrofit</h4><p>Drive at the next planned shutdown</p></div></div>
  </section>`;
  const B = binder(el); const H = { k: 0, last: 0 };
  el.addEventListener('click', e => { if (e.target.closest('[data-act=rescan]')) { H.k = 0; H.last = 0; } });
  function tick(t) {
    if (H.k < ITEMS.length && t - H.last > .7) { H.last = t; H.k++; }
    ITEMS.forEach(([, f, s], i) => { const done = i < H.k; B.txt('hf' + i, done ? f : i === H.k ? 'checking…' : '—'); B.txt('hs' + i, done ? s : '…'); B.cls('hs' + i, done ? s.toLowerCase() : ''); B.cls('hr' + i, i === H.k ? 'cur' : ''); });
    B.txt('prog', `${H.k} / ${ITEMS.length}`); B.cls('sum', H.k >= ITEMS.length ? 'on' : '');
  }
  return { el, tick, show() {} };
}

/* ======================= Board-level repair ======================= */
function repairScreen(api) {
  const el = document.createElement('div'); el.className = 'lv-screen';
  const TP = [['TP1', '24 V input', 120, 130, '24.1 V', 'ok'], ['TP2', '12 V rail (regulator U1)', 300, 120, '9.6 V', 'bad'], ['TP3', '5 V logic', 470, 160, '4.98 V', 'ok'],
    ['TP4', 'Pump motor capacitor C9', 600, 330, '−38 % of rated', 'bad'], ['TP5', '3.3 V MCU', 420, 300, '3.29 V', 'ok']];
  const FIXED = { TP2: '12.0 V', TP4: 'within rating' };
  const R = { done: {}, fixed: false, sel: null };
  el.innerHTML = `
  <section data-tab="board" class="lv-pane">
    <div class="lv-ctrl"><b class="hdr">CONTROL BOARD · SURGICAL AUTOCLAVE</b><span class="st">Click the test points</span><span class="sp"></span><button class="hb" type="button" data-act="fix" disabled>APPLY FIX</button><button class="hb" type="button" data-act="reset">RESET</button></div>
    <div class="rp-grid">
      <div class="sx rp"><svg viewBox="0 0 700 460" role="img" aria-label="Control board with test points">
        <rect width="700" height="460" class="bg"/><rect x="30" y="30" width="640" height="400" rx="16" fill="#1f6b46" stroke="#0f3d27" stroke-width="3"/>
        ${[[50, 50], [650, 50], [50, 410], [650, 410]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="9" fill="#c9b37a" stroke="#0f3d27"/>`).join('')}
        ${['M70 130 H300 V200 H470', 'M300 120 V80 H560', 'M470 160 H600 V260', 'M420 300 H560 V330 H600', 'M120 130 V250 H420 V300', 'M210 380 H600 V350'].map(d => `<path d="${d}" stroke="#3fa772" stroke-width="5" fill="none" opacity=".7"/>`).join('')}
        <rect x="50" y="110" width="36" height="44" fill="#2b2b2b"/><text class="pcb" x="68" y="170" text-anchor="middle">J1 24V</text>
        <g data-v="U1"><rect x="282" y="140" width="40" height="46" fill="#222" stroke="#000"/><rect x="286" y="124" width="32" height="18" fill="#9aa3ab"/></g><text class="pcb" x="302" y="204" text-anchor="middle">U1 REG</text>
        <rect x="430" y="210" width="90" height="70" fill="#1b1b1b"/><text class="pcb" x="475" y="250" text-anchor="middle" fill="#ccc">MCU</text>
        ${[[180, 230, 'C1'], [220, 230, 'C2'], [520, 120, 'C3'], [560, 160, 'C4']].map(([x, y, l]) => `<circle cx="${x}" cy="${y}" r="16" fill="#1d3f8f" stroke="#0b1d44"/><text class="pcb" x="${x}" y="${y + 32}" text-anchor="middle">${l}</text>`).join('')}
        <g data-v="C9"><circle cx="620" cy="360" r="26" fill="#3a3f8f" stroke="#0b1d44"/></g><text class="pcb" x="620" y="402" text-anchor="middle">C9 PUMP</text>
        <rect x="100" y="300" width="80" height="50" fill="#e8e0c8" stroke="#6b5a3c"/><text class="pcb" x="140" y="370" text-anchor="middle">K1 RELAY</text>
        <rect x="200" y="380" width="60" height="30" fill="#2b2b2b"/><text class="pcb" x="230" y="425" text-anchor="middle">J2 PUMP</text>
        ${TP.map(([id, , x, y]) => `<g class="tp" data-tp="${id}" data-v="tp_${id}" transform="translate(${x},${y})" tabindex="0" role="button" aria-label="Measure ${id}"><circle r="15" class="tpr"/><circle r="7" class="tpc"/><text class="tpl" y="-22" text-anchor="middle">${id}</text></g>`).join('')}
      </svg></div>
      <div class="meter"><div class="dmm"><small data-v="mName">Select a test point</small><b data-v="mVal">— — —</b><span data-v="mSt"></span></div>
        <table class="al"><thead><tr><th>Point</th><th>Reading</th></tr></thead><tbody data-v="mTab"></tbody></table>
        <div class="diag" data-v="diag"><h4>Diagnosis</h4><p>Low voltage on the control board and a failing pump motor capacitor. The pump itself was fine.</p>
          <h4>Fix</h4><p>Replaced the regulator and capacitors. Added cycle logging and a pressure timeout.</p><p class="pass" data-v="pass">Full cycles tested ✓</p></div></div></div>
  </section>`;
  const B = binder(el); const tab = el.querySelector('[data-v="mTab"]'); const fixBtn = el.querySelector('[data-act=fix]');
  const measure = id => { const p = TP.find(x => x[0] === id); const fx = R.fixed && FIXED[id]; const val = fx || p[4], st = fx ? 'ok' : p[5];
    R.done[id] = [val, st]; R.sel = id; B.txt('mName', `${p[0]} · ${p[1]}`); B.txt('mVal', val); B.txt('mSt', st === 'ok' ? 'OK' : 'OUT OF RANGE'); B.cls('mSt', st);
    tab.innerHTML = TP.filter(x => R.done[x[0]]).map(x => `<tr class="${R.done[x[0]][1]}"><td>${x[0]} ${x[1]}</td><td>${R.done[x[0]][0]}</td></tr>`).join(''); };
  el.addEventListener('click', e => {
    const tp = e.target.closest('[data-tp]')?.dataset.tp; if (tp) measure(tp);
    if (e.target.closest('[data-act=fix]')) { R.fixed = true; R.done = {}; tab.innerHTML = ''; api.toast('Regulator and capacitors replaced. Measure again.'); }
    if (e.target.closest('[data-act=reset]')) { R.fixed = false; R.done = {}; R.sel = null; tab.innerHTML = ''; B.txt('mName', 'Select a test point'); B.txt('mVal', '— — —'); B.txt('mSt', ''); }
  });
  el.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.dataset?.tp) { e.preventDefault(); measure(e.target.dataset.tp); } });
  function tick() {
    const found = R.done.TP2?.[1] === 'bad' && R.done.TP4?.[1] === 'bad';
    fixBtn.disabled = !(found || R.fixed) || R.fixed;
    B.cls('diag', found || R.fixed ? 'on' : ''); B.cls('pass', R.fixed && R.done.TP2?.[1] === 'ok' && R.done.TP4?.[1] === 'ok' ? 'on' : '');
    B.cls('U1', R.fixed ? 'new' : ''); B.cls('C9', R.fixed ? 'new' : '');
    for (const p of TP) B.cls('tp_' + p[0], (R.done[p[0]] ? 'm ' + R.done[p[0]][1] : '') + (R.sel === p[0] ? ' sel' : ''));
  }
  return { el, tick, show() {} };
}


/* ======================= Rooftop solar ======================= */
const PV = { kWp: 506, inv: 5, invKw: 100, strings: 10 };
const hourMYT = () => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { ...MYT, hour: 'numeric', minute: 'numeric', hour12: false }).formatToParts(new Date()).map(x => [x.type, x.value])); return (Number(p.hour) % 24) + Number(p.minute) / 60; };
const sunG = (h, ct) => { if (h <= 7 || h >= 19) return 0; const clear = Math.pow(Math.sin(Math.PI * (h - 7) / 12), 1.15) * 980;
  const cloud = 1 - .38 * Math.max(0, Math.sin(ct * .21 + 1.3)) * Math.max(0, Math.sin(ct * .053 + .4)); return clear * cloud; };
const pvAc = G => { const tm = 28 + G / 1000 * 28; return { tm, dc: PV.kWp * G / 1000 * (1 - .004 * (tm - 25)) * .965, ac: Math.min(PV.inv * PV.invKw, PV.kWp * G / 1000 * (1 - .004 * (tm - 25)) * .965 * .978) }; };
const loadAt = (h, t) => (h >= 7.5 && h <= 19 ? 440 : 265) + 22 * wob(t, .5, 2);
const hhmm = h => `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`;
/** Solar output right now (Malaysia time), for other screens' overview tiles. */
export const solarNow = t => { const h = hourMYT(), G = sunG(h, h * 40 + t * .02); return { h, G, ac: pvAc(G).ac }; };

function solarScreen(api) {
  const el = document.createElement('div'); el.className = 'lv-screen';
  const h0 = hourMYT();
  const S = { replay: !(h0 > 7.3 && h0 < 18.7), simH: 8.5, last: 0, fault: 0, nextFault: 14, h: [] };
  const rate = (api.C.tariffs.find(x => x.id === 'mv-general') || {}).energySen || 29.83;
  const invY = k => 58 + k * 84;
  el.innerHTML = `
  <section data-tab="overview" class="lv-pane">
    <div class="lv-ctrl"><b class="hdr">ROOFTOP SOLAR · ${PV.kWp} kWp · ${PV.inv} INVERTERS</b>
      <span class="grp"><button class="hb" type="button" data-mode="live">LIVE</button><button class="hb" type="button" data-mode="replay">REPLAY A SUNNY DAY</button></span><span class="sp"></span>
      <span class="st">Time <b data-v="simT">--</b></span><span class="st">Solar share of load <b data-v="share">--</b></span></div>
    <div class="sx"><svg viewBox="0 0 1000 520" role="img" aria-label="Solar single-line view">
      <rect class="eq" x="24" y="60" width="300" height="200" rx="6"/><text class="tag" x="30" y="50">PV ARRAY · ${PV.kWp} kWp</text>
      ${Array.from({ length: 4 }, (_, r) => Array.from({ length: 9 }, (_, c) => `<rect class="pvm" data-v="pvm" x="${40 + c * 31}" y="${76 + r * 44}" width="27" height="36" rx="2"/>`).join('')).join('')}
      ${vb(24, 300, 'irr', 'W/m²', 'IRRADIANCE', 130)}${vb(170, 300, 'tm', '°C', 'MODULE TEMP', 110)}${vb(24, 360, 'pdc', 'kW', 'DC POWER', 130)}${vb(170, 360, 'pr', '%', 'PERFORMANCE RATIO', 110)}
      <g transform="translate(70,430)"><line class="pipe thin" x1="0" y1="0" x2="0" y2="50"/><rect class="eq2" x="-26" y="-6" width="52" height="8"/><circle class="eq" cx="18" cy="-12" r="9"/></g><text class="tag" x="104" y="470">WEATHER STATION</text>
      ${Array.from({ length: PV.inv }, (_, k) => `${line(`M324 ${110 + k * 30} H372 V${invY(k) + 32} H420`, 'dcl' + k, 'dc')}
        <g data-v="inv${k}"><rect class="eq" x="420" y="${invY(k)}" width="128" height="64" rx="4"/><text class="tag" x="430" y="${invY(k) + 20}">INV-0${k + 1}</text>
        <circle class="lamp" cx="532" cy="${invY(k) + 15}" r="6" data-v="invL${k}"/><text class="num" x="538" y="${invY(k) + 48}" text-anchor="end" data-v="invP${k}">--</text><text class="unit" x="430" y="${invY(k) + 48}">kW</text></g>
        ${line(`M548 ${invY(k) + 32} H600`, 'acl' + k, '')}`).join('')}
      <rect x="598" y="70" width="10" height="380" fill="#3d4650"/><text class="tag" x="603" y="62" text-anchor="middle">AC BUS</text>
      ${line('M608 270 H680', 'busl')}
      <rect class="eq" x="680" y="215" width="140" height="110" rx="6"/><text class="tag" x="750" y="208" text-anchor="middle">MAIN SWITCHBOARD</text>
      <text class="num sm" x="750" y="262" text-anchor="middle" data-v="msbT">--</text><text class="unit" x="750" y="285" text-anchor="middle">solar + grid</text>
      ${line('M820 245 H880 V150', 'gridl')}${line('M750 325 V435 H830', 'loadl')}
      <rect class="eq" x="830" y="60" width="150" height="90" rx="6"/><text class="tag" x="905" y="52" text-anchor="middle">TNB GRID · METER</text>
      <text class="num" x="905" y="98" text-anchor="middle" data-v="gridD">--</text><text class="num" x="905" y="124" text-anchor="middle" data-v="gridP">--</text>
      <rect class="eq" x="830" y="390" width="150" height="90" rx="6"/><text class="tag" x="905" y="382" text-anchor="middle">FACTORY LOAD</text>
      <text class="num" x="905" y="440" text-anchor="middle" data-v="loadP">--</text><text class="unit" x="905" y="462" text-anchor="middle">kW</text>
    </svg></div>
    <div class="kpis"><div class="kpi"><span>Solar now</span><b><span data-v="acNow">--</span> <small>kW AC</small></b><i class="bar"><i class="g" data-v="acBar"></i></i></div>
      <div class="kpi"><span>Solar today</span><b><span data-v="eDay">--</span> <small>kWh</small></b><small data-v="eDay2"></small></div>
      <div class="kpi"><span>Saved today</span><b>RM <span data-v="rmDay">--</span></b><small>Self-used solar × ${rate} sen/kWh (TNB MV General energy rate, ST schedule)</small></div></div>
  </section>
  <section data-tab="inverters" class="lv-pane">
    <div class="lv-ctrl"><b class="hdr">INVERTERS & STRINGS</b><span class="sp"></span><span class="st">Time <b data-v="simT">--</b></span><span class="st" data-v="faultSt">All strings normal</span></div>
    <div class="al-wrap"><table class="al inv"><thead><tr><th>Inverter</th><th>Status</th><th>AC kW</th><th>DC V</th><th>DC A</th><th>Efficiency</th><th>Heatsink</th><th>Today</th><th>Strings 1–${PV.strings} (current)</th></tr></thead>
      <tbody>${Array.from({ length: PV.inv }, (_, k) => `<tr data-v="row${k}"><td><b>INV-0${k + 1}</b></td><td data-v="ist${k}">--</td><td data-v="iac${k}">--</td><td data-v="idv${k}">--</td><td data-v="ida${k}">--</td>
        <td data-v="ief${k}">--</td><td data-v="itp${k}">--</td><td data-v="ikwh${k}">--</td><td><span class="strs">${Array.from({ length: PV.strings }, (_, j) => `<i data-v="s${k}_${j}" title="INV-0${k + 1} string ${j + 1}"></i>`).join('')}</span></td></tr>`).join('')}</tbody></table>
      <p class="lv-note" style="margin:10px 0 0">Each square is one string of modules. A string that drops below its neighbours usually means soiling, shading, a loose connector or a failed module.</p></div>
  </section>
  <section data-tab="energy" class="lv-pane">
    <div class="lv-ctrl"><b class="hdr">TODAY · SOLAR VS FACTORY LOAD</b><span class="sp"></span><span class="st">Time <b data-v="simT">--</b></span>
      <span class="st"><i class="sw sol"></i> Solar</span><span class="st"><i class="sw ld"></i> Factory load</span></div>
    <div class="sx"><svg viewBox="0 0 1000 330" role="img" aria-label="Solar production against factory load">
      <rect width="1000" height="330" class="bg"/><rect x="60" y="20" width="910" height="260" fill="#f4f5f6" stroke="#9aa3ab"/>
      ${[0, 100, 200, 300, 400, 500, 600].map(v => `<line class="tgrid" x1="60" x2="970" y1="${280 - v / 600 * 260}" y2="${280 - v / 600 * 260}" stroke="#d5d9dd"/><text class="unit" x="52" y="${284 - v / 600 * 260}" text-anchor="end">${v}</text>`).join('')}
      ${[7, 9, 11, 13, 15, 17, 19].map(hh => `<text class="unit" x="${60 + (hh - 7) / 12 * 910}" y="300" text-anchor="middle">${hh}:00</text>`).join('')}
      <text class="unit" x="14" y="16">kW</text>
      <polygon class="solA" data-v="solA" points=""/><polyline class="solF" data-v="solF" points=""/><polyline class="ldL" data-v="ldL" points=""/>
      <line class="nowL" data-v="nowL" x1="0" x2="0" y1="20" y2="280"/></svg></div>
    <div class="kpis k5"><div class="kpi"><span>Solar today</span><b><span data-v="eDay">--</span> <small>kWh</small></b></div>
      <div class="kpi"><span>Used in the factory</span><b><span data-v="eSelf">--</span> <small>kWh</small></b><small data-v="eSelfP"></small></div>
      <div class="kpi"><span>Exported to grid</span><b><span data-v="eExp">--</span> <small>kWh</small></b></div>
      <div class="kpi"><span>Saved today</span><b>RM <span data-v="rmDay">--</span></b><small>at ${rate} sen/kWh</small></div></div>
  </section>`;
  const B = binder(el);
  const X = h => 60 + (h - 7) / 12 * 910, Y = kw => 280 - Math.min(600, kw) / 600 * 260;
  // the day's curve: past values use the same cloud pattern, so the chart and the counters agree
  const day = h => { const G = sunG(h, h * 40); return { ac: pvAc(G).ac, ld: loadAt(h, h * 37) }; };
  el.addEventListener('click', e => { const m = e.target.closest('[data-mode]')?.dataset.mode; if (m) { S.replay = m === 'replay'; if (S.replay) S.simH = 8.5; } });
  function tick(t, dt) {
    if (S.replay) { S.simH += dt * .25; if (S.simH > 18.9) S.simH = 7.2; } else S.simH = hourMYT();
    const h = S.simH, G = sunG(h, h * 40), p = pvAc(G), ld = loadAt(h, h * 37);
    if (t > S.nextFault && !S.fault && p.ac > 40) { S.fault = t + 16; S.nextFault = t + 45; api.toast('Alarm: INV-03 string 6 current low. Check soiling or shading.'); }
    const flt = S.fault && t < S.fault; if (S.fault && t >= S.fault) S.fault = 0;
    const net = ld - p.ac;
    for (const k of ['simT']) B.txt(k, `${hhmm(h)}${S.replay ? ' (replay)' : ''}`);
    el.querySelectorAll('[data-mode]').forEach(b => b.setAttribute('aria-pressed', String((b.dataset.mode === 'replay') === S.replay)));
    B.txt('irr', n(G, 0)); B.txt('tm', n(p.tm, 1)); B.txt('pdc', n(p.dc, 0)); B.txt('pr', G > 30 ? n(100 * p.ac / (PV.kWp * G / 1000), 0) : '--');
    B.cls('pvm', G > 30 ? 'on' : '');
    let invSum = 0;
    for (let k = 0; k < PV.inv; k++) {
      const share = 1 + .02 * Math.sin(k * 1.7) - (flt && k === 2 ? .085 : 0), pk = Math.max(0, p.ac / PV.inv * share); invSum += pk;
      B.txt('invP' + k, n(pk, 1)); B.cls('invL' + k, pk < 1 ? '' : flt && k === 2 ? 'warn' : 'on'); B.on('dcl' + k, pk > 1); B.on('acl' + k, pk > 1);
      const v = pk > 1 ? 640 + 18 * wob(t, .7, k) : 0;
      B.txt('ist' + k, pk < 1 ? 'Standby' : flt && k === 2 ? 'Warning' : 'Running'); B.cls('row' + k, flt && k === 2 ? 'warnr' : '');
      B.txt('iac' + k, n(pk, 1)); B.txt('idv' + k, v ? n(v, 0) : '0'); B.txt('ida' + k, v ? n(pk * 1000 / .978 / v, 1) : '0.0');
      B.txt('ief' + k, pk > 1 ? `${n(97.6 + .4 * Math.min(1, pk / 60), 1)} %` : '--'); B.txt('itp' + k, `${n(32 + pk / PV.invKw * 22, 0)} °C`);
      for (let j = 0; j < PV.strings; j++) { const low = flt && k === 2 && j === 5; B.cls(`s${k}_${j}`, pk < 1 ? '' : low ? 'low' : 'ok'); }
    }
    B.txt('acNow', n(invSum, 0)); B.attr('acBar', 'style', `width:${clamp(100 * invSum / (PV.inv * PV.invKw), 0, 100)}%`);
    B.txt('loadP', n(ld, 0)); B.txt('msbT', `${n(ld, 0)} kW`);
    B.txt('gridD', net >= 0 ? 'IMPORT' : 'EXPORT'); B.txt('gridP', `${n(Math.abs(net), 0)} kW`); B.cls('gridl', 'on' + (net < 0 ? ' rev' : ''));
    B.on('busl', invSum > 1); B.on('loadl', true);
    B.txt('share', `${n(100 * Math.min(invSum, ld) / ld, 0)} %`);
    if (t - S.last > .5 || !S.drawn) {
      S.last = t; S.drawn = 1;
      let e = 0, es = 0, ex = 0; const pts = [], fut = [], lds = [];
      for (let hh = 7; hh <= 19.001; hh += 1 / 12) { const d = day(hh); lds.push(`${X(hh)},${Y(d.ld)}`);
        if (hh <= h) { e += d.ac / 12; es += Math.min(d.ac, d.ld) / 12; ex += Math.max(0, d.ac - d.ld) / 12; pts.push(`${X(hh)},${Y(d.ac)}`); } else fut.push(`${X(hh)},${Y(d.ac)}`); }
      B.attr('solA', 'points', pts.length ? `${X(7)},280 ${pts.join(' ')} ${X(Math.min(h, 19))},280` : '');
      B.attr('solF', 'points', fut.join(' ')); B.attr('ldL', 'points', lds.join(' ')); B.attr('nowL', 'x1', X(clamp(h, 7, 19))); B.attr('nowL', 'x2', X(clamp(h, 7, 19)));
      B.txt('eDay', n(e, 0)); B.txt('eDay2', `${n(e / PV.kWp, 2)} kWh per kWp so far`); B.txt('eSelf', n(es, 0)); B.txt('eSelfP', e > 0 ? `${n(100 * es / e, 0)} % of today's solar` : '');
      B.txt('eExp', n(ex, 0)); B.txt('rmDay', n(es * rate / 100, 2));
      for (let k = 0; k < PV.inv; k++) B.txt('ikwh' + k, `${n(e / PV.inv * (1 + .02 * Math.sin(k * 1.7)), 0)} kWh`);
    }
    B.txt('faultSt', flt ? 'INV-03 string 6 low' : 'All strings normal'); B.cls('faultSt', flt ? 'warnb' : '');
  }
  return { el, tick, show() {} };
}

const FACTORIES = { solar: solarScreen, scada: scadaScreen, plc: plcScreen, retrofit: retrofitScreen, line: lineScreen, energy: energyScreen, health: healthScreen, repair: repairScreen };

/** Peak period on the TNB ToU schedule: 2 pm – 10 pm, Monday to Friday (Malaysia time). */
export function isPeak(d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { ...MYT, weekday: 'short', hour: 'numeric', hour12: false }).formatToParts(d).map(x => [x.type, x.value]));
  const h = Number(p.hour) % 24; return !['Sat', 'Sun'].includes(p.weekday) && h >= 14 && h < 22;
}

/** Full-screen live view. open(screenId, tab) shows a screen; the side panel shows the matching service from content.json. */
export function createLiveView(C, { onCalc } = {}) {
  const root = document.createElement('div');
  root.id = 'live'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', 'Live view');
  root.innerHTML = `<div class="lv-win"><div class="lv-bar"><span class="lv-title">AAS LIVE VIEW<small data-r="title"></small></span><nav class="lv-tabs" role="tablist"></nav><span class="sp"></span>
    <span class="lv-sim">${esc(C.copy.services.sim)}</span><span class="lv-clock" data-r="clock"></span><button class="lv-x" type="button" aria-label="Close live view">×</button></div>
    <div class="lv-body"><div class="lv-hmi"></div><aside class="lv-info"></aside></div><div class="lv-toast" role="status" aria-live="polite"></div></div>`;
  document.body.appendChild(root);
  const tabsEl = root.querySelector('.lv-tabs'), hmi = root.querySelector('.lv-hmi'), info = root.querySelector('.lv-info'), toastEl = root.querySelector('.lv-toast');
  let cur = null, timer = null, t0 = 0, last = 0, lastFocus = null, toastT = 0;
  const screens = Object.fromEntries(C.screens.map(s => [s.id, s]));
  const service = id => C.services.find(s => s.id === id);
  const caseHTML = id => { const c = C.cards.find(x => x.id === id); return c ? `<li><b>${esc(c.name)}</b><span>${esc(c.benefit)}</span>${c.proof ? `<em>${esc(c.proof)} · ${esc(c.proofSource)}</em>` : ''}</li>` : ''; };
  const drawInfo = (meta, tab) => {
    const sv = service(meta.tabServices?.[tab] || meta.service); if (!sv) { info.innerHTML = ''; return; }
    info.innerHTML = `<p class="eyebrow">${esc(sv.for || '')}</p><h3>${esc(sv.name)}</h3><p class="sum">${esc(sv.summary)}</p>
      <h4>What we do</h4><ul>${sv.points.map(p => `<li>${esc(p)}</li>`).join('')}</ul>
      ${sv.cases?.length ? `<h4>Real jobs</h4><ul class="cases">${sv.cases.map(caseHTML).join('')}</ul>` : ''}
      <div class="cta-row"><a class="btn accent" href="${esc(linkOf(C, sv.link))}" target="_blank" rel="noopener">${esc(sv.linkText)} →</a><a class="btn ghost" href="${esc(linkOf(C, 'whatsapp'))}" target="_blank" rel="noopener">WhatsApp an Engineer</a></div>`;
  };
  const api = {
    C, open: (id, tab) => open(id, tab), tab: tab => showTab(tab), peak: () => isPeak(),
    calc: () => { close(); onCalc?.(); },
    toast: m => { toastEl.textContent = m; toastEl.classList.add('on'); toastT = performance.now() + 2600; }
  };
  function showTab(tab) {
    if (!cur) return; const meta = screens[cur.id]; tab = meta.tabs.some(t => t[0] === tab) ? tab : meta.tabs[0][0]; cur.tab = tab;
    tabsEl.querySelectorAll('[data-tab]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === tab)));
    cur.inst.el.querySelectorAll('.lv-pane').forEach(p => p.hidden = p.dataset.tab !== tab);
    cur.inst.show(tab); drawInfo(meta, tab); hmi.scrollTop = 0; root.querySelector('.lv-body').scrollTop = 0;
  }
  function loop() {
    const now = performance.now(), t = (now - t0) / 1000, dt = Math.min(.5, (now - last) / 1000); last = now;
    if (cur) cur.inst.tick(t, dt);
    root.querySelector('[data-r="clock"]').textContent = clockText();
    if (toastT && now > toastT) { toastEl.classList.remove('on'); toastT = 0; }
  }
  function open(id, tab) {
    const meta = screens[id]; if (!meta || !FACTORIES[id]) return;
    if (!cur || cur.id !== id) {
      hmi.innerHTML = ''; const inst = FACTORIES[id](api); hmi.appendChild(inst.el); cur = { id, inst, tab: null };
      root.querySelector('[data-r="title"]').textContent = meta.title;
      tabsEl.innerHTML = meta.tabs.map(([tid, label]) => `<button class="lv-tab" role="tab" type="button" data-tab="${esc(tid)}">${esc(label)}</button>`).join('');
      t0 = last = performance.now();
    }
    if (!root.classList.contains('on')) { lastFocus = document.activeElement; root.classList.add('on'); document.documentElement.classList.add('lv-open'); }
    showTab(tab); loop();
    if (!timer) timer = setInterval(loop, TICK);
    root.querySelector('.lv-x').focus();
  }
  function close() {
    root.classList.remove('on'); document.documentElement.classList.remove('lv-open');
    clearInterval(timer); timer = null; lastFocus?.focus?.();
  }
  root.querySelector('.lv-x').addEventListener('click', close);
  root.addEventListener('click', e => { if (e.target === root) close(); });
  tabsEl.addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (b) showTab(b.dataset.tab); });
  root.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } });
  return { open, close, isOpen: () => root.classList.contains('on'), el: root };
}

/** Services menu ("What we do"): a grid of services, each with Live view + Details. */
export function servicesHTML(C) {
  const k = C.copy.services;
  return C.services.map(s => `<article class="svc"><p class="eyebrow">${esc(s.for || '')}</p><h3>${esc(s.name)}</h3><p>${esc(s.summary)}</p>
    <div class="cta-row">${s.screen ? `<button class="btn live" type="button" data-live="${esc(s.screen)}" data-tab="${esc(s.tab || '')}">▶ ${esc(k.live)}</button>` : ''}
    <a class="btn ghost" href="${esc(linkOf(C, s.link))}" target="_blank" rel="noopener">${esc(s.linkText)} →</a></div></article>`).join('');
}

/** Buttons that open live screens, from a list like dept.live. */
export const liveButtons = list => (list || []).map(l => `<button class="btn live" type="button" data-live="${esc(l.screen)}" data-tab="${esc(l.tab || '')}">▶ ${esc(l.label)}</button>`).join('');
