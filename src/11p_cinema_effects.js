/* ============================================================================
   ALEXURA STUDIO — 11p_cinema_effects.js
   Cinema & Fine-Art Visual Engine (Pack: cinema200 — Part 1: 144 entries)
   24 Cam + 36 Post-FX + 24 Transitions + 32 Backgrounds + 28 Decor
   ============================================================================ */
(() => {
'use strict';

if (!J || !J.register) return;

const PK = 'cinema200';
const E = J.E;
const DEG = J.DEG;
const TAU = J.TAU;
const clamp = J.clamp;
const wrap = (v, m) => ((v % m) + m) % m;

const reg = (g, k, d) => J.register(g, k, d, PK);
const bgReg = (k, d) => reg('bg', k, Object.assign({}, d, {
  draw(env, P) {
    const ctx = env.ctx; if (!ctx) return;
    ctx.save();
    try { d.draw(env, P || {}, ctx); } finally { ctx.restore(); }
  },
}));
const decoReg = (k, d) => reg('decor', k, Object.assign({}, d, {
  draw(env, bb, P) {
    const ctx = env.ctx; if (!ctx) return;
    const B = bb || { x0: env.W * 0.16, y0: env.H * 0.25, x1: env.W * 0.84, y1: env.H * 0.75, cx: env.W / 2, cy: env.H / 2 };
    ctx.save();
    try { d.draw(env, B, P || {}, ctx); } finally { ctx.restore(); }
  },
}));
const fxReg = (k, d) => reg('fx', k, Object.assign({}, d, {
  draw(ctx, ev, k0, I0) {
    const k = Number.isFinite(k0) ? clamp(k0, 0, 1) : 1;
    const I = Object.assign({ cw: (I0 && I0.cw) || (I0 && I0.S && I0.S.width) || 1920, ch: (I0 && I0.ch) || (I0 && I0.S && I0.S.height) || 1080, sc: (I0 && I0.sc) || {} }, I0 || {});
    ctx.save();
    try { d.draw(ctx, ev || {}, k, I); } finally { ctx.restore(); }
  },
}));
const transReg = (k, d) => reg('trans', k, Object.assign({}, d, {
  draw(ctx, A, B, k0, I0) {
    if (!A || !B) return;
    const k = Number.isFinite(k0) ? clamp(k0, 0, 1) : 1;
    const I = Object.assign({ cw: (I0 && I0.cw) || A.width || 1920, ch: (I0 && I0.ch) || A.height || 1080, sc: (I0 && I0.sc) || {} }, I0 || {});
    ctx.save();
    try { d.draw(ctx, A, B, k, I); } finally { ctx.restore(); }
  },
}));

const isDark = c => J.lum(c || '#000') < 0.45;
const Umin = env => Math.min(env.W || 1920, env.H || 1080);
const bell = k => Math.sin(clamp(k, 0, 1) * Math.PI);
const ampOf = ev => clamp(Number.isFinite(ev && ev.amp) ? ev.amp : 1, 0.2, 2);
const evS = ev => ((ev && ev.seed) || 1) + (ev && ev.i ? ev.i * 17 : 0);
const beatP = env => (env && env.beat && Number.isFinite(env.beat.phase)) ? env.beat.phase : ((env.t || 0) * 1.8) % 1;
const beatHit = env => Math.pow(1 - beatP(env), 2.4) * clamp(0.45 + 0.85 * (env.energy || 0.5), 0.3, 1.3);
const accentC = (sc, k = 1) => J.rgba((sc && (sc.accent || sc.fg)) || '#FFFFFF', k);
const accent2C = (sc, k = 1) => J.rgba((sc && (sc.accent2 || sc.accent || sc.fg)) || '#FFFFFF', k);
const fgC = (sc, k = 1) => J.rgba((sc && sc.fg) || '#FFFFFF', k);
const layC = (sc, k = 0.25) => J.rgba(isDark(sc && sc.bg) ? ((sc && sc.fg) || '#FFFFFF') : ((sc && sc.ink) || '#111111'), k);

/* ============================================================================
   1. CAMERA MOVES (24)
   ============================================================================ */
reg('cam', 'cinAnamorphicTrack', { name: 'Travelling Anamorphique', tags: ['editorial', 'emotional', 'calm'], w: 1.2,
  plan: rng => ({ dir: rng.pick([-1, 1]), amp: rng.range(0.025, 0.045) }),
  get(env, P) { const p = clamp((env.lt || 0) / Math.max(0.2, (env.cut && env.cut.dur) || 2), 0, 1); return { x: (P.dir || 1) * env.W * (P.amp || 0.03) * (p - 0.5), s: 1.03 + 0.02 * E.inOutSine(p) }; } });

reg('cam', 'cinSlowDolly', { name: 'Dolly Cinéma Lent', tags: ['calm', 'emotional', 'editorial'], w: 1.2,
  plan: rng => ({ dz: rng.range(0.06, 0.11) }),
  get(env, P) { const p = clamp((env.lt || 0) / Math.max(0.2, (env.cut && env.cut.dur) || 2), 0, 1); return { s: 1 + (P.dz || 0.08) * E.inOutQuad(p), y: -env.H * 0.008 * p }; } });

reg('cam', 'cinHandheldBreath', { name: 'Caméra Épaule Organique', tags: ['emotional', 'editorial'], w: 1.0,
  plan: rng => ({ a: rng.range(0.006, 0.012), sp: rng.range(1.1, 1.8) }),
  get(env, P) { const t = (env.t || 0) * (P.sp || 1.3), u = Umin(env) * (P.a || 0.009); return { x: Math.sin(t * 1.7) * u + Math.sin(t * 3.1) * u * 0.4, y: Math.cos(t * 1.3) * u * 0.8, rot: Math.sin(t * 1.1) * 0.7, s: 1.02 }; } });

reg('cam', 'cinVertigoZoom', { name: 'Effet Vertigo', tags: ['emotional', 'glitch', 'graphic'], w: 0.9,
  plan: rng => ({ s0: rng.range(0.92, 0.96), s1: rng.range(1.08, 1.14) }),
  get(env, P) { const p = E.inOutCubic(clamp((env.lt || 0) / Math.max(0.2, (env.cut && env.cut.dur) || 2), 0, 1)); return { s: J.lerp(P.s0 || 0.94, P.s1 || 1.12, p), y: env.H * 0.015 * (0.5 - p) }; } });

reg('cam', 'cinSteadicamOrbit', { name: 'Orbite Steadicam', tags: ['calm', 'editorial', 'pop'], w: 1.0,
  plan: rng => ({ rx: rng.range(0.018, 0.032), rot: rng.range(1.2, 2.5) }),
  get(env, P) { const t = env.t || 0; return { x: Math.sin(t * 0.9) * env.W * (P.rx || 0.024), y: Math.cos(t * 0.7) * env.H * 0.012, rot: Math.sin(t * 0.6) * (P.rot || 1.8), s: 1.04 }; } });

reg('cam', 'cinRackFocusSweep', { name: 'Bascule de Point', tags: ['emotional', 'calm', 'editorial'], w: 0.9,
  plan: rng => ({ b: rng.range(3.5, 6.5) }),
  get(env, P) { const p = clamp((env.lt || 0) / Math.max(0.2, (env.cut && env.cut.dur) || 2), 0, 1); const blur = p < 0.25 ? (1 - p / 0.25) * (P.b || 4.5) : p > 0.82 ? ((p - 0.82) / 0.18) * (P.b || 4.5) * 0.7 : 0; return { blur, s: 1.015 + 0.01 * Math.sin(p * Math.PI) }; } });

reg('cam', 'cinCraneRise', { name: 'Grue Ascendante', tags: ['emotional', 'calm'], w: 1.0,
  plan: rng => ({ dir: rng.pick([-1, 1]) }),
  get(env, P) { const p = E.outCubic(clamp((env.lt || 0) / Math.max(0.2, (env.cut && env.cut.dur) || 2), 0, 1)); return { y: (P.dir || 1) * env.H * 0.04 * (1 - p), s: 1.04 - 0.03 * p }; } });

reg('cam', 'cinLowAngleTilt', { name: 'Contre-Plongée Héroïque', tags: ['pop', 'graphic', 'emotional'], w: 0.9,
  plan: rng => ({ ang: rng.range(2.0, 4.2) * rng.pick([-1, 1]) }),
  get(env, P) { const p = E.outExpo(clamp((env.lt || 0) / 0.55, 0, 1)); return { rot: (P.ang || 3) * (1 - p * 0.5), sy: 1.02 + 0.02 * (1 - p), s: 1.04 }; } });

reg('cam', 'cinWhipPanLR', { name: 'Panoramique Fouetté G→D', tags: ['pop', 'graphic', 'glitch'], w: 0.9,
  get(env) { const q = 1 - E.outExpo(clamp((env.lt || 0) / 0.36, 0, 1)); return { x: -env.W * 0.12 * q, skx: -6 * q, blur: q * 4, s: 1 + 0.04 * q }; } });

reg('cam', 'cinWhipPanRL', { name: 'Panoramique Fouetté D→G', tags: ['pop', 'graphic', 'glitch'], w: 0.9,
  get(env) { const q = 1 - E.outExpo(clamp((env.lt || 0) / 0.36, 0, 1)); return { x: env.W * 0.12 * q, skx: 6 * q, blur: q * 4, s: 1 + 0.04 * q }; } });

reg('cam', 'cinHeartbeatPunch', { name: 'Impulsion Cardiaque', tags: ['pop', 'emotional'], w: 1.0,
  get(env) { const b = beatHit(env); return { s: 1 + 0.038 * b, rot: Math.sin((env.beat && env.beat.index || 0) * 1.7) * 0.8 * b }; } });

reg('cam', 'cinPendulumRoll', { name: 'Balancier Pendulaire', tags: ['calm', 'pop', 'graphic'], w: 0.9,
  plan: rng => ({ a: rng.range(1.8, 3.6) }),
  get(env, P) { const ph = (env.t || 0) * 1.5; return { rot: Math.sin(ph) * (P.a || 2.5), x: Math.sin(ph) * env.W * 0.012, s: 1.04 }; } });

reg('cam', 'cinZollyInOut', { name: 'Zoom Balistique Aller-Retour', tags: ['pop', 'glitch'], w: 0.8,
  get(env) { const p = clamp((env.lt || 0) / Math.max(0.2, (env.cut && env.cut.dur) || 2), 0, 1); return { s: 1 + 0.09 * Math.sin(p * Math.PI), blur: Math.abs(Math.cos(p * Math.PI)) * 0.8 }; } });

reg('cam', 'cinApertureBreath', { name: 'Respiration Diaphragme', tags: ['calm', 'editorial'], w: 1.0,
  get(env) { const t = env.t || 0; return { s: 1.015 + 0.018 * Math.sin(t * 1.4), y: Math.cos(t * 0.9) * env.H * 0.006 }; } });

reg('cam', 'cinSnapDutch', { name: 'Angle Hollandais Cadencé', tags: ['graphic', 'pop', 'glitch'], w: 0.85,
  plan: rng => ({ a: rng.pick([-5, -3.5, 3.5, 5]) }),
  get(env, P) { const q = E.outBack(clamp((env.lt || 0) / 0.35, 0, 1), 1.4); return { rot: (P.a || 4) * q, s: 1.06 }; } });

reg('cam', 'cinMacroJitter', { name: 'Micro-Vibration Optique', tags: ['glitch', 'emotional'], w: 0.75,
  get(env) { const st = Math.floor((env.t || 0) * 24), en = clamp(env.energy || 0.6, 0.2, 1.3); return { x: J.rs(st, 1) * env.W * 0.004 * en, y: J.rs(st, 2) * env.H * 0.005 * en, s: 1.01 }; } });

reg('cam', 'cinSteppedGate', { name: 'Cadence Pellicule 12ips', tags: ['graphic', 'editorial', 'glitch'], w: 0.8,
  get(env) { const f = Math.floor((env.t || 0) * 12) / 12; return { x: Math.sin(f * 2.1) * env.W * 0.01, y: Math.cos(f * 1.6) * env.H * 0.008, rot: Math.sin(f * 0.9) * 1.1, s: 1.025 }; } });

reg('cam', 'cinGalleryGlide', { name: 'Glissière Musée', tags: ['calm', 'editorial'], w: 1.1,
  plan: rng => ({ dir: rng.pick([-1, 1]) }),
  get(env, P) { const p = E.inOutSine(clamp((env.lt || 0) / Math.max(0.2, (env.cut && env.cut.dur) || 2), 0, 1)); return { x: (P.dir || 1) * env.W * 0.025 * (0.5 - p), s: 1.015 }; } });

reg('cam', 'cinTableauTilt', { name: 'Inclinaison Tableau', tags: ['calm', 'emotional'], w: 0.9,
  get(env) { const t = (env.t || 0) * 0.8; return { rot: Math.sin(t) * 1.1, y: Math.sin(t * 0.6) * env.H * 0.01, s: 1.02 }; } });

reg('cam', 'cinRunwayDolly', { name: 'Travelling Défilé Mode', tags: ['editorial', 'graphic'], w: 1.1,
  get(env) { const p = E.outQuart(clamp((env.lt || 0) / Math.max(0.2, (env.cut && env.cut.dur) || 2), 0, 1)); return { s: 1.09 - 0.07 * p, y: env.H * 0.012 * (1 - p) }; } });

reg('cam', 'cinEditorialDrift', { name: 'Dérive Éditoriale Fine', tags: ['editorial', 'calm'], w: 1.0,
  get(env) { const t = env.t || 0; return { x: Math.sin(t * 0.55) * env.W * 0.012, y: Math.cos(t * 0.45) * env.H * 0.008, s: 1.01 }; } });

reg('cam', 'cinKineticPendulum', { name: 'Pendule Cinétique', tags: ['pop', 'graphic'], w: 0.95,
  get(env) { const b = beatP(env) * TAU; return { rot: Math.sin(b) * 3.2, x: Math.cos(b) * env.W * 0.014, s: 1.04 + 0.02 * beatHit(env) }; } });

reg('cam', 'cinBeatSnapZoom', { name: 'Zoom Sec sur Temps Fort', tags: ['pop', 'graphic', 'glitch'], w: 1.05,
  get(env) { const h = beatHit(env); return { s: 1 + 0.07 * h, skx: Math.sin((env.beat && env.beat.index || 0)) * 1.4 * h }; } });

reg('cam', 'cinDollyTrackCut', { name: 'Axe Diagonal Cinéma', tags: ['editorial', 'emotional'], w: 0.95,
  plan: rng => ({ dx: rng.pick([-1, 1]), dy: rng.pick([-1, 1]) }),
  get(env, P) { const p = E.outCubic(clamp((env.lt || 0) / Math.max(0.2, (env.cut && env.cut.dur) || 2), 0, 1)); return { x: (P.dx || 1) * env.W * 0.02 * (1 - p), y: (P.dy || 1) * env.H * 0.015 * (1 - p), s: 1.04 }; } });

/* ============================================================================
   2. POST-PROCESS & OPTICAL FX (36)
   ============================================================================ */
fxReg('cin35mmHalation', { name: 'Halation 35mm', tags: ['emotional', 'editorial', 'calm'], w: 1.1, dur: 8, amp: 1, scratch: true,
  draw(ctx, ev, k, I) {
    const { cw, ch, S } = I; if (!S) return;
    const a = ampOf(ev) * bell(k) * 0.55; if (a < 0.01) return;
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = a * 0.6;
    ctx.drawImage(S, 3, 0);
    ctx.fillStyle = `rgba(255,95,45,${(a * 0.22).toFixed(3)})`;
    ctx.fillRect(0, 0, cw, ch);
  } });

fxReg('cinAnamorphicFlare', { name: 'Flare Anamorphique Bleu', tags: ['emotional', 'editorial', 'pop'], w: 1.1, dur: 9, amp: 1, mid: true,
  draw(ctx, ev, k, I) {
    const { cw, ch, sc } = I, y = ch * (0.25 + 0.5 * J.r(evS(ev), 1));
    const a = clamp(ampOf(ev) * bell(k), 0, 1); if (a < 0.01) return;
    const col = (sc && sc.accent) || '#38BDF8', h = Math.max(6, ch * 0.045 * a);
    ctx.globalCompositeOperation = 'screen';
    const g = ctx.createLinearGradient(0, y - h, 0, y + h);
    g.addColorStop(0, J.rgba(col, 0)); g.addColorStop(0.5, J.rgba(col, 0.55 * a)); g.addColorStop(1, J.rgba(col, 0));
    ctx.fillStyle = g; ctx.fillRect(0, y - h, cw, h * 2);
    const rg = ctx.createRadialGradient(cw * (0.2 + 0.6 * k), y, 0, cw * (0.2 + 0.6 * k), y, cw * 0.16);
    rg.addColorStop(0, `rgba(255,255,255,${(0.75 * a).toFixed(3)})`); rg.addColorStop(1, J.rgba(col, 0));
    ctx.fillStyle = rg; ctx.fillRect(0, y - cw * 0.16, cw, cw * 0.32);
  } });

fxReg('cinGateWeave', { name: 'Tremblement Fenêtre 16mm', tags: ['editorial', 'emotional'], w: 0.9, dur: 6, amp: 1, scratch: true,
  draw(ctx, ev, k, I) {
    const { cw, ch, S } = I; if (!S) return;
    const s = Math.floor(k * 16) + evS(ev), a = ampOf(ev) * bell(k);
    ctx.drawImage(S, J.rs(s, 1) * cw * 0.006 * a, J.rs(s, 2) * ch * 0.008 * a);
  } });

fxReg('cinBleachGrain', { name: 'Contraste Argentique Dur', tags: ['editorial', 'glitch'], w: 0.85, dur: 6, amp: 1, scratch: true,
  draw(ctx, ev, k, I) {
    const { S, allowFilter } = I; if (!S) return;
    const a = bell(k) * ampOf(ev);
    if (allowFilter) { ctx.filter = `contrast(${(1 + 0.45 * a).toFixed(2)}) saturate(${(1 - 0.55 * a).toFixed(2)})`; ctx.drawImage(S, 0, 0); ctx.filter = 'none'; }
    else { ctx.globalCompositeOperation = 'overlay'; ctx.globalAlpha = clamp(a * 0.5, 0, 1); ctx.drawImage(S, 0, 0); }
  } });

fxReg('cinPrismSplitFX', { name: 'Prisme Triple Décalé', tags: ['pop', 'graphic', 'glitch'], w: 1.0, dur: 5, amp: 1, scratch: true,
  draw(ctx, ev, k, I) {
    const { cw, ch, S } = I; if (!S) return;
    const d = cw * 0.018 * bell(k) * ampOf(ev);
    if (d < 1) return;
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = 0.55; ctx.drawImage(S, -d, -d * 0.4, cw, ch);
    ctx.globalAlpha = 0.45; ctx.drawImage(S, d, d * 0.4, cw, ch);
  } });

fxReg('cinShutterAngleBlur', { name: 'Flou Obturation 360°', tags: ['pop', 'emotional'], w: 0.9, dur: 5, amp: 1, scratch: true,
  draw(ctx, ev, k, I) {
    const { cw, ch, S } = I; if (!S) return;
    const a = bell(k) * ampOf(ev), dx = cw * 0.012 * a;
    for (let i = -2; i <= 2; i++) { ctx.globalAlpha = 0.22 * (1 - Math.abs(i) * 0.2); ctx.drawImage(S, i * dx, 0, cw, ch); }
  } });

fxReg('cinChromaticEdge', { name: 'Aberration Périphérique', tags: ['glitch', 'editorial', 'pop'], w: 0.95, dur: 6, amp: 1, scratch: true,
  draw(ctx, ev, k, I) {
    const { cw, ch, S } = I; if (!S) return;
    const s = 1 + 0.018 * bell(k) * ampOf(ev);
    ctx.globalCompositeOperation = 'screen'; ctx.globalAlpha = 0.42;
    ctx.drawImage(S, cw / 2 - cw * s / 2, ch / 2 - ch * s / 2, cw * s, ch * s);
  } });

fxReg('cinLensDustGlow', { name: 'Poussières Optiques Dorées', tags: ['calm', 'emotional'], w: 0.85, dur: 10, amp: 1,
  draw(ctx, ev, k, I) {
    const { cw, ch, sc } = I, s = evS(ev), a = bell(k) * ampOf(ev);
    ctx.globalCompositeOperation = 'screen';
    for (let i = 0; i < 18; i++) {
      const x = J.r(s, i, 1) * cw, y = J.r(s, i, 2) * ch, r = Math.min(cw, ch) * J.rr(0.01, 0.04, s, i, 3);
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, accent2C(sc, 0.28 * a)); g.addColorStop(1, accent2C(sc, 0));
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
    }
  } });

fxReg('cinFilmPunchBurn', { name: 'Brûlure Amorce Pellicule', tags: ['emotional', 'glitch'], w: 0.8, dur: 6, amp: 1,
  draw(ctx, ev, k, I) {
    const { cw, ch } = I, a = bell(k) * ampOf(ev), r = Math.hypot(cw, ch) * (0.2 + 0.35 * k);
    const g = ctx.createRadialGradient(cw * 0.88, ch * 0.14, 0, cw * 0.88, ch * 0.14, r);
    g.addColorStop(0, `rgba(255,230,170,${(0.75 * a).toFixed(3)})`);
    g.addColorStop(0.45, `rgba(245,100,25,${(0.38 * a).toFixed(3)})`);
    g.addColorStop(1, 'rgba(245,80,0,0)');
    ctx.globalCompositeOperation = 'screen'; ctx.fillStyle = g; ctx.fillRect(0, 0, cw, ch);
  } });

fxReg('cinTechnicolorGlaze', { name: 'Glacis Technicolor Rubis-Cyan', tags: ['editorial', 'emotional', 'pop'], w: 0.85, dur: 8, amp: 1,
  draw(ctx, ev, k, I) {
    const { cw, ch } = I, a = 0.24 * bell(k) * ampOf(ev);
    const g = ctx.createLinearGradient(0, 0, cw, ch);
    g.addColorStop(0, `rgba(230,57,70,${a.toFixed(3)})`); g.addColorStop(1, `rgba(0,180,216,${a.toFixed(3)})`);
    ctx.globalCompositeOperation = 'soft-light'; ctx.fillStyle = g; ctx.fillRect(0, 0, cw, ch);
  } });

fxReg('cinOpticalVignettePulse', { name: 'Vignettage Optique Pulsé', tags: ['emotional', 'calm', 'editorial'], w: 1.0, dur: 8, amp: 1,
  draw(ctx, ev, k, I) {
    if (I.transparent) return;
    const { cw, ch } = I, a = 0.45 * bell(k) * ampOf(ev), R = Math.hypot(cw, ch) * 0.62;
    const g = ctx.createRadialGradient(cw / 2, ch / 2, R * 0.32, cw / 2, ch / 2, R);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, `rgba(0,0,0,${a.toFixed(3)})`);
    ctx.fillStyle = g; ctx.fillRect(0, 0, cw, ch);
  } });

