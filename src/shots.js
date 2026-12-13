// Scroll-scrubbed clips from per-shot sprite-sheet packages (see SCROLL-VIDEO-METHOD.md).
// shots/index.json -> {"shots":[{"clip":"c04_production-quality"}, ...]}; shots/<clip>/manifest.json -> tiers, sheets.
// Loading: layer 1 (every 8th frame) first, then layer 2, then the rest; current shot, then the next one in the
// scroll direction, then the previous; far shots wait. A frame that is not loaded yet shows the nearest loaded one.

const conn = navigator.connection || {};
const LITE = !!conn.saveData || /(^|-)2g|3g/.test(conn.effectiveType || '');
const MAX_LAYER = LITE ? 2 : 3;
const PAR = 4;           // parallel sheet downloads
const KEEP = 3;          // shots kept in memory: current, next, previous

export async function createShots(base = 'shots/') {
  let list = [];
  try { const j = await (await fetch(base + 'index.json')).json(); list = (Array.isArray(j) ? j : j.shots).map(s => s.clip || s); } catch { return null; }
  // portrait phones get a centre crop at full clip height (sharper than a cropped landscape frame)
  const tierName = innerHeight > innerWidth * 1.1 ? 'portrait' : (Math.min(innerWidth, innerHeight * 16 / 9) <= 820 || LITE) ? 'mobile' : 'desktop';
  const byNum = {};                                   // 2 -> shot for "c02_..."
  const shots = await Promise.all(list.map(async clip => {
    try {
      const m = await (await fetch(`${base}${clip}/manifest.json`)).json();
      const T = m.tiers[tierName] || m.tiers[tierName === 'portrait' ? 'mobile' : tierName];
      const where = new Array(T.frames);              // frame -> [sheetIndex, cell]
      T.sheets.forEach((s, k) => s.frames.forEach((f, c) => { where[f] = [k, c]; }));
      const shot = { clip, n: +clip.slice(1, 3), T, where, dir: `${base}${clip}/`, img: [], ok: new Uint8Array(T.frames), any: false };
      byNum[shot.n] = shot; return shot;
    } catch { return null; }
  }));

  let want = 0, dirn = 1, busy = 0;
  const pending = new Set();
  const dist = s => { const d = (s.n - 1) - want; if (d === 0) return 0; if (Math.sign(d) === dirn && Math.abs(d) === 1) return 1; if (Math.abs(d) === 1) return 2; return 2 + Math.abs(d); };
  function reset(s) { s.img = []; s.ok.fill(0); s.any = false; for (const k of [...pending]) if (k.s === s) pending.delete(k); }
  function plan() {
    for (const s of shots) { if (!s) continue; const d = dist(s);
      if (d > KEEP + 1) { if (s.any || s.img.length) reset(s); continue; }
      s.T.sheets.forEach((sh, k) => { if (sh.layer <= MAX_LAYER && !s.img[k] && ![...pending].some(p => p.s === s && p.k === k)) pending.add({ s, k }); }); }
    pump();
  }
  function pump() {
    while (busy < PAR && pending.size) {
      let best = null, bs = 1e9;
      for (const p of pending) { const d = dist(p.s); const sc = d > KEEP + 1 ? 1e8 : d * 3 + p.s.T.sheets[p.k].layer; if (sc < bs) { bs = sc; best = p; } }
      if (!best || bs >= 1e8) break;
      pending.delete(best); busy++;
      const { s, k } = best, im = new Image(); im.decoding = 'async';
      s.img[k] = im;
      // decode before use, so the first draw from a new sheet does not stall the scroll
      im.onload = () => { (im.decode ? im.decode() : Promise.resolve()).catch(() => {}).then(() => { busy--; if (s.img[k] === im) { s.T.sheets[k].frames.forEach(f => s.ok[f] = 1); s.any = true; } pump(); }); };
      im.onerror = () => { busy--; pump(); };
      im.src = s.dir + s.T.sheets[k].file;
    }
  }

  function nearest(s, f) { for (let r = 0; r < s.T.frames; r++) { if (f - r >= 0 && s.ok[f - r]) return f - r; if (f + r < s.T.frames && s.ok[f + r]) return f + r; } return -1; }
  let last = '';
  return {
    tier: tierName,
    /** scene index the visitor is at, and scroll direction (+1 down, -1 up) */
    focus(i, d) { if (i === want && (d || dirn) === dirn) return; want = i; if (d) dirn = d; plan(); },
    /** clip for the move from scene i to i+1 (null if none packed) */
    has(i) { const s = byNum[i + 1]; return !!(s && s.any); },
    /** draw progress v (0..1) of the move i -> i+1 on ctx, object-fit: cover, zoom about the centre */
    draw(ctx, i, v, zoom = 1) {
      const s = byNum[i + 1]; if (!s || !s.any) return false;
      // blend the two frames around the exact position: smooth motion between frames and over gaps still loading
      const fv = v * (s.T.frames - 1), f0 = nearest(s, Math.floor(fv)); if (f0 < 0) return false;
      const f1 = nearest(s, Math.min(s.T.frames - 1, Math.floor(fv) + 1)), a = f1 > f0 ? Math.min(1, Math.max(0, (fv - f0) / (f1 - f0))) : 0;
      const { w, h, cols } = s.T;
      const W = ctx.canvas.width, H = ctx.canvas.height, sc = Math.max(W / w, H / h) * zoom, dw = w * sc, dh = h * sc;
      const key = `${i}/${f0}/${f1}/${a.toFixed(2)}/${W}x${H}/${zoom.toFixed(4)}`; if (key === last) return true; last = key;
      const put = (f, al) => { const [k, c] = s.where[f]; ctx.globalAlpha = al; ctx.drawImage(s.img[k], (c % cols) * w, Math.floor(c / cols) * h, w, h, (W - dw) / 2, (H - dh) / 2, dw, dh); };
      put(f0, 1); if (a > .02 && f1 !== f0) put(f1, a); ctx.globalAlpha = 1;
      return true;
    },
    stats() { return shots.filter(Boolean).map(s => `${s.clip.slice(0, 3)}:${s.ok.reduce((a, b) => a + b, 0)}/${s.T.frames}`).join(' '); }
  };
}
