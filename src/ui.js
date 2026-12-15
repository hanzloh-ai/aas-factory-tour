// P5 machine card, P6 industry filter, P7 calculator form, P8 CTAs.
// No 3D or video code in here: the same pieces serve the 3D page, the 2D page and a future video page.
import { esc, linkOf, cardsFor } from './content.js?v=202612151637';
import { calculate, formatRM } from './calc.js?v=202612151637';

/** Card body HTML. `calcAttr` marks the button that should open the calculator. */
// Block diagram for the X-ray drill retrofit case: original controller -> DEMUX -> servo drive <- PLC A; PLC B -> loader; HMI.
const DIAGRAMS = {
  'xray-drill': `<svg class="diagram" viewBox="0 0 520 250" role="img" aria-label="Original controller and PLC A both reach the servo drive through the DEMUX board; PLC B runs the pick-up and loader; one HMI for both PLCs">
  <defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="currentColor"/></marker></defs>
  <g font-family="inherit" font-size="13" text-anchor="middle" fill="currentColor">
   <rect x="10" y="20" width="140" height="46" rx="8" class="kept"/><text x="80" y="40">Original</text><text x="80" y="56">controller (kept)</text>
   <rect x="190" y="20" width="140" height="46" rx="8" class="new"/><text x="260" y="40">DEMUX board</text><text x="260" y="56">(custom, by AAS)</text>
   <rect x="370" y="20" width="140" height="46" rx="8" class="kept"/><text x="440" y="48">Servo drive</text>
   <rect x="190" y="110" width="140" height="46" rx="8" class="new"/><text x="260" y="138">PLC A · unload</text>
   <rect x="370" y="110" width="140" height="46" rx="8" class="new"/><text x="440" y="138">PLC B · loader</text>
   <rect x="370" y="194" width="140" height="46" rx="8" class="kept"/><text x="440" y="222">Pick-up &amp; loader</text>
   <rect x="10" y="194" width="140" height="46" rx="8" class="new"/><text x="80" y="222">HMI</text>
  </g>
  <g stroke="currentColor" stroke-width="2" fill="none">
   <path d="M150 43H186" marker-end="url(#ar)"/><path d="M330 43H366" marker-end="url(#ar)"/>
   <path d="M260 110V70" marker-end="url(#ar)"/><path d="M440 156V190" marker-end="url(#ar)"/>
   <path d="M330 133H366" stroke-dasharray="5 4"/><path d="M80 194V133H186" stroke-dasharray="5 4"/>
  </g>
  <text x="348" y="125" font-size="11" text-anchor="middle" fill="currentColor">handover</text>
 </svg><p class="diagram-key"><span class="k new"></span>added by AAS <span class="k kept"></span>original machine</p>`
};

export function cardHTML(C, c) {
  const ask = `<a class="btn ghost" href="${esc(linkOf(C, 'whatsapp'))}" target="_blank" rel="noopener">Ask about this</a>`;
  const go = c.link ? `<a class="btn" href="${esc(linkOf(C, c.link))}" target="_blank" rel="noopener">${esc(c.linkText)} →</a>` : '';
  if (c.type === 'design') return `<h3>${esc(c.name)}</h3><p>${esc(c.intro)}</p>
    <ul class="design-list">${c.points.map(p => `<li><b>${esc(p.b)}</b> – ${esc(p.t)}</li>`).join('')}</ul>
    <div class="cta-row">${go}${ask}</div>`;
  if (c.type === 'case') return `<h3>${esc(c.name)}</h3>${c.paras.map(t => `<p>${esc(t)}</p>`).join('')}
    ${DIAGRAMS[c.diagram] || ''}
    <h4>Work included</h4><ul>${c.scope.map(t => `<li>${esc(t)}</li>`).join('')}</ul>
    <h4>Result</h4><p class="benefit">${esc(c.result)}</p>
    ${c.proof ? `<p class="proof">Tested: ${esc(c.proof)}${c.proofSource ? ` <span>(${esc(c.proofSource)})</span>` : ''}</p>` : ''}
    <div class="cta-row">${go}${ask}</div>`;
  const tags = c.industries.map(t => `<span>${esc(t)}</span>`).join('');
  const draft = (c.didDraft || c.proofDraft || c.industriesDraft) ? '<span class="draft">Draft — confirm details</span>' : '';
  const main = c.link === 'calc'
    ? `<button class="btn accent" type="button" data-open-calc>${esc(c.linkText)}</button>`
    : `<a class="btn" href="${esc(linkOf(C, c.link))}" target="_blank" rel="noopener">${esc(c.linkText)} →</a>`;
  return `<div class="ind">${tags}${draft}</div>
    <h3>${esc(c.name)}</h3><p class="benefit">${esc(c.benefit)}</p>
    <h4>What we did</h4><ul>${c.did.map(d => `<li>${esc(d)}</li>`).join('')}</ul>
    ${c.proof ? `<h4>Proof</h4><div class="proof">${esc(c.proof)}<small>${esc(c.proofSource)}</small></div>` : ''}
    <div class="cta-row">${c.screen ? `<button class="btn live" type="button" data-live="${esc(c.screen)}" data-tab="${esc(c.screenTab || '')}">▶ See it live</button>` : ''}${main}<a class="btn ghost" href="${esc(linkOf(C, 'whatsapp'))}" target="_blank" rel="noopener">Ask about this</a></div>`;
}