fxReg('cinDiopterSplit', { name: 'Dioptrie Double Foyer', tags: ['editorial', 'emotional'], w: 0.85, dur: 6, amp: 1, scratch: true,
  draw(ctx, ev, k, I) {
    const { cw, ch, S, allowFilter } = I; if (!S) return;
    const w = Math.round(cw * 0.36 * bell(k)); if (w < 4) return;
    if (allowFilter) ctx.filter = 'blur(4px)';
    ctx.globalAlpha = 0.85;
    ctx.drawImage(S, 0, 0, w, ch, 0, 0, w, ch);
    ctx.drawImage(S, cw - w, 0, w, ch, cw - w, 0, w, ch);
    ctx.filter = 'none';
  } });

fxReg('cinBokehFlareBurst', { name: 'Éclat Bokeh Hexagonal', tags: ['pop', 'emotional'], w: 0.9, dur: 6, amp: 1,
  draw(ctx, ev, k, I) {
    const { cw, ch, sc } = I, s = evS(ev), a = bell(k) * ampOf(ev);
    ctx.globalCompositeOperation = 'screen';
    for (let i = 0; i < 8; i++) {
      const cx = (0.12 + 0.76 * J.r(s, i, 1)) * cw, cy = (0.15 + 0.7 * J.r(s, i, 2)) * ch, r = Math.min(cw, ch) * (0.03 + 0.04 * J.r(s, i, 3)) * a;
      ctx.fillStyle = i % 2 ? accentC(sc, 0.24 * a) : accent2C(sc, 0.2 * a);
      ctx.beginPath();
      for (let j = 0; j < 6; j++) { const ag = j * TAU / 6; ctx[j ? 'lineTo' : 'moveTo'](cx + Math.cos(ag) * r, cy + Math.sin(ag) * r); }
      ctx.closePath(); ctx.fill();
    }
  } });

fxReg('cinCRTScanBloom', { name: 'Lignes Cathodiques Bloom', tags: ['glitch', 'pop'], w: 0.85, dur: 6, amp: 1,
  draw(ctx, ev, k, I) {
    const { cw, ch, sc } = I, a = 0.25 * bell(k) * ampOf(ev), step = Math.max(4, Math.round(ch / 90));
    ctx.fillStyle = accentC(sc, a);
    for (let y = 0; y < ch; y += step) ctx.fillRect(0, y, cw, 1.5);
  } });

fxReg('cinAperturePulse', { name: 'Diaphragme Iris Pulsé', tags: ['editorial', 'graphic'], w: 0.85, dur: 5, amp: 1,
  draw(ctx, ev, k, I) {
    const { cw, ch, sc } = I, a = bell(k) * ampOf(ev), r = Math.hypot(cw, ch) * (0.35 + 0.12 * (1 - k));
    ctx.strokeStyle = accentC(sc, 0.45 * a); ctx.lineWidth = Math.max(2, Math.min(cw, ch) * 0.004);
    ctx.beginPath(); ctx.arc(cw / 2, ch / 2, r, 0, TAU); ctx.stroke();
  } });

fxReg('cinLightLeakAmber', { name: 'Fuite Lumière Ambrée', tags: ['emotional', 'calm'], w: 0.95, dur: 8, amp: 1,
  draw(ctx, ev, k, I) {
    const { cw, ch } = I, a = 0.65 * bell(k) * ampOf(ev);
    const g = ctx.createLinearGradient(0, 0, cw * 0.55, ch * 0.65);
    g.addColorStop(0, `rgba(255,185,75,${a.toFixed(3)})`); g.addColorStop(0.5, `rgba(245,100,40,${(a * 0.45).toFixed(3)})`); g.addColorStop(1, 'rgba(245,100,40,0)');
    ctx.globalCompositeOperation = 'screen'; ctx.fillStyle = g; ctx.fillRect(0, 0, cw, ch);
  } });

fxReg('cinLightLeakCobalt', { name: 'Fuite Lumière Cobalt', tags: ['emotional', 'editorial'], w: 0.9, dur: 8, amp: 1,
  draw(ctx, ev, k, I) {
    const { cw, ch } = I, a = 0.6 * bell(k) * ampOf(ev);
    const g = ctx.createLinearGradient(cw, ch * 0.1, cw * 0.35, ch * 0.85);
    g.addColorStop(0, `rgba(56,189,248,${a.toFixed(3)})`); g.addColorStop(0.55, `rgba(99,102,241,${(a * 0.4).toFixed(3)})`); g.addColorStop(1, 'rgba(56,189,248,0)');
    ctx.globalCompositeOperation = 'screen'; ctx.fillStyle = g; ctx.fillRect(0, 0, cw, ch);
  } });

fxReg('cinFilmScratchFlash', { name: 'Rayures Pellicule Blanches', tags: ['glitch', 'editorial'], w: 0.8, dur: 4, amp: 1,
  draw(ctx, ev, k, I) {
    const { cw, ch, sc } = I, s = Math.floor(k * 12) + evS(ev);
    ctx.strokeStyle = fgC(sc, 0.55 * bell(k)); ctx.lineWidth = Math.max(1, cw * 0.0012);
    for (let i = 0; i < 6; i++) { const x = J.r(s, i, 1) * cw; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + J.rs(s, i, 2) * 8, ch); ctx.stroke(); }
  } });

fxReg('cinCinemaScopeFlash', { name: 'Barres CinémaScope Dynamiques', tags: ['editorial', 'emotional'], w: 0.9, dur: 7, amp: 1,
  draw(ctx, ev, k, I) {
    if (I.transparent) return;
    const { cw, ch } = I, h = ch * 0.11 * bell(k);
    ctx.fillStyle = '#050507'; ctx.fillRect(0, 0, cw, h); ctx.fillRect(0, ch - h, cw, h);
  } });

fxReg('cinSoftMistFilter', { name: 'Filtre Brume Pro-Mist', tags: ['calm', 'emotional'], w: 1.0, dur: 8, amp: 1, scratch: true,
  draw(ctx, ev, k, I) {
    const { S, allowFilter } = I; if (!S) return;
    const a = 0.32 * bell(k) * ampOf(ev);
    ctx.globalCompositeOperation = 'screen'; ctx.globalAlpha = a;
    if (allowFilter) ctx.filter = 'blur(8px)';
    ctx.drawImage(S, 0, 0); ctx.filter = 'none';
  } });

fxReg('artOilVarnishGlaze', { name: 'Vernis Huile de Musée', tags: ['calm', 'editorial'], w: 0.95, dur: 9, amp: 1,
  draw(ctx, ev, k, I) {
    const { cw, ch, sc } = I, a = 0.22 * bell(k) * ampOf(ev);
    const g = ctx.createRadialGradient(cw * 0.5, ch * 0.35, 0, cw * 0.5, ch * 0.5, Math.hypot(cw, ch) * 0.65);
    g.addColorStop(0, accent2C(sc, a)); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalCompositeOperation = 'soft-light'; ctx.fillStyle = g; ctx.fillRect(0, 0, cw, ch);
  } });

fxReg('artGildedDustMotes', { name: 'Particules Feuille d’Or', tags: ['calm', 'emotional', 'editorial'], w: 1.0, dur: 9, amp: 1,
  draw(ctx, ev, k, I) {
    const { cw, ch, sc } = I, s = evS(ev), a = bell(k) * ampOf(ev);
    ctx.fillStyle = accentC(sc, 0.75 * a);
    for (let i = 0; i < 24; i++) {
      const x = wrap(J.r(s, i, 1) * cw + k * 40 * J.rs(s, i, 3), cw), y = wrap(J.r(s, i, 2) * ch - k * 60, ch);
      const r = Math.max(1.5, Math.min(cw, ch) * J.rr(0.002, 0.005, s, i, 4));
      ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
    }
  } });

fxReg('artRisoPaperGrain', { name: 'Trame Papier Risographie', tags: ['graphic', 'editorial'], w: 0.9, dur: 7, amp: 1,
  draw(ctx, ev, k, I) {
    const { cw, ch, sc } = I, s = evS(ev), a = 0.2 * bell(k);
    ctx.fillStyle = layC(sc, a);
    for (let i = 0; i < 90; i++) ctx.fillRect(J.r(s, i, 1) * cw, J.r(s, i, 2) * ch, 2, 2);
  } });

fxReg('artPearlDiffuseBloom', { name: 'Halo Nacré Haute Couture', tags: ['calm', 'editorial'], w: 1.0, dur: 8, amp: 1, scratch: true,
  draw(ctx, ev, k, I) {
    const { S, allowFilter } = I; if (!S) return;
    ctx.globalCompositeOperation = 'screen'; ctx.globalAlpha = 0.28 * bell(k) * ampOf(ev);
    if (allowFilter) ctx.filter = 'blur(6px) brightness(1.15)';
    ctx.drawImage(S, 0, 0); ctx.filter = 'none';
  } });

fxReg('artDiamondCaustics', { name: 'Caustiques Cristal Diamant', tags: ['editorial', 'pop'], w: 0.9, dur: 7, amp: 1,
  draw(ctx, ev, k, I) {
    const { cw, ch, sc } = I, s = evS(ev), a = 0.35 * bell(k) * ampOf(ev);
    ctx.globalCompositeOperation = 'screen'; ctx.strokeStyle = fgC(sc, a); ctx.lineWidth = Math.max(1.5, cw * 0.002);
    for (let i = 0; i < 7; i++) {
      const cx = J.r(s, i, 1) * cw, cy = J.r(s, i, 2) * ch, rad = Math.min(cw, ch) * 0.08 * (0.6 + k * 0.6);
      ctx.beginPath(); ctx.moveTo(cx - rad, cy); ctx.lineTo(cx + rad, cy); ctx.moveTo(cx, cy - rad); ctx.lineTo(cx, cy + rad); ctx.stroke();
    }
  } });

fxReg('artPrismaticChromaBurst', { name: 'Dispersion Prismatique RVB', tags: ['pop', 'glitch', 'graphic'], w: 1.05, dur: 5, amp: 1, scratch: true,
  draw(ctx, ev, k, I) {
    const { cw, ch, S } = I; if (!S) return;
    const d = cw * 0.022 * bell(k) * ampOf(ev); if (d < 1) return;
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = 0.5; ctx.drawImage(S, -d, 0);
    ctx.globalAlpha = 0.45; ctx.drawImage(S, d * 0.6, -d * 0.6);
    ctx.globalAlpha = 0.4; ctx.drawImage(S, 0, d * 0.7);
  } });

fxReg('artLaserScanPrism', { name: 'Balayage Laser Prismatique', tags: ['pop', 'graphic', 'glitch'], w: 1.0, dur: 6, amp: 1,
  draw(ctx, ev, k, I) {
    const { cw, ch, sc } = I, y = ch * k, h = Math.max(6, ch * 0.03);
    ctx.globalCompositeOperation = 'screen';
    const g = ctx.createLinearGradient(0, y - h, 0, y + h);
    g.addColorStop(0, accentC(sc, 0)); g.addColorStop(0.5, accentC(sc, 0.75 * bell(k))); g.addColorStop(1, accent2C(sc, 0));
    ctx.fillStyle = g; ctx.fillRect(0, y - h, cw, h * 2);
  } });

fxReg('cinMirrorSlice', { name: 'Tranche Miroir Centrale', tags: ['graphic', 'glitch'], w: 0.8, dur: 4, amp: 1, scratch: true,
  draw(ctx, ev, k, I) {
    const { cw, ch, S } = I; if (!S) return;
    const hh = Math.round(ch * 0.24 * bell(k)); if (hh < 4) return;
    ctx.save(); ctx.translate(0, ch); ctx.scale(1, -1);
    ctx.drawImage(S, 0, ch / 2 - hh / 2, cw, hh, 0, ch / 2 - hh / 2, cw, hh);
    ctx.restore();
  } });

fxReg('cinQuadPrism', { name: 'Quadruple Cadre Prisme', tags: ['pop', 'graphic'], w: 0.8, dur: 4, amp: 1, scratch: true,
  draw(ctx, ev, k, I) {
    const { cw, ch, S, sc } = I; if (!S) return;
    if (bell(k) < 0.2) return;
    const hw = cw / 2, hh = ch / 2;
    ctx.fillStyle = (sc && sc.bg) || '#080808'; ctx.fillRect(0, 0, cw, ch);
    ctx.drawImage(S, 0, 0, cw, ch, 0, 0, hw, hh);
    ctx.drawImage(S, 0, 0, cw, ch, hw, 0, hw, hh);
    ctx.drawImage(S, 0, 0, cw, ch, 0, hh, hw, hh);
    ctx.drawImage(S, 0, 0, cw, ch, hw, hh, hw, hh);
  } });

fxReg('cinRadialBlurPulse', { name: 'Flou Radial Cinétique', tags: ['pop', 'emotional'], w: 0.9, dur: 5, amp: 1, scratch: true,
  draw(ctx, ev, k, I) {
    const { cw, ch, S } = I; if (!S) return;
    const amt = bell(k) * ampOf(ev) * 0.08;
    for (let i = 1; i <= 3; i++) {
      const s = 1 + amt * i;
      ctx.globalAlpha = 0.24 / i;
      ctx.drawImage(S, cw / 2 - cw * s / 2, ch / 2 - ch * s / 2, cw * s, ch * s);
    }
  } });