/** Slide-in drawer for one card at a time (3D and video pages). */
export function createDrawer(C, { onCalc, onLive } = {}) {
  let el = document.getElementById('card');
  if (!el) {
    el = document.createElement('aside');
    el.id = 'card'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Machine details'); el.setAttribute('aria-hidden', 'true');
    el.innerHTML = '<button class="close" type="button" aria-label="Close">×</button><div class="card-body"></div>';
    document.body.appendChild(el);
  }
  const body = el.querySelector('.card-body');
  let lastFocus = null;
  const close = () => { el.classList.remove('on'); el.setAttribute('aria-hidden', 'true'); lastFocus?.focus?.(); };
  const open = id => {
    const c = C.cards.find(x => x.id === id); if (!c) return;
    body.innerHTML = cardHTML(C, c);
    lastFocus = document.activeElement;
    el.classList.add('on'); el.setAttribute('aria-hidden', 'false'); el.querySelector('.close').focus();
  };
  el.querySelector('.close').addEventListener('click', close);
  body.addEventListener('click', e => {
    if (e.target.closest('[data-open-calc]')) onCalc?.();
    const lv = e.target.closest('[data-live]'); if (lv) onLive?.(lv.dataset.live, lv.dataset.tab);
  });
  return { open, close, el };
}

/** Industry chips + matching card list. onPick(cardId) is called when a row is chosen. */
export function renderIndustryFilter(C, chipsEl, listEl, onPick) {
  chipsEl.innerHTML = C.industries.map(n => `<button class="chip" type="button" aria-pressed="false" data-ind="${esc(n)}">${esc(n)}</button>`).join('');
  const show = name => {
    chipsEl.querySelectorAll('.chip').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.ind === name)));
    const hits = cardsFor(C, { industry: name });
    listEl.innerHTML = hits.map(c => `<li><button type="button" data-card="${esc(c.id)}"><b>${esc(c.name)}</b><span>${esc(c.benefit)}</span></button></li>`).join('')
      || `<li class="empty">${esc(C.copy.industries.empty)}</li>`;
  };
  chipsEl.addEventListener('click', e => { const b = e.target.closest('[data-ind]'); if (b) show(b.dataset.ind); });
  listEl.addEventListener('click', e => { const b = e.target.closest('[data-card]'); if (b) onPick(b.dataset.card); });
  return { show };
}

/** Calculator form inside `root`. Field boxes change with the tariff (General vs Time of Use). */
export function bindCalculator(C, root, prefix = 'calc') {
  const k = C.copy.calculator;
  root.innerHTML = `
    <label for="${prefix}-tariff">Tariff</label>
    <select id="${prefix}-tariff" name="tariff">${C.tariffs.map(t => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('')}</select>
    <div class="calc-fields"></div>
    <label for="${prefix}-kw">Peak demand cut (kW)</label>
    <input id="${prefix}-kw" name="kw" type="number" min="0" step="0.1" inputmode="decimal" placeholder="e.g. 50">
    <div class="cta-row"><button class="btn accent" type="button" data-calc-go>Calculate</button></div>
    <div class="err" role="alert" data-calc-err></div>
    <div class="out" data-calc-out hidden>
      <div class="split"><span>Energy <b data-o="energy"></b></span><span>Peak demand <b data-o="demand"></b></span></div>
      <div class="big">Per month <b data-o="month"></b></div>
      <div class="big">Per year <b data-o="year"></b></div>
    </div>
    <p class="note">${esc(k.note)} <a href="${esc(linkOf(C, 'tariffSource'))}" target="_blank" rel="noopener">Tariff source</a></p>`;
  const sel = root.querySelector('select'), fields = root.querySelector('.calc-fields');
  const err = root.querySelector('[data-calc-err]'), out = root.querySelector('[data-calc-out]');
  const tariff = () => C.tariffs.find(t => t.id === sel.value);
  const field = (name, label, ph) => `<label for="${prefix}-${name}">${label}</label><input id="${prefix}-${name}" name="${name}" type="number" min="0" step="1" inputmode="decimal" placeholder="${ph}">`;
  const drawFields = () => {
    fields.innerHTML = tariff().tou
      ? field('peakKwh', 'Peak-period energy saved per month (kWh)', 'e.g. 5000') + field('offPeakKwh', 'Off-peak energy saved per month (kWh)', 'e.g. 5000')
      : field('kwh', 'Energy saved per month (kWh)', 'e.g. 10000');
    out.hidden = true; err.textContent = '';
  };
  const run = () => {
    const inputs = Object.fromEntries([...root.querySelectorAll('input')].map(i => [i.name, i.value]));
    const r = calculate(tariff(), inputs);
    err.textContent = ''; out.hidden = true;
    if (!r.ok) { err.textContent = r.error; return; }
    for (const key of ['energy', 'demand', 'month', 'year']) out.querySelector(`[data-o="${key}"]`).textContent = formatRM(r[key]);
    out.hidden = false;
  };
  sel.addEventListener('change', drawFields);
  root.querySelector('[data-calc-go]').addEventListener('click', run);
  root.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') run(); });
  drawFields();
  return { run, focus: () => root.querySelector('input')?.focus() };
}