fxReg('cinRGBEchoShift', { name: 'Écho Chromatique Temps Fort', tags: ['pop', 'glitch'], w: 0.95, dur: 4, amp: 1, scratch: true,
  draw(ctx, ev, k, I) {
    const { cw, ch, S, sc } = I; if (!S) return;
    const a = bell(k) * ampOf(ev), dx = cw * 0.025 * a;
    ctx.globalCompositeOperation = 'screen'; ctx.globalAlpha = 0.45 * a;
    ctx.drawImage(S, -dx, 0); ctx.drawImage(S, dx, 0);
    ctx.fillStyle = J.rgba((sc && sc.accent) || '#38BDF8', 0.14 * a); ctx.fillRect(0, 0, cw, ch);
  } });

fxReg('cinFreezeStutter', { name: 'Micro-Arrêt Cadence', tags: ['glitch', 'graphic'], w: 0.75, dur: 4, amp: 1, scratch: true,
  draw(ctx, ev, k, I) {
    const { cw, ch, S } = I; if (!S) return;
    const s = 1 + 0.03 * (Math.floor(k * 6) % 2);
    ctx.drawImage(S, cw / 2 - cw * s / 2, ch / 2 - ch * s / 2, cw * s, ch * s);
  } });

fxReg('cinSplitDiopterFocus', { name: 'Demi-Bonnette Cinéma', tags: ['editorial', 'emotional'], w: 0.85, dur: 7, amp: 1, scratch: true,
  draw(ctx, ev, k, I) {
    const { cw, ch, S, allowFilter } = I; if (!S) return;
    const a = bell(k); if (a < 0.05) return;
    if (allowFilter) ctx.filter = `blur(${(3.5 * a).toFixed(1)}px)`;
    ctx.globalAlpha = 0.8 * a;
    ctx.drawImage(S, 0, 0, cw, ch * 0.28, 0, 0, cw, ch * 0.28);
    ctx.filter = 'none';
  } });

fxReg('cinFlickerArc', { name: 'Scintillement Projecteur 35mm', tags: ['emotional', 'glitch'], w: 0.8, dur: 6, amp: 1,
  draw(ctx, ev, k, I) {
    const f = 0.18 * (0.5 + 0.5 * Math.sin(k * 34)) * ampOf(ev);
    ctx.fillStyle = `rgba(255,250,240,${f.toFixed(3)})`;
    ctx.fillRect(0, 0, I.cw, I.ch);
  } });

fxReg('cinBloomStrobe', { name: 'Éclat Bloom Synchronisé', tags: ['pop', 'glitch'], w: 0.85, dur: 4, amp: 1,
  draw(ctx, ev, k, I) {
    const { cw, ch, sc } = I, a = 0.36 * (1 - k) * ampOf(ev);
    ctx.globalCompositeOperation = 'screen';
    ctx.fillStyle = accentC(sc, a); ctx.fillRect(0, 0, cw, ch);
  } });

fxReg('cinAnamorphicSqueeze', { name: 'Compression Scope 2.39:1', tags: ['editorial', 'pop'], w: 0.8, dur: 5, amp: 1, scratch: true,
  draw(ctx, ev, k, I) {
    const { cw, ch, S } = I; if (!S) return;
    const sy = 1 - 0.12 * bell(k) * ampOf(ev), sx = 1 + 0.06 * bell(k) * ampOf(ev);
    ctx.drawImage(S, cw / 2 - cw * sx / 2, ch / 2 - ch * sy / 2, cw * sx, ch * sy);
  } });

/* ============================================================================
   3. TRANSITIONS (24)
   ============================================================================ */
transReg('cinAnamorphicWipe', { name: 'Balayage Anamorphique', tags: ['editorial', 'emotional'], w: 1.2, dur: 0.5,
  draw(ctx, A, B, k, I) {
    const { cw, ch, sc } = I, p = E.inOutCubic(k), x = cw * p;
    ctx.drawImage(A, 0, 0);
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, x, ch); ctx.clip(); ctx.drawImage(B, 0, 0); ctx.restore();
    const bw = Math.max(8, cw * 0.04);
    const g = ctx.createLinearGradient(x - bw, 0, x + bw, 0);
    g.addColorStop(0, accentC(sc, 0)); g.addColorStop(0.5, accentC(sc, 0.85 * Math.sin(p * Math.PI))); g.addColorStop(1, accentC(sc, 0));
    ctx.globalCompositeOperation = 'screen'; ctx.fillStyle = g; ctx.fillRect(x - bw, 0, bw * 2, ch);
  } });

transReg('cinCelluloidBurn', { name: 'Fondu Brûlure Celluloïd', tags: ['emotional', 'editorial'], w: 1.0, dur: 0.55,
  draw(ctx, A, B, k) {
    const p = E.inOutQuad(k);
    ctx.drawImage(p < 0.5 ? A : B, 0, 0);
    const gl = Math.sin(p * Math.PI);
    ctx.globalCompositeOperation = 'screen';
    ctx.fillStyle = `rgba(255,155,45,${(gl * 0.85).toFixed(3)})`; ctx.fillRect(0, 0, I_W(A), I_H(A));
  } });

function I_W(c) { return c.width || 1920; }
function I_H(c) { return c.height || 1080; }

transReg('cinApertureIris', { name: 'Iris Diaphragme Cinéma', tags: ['editorial', 'pop', 'graphic'], w: 1.1, dur: 0.48,
  draw(ctx, A, B, k, I) {
    const { cw, ch, sc } = I, p = E.inOutCubic(k), r = Math.hypot(cw, ch) * 0.65 * p;
    ctx.drawImage(A, 0, 0);
    ctx.save(); ctx.beginPath(); ctx.arc(cw / 2, ch / 2, r, 0, TAU); ctx.clip(); ctx.drawImage(B, 0, 0); ctx.restore();
    ctx.strokeStyle = accentC(sc, 0.6 * Math.sin(p * Math.PI)); ctx.lineWidth = Math.max(2, cw * 0.003);
    ctx.beginPath(); ctx.arc(cw / 2, ch / 2, r, 0, TAU); ctx.stroke();
  } });

transReg('cinReelSlip', { name: 'Glissement Bobine Vertical', tags: ['graphic', 'pop'], w: 1.0, dur: 0.45,
  draw(ctx, A, B, k, I) {
    const { ch } = I, p = E.inOutExpo(k), dy = ch * p;
    ctx.drawImage(A, 0, -dy); ctx.drawImage(B, 0, ch - dy);
  } });

transReg('cinWidescreenShut', { name: 'Volets Scope Horizontaux', tags: ['editorial', 'emotional'], w: 1.0, dur: 0.5,
  draw(ctx, A, B, k, I) {
    const { cw, ch, sc } = I, p = E.inOutCubic(k);
    ctx.drawImage(p < 0.5 ? A : B, 0, 0);
    const h = ch * 0.52 * Math.sin(p * Math.PI);
    ctx.fillStyle = (sc && sc.ink) || '#09090B';
    ctx.fillRect(0, 0, cw, h); ctx.fillRect(0, ch - h, cw, h);
  } });

transReg('cinCrossFadeBloom', { name: 'Fondu Enchaîné Lumineux', tags: ['calm', 'emotional'], w: 1.15, dur: 0.58,
  draw(ctx, A, B, k) {
    const p = E.inOutSine(k);
    ctx.drawImage(A, 0, 0);
    ctx.globalAlpha = p; ctx.drawImage(B, 0, 0);
    ctx.globalCompositeOperation = 'screen'; ctx.globalAlpha = Math.sin(p * Math.PI) * 0.35;
    ctx.drawImage(p < 0.5 ? A : B, 0, 0);
  } });

transReg('cinVenetianSlate', { name: 'Lames Vénitiennes Cinéma', tags: ['graphic', 'editorial'], w: 0.95, dur: 0.46,
  draw(ctx, A, B, k, I) {
    const { cw, ch } = I, p = E.inOutCubic(k), n = 8, sh = ch / n;
    ctx.drawImage(A, 0, 0);
    for (let i = 0; i < n; i++) {
      const lp = clamp((p - i * 0.04) / 0.68, 0, 1);
      ctx.drawImage(B, 0, i * sh, cw, sh * lp, 0, i * sh, cw, sh * lp);
    }
  } });

transReg('cinRadialCurtain', { name: 'Voile Radiale Horloge', tags: ['editorial', 'pop'], w: 0.9, dur: 0.5,
  draw(ctx, A, B, k, I) {
    const { cw, ch } = I, p = E.inOutQuad(k), R = Math.hypot(cw, ch);
    ctx.drawImage(A, 0, 0);
    ctx.save(); ctx.beginPath(); ctx.moveTo(cw / 2, ch / 2); ctx.arc(cw / 2, ch / 2, R, -Math.PI / 2, -Math.PI / 2 + TAU * p); ctx.closePath(); ctx.clip();
    ctx.drawImage(B, 0, 0); ctx.restore();
  } });

transReg('cinPrismShatterTrans', { name: 'Éclat Prisme Diagonale', tags: ['pop', 'glitch'], w: 0.95, dur: 0.44,
  draw(ctx, A, B, k, I) {
    const { cw, ch } = I, p = E.outExpo(k), d = cw * (1 - p) * 0.14;
    ctx.drawImage(A, 0, 0);
    ctx.globalAlpha = p; ctx.drawImage(B, -d, 0);
    ctx.globalCompositeOperation = 'screen'; ctx.globalAlpha = 0.4 * Math.sin(p * Math.PI);
    ctx.drawImage(B, d, 0);
  } });

transReg('cinFilmSpliceCut', { name: 'Raccord Collage 35mm', tags: ['editorial', 'glitch'], w: 0.85, dur: 0.35,
  draw(ctx, A, B, k, I) {
    const { cw, ch, sc } = I, dy = Math.sin(k * Math.PI) * ch * 0.12;
    ctx.drawImage(k < 0.5 ? A : B, 0, k < 0.5 ? -dy : dy);
    if (k > 0.35 && k < 0.65) { ctx.fillStyle = accentC(sc, 0.85); ctx.fillRect(0, ch * 0.495, cw, Math.max(3, ch * 0.01)); }
  } });

transReg('cinFlashExposure', { name: 'Surexposition Argentique', tags: ['pop', 'emotional'], w: 0.95, dur: 0.4,
  draw(ctx, A, B, k, I) {
    const { cw, ch } = I;
    ctx.drawImage(k < 0.5 ? A : B, 0, 0);
    ctx.fillStyle = `rgba(255,252,244,${Math.pow(Math.sin(k * Math.PI), 0.7).toFixed(3)})`;
    ctx.fillRect(0, 0, cw, ch);
  } });

transReg('cinVertigoWarp', { name: 'Plongée Zoom Vertigo', tags: ['pop', 'emotional'], w: 0.95, dur: 0.46,
  draw(ctx, A, B, k, I) {
    const { cw, ch } = I, p = E.inOutCubic(k);
    const sA = 1 + 0.35 * p, sB = 0.75 + 0.25 * p;
    ctx.globalAlpha = 1 - p; ctx.drawImage(A, cw / 2 - cw * sA / 2, ch / 2 - ch * sA / 2, cw * sA, ch * sA);
    ctx.globalAlpha = p; ctx.drawImage(B, cw / 2 - cw * sB / 2, ch / 2 - ch * sB / 2, cw * sB, ch * sB);
  } });

transReg('cinDiagonalRazor', { name: 'Coupe Lame Diagonale', tags: ['graphic', 'pop'], w: 1.0, dur: 0.42,
  draw(ctx, A, B, k, I) {
    const { cw, ch, sc } = I, p = E.inOutExpo(k), x = (cw + ch * 0.4) * p;
    ctx.drawImage(A, 0, 0);
    ctx.save(); ctx.beginPath(); ctx.moveTo(-ch * 0.4, 0); ctx.lineTo(x, 0); ctx.lineTo(x - ch * 0.4, ch); ctx.lineTo(-ch * 0.4, ch); ctx.closePath(); ctx.clip();
    ctx.drawImage(B, 0, 0); ctx.restore();
    ctx.strokeStyle = accentC(sc, 0.9); ctx.lineWidth = Math.max(2, cw * 0.003);
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x - ch * 0.4, ch); ctx.stroke();
  } });

transReg('cinQuadrantSwap', { name: 'Permutation 4 Quadrants', tags: ['graphic', 'glitch'], w: 0.85, dur: 0.44,
  draw(ctx, A, B, k, I) {
    const { cw, ch } = I, p = E.inOutCubic(k), hw = cw / 2, hh = ch / 2;
    ctx.drawImage(A, 0, 0);
    [[0, 0, 0], [hw, 0, 0.1], [0, hh, 0.2], [hw, hh, 0.3]].forEach(([x, y, d]) => {
      const lp = clamp((p - d) / 0.7, 0, 1); if (lp <= 0) return;
      ctx.globalAlpha = lp; ctx.drawImage(B, x, y, hw, hh, x, y, hw, hh);
    });
  } });

transReg('artGalleryCurtain', { name: 'Rideau Galerie Velours', tags: ['calm', 'editorial'], w: 1.0, dur: 0.52,
  draw(ctx, A, B, k, I) {
    const { cw, ch, sc } = I, p = E.inOutSine(k), w = cw * p;
    ctx.drawImage(A, 0, 0);
    ctx.drawImage(B, 0, 0, w, ch, 0, 0, w, ch);
    ctx.fillStyle = accentC(sc, 0.7 * Math.sin(p * Math.PI)); ctx.fillRect(w - 3, 0, 6, ch);
  } });

transReg('artPigmentWashTrans', { name: 'Lavis Aquarelle Fondu', tags: ['calm', 'emotional'], w: 1.0, dur: 0.55,
  draw(ctx, A, B, k, I) {
    const { cw, ch } = I, p = E.inOutQuad(k);
    ctx.drawImage(A, 0, 0);
    ctx.save(); ctx.beginPath();
    for (let i = 0; i < 6; i++) { const r = Math.hypot(cw, ch) * 0.55 * clamp(p * 1.4 - i * 0.08, 0, 1); ctx.moveTo(cw * (0.15 + i * 0.14) + r, ch * 0.5); ctx.arc(cw * (0.15 + i * 0.14), ch * 0.5, r, 0, TAU); }
    ctx.clip(); ctx.drawImage(B, 0, 0); ctx.restore();
  } });

transReg('artSilkFoldWipe', { name: 'Pli de Soie Haute Couture', tags: ['editorial', 'calm'], w: 1.05, dur: 0.5,
  draw(ctx, A, B, k, I) {
    const { cw, ch } = I, p = E.inOutCubic(k);
    ctx.drawImage(A, -cw * 0.15 * p, 0);
    ctx.save(); ctx.beginPath(); ctx.rect(cw * (1 - p), 0, cw * p, ch); ctx.clip(); ctx.drawImage(B, cw * 0.12 * (1 - p), 0); ctx.restore();
  } });

transReg('artMagazineSpreadFlip', { name: 'Page Magazine Éditorial', tags: ['editorial', 'graphic'], w: 1.0, dur: 0.48,
  draw(ctx, A, B, k, I) {
    const { cw, ch, sc } = I, p = E.inOutCubic(k), w = cw * (1 - p);
    ctx.drawImage(B, 0, 0);
    if (w > 1) { ctx.drawImage(A, 0, 0, cw, ch, 0, 0, w, ch); ctx.fillStyle = accentC(sc, 0.5); ctx.fillRect(w - 2, 0, 4, ch); }
  } });

transReg('artPrismaticRefract', { name: 'Réfraction Prisme Spectral', tags: ['pop', 'graphic', 'glitch'], w: 1.05, dur: 0.45,
  draw(ctx, A, B, k, I) {
    const { cw, ch } = I, p = E.inOutCubic(k), sh = cw * 0.08 * Math.sin(p * Math.PI);
    ctx.drawImage(A, -sh, 0); ctx.globalAlpha = p; ctx.drawImage(B, sh * (1 - p), 0);
  } });

transReg('artKineticShutterSpin', { name: 'Obturateur Rotatif Cinétique', tags: ['pop', 'graphic'], w: 0.95, dur: 0.44,
  draw(ctx, A, B, k, I) {
    const { cw, ch } = I, p = E.inOutCubic(k);
    ctx.drawImage(A, 0, 0);
    ctx.save(); ctx.translate(cw / 2, ch / 2); ctx.rotate((1 - p) * 0.5); ctx.scale(p, p); ctx.translate(-cw / 2, -ch / 2);
    ctx.drawImage(B, 0, 0); ctx.restore();
  } });

transReg('cinMosaicDissolve', { name: 'Mosaïque Carrés Progressifs', tags: ['graphic', 'glitch'], w: 0.85, dur: 0.48,
  draw(ctx, A, B, k, I) {
    const { cw, ch } = I, gx = 6, gy = 4, tw = cw / gx, th = ch / gy;
    ctx.drawImage(A, 0, 0);
    for (let j = 0; j < gy; j++) for (let i = 0; i < gx; i++) {
      const lp = clamp((k * 1.4 - J.r(i, j, 5) * 0.45) / 0.55, 0, 1);
      if (lp > 0) { ctx.globalAlpha = lp; ctx.drawImage(B, i * tw, j * th, tw, th, i * tw, j * th, tw, th); }
    }
  } });

transReg('cinRippleGlass', { name: 'Ondes Verre Sculpté', tags: ['emotional', 'calm'], w: 0.9, dur: 0.5,
  draw(ctx, A, B, k, I) {
    const { cw, ch } = I, p = E.inOutSine(k), n = 12, sh = ch / n;
    ctx.drawImage(A, 0, 0);
    ctx.globalAlpha = p;
    for (let i = 0; i < n; i++) { const dx = Math.sin(p * Math.PI + i * 0.7) * cw * 0.03 * Math.sin(p * Math.PI); ctx.drawImage(B, 0, i * sh, cw, sh, dx, i * sh, cw, sh); }
  } });

transReg('cinDoorOpen', { name: 'Ouverture Double Battant', tags: ['editorial', 'pop'], w: 0.9, dur: 0.46,
  draw(ctx, A, B, k, I) {
    const { cw, ch } = I, p = E.inOutCubic(k), hw = cw * 0.5 * (1 - p);
    ctx.drawImage(B, 0, 0);
    if (hw > 1) { ctx.drawImage(A, 0, 0, cw / 2, ch, 0, 0, hw, ch); ctx.drawImage(A, cw / 2, 0, cw / 2, ch, cw - hw, 0, hw, ch); }
  } });

transReg('cinZoomPortal', { name: 'Portail Profondeur 3D', tags: ['pop', 'graphic'], w: 0.95, dur: 0.48,
  draw(ctx, A, B, k, I) {
    const { cw, ch } = I, p = E.outExpo(k), s = 1 + 0.45 * (1 - p);
    ctx.drawImage(A, 0, 0);
    ctx.globalAlpha = p; ctx.drawImage(B, cw / 2 - cw * s / 2, ch / 2 - ch * s / 2, cw * s, ch * s);
  } });

/* ============================================================================
   4. BACKGROUNDS (32)
   ============================================================================ */
bgReg('cinAnamorphicBeam', { name: 'Faisceau Anamorphique', tags: ['emotional', 'editorial'], w: 1.15, subtle: true,
  plan: rng => ({ y: rng.range(0.28, 0.72), spd: rng.range(0.4, 0.9) }),
  draw(env, P, ctx) {
    const { W, H, sc, t } = env, cy = H * (P.y || 0.5) + Math.sin(t * (P.spd || 0.6)) * H * 0.06, bh = H * 0.24;
    const g = ctx.createLinearGradient(0, cy - bh, 0, cy + bh);
    g.addColorStop(0, accentC(sc, 0)); g.addColorStop(0.5, accentC(sc, 0.16 + 0.08 * beatHit(env))); g.addColorStop(1, accentC(sc, 0));
    ctx.fillStyle = g; ctx.fillRect(0, cy - bh, W, bh * 2);
  } });

bgReg('cinVolumetricMist', { name: 'Brume Volumétrique Studio', tags: ['calm', 'emotional'], w: 1.1, subtle: true,
  draw(env, P, ctx) {
    const { W, H, sc, t } = env;
    for (let i = 0; i < 3; i++) {
      const cx = W * (0.25 + 0.25 * i + 0.08 * Math.sin(t * 0.35 + i)), cy = H * (0.35 + 0.15 * Math.cos(t * 0.28 + i)), r = Math.hypot(W, H) * 0.36;
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
      g.addColorStop(0, i % 2 ? accent2C(sc, 0.11) : accentC(sc, 0.13)); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    }
  } });

bgReg('cinFilmGateGrain', { name: 'Cadre Fenêtre 35mm', tags: ['editorial', 'calm'], w: 1.0, subtle: true,
  draw(env, P, ctx) {
    const { W, H, sc } = env, p = Math.min(W, H) * 0.055;
    ctx.strokeStyle = layC(sc, 0.18); ctx.lineWidth = Math.max(1.5, Math.min(W, H) * 0.002);
    ctx.strokeRect(p, p, W - p * 2, H - p * 2);
    ctx.strokeStyle = accentC(sc, 0.12); ctx.strokeRect(p * 1.35, p * 1.35, W - p * 2.7, H - p * 2.7);
  } });

bgReg('cinProjCones', { name: 'Cônes de Projection Scénique', tags: ['pop', 'emotional'], w: 1.0,
  draw(env, P, ctx) {
    const { W, H, sc, t } = env;
    for (let i = 0; i < 2; i++) {
      const sx = i === 0 ? W * 0.18 : W * 0.82, tx = W * (0.5 + 0.22 * Math.sin(t * 0.55 + i * 2));
      const g = ctx.createLinearGradient(sx, 0, tx, H);
      g.addColorStop(0, accentC(sc, 0.18)); g.addColorStop(1, accentC(sc, 0));
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.moveTo(sx - 18, 0); ctx.lineTo(sx + 18, 0); ctx.lineTo(tx + W * 0.18, H); ctx.lineTo(tx - W * 0.18, H); ctx.closePath(); ctx.fill();
    }
  } });

bgReg('cinStarfieldWarp', { name: 'Voûte Stellaire Profonde', tags: ['calm', 'emotional'], w: 0.95, subtle: true,
  draw(env, P, ctx) {
    const { W, H, sc, t } = env;
    ctx.fillStyle = fgC(sc, 0.45);
    for (let i = 0; i < 55; i++) {
      const a = J.r(i, 1) * TAU, sp = 0.06 + J.r(i, 2) * 0.14, d = ((t * sp + J.r(i, 3)) % 1);
      const r = Math.hypot(W, H) * 0.55 * d, x = W / 2 + Math.cos(a) * r, y = H / 2 + Math.sin(a) * r;
      ctx.globalAlpha = d * 0.55; ctx.fillRect(x, y, 2 + d * 2, 2 + d * 2);
    }
  } });

bgReg('cinSilkHorizon', { name: 'Vagues de Soie Horizon', tags: ['calm', 'editorial'], w: 1.0, subtle: true,
  draw(env, P, ctx) {
    const { W, H, sc, t } = env;
    for (let w = 0; w < 4; w++) {
      ctx.strokeStyle = w % 2 ? accent2C(sc, 0.16) : accentC(sc, 0.2); ctx.lineWidth = Math.max(1.5, H * 0.003);
      ctx.beginPath();
      for (let x = 0; x <= W; x += W / 24) { const y = H * (0.58 + w * 0.07) + Math.sin(x * 0.004 + t * 0.9 + w) * H * 0.04; ctx[x ? 'lineTo' : 'moveTo'](x, y); }
      ctx.stroke();
    }
  } });

bgReg('cinNoirRainStreaks', { name: 'Pluie Nocturne Cinéma', tags: ['emotional', 'glitch'], w: 0.95,
  draw(env, P, ctx) {
    const { W, H, sc, t } = env;
    ctx.strokeStyle = accentC(sc, 0.22); ctx.lineWidth = 1.4;
    for (let i = 0; i < 42; i++) {
      const x = ((J.r(i, 1) * W + t * 140) % (W + 80)) - 40, y = ((J.r(i, 2) * H + t * (480 + J.r(i, 3) * 260)) % (H + 90)) - 45;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - 10, y + 36); ctx.stroke();
    }
  } });

bgReg('cinGoldenHourRays', { name: 'Rayons Soleil Couchant', tags: ['calm', 'emotional'], w: 1.0, subtle: true,
  draw(env, P, ctx) {
    const { W, H, sc, t } = env, ox = W * 0.15, oy = H * 0.1;
    for (let i = 0; i < 7; i++) {
      const a = 0.25 + i * 0.14 + Math.sin(t * 0.3 + i) * 0.03, R = Math.hypot(W, H) * 1.2;
      const g = ctx.createLinearGradient(ox, oy, ox + Math.cos(a) * R, oy + Math.sin(a) * R);
      g.addColorStop(0, accent2C(sc, 0.16)); g.addColorStop(1, accent2C(sc, 0));
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(ox + Math.cos(a - 0.05) * R, oy + Math.sin(a - 0.05) * R); ctx.lineTo(ox + Math.cos(a + 0.05) * R, oy + Math.sin(a + 0.05) * R); ctx.closePath(); ctx.fill();
    }
  } });

bgReg('cinCathodeGrid', { name: 'Trame Cathodique Fine', tags: ['glitch', 'graphic'], w: 0.85, subtle: true,
  draw(env, P, ctx) {
    const { W, H, sc } = env, sp = Math.max(24, Math.round(Math.min(W, H) * 0.045));
    ctx.strokeStyle = layC(sc, 0.09); ctx.lineWidth = 1; ctx.beginPath();
    for (let x = 0; x < W; x += sp) { ctx.moveTo(x, 0); ctx.lineTo(x, H); }
    for (let y = 0; y < H; y += sp) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
    ctx.stroke();
  } });

bgReg('cinVelvetCurtain', { name: 'Drapés Rideau Opéra', tags: ['editorial', 'emotional'], w: 0.95, subtle: true,
  draw(env, P, ctx) {
    const { W, H, sc, t } = env, cols = 12, cw0 = W / cols;
    for (let i = 0; i < cols; i++) {
      const x = i * cw0 + Math.sin(t * 0.5 + i * 0.4) * 8;
      const g = ctx.createLinearGradient(x, 0, x + cw0, 0);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.5, accentC(sc, 0.08)); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.fillRect(x, 0, cw0, H);
    }
  } });

bgReg('cinMarbleVeins', { name: 'Veines Marbre Statuaire', tags: ['calm', 'editorial'], w: 0.9, subtle: true,
  draw(env, P, ctx) {
    const { W, H, sc, t } = env;
    ctx.strokeStyle = layC(sc, 0.14); ctx.lineWidth = 1.6;
    for (let i = 0; i < 6; i++) {
      ctx.beginPath();
      for (let p = 0; p <= 1; p += 0.08) {
        const x = W * p, y = H * (0.14 + i * 0.15) + Math.sin(p * 6 + i * 1.4 + t * 0.15) * H * 0.04;
        ctx[p === 0 ? 'moveTo' : 'lineTo'](x, y);
      }
      ctx.stroke();
    }
  } });

bgReg('cinAuroraRibbons', { name: 'Voiles Aurore Boréale', tags: ['emotional', 'calm', 'pop'], w: 1.05, subtle: true,
  draw(env, P, ctx) {
    const { W, H, sc, t } = env;
    for (let i = 0; i < 3; i++) {
      const y0 = H * (0.28 + i * 0.18), g = ctx.createLinearGradient(0, y0 - H * 0.18, 0, y0 + H * 0.18);
      const col = i === 1 ? (sc.accent2 || sc.accent) : sc.accent;
      g.addColorStop(0, J.rgba(col, 0)); g.addColorStop(0.5, J.rgba(col, 0.16)); g.addColorStop(1, J.rgba(col, 0));
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.moveTo(0, y0);
      for (let x = 0; x <= W; x += W / 16) ctx.lineTo(x, y0 + Math.sin(x * 0.004 + t * 0.7 + i) * H * 0.08);
      ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.closePath(); ctx.fill();
    }
  } });

bgReg('artChiaroscuroOil', { name: 'Clair-Obscur Peinture Huile', tags: ['calm', 'editorial', 'emotional'], w: 1.1, subtle: true,
  draw(env, P, ctx) {
    const { W, H, sc } = env, cx = W * 0.42, cy = H * 0.44, R = Math.hypot(W, H) * 0.55;
    const g = ctx.createRadialGradient(cx, cy, R * 0.08, cx, cy, R);
    g.addColorStop(0, accent2C(sc, 0.18)); g.addColorStop(0.55, accentC(sc, 0.07)); g.addColorStop(1, 'rgba(0,0,0,0.34)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  } });

bgReg('artMuseumArchBg', { name: 'Arche Architecture Musée', tags: ['editorial', 'calm'], w: 1.05, subtle: true,
  draw(env, P, ctx) {
    const { W, H, sc } = env, aw = Math.min(W, H) * 0.68, cx = W / 2, top = H * 0.12;
    ctx.strokeStyle = accentC(sc, 0.24); ctx.lineWidth = Math.max(1.5, Math.min(W, H) * 0.0025);
    ctx.beginPath();
    ctx.moveTo(cx - aw / 2, H * 0.9); ctx.lineTo(cx - aw / 2, top + aw / 2);
    ctx.arc(cx, top + aw / 2, aw / 2, Math.PI, 0);
    ctx.lineTo(cx + aw / 2, H * 0.9); ctx.stroke();
  } });

bgReg('artInkWashHorizon', { name: 'Lavis Montagne Encre', tags: ['calm', 'emotional'], w: 1.05, subtle: true,
  draw(env, P, ctx) {
    const { W, H, sc, t } = env;
    for (let layer = 0; layer < 3; layer++) {
      ctx.fillStyle = layC(sc, 0.08 + layer * 0.05);
      ctx.beginPath(); ctx.moveTo(0, H);
      for (let x = 0; x <= W; x += W / 12) {
        const y = H * (0.64 + layer * 0.09) - Math.sin(x * 0.004 + layer * 1.8 + t * 0.1) * H * 0.06;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
    }
  } });

bgReg('artRunwaySpotGrid', { name: 'Projecteurs Podium Mode', tags: ['editorial', 'graphic'], w: 1.0, subtle: true,
  draw(env, P, ctx) {
    const { W, H, sc, t } = env;
    for (let i = 0; i < 4; i++) {
      const cx = W * (0.18 + i * 0.21 + 0.03 * Math.sin(t * 0.8 + i)), r = Math.min(W, H) * 0.22;
      const g = ctx.createRadialGradient(cx, H * 0.22, 0, cx, H * 0.52, r * 1.6);
      g.addColorStop(0, accentC(sc, 0.14)); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    }
  } });

bgReg('artSilkPleatsBg', { name: 'Plissés Satin Diagonaux', tags: ['editorial', 'calm'], w: 0.95, subtle: true,
  draw(env, P, ctx) {
    const { W, H, sc, t } = env, n = 9, sp = (W + H) / n;
    ctx.strokeStyle = layC(sc, 0.1); ctx.lineWidth = Math.max(8, sp * 0.12);
    for (let i = -2; i <= n + 2; i++) {
      const off = (t * 24) % sp, x0 = i * sp + off;
      ctx.beginPath(); ctx.moveTo(x0, 0); ctx.lineTo(x0 - H * 0.45, H); ctx.stroke();
    }
  } });

bgReg('artPrismaticRayField', { name: 'Champ Rayons Prismatiques', tags: ['pop', 'graphic'], w: 1.05,
  draw(env, P, ctx) {
    const { W, H, sc, t } = env, cx = W / 2, cy = H / 2, R = Math.hypot(W, H) * 0.7;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TAU + t * 0.15;
      ctx.strokeStyle = i % 2 ? accentC(sc, 0.14) : accent2C(sc, 0.12);
      ctx.lineWidth = Math.max(2, Math.min(W, H) * 0.005);
      ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * R * 0.12, cy + Math.sin(a) * R * 0.12); ctx.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R); ctx.stroke();
    }
  } });

bgReg('artLaserStageMatrix', { name: 'Matrice Lasers Scène 8K', tags: ['pop', 'glitch', 'graphic'], w: 1.0,
  draw(env, P, ctx) {
    const { W, H, sc, t } = env, h = beatHit(env);
    for (let i = 0; i < 8; i++) {
      const sx = W * ((i + 0.5) / 8), ex = W * (0.5 + Math.sin(t * 1.4 + i) * 0.45);
      ctx.strokeStyle = i % 2 ? accentC(sc, 0.22 + 0.18 * h) : accent2C(sc, 0.18 + 0.14 * h);
      ctx.lineWidth = Math.max(1.5, Math.min(W, H) * 0.0028);
      ctx.beginPath(); ctx.moveTo(sx, 0); ctx.lineTo(ex, H); ctx.stroke();
    }
  } });

bgReg('artOpArtWaveGrid', { name: 'Grille Op-Art Ondulante', tags: ['graphic', 'pop'], w: 1.0,
  draw(env, P, ctx) {
    const { W, H, sc, t } = env, rows = 14;
    ctx.strokeStyle = layC(sc, 0.16); ctx.lineWidth = Math.max(1.2, H * 0.002);
    for (let r = 1; r < rows; r++) {
      const y0 = (r / rows) * H;
      ctx.beginPath();
      for (let x = 0; x <= W; x += W / 28) {
        const y = y0 + Math.sin(x * 0.008 + t * 2 + r * 0.5) * (H * 0.025);
        ctx[x ? 'lineTo' : 'moveTo'](x, y);
      }
      ctx.stroke();
    }
  } });

bgReg('cinSoundwaveHorizon', { name: 'Horizon Spectre Sonore', tags: ['pop', 'editorial'], w: 0.95,
  draw(env, P, ctx) {
    const { W, H, sc, t } = env, bars = 48, bw = W / bars, hAmp = beatHit(env);
    ctx.fillStyle = accentC(sc, 0.18);
    for (let i = 0; i < bars; i++) {
      const bh = H * (0.04 + 0.12 * (0.5 + 0.5 * Math.sin(t * 4 + i * 0.5)) * (0.6 + hAmp * 0.7));
      ctx.fillRect(i * bw + bw * 0.2, H - bh, bw * 0.6, bh);
    }
  } });

bgReg('cinConstellationMap', { name: 'Carte Céleste Reliée', tags: ['calm', 'editorial'], w: 0.9, subtle: true,
  draw(env, P, ctx) {
    const { W, H, sc, t } = env, pts = [];
    for (let i = 0; i < 14; i++) pts.push([W * (0.1 + 0.8 * J.r(i, 1)) + Math.sin(t * 0.5 + i) * 16, H * (0.15 + 0.7 * J.r(i, 2)) + Math.cos(t * 0.4 + i) * 14]);
    ctx.strokeStyle = accentC(sc, 0.14); ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i < pts.length - 1; i++) { ctx.moveTo(pts[i][0], pts[i][1]); ctx.lineTo(pts[i + 1][0], pts[i + 1][1]); }
    ctx.stroke();
    ctx.fillStyle = accent2C(sc, 0.35);
    for (const [x, y] of pts) { ctx.beginPath(); ctx.arc(x, y, 2.5, 0, TAU); ctx.fill(); }
  } });

bgReg('cinCausticPool', { name: 'Reflets Aquatiques Profonds', tags: ['calm', 'emotional'], w: 0.9, subtle: true,
  draw(env, P, ctx) {
    const { W, H, sc, t } = env;
    ctx.strokeStyle = accentC(sc, 0.13); ctx.lineWidth = 1.6;
    for (let i = 0; i < 6; i++) {
      const cx = W * (0.15 + 0.14 * i), cy = H * (0.3 + 0.4 * J.r(i, 4)), r = Math.min(W, H) * (0.12 + 0.04 * Math.sin(t + i));
      ctx.beginPath(); ctx.ellipse(cx, cy, r * 1.4, r * 0.7, t * 0.15 + i, 0, TAU); ctx.stroke();
    }
  } });

bgReg('cinGlassFacets', { name: 'Facettes Verre Taillé', tags: ['editorial', 'graphic'], w: 0.9, subtle: true,
  draw(env, P, ctx) {
    const { W, H, sc } = env;
    for (let i = 0; i < 5; i++) {
      const x = W * (i * 0.22);
      ctx.fillStyle = i % 2 ? accentC(sc, 0.045) : layC(sc, 0.045);
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + W * 0.26, 0); ctx.lineTo(x + W * 0.08, H); ctx.lineTo(x - W * 0.08, H); ctx.closePath(); ctx.fill();
    }
  } });

bgReg('cinEmberFloat', { name: 'Braises Dorées Flottantes', tags: ['emotional', 'pop'], w: 0.95,
  draw(env, P, ctx) {
    const { W, H, sc, t } = env;
    for (let i = 0; i < 30; i++) {
      const x = wrap(J.r(i, 1) * W + Math.sin(t + i) * 30, W), y = H - wrap(t * (35 + J.r(i, 2) * 55) + J.r(i, 3) * H, H);
      ctx.fillStyle = i % 3 ? accent2C(sc, 0.5) : accentC(sc, 0.45);
      ctx.beginPath(); ctx.arc(x, y, 2 + J.r(i, 4) * 2.5, 0, TAU); ctx.fill();
    }
  } });

bgReg('cinVinylGrooves', { name: 'Sillons Vinyle Concentriques', tags: ['pop', 'editorial'], w: 0.9, subtle: true,
  draw(env, P, ctx) {
    const { W, H, sc, t } = env, cx = W / 2, cy = H / 2, R = Math.min(W, H) * 0.46;
    ctx.strokeStyle = layC(sc, 0.11); ctx.lineWidth = 1.2;
    for (let i = 3; i <= 11; i++) {
      const r = R * (i / 11);
      ctx.beginPath(); ctx.arc(cx, cy, r, t * 0.3 + i, t * 0.3 + i + Math.PI * 1.45); ctx.stroke();
    }
  } });

bgReg('cinArchitecturalCols', { name: 'Colonnes Architecturales', tags: ['editorial', 'graphic'], w: 0.95, subtle: true,
  draw(env, P, ctx) {
    const { W, H, sc } = env, cols = 6, sp = W / cols;
    ctx.fillStyle = layC(sc, 0.06);
    for (let i = 0; i < cols; i++) if (i % 2 === 0) ctx.fillRect(i * sp, 0, sp * 0.45, H);
  } });

bgReg('cinMoonlightFog', { name: 'Clair de Lune Brumeux', tags: ['calm', 'emotional'], w: 0.95, subtle: true,
  draw(env, P, ctx) {
    const { W, H, sc } = env, r = Math.min(W, H) * 0.22;
    const g = ctx.createRadialGradient(W * 0.72, H * 0.26, r * 0.15, W * 0.72, H * 0.26, r * 1.9);
    g.addColorStop(0, fgC(sc, 0.24)); g.addColorStop(0.45, accentC(sc, 0.09)); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  } });

bgReg('cinKineticConcentric', { name: 'Anneaux Cinétiques Pulsés', tags: ['pop', 'graphic'], w: 0.95,
  draw(env, P, ctx) {
    const { W, H, sc, t } = env, U = Umin(env), h = beatHit(env);
    for (let i = 1; i <= 5; i++) {
      const r = U * (0.12 * i + 0.03 * Math.sin(t * 2 + i) + 0.025 * h);
      ctx.strokeStyle = i % 2 ? accentC(sc, 0.18) : accent2C(sc, 0.14); ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(W / 2, H / 2, r, 0, TAU); ctx.stroke();
    }
  } });

bgReg('cinHorizonGrid3D', { name: 'Plan Perspective 3D', tags: ['graphic', 'pop'], w: 0.9,
  draw(env, P, ctx) {
    const { W, H, sc, t } = env, hy = H * 0.56;
    ctx.strokeStyle = accentC(sc, 0.22); ctx.lineWidth = 1.2; ctx.beginPath();
    for (let i = -8; i <= 8; i++) { ctx.moveTo(W / 2 + i * W * 0.015, hy); ctx.lineTo(W / 2 + i * W * 0.16, H); }
    for (let j = 1; j <= 8; j++) { const yy = hy + Math.pow(((j + (t * 1.2) % 1) / 9), 2) * (H - hy); ctx.moveTo(0, yy); ctx.lineTo(W, yy); }
    ctx.stroke();
  } });

bgReg('cinHalftoneMist', { name: 'Brume Points Demi-Teinte', tags: ['pop', 'graphic'], w: 0.85, subtle: true,
  draw(env, P, ctx) {
    const { W, H, sc } = env, sp = Math.max(22, Math.round(Math.min(W, H) * 0.04));
    ctx.fillStyle = accentC(sc, 0.14);
    for (let y = sp / 2; y < H; y += sp) {
      const f = y / H, r = 1.2 + f * 3.2;
      for (let x = sp / 2; x < W; x += sp) { ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill(); }
    }
  } });

bgReg('cinMosaicTilesBg', { name: 'Damier Galerie Subtil', tags: ['editorial', 'graphic'], w: 0.85, subtle: true,
  draw(env, P, ctx) {
    const { W, H, sc, t } = env, sp = Math.min(W, H) * 0.12;
    ctx.strokeStyle = layC(sc, 0.08); ctx.lineWidth = 1;
    for (let x = 0; x < W; x += sp) for (let y = 0; y < H; y += sp) {
      if ((Math.floor(x / sp) + Math.floor(y / sp) + Math.floor(t * 0.5)) % 4 === 0) ctx.strokeRect(x + 4, y + 4, sp - 8, sp - 8);
    }
  } });

/* ============================================================================
   5. DECORATIVE OVERLAYS (28)
   ============================================================================ */
decoReg('cinFilmSprockets', { name: 'Perforations 35mm', tags: ['editorial', 'emotional'], w: 1.1, layer: 'back',
  draw(env, bb, P, ctx) {
    const { W, H, sc, t } = env, s = Math.min(W, H) * 0.018, off = (t * 90) % (s * 2.4);
    ctx.fillStyle = layC(sc, 0.24);
    for (let y = -s * 2 + off; y < H; y += s * 2.4) { ctx.fillRect(W * 0.018, y, s * 0.9, s * 1.3); ctx.fillRect(W * 0.982 - s * 0.9, y, s * 0.9, s * 1.3); }
  } });

decoReg('cinTimecodeLeader', { name: 'Timecode Pellicule', tags: ['editorial', 'graphic'], w: 1.0, layer: 'front', subtle: true,
  draw(env, bb, P, ctx) {
    if (env.hideTime) return;
    const { W, H, sc, t } = env, mm = String(Math.floor(t / 60)).padStart(2, '0'), ss = String(Math.floor(t % 60)).padStart(2, '0'), ff = String(Math.floor((t % 1) * 24)).padStart(2, '0');
    ctx.font = J.fontCSS('mono', Math.max(11, Math.round(H * 0.018))); ctx.fillStyle = layC(sc, 0.45); ctx.textAlign = 'right';
    ctx.fillText(`TC 01:${mm}:${ss}:${ff} · 24FPS`, W * 0.96, H * 0.95);
  } });

decoReg('cinCrosshairLens', { name: 'Viseur Optique Central', tags: ['editorial', 'graphic'], w: 1.0, layer: 'back', subtle: true,
  draw(env, bb, P, ctx) {
    const { W, H, sc } = env, U = Umin(env), r = U * 0.04;
    ctx.strokeStyle = accentC(sc, 0.28); ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.arc(W / 2, H / 2, r, 0, TAU);
    ctx.moveTo(W / 2 - r * 1.6, H / 2); ctx.lineTo(W / 2 - r * 0.6, H / 2); ctx.moveTo(W / 2 + r * 0.6, H / 2); ctx.lineTo(W / 2 + r * 1.6, H / 2);
    ctx.moveTo(W / 2, H / 2 - r * 1.6); ctx.lineTo(W / 2, H / 2 - r * 0.6); ctx.moveTo(W / 2, H / 2 + r * 0.6); ctx.lineTo(W / 2, H / 2 + r * 1.6);
    ctx.stroke();
  } });

decoReg('cinSafeTitleMarks', { name: 'Repères Cadre Sûr', tags: ['editorial', 'graphic'], w: 1.0, layer: 'back', subtle: true,
  draw(env, bb, P, ctx) {
    const { W, H, sc } = env, m = Math.min(W, H) * 0.06, L = m * 0.65;
    ctx.strokeStyle = fgC(sc, 0.34); ctx.lineWidth = 1.5; ctx.beginPath();
    [[m, m, 1, 1], [W - m, m, -1, 1], [m, H - m, 1, -1], [W - m, H - m, -1, -1]].forEach(([x, y, sx, sy]) => {
      ctx.moveTo(x + sx * L, y); ctx.lineTo(x, y); ctx.lineTo(x, y + sy * L);
    });
    ctx.stroke();
  } });

decoReg('cinShutterBlades', { name: 'Lames d’Obturateur', tags: ['editorial', 'pop'], w: 0.9, layer: 'back',
  draw(env, bb, P, ctx) {
    const { W, H, sc, t } = env, r = Umin(env) * 0.38;
    ctx.strokeStyle = accentC(sc, 0.22); ctx.lineWidth = 1.5;
    ctx.translate(W / 2, H / 2); ctx.rotate(t * 0.12);
    for (let i = 0; i < 6; i++) { ctx.rotate(TAU / 6); ctx.beginPath(); ctx.moveTo(r * 0.45, -r * 0.12); ctx.lineTo(r, r * 0.22); ctx.stroke(); }
  } });

decoReg('cinClapboardBar', { name: 'Barre Clap Cinéma', tags: ['pop', 'editorial'], w: 0.85, layer: 'back',
  draw(env, bb, P, ctx) {
    const { W, H, sc } = env, h = Math.max(8, H * 0.014), y = H * 0.06;
    for (let x = W * 0.08; x < W * 0.92; x += 36) {
      ctx.fillStyle = Math.floor(x / 36) % 2 ? accentC(sc, 0.32) : layC(sc, 0.18);
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 22, y); ctx.lineTo(x + 12, y + h); ctx.lineTo(x - 10, y + h); ctx.closePath(); ctx.fill();
    }
  } });

decoReg('cinSoundTrackBar', { name: 'Piste Optique Audio', tags: ['pop', 'graphic'], w: 0.9, layer: 'front',
  draw(env, bb, P, ctx) {
    const { W, H, sc, t } = env, bars = 16, hMax = H * 0.06, bh = beatHit(env);
    ctx.fillStyle = accentC(sc, 0.48);
    for (let i = 0; i < bars; i++) {
      const h = hMax * (0.2 + 0.8 * Math.abs(Math.sin(t * 5 + i * 0.6))) * (0.7 + bh * 0.6);
      ctx.fillRect(W * 0.06 + i * 8, H * 0.92 - h, 4, h);
    }
  } });

decoReg('cinVUMeterArc', { name: 'Aiguille VU-Mètre', tags: ['editorial', 'pop'], w: 0.85, layer: 'back',
  draw(env, bb, P, ctx) {
    const { W, H, sc } = env, cx = W * 0.5, cy = H * 0.96, r = Math.min(W, H) * 0.14;
    ctx.strokeStyle = layC(sc, 0.22); ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(cx, cy, r, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke();
    const ang = Math.PI * (1.2 + 0.6 * beatHit(env));
    ctx.strokeStyle = accentC(sc, 0.6); ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(ang) * r, cy + Math.sin(ang) * r); ctx.stroke();
  } });

decoReg('cinWatermarkLine', { name: 'Filigrane Ligne Fine', tags: ['calm', 'editorial'], w: 1.0, layer: 'back', subtle: true,
  draw(env, bb, P, ctx) {
    const { W, H, sc } = env;
    ctx.strokeStyle = accentC(sc, 0.24); ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(W * 0.08, H * 0.5); ctx.lineTo(W * 0.22, H * 0.5); ctx.moveTo(W * 0.78, H * 0.5); ctx.lineTo(W * 0.92, H * 0.5); ctx.stroke();
  } });

decoReg('cinFocalScale', { name: 'Échelle Focale Optique', tags: ['editorial', 'graphic'], w: 0.95, layer: 'back', subtle: true,
  draw(env, bb, P, ctx) {
    const { W, H, sc, t } = env, y = H * 0.88, off = (t * 25) % 24;
    ctx.strokeStyle = layC(sc, 0.26); ctx.lineWidth = 1.2; ctx.beginPath();
    for (let x = W * 0.2; x < W * 0.8; x += 24) {
      const xx = x - off; ctx.moveTo(xx, y); ctx.lineTo(xx, y + (Math.round(x / 24) % 4 === 0 ? 12 : 6));
    }
    ctx.stroke();
  } });

decoReg('artGildedCornerFiligree', { name: 'Filigrane Doré Beaux-Arts', tags: ['calm', 'editorial'], w: 1.1, layer: 'back', subtle: true,
  draw(env, bb, P, ctx) {
    const { W, H, sc } = env, p = Math.min(W, H) * 0.045, s = p * 0.8;
    ctx.strokeStyle = accentC(sc, 0.42); ctx.lineWidth = 1.6;
    ctx.strokeRect(p, p, W - p * 2, H - p * 2);
    ctx.strokeStyle = accent2C(sc, 0.35);
    [[p, p], [W - p - s, p], [p, H - p - s], [W - p - s, H - p - s]].forEach(([x, y]) => ctx.strokeRect(x, y, s, s));
  } });

decoReg('artMuseumFrameMatte', { name: 'Passe-Partout Musée', tags: ['calm', 'editorial'], w: 1.05, layer: 'back', subtle: true,
  draw(env, bb, P, ctx) {
    const { W, H, sc } = env, m = Math.min(W, H) * 0.05;
    ctx.strokeStyle = layC(sc, 0.24); ctx.lineWidth = 2; ctx.strokeRect(m, m, W - m * 2, H - m * 2);
    ctx.strokeStyle = accentC(sc, 0.28); ctx.lineWidth = 1; ctx.strokeRect(m + 8, m + 8, W - (m + 8) * 2, H - (m + 8) * 2);
  } });

decoReg('artCalligraphicStroke', { name: 'Trait Calligraphique Libre', tags: ['calm', 'emotional'], w: 0.95, layer: 'front',
  draw(env, bb, P, ctx) {
    const { sc } = env, y = bb.y1 + 14;
    ctx.strokeStyle = accentC(sc, 0.55); ctx.lineWidth = 2.5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(bb.x0, y); ctx.quadraticCurveTo(bb.cx, y + 8, bb.x1, y - 2); ctx.stroke();
  } });

decoReg('artAtelierRulerTicks', { name: 'Graduations Atelier Couture', tags: ['editorial', 'graphic'], w: 1.05, layer: 'back', subtle: true,
  draw(env, bb, P, ctx) {
    const { W, H, sc } = env;
    ctx.strokeStyle = layC(sc, 0.26); ctx.lineWidth = 1; ctx.beginPath();
    for (let x = W * 0.06; x <= W * 0.94; x += 28) { ctx.moveTo(x, H * 0.03); ctx.lineTo(x, H * 0.045); }
    ctx.stroke();
  } });

decoReg('artCoutureMonogram', { name: 'Sceau Éditorial Circulaire', tags: ['editorial', 'calm'], w: 1.0, layer: 'front', subtle: true,
  draw(env, bb, P, ctx) {
    const { W, H, sc, t } = env, cx = W * 0.9, cy = H * 0.14, r = Math.min(W, H) * 0.036;
    ctx.strokeStyle = accentC(sc, 0.52); ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.72, t * 0.4, t * 0.4 + Math.PI * 1.4); ctx.stroke();
  } });

decoReg('artAudioSpectrumArc', { name: 'Arc Spectre Audio Cinétique', tags: ['pop', 'graphic'], w: 1.05, layer: 'front',
  draw(env, bb, P, ctx) {
    const { W, H, sc, t } = env, cx = W / 2, cy = H / 2, R = Umin(env) * 0.36, bh = beatHit(env);
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * TAU + t * 0.3, len = 10 + 18 * Math.abs(Math.sin(t * 4 + i)) * (0.6 + bh * 0.7);
      ctx.strokeStyle = i % 2 ? accentC(sc, 0.55) : accent2C(sc, 0.45); ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R); ctx.lineTo(cx + Math.cos(a) * (R + len), cy + Math.sin(a) * (R + len)); ctx.stroke();
    }
  } });

decoReg('artKineticCompass', { name: 'Boussole Géométrique', tags: ['graphic', 'pop'], w: 1.0, layer: 'back',
  draw(env, bb, P, ctx) {
    const { W, H, sc, t } = env, U = Umin(env), r = U * 0.28;
    ctx.strokeStyle = accentC(sc, 0.22); ctx.lineWidth = 1.4;
    ctx.translate(W / 2, H / 2); ctx.rotate(t * 0.25);
    ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.strokeRect(-r * 0.7, -r * 0.7, r * 1.4, r * 1.4); ctx.stroke();
  } });

decoReg('artPrismaticReticle', { name: 'Réticule Prismatique RVB', tags: ['pop', 'glitch', 'graphic'], w: 0.95, layer: 'front',
  draw(env, bb, P, ctx) {
    const { sc } = env, m = 16;
    ctx.strokeStyle = accentC(sc, 0.5); ctx.lineWidth = 1.6; ctx.strokeRect(bb.x0 - m, bb.y0 - m, bb.x1 - bb.x0 + m * 2, bb.y1 - bb.y0 + m * 2);
    ctx.strokeStyle = accent2C(sc, 0.42); ctx.strokeRect(bb.x0 - m + 4, bb.y0 - m - 3, bb.x1 - bb.x0 + m * 2, bb.y1 - bb.y0 + m * 2);
  } });

decoReg('cinGoldenRatioSpiral', { name: 'Spirale Nombre d’Or', tags: ['calm', 'editorial'], w: 0.9, layer: 'back', subtle: true,
  draw(env, bb, P, ctx) {
    const { W, H, sc } = env, cx = W * 0.56, cy = H * 0.52;
    ctx.strokeStyle = accentC(sc, 0.16); ctx.lineWidth = 1.2; ctx.beginPath();
    for (let i = 0; i < 90; i++) { const a = i * 0.18, r = Math.pow(1.06, i) * 4; ctx[i ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * r, cy + Math.sin(a) * r); }
    ctx.stroke();
  } });

decoReg('cinCornerBrackets', { name: 'Équerres Précision', tags: ['editorial', 'graphic'], w: 1.0, layer: 'front', subtle: true,
  draw(env, bb, P, ctx) {
    const { sc } = env, p = 18, l = 16, x0 = bb.x0 - p, y0 = bb.y0 - p, x1 = bb.x1 + p, y1 = bb.y1 + p;
    ctx.strokeStyle = accentC(sc, 0.65); ctx.lineWidth = 2; ctx.beginPath();
    ctx.moveTo(x0, y0 + l); ctx.lineTo(x0, y0); ctx.lineTo(x0 + l, y0);
    ctx.moveTo(x1 - l, y0); ctx.lineTo(x1, y0); ctx.lineTo(x1, y0 + l);
    ctx.moveTo(x0, y1 - l); ctx.lineTo(x0, y1); ctx.lineTo(x0 + l, y1);
    ctx.moveTo(x1 - l, y1); ctx.lineTo(x1, y1); ctx.lineTo(x1, y1 - l);
    ctx.stroke();
  } });

decoReg('cinOrbitSatellites', { name: 'Satellites en Orbite', tags: ['pop', 'calm'], w: 0.9, layer: 'front',
  draw(env, bb, P, ctx) {
    const { W, H, sc, t } = env, rx = Math.min(W, H) * 0.34, ry = rx * 0.42;
    for (let i = 0; i < 3; i++) {
      const a = t * 0.9 + i * (TAU / 3), x = W / 2 + Math.cos(a) * rx, y = H / 2 + Math.sin(a) * ry;
      ctx.fillStyle = i % 2 ? accent2C(sc, 0.72) : accentC(sc, 0.72);
      ctx.beginPath(); ctx.arc(x, y, 4.5, 0, TAU); ctx.fill();
    }
  } });

decoReg('cinSparkleStars', { name: 'Étoiles Scintillantes 4 Branches', tags: ['pop', 'emotional'], w: 0.95, layer: 'front',
  draw(env, bb, P, ctx) {
    const { W, H, sc, t } = env;
    for (let i = 0; i < 6; i++) {
      const cx = W * (0.12 + 0.76 * J.r(i, 5)), cy = H * (0.16 + 0.68 * J.r(i, 8)), r = 6 + 6 * Math.abs(Math.sin(t * 2 + i));
      ctx.fillStyle = i % 2 ? accentC(sc, 0.7) : accent2C(sc, 0.65);
      ctx.beginPath(); ctx.moveTo(cx, cy - r); ctx.lineTo(cx + r * 0.25, cy - r * 0.25); ctx.lineTo(cx + r, cy); ctx.lineTo(cx + r * 0.25, cy + r * 0.25);
      ctx.lineTo(cx, cy + r); ctx.lineTo(cx - r * 0.25, cy + r * 0.25); ctx.lineTo(cx - r, cy); ctx.lineTo(cx - r * 0.25, cy - r * 0.25); ctx.closePath(); ctx.fill();
    }
  } });

decoReg('cinDoubleRuleMargin', { name: 'Double Filet Typographique', tags: ['editorial', 'calm'], w: 0.95, layer: 'back', subtle: true,
  draw(env, bb, P, ctx) {
    const { W, H, sc } = env;
    ctx.strokeStyle = layC(sc, 0.22); ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(W * 0.08, H * 0.1); ctx.lineTo(W * 0.92, H * 0.1); ctx.moveTo(W * 0.08, H * 0.9); ctx.lineTo(W * 0.92, H * 0.9); ctx.stroke();
  } });

decoReg('cinWatermarkDots', { name: 'Matrice Points Repères', tags: ['editorial', 'graphic'], w: 0.85, layer: 'back', subtle: true,
  draw(env, bb, P, ctx) {
    const { W, H, sc } = env;
    ctx.fillStyle = accentC(sc, 0.3);
    for (let i = 0; i < 5; i++) { ctx.beginPath(); ctx.arc(W * 0.05, H * (0.3 + i * 0.1), 2.5, 0, TAU); ctx.fill(); }
  } });

decoReg('cinReelHubs', { name: 'Bobines Cinéma Latérales', tags: ['editorial', 'pop'], w: 0.8, layer: 'back',
  draw(env, bb, P, ctx) {
    const { W, H, sc, t } = env, r = Math.min(W, H) * 0.08;
    ctx.strokeStyle = layC(sc, 0.16); ctx.lineWidth = 1.6;
    [W * 0.08, W * 0.92].forEach(cx => {
      ctx.beginPath(); ctx.arc(cx, H * 0.5, r, t, t + Math.PI * 1.5); ctx.stroke();
    });
  } });

decoReg('cinPrismHalos', { name: 'Halos Concentriques Fins', tags: ['calm', 'emotional'], w: 0.9, layer: 'back',
  draw(env, bb, P, ctx) {
    const { W, H, sc } = env, U = Umin(env);
    ctx.strokeStyle = accentC(sc, 0.18); ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(W / 2, H / 2, U * 0.25, 0, TAU); ctx.stroke();
    ctx.strokeStyle = accent2C(sc, 0.14);
    ctx.beginPath(); ctx.arc(W / 2, H / 2, U * 0.34, 0, TAU); ctx.stroke();
  } });

decoReg('cinWaveCrestBorder', { name: 'Onde Bordure Inférieure', tags: ['calm', 'emotional'], w: 0.9, layer: 'back',
  draw(env, bb, P, ctx) {
    const { W, H, sc, t } = env;
    ctx.strokeStyle = accentC(sc, 0.35); ctx.lineWidth = 1.6; ctx.beginPath();
    for (let x = W * 0.1; x <= W * 0.9; x += 20) ctx[x === W * 0.1 ? 'moveTo' : 'lineTo'](x, H * 0.91 + Math.sin(x * 0.02 + t * 2) * 5);
    ctx.stroke();
  } });

decoReg('cinIndexTabStrip', { name: 'Index Chapitre Numéroté', tags: ['editorial', 'graphic'], w: 0.9, layer: 'front', subtle: true,
  draw(env, bb, P, ctx) {
    if (env.hideNo) return;
    const { W, H, sc } = env, idx = String(((env.cut && env.cut.i) || 0) + 1).padStart(2, '0');
    ctx.font = J.fontCSS('mono', Math.max(11, Math.round(H * 0.018))); ctx.fillStyle = accentC(sc, 0.6); ctx.textAlign = 'left';
    ctx.fillText(`SCÈNE ${idx}`, W * 0.04, H * 0.06);
  } });
})();
