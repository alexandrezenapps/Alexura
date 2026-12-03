/* ============================================================================
   ALEXURA STUDIO — 11p_art_directions.js
   Cinema & Fine-Art Typography, Treatments, Layouts & Motion (Pack: cinema200 — Part 2: 92 entries)
   24 Treatments + 18 Layouts + 18 Entrances + 16 Holds + 16 Exits
   ============================================================================ */
(() => {
'use strict';

if (!J || !J.register) return;

const PK = 'cinema200';
const E = J.E;
const DEG = J.DEG;
const TAU = J.TAU;
const clamp = J.clamp;

const reg = (g, k, d) => J.register(g, k, d, PK);
const ctr = (a, b) => J.contrast(a || '#FFF', b || '#000');
const isDark = c => J.lum(c || '#000') < 0.45;
const colOf = (env, it) => it.color || (env.sc && env.sc.fg) || '#FFFFFF';
const alive = (it, amin = 0.7) => it && it.fill !== false && (it.alpha ?? 1) >= amin && !!it.text && it.size > 1;
const addPre = (it, f) => { const p = it.pre; it.pre = p ? (e, i) => { p(e, i); f(e, i); } : f; };
const addPost = (it, f) => { const p = it.post; it.post = p ? (e, i, b) => { p(e, i, b); f(e, i, b); } : f; };
const beatHit = env => {
  const ph = (env && env.beat && Number.isFinite(env.beat.phase)) ? env.beat.phase : ((env.t || 0) * 1.8) % 1;
  return Math.pow(1 - ph, 2.2) * clamp(0.45 + 0.85 * (env.energy || 0.5), 0.3, 1.3);
};
const fitFontSize = (text, W, H, baseRatio = 0.085, maxLines = 2) => {
  const n = Math.max(1, J.glyphCount(text || 'A'));
  const targetW = W * 0.84;
  const perLine = Math.max(4, Math.ceil(n / maxLines));
  const raw = Math.min(W * baseRatio, H * 0.14);
  return clamp(Math.min(raw, targetW / (perLine * 0.62)), 18, Math.min(W, H) * 0.22);
};
const smartWrap = (text, maxPer = 14) => {
  const t = String(text || '').trim();
  if (!t || J.glyphCount(t) <= maxPer) return t;
  return J.splitLines(t, maxPer);
};
const makeBox = (ctx, x, y, w, h) => ({ x0: x, y0: y, x1: x + w, y1: y + h, cx: x + w / 2, cy: y + h / 2, boxes: [] });
const U = J.unionBB;

/* ============================================================================
   1. TREATMENTS (24)
   ============================================================================ */
reg('treat', 'cinSilverHalide', { name: 'Halo Argentique Pur', tags: ['editorial', 'emotional', 'calm'], w: 1.1, safe: true,
  apply(env, it) {
    if (!alive(it)) return;
    const sc = env.sc, c = colOf(env, it);
    it.shadow = { color: J.rgba(sc.accent || c, 0.72), blur: it.size * 0.22, dx: 0, dy: 0 };
  } });

reg('treat', 'cinAnamorphicHalo', { name: 'Lueur Anamorphique Horizontale', tags: ['editorial', 'emotional', 'pop'], w: 1.15, safe: true,
  apply(env, it) {
    if (!alive(it)) return;
    const sc = env.sc;
    addPre(it, (e, i) => {
      const m = J.measure(i), ctx = e.ctx; if (!ctx || !m.w) return;
      ctx.save();
      const g = ctx.createLinearGradient(i.x - m.w * 0.7, i.y, i.x + m.w * 0.7, i.y);
      g.addColorStop(0, J.rgba(sc.accent, 0)); g.addColorStop(0.5, J.rgba(sc.accent, 0.26 * (i.alpha ?? 1))); g.addColorStop(1, J.rgba(sc.accent, 0));
      ctx.fillStyle = g; ctx.fillRect(i.x - m.w * 0.7, i.y - i.size * 0.08, m.w * 1.4, i.size * 0.16);
      ctx.restore();
    });
  } });

reg('treat', 'cinGoldGiltRim', { name: 'Liseré Doré Muséal', tags: ['calm', 'editorial'], w: 1.05, safe: true,
  apply(env, it) {
    if (!alive(it)) return;
    const sc = env.sc, col = colOf(env, it);
    it.strokeColor = ctr(sc.accent, col) >= 1.5 ? sc.accent : (sc.accent2 || '#E5B94E');
    it.stroke = Math.max(1.5, it.size * 0.032); it.strokeUnder = false;
  } });

reg('treat', 'cinNoirDuotone', { name: 'Bichromie Noir Cinéma', tags: ['editorial', 'emotional'], w: 1.0,
  apply(env, it) {
    if (!alive(it)) return;
    const sc = env.sc, c1 = colOf(env, it), c2 = J.fitContrast(sc.accent, sc.bg, 2.6);
    it.gradient = [c1, c2];
  } });

reg('treat', 'cinEditorialStroke', { name: 'Contour Fin Éditorial', tags: ['editorial', 'graphic'], w: 1.0,
  apply(env, it) {
    if (!alive(it, 0.5)) return;
    it.strokeColor = colOf(env, it); it.fill = false; it.stroke = Math.max(1.6, it.size * 0.024);
  } });

reg('treat', 'cinNeonTubeGlow', { name: 'Tube Néon Cinéma', tags: ['pop', 'glitch'], w: 1.0,
  apply(env, it) {
    if (!alive(it)) return;
    const sc = env.sc, gc = sc.accent || '#38BDF8';
    it.shadow = { color: J.rgba(gc, 0.9), blur: it.size * 0.26, dx: 0, dy: 0 };
    it.strokeColor = J.mix(gc, '#FFFFFF', 0.45); it.stroke = Math.max(1.5, it.size * 0.025);
  } });

reg('treat', 'cinShadowPlate', { name: 'Ombre Sculptée Profonde', tags: ['editorial', 'graphic'], w: 1.0, safe: true,
  apply(env, it) {
    if (!alive(it)) return;
    it.shadow = { color: 'rgba(0,0,0,0.58)', blur: it.size * 0.16, dx: it.size * 0.04, dy: it.size * 0.08 };
  } });

reg('treat', 'cinPrismChromaRim', { name: 'Séparation Prismatique Fine', tags: ['pop', 'glitch', 'graphic'], w: 1.05,
  apply(env, it) {
    if (!alive(it)) return;
    const sc = env.sc;
    addPre(it, (e, i) => {
      const a = (i.alpha ?? 1) * 0.55;
      J.drawItem(e, Object.assign({}, i, { pre: null, post: null, echo: null, shadow: null, extrude: null, x: i.x - i.size * 0.035, color: sc.ghostA || sc.accent, alpha: a }));
      J.drawItem(e, Object.assign({}, i, { pre: null, post: null, echo: null, shadow: null, extrude: null, x: i.x + i.size * 0.035, color: sc.ghostB || sc.accent2, alpha: a }));
    });
  } });

reg('treat', 'cinChalkOutline', { name: 'Esquisse Craie Atelier', tags: ['calm', 'editorial'], w: 0.9,
  apply(env, it) {
    if (!alive(it)) return;
    it.strokeColor = J.rgba(colOf(env, it), 0.72); it.fill = false; it.stroke = Math.max(1.5, it.size * 0.026);
    it.strokeDash = [Math.max(4, it.size * 0.08), Math.max(3, it.size * 0.05)];
  } });

reg('treat', 'cinEmbossHighlight', { name: 'Bas-Relief Pierre Gravée', tags: ['calm', 'editorial'], w: 0.95, safe: true,
  apply(env, it) {
    if (!alive(it)) return;
    const dk = isDark(env.sc.bg);
    it.extrude = { n: 2, dx: it.size * 0.025, dy: it.size * 0.025, color: dk ? 'rgba(255,255,255,0.22)' : 'rgba(0,0,0,0.24)' };
  } });

reg('treat', 'cinDoubleRuleUnderline', { name: 'Double Filet Or Éditorial', tags: ['editorial', 'calm'], w: 1.0,
  apply(env, it) {
    if (!alive(it)) return;
    const sc = env.sc;
    addPost(it, (e, i) => {
      const m = J.measure(i), ctx = e.ctx; if (!ctx || !m.w) return;
      ctx.save(); ctx.strokeStyle = J.rgba(sc.accent, i.alpha ?? 1); ctx.lineWidth = Math.max(1.5, i.size * 0.028);
      const y = i.y + m.h * 0.52;
      ctx.beginPath(); ctx.moveTo(i.x - m.w * 0.48, y); ctx.lineTo(i.x + m.w * 0.48, y);
      ctx.moveTo(i.x - m.w * 0.36, y + 6); ctx.lineTo(i.x + m.w * 0.36, y + 6); ctx.stroke();
      ctx.restore();
    });
  } });

reg('treat', 'cinSplitBlockBg', { name: 'Cartouche Galerie Élégant', tags: ['editorial', 'graphic'], w: 0.95,
  apply(env, it) {
    if (!alive(it)) return;
    const sc = env.sc;
    addPre(it, (e, i) => {
      const m = J.measure(i), ctx = e.ctx; if (!ctx || !m.w) return;
      const padX = i.size * 0.36, padY = i.size * 0.22;
      ctx.save(); ctx.fillStyle = J.rgba(sc.dim || sc.ink, 0.72 * (i.alpha ?? 1));
      ctx.strokeStyle = J.rgba(sc.accent, 0.78 * (i.alpha ?? 1)); ctx.lineWidth = 1.5;
      ctx.fillRect(i.x - m.w / 2 - padX, i.y - m.h / 2 - padY, m.w + padX * 2, m.h + padY * 2);
      ctx.strokeRect(i.x - m.w / 2 - padX, i.y - m.h / 2 - padY, m.w + padX * 2, m.h + padY * 2);
      ctx.restore();
    });
  } });

reg('treat', 'artGoldLeafFoil', { name: 'Dorure à la Feuille Chaude', tags: ['calm', 'editorial'], w: 1.15, safe: true,
  apply(env, it) {
    if (!alive(it)) return;
    const c1 = '#F6D365', c2 = '#D49A2A';
    it.gradient = isDark(env.sc.bg) ? [c1, c2] : [colOf(env, it), '#9A6B2F'];
    it.shadow = { color: 'rgba(212,154,42,0.45)', blur: it.size * 0.14, dx: 0, dy: it.size * 0.04 };
  } });

reg('treat', 'artEngravingHatch', { name: 'Hachures Gravure Classique', tags: ['editorial', 'graphic'], w: 1.0,
  apply(env, it) {
    if (!alive(it)) return;
    const sc = env.sc;
    it.extrude = { n: 4, dx: it.size * 0.06, dy: it.size * 0.06, color: J.rgba(sc.accent, 0.6) };
    it.strokeColor = sc.bg; it.stroke = Math.max(1, it.size * 0.018); it.strokeUnder = true;
  } });

reg('treat', 'artImpastoStroke', { name: 'Empâtement Peinture Épaisse', tags: ['calm', 'emotional'], w: 1.0,
  apply(env, it) {
    if (!alive(it)) return;
    const sc = env.sc;
    it.extrude = { n: 5, dx: it.size * 0.045, dy: it.size * 0.055, color: J.mix(colOf(env, it), sc.accent || '#888', 0.45) };
  } });

reg('treat', 'artChampagneBevel', { name: 'Biseau Champagne Joaillerie', tags: ['editorial', 'calm'], w: 1.1, safe: true,
  apply(env, it) {
    if (!alive(it)) return;
    const sc = env.sc;
    it.gradient = [colOf(env, it), J.mix(colOf(env, it), sc.accent || '#E2C08D', 0.55)];
    it.shadow = { color: J.rgba(sc.accent || '#E2C08D', 0.35), blur: it.size * 0.1, dx: 0, dy: it.size * 0.03 };
  } });

reg('treat', 'artVelvetEmbossed', { name: 'Gaufrage Velours Couture', tags: ['editorial', 'calm'], w: 1.05, safe: true,
  apply(env, it) {
    if (!alive(it)) return;
    const sc = env.sc;
    it.track = Math.max(it.track || 0, 0.12);
    it.shadow = { color: 'rgba(0,0,0,0.45)', blur: it.size * 0.12, dx: 0, dy: it.size * 0.05 };
    it.strokeColor = J.rgba(sc.accent, 0.45); it.stroke = Math.max(1, it.size * 0.015);
  } });

reg('treat', 'artPrismaticSplit', { name: 'Éclatement Prismatique Texte', tags: ['pop', 'graphic', 'glitch'], w: 1.15,
  apply(env, it) {
    if (!alive(it)) return;
    const sc = env.sc, h = beatHit(env);
    addPre(it, (e, i) => {
      const off = i.size * (0.04 + 0.03 * h), a = (i.alpha ?? 1) * 0.65;
      J.drawItem(e, Object.assign({}, i, { pre: null, post: null, echo: null, shadow: null, extrude: null, x: i.x - off, y: i.y - off * 0.3, color: sc.accent, alpha: a }));
      J.drawItem(e, Object.assign({}, i, { pre: null, post: null, echo: null, shadow: null, extrude: null, x: i.x + off, y: i.y + off * 0.3, color: sc.accent2 || sc.ghostB, alpha: a }));
    });
  } });

reg('treat', 'artLaserNeonRim', { name: 'Contour Laser Scène 8K', tags: ['pop', 'glitch'], w: 1.1,
  apply(env, it) {
    if (!alive(it)) return;
    const sc = env.sc;
    it.strokeColor = sc.accent; it.stroke = Math.max(2, it.size * 0.04); it.strokeUnder = true;
    it.shadow = { color: J.rgba(sc.accent, 0.92), blur: it.size * 0.24, dx: 0, dy: 0 };
  } });

reg('treat', 'cinMetallicSheen', { name: 'Reflet Acier Chromé', tags: ['editorial', 'graphic'], w: 1.0, safe: true,
  apply(env, it) {
    if (!alive(it)) return;
    const c = colOf(env, it);
    it.gradient = ['#FFFFFF', J.mix(c, '#94A3B8', 0.45), c];
  } });

reg('treat', 'cinFrostedPlate', { name: 'Cartouche Verre Dépoli', tags: ['calm', 'editorial'], w: 0.95,
  apply(env, it) {
    if (!alive(it)) return;
    const sc = env.sc;
    addPre(it, (e, i) => {
      const m = J.measure(i), ctx = e.ctx; if (!ctx || !m.w) return;
      const pad = i.size * 0.28;
      ctx.save(); ctx.fillStyle = J.rgba(sc.fg, 0.09 * (i.alpha ?? 1));
      ctx.strokeStyle = J.rgba(sc.fg, 0.28 * (i.alpha ?? 1)); ctx.lineWidth = 1.2;
      ctx.fillRect(i.x - m.w / 2 - pad, i.y - m.h / 2 - pad * 0.7, m.w + pad * 2, m.h + pad * 1.4);
      ctx.strokeRect(i.x - m.w / 2 - pad, i.y - m.h / 2 - pad * 0.7, m.w + pad * 2, m.h + pad * 1.4);
      ctx.restore();
    });
  } });

reg('treat', 'cinKineticUnderline', { name: 'Soulignement Dynamique Beat', tags: ['pop', 'editorial'], w: 1.0,
  apply(env, it) {
    if (!alive(it)) return;
    const sc = env.sc;
    addPost(it, (e, i) => {
      const m = J.measure(i), ctx = e.ctx; if (!ctx || !m.w) return;
      const p = clamp(E.outExpo((e.lt || 0) / 0.4), 0, 1);
      ctx.save(); ctx.fillStyle = J.rgba(sc.accent, i.alpha ?? 1);
      ctx.fillRect(i.x - (m.w * p) / 2, i.y + m.h * 0.52, m.w * p, Math.max(2.5, i.size * 0.05));
      ctx.restore();
    });
  } });

reg('treat', 'cinSoftVignetteText', { name: 'Voile Doux Contraste', tags: ['calm', 'emotional'], w: 0.9, safe: true,
  apply(env, it) {
    if (!alive(it)) return;
    it.shadow = { color: J.rgba(env.sc.bg || '#000', 0.85), blur: it.size * 0.35, dx: 0, dy: 0 };
  } });

reg('treat', 'cinInkStampBorder', { name: 'Sceau Encadré d’Atelier', tags: ['editorial', 'graphic'], w: 0.95,
  apply(env, it) {
    if (!alive(it)) return;
    const sc = env.sc;
    addPost(it, (e, i) => {
      const m = J.measure(i), ctx = e.ctx; if (!ctx || !m.w) return;
      const px = i.size * 0.26, py = i.size * 0.16;
      ctx.save(); ctx.strokeStyle = J.rgba(sc.accent2 || sc.accent, 0.85 * (i.alpha ?? 1)); ctx.lineWidth = Math.max(1.5, i.size * 0.024);
      ctx.strokeRect(i.x - m.w / 2 - px, i.y - m.h / 2 - py, m.w + px * 2, m.h + py * 2);
      ctx.restore();
    });
  } });

/* ============================================================================
   2. LAYOUTS (18)
   ============================================================================ */
function basicLayout(name, tags, renderFn) {
  return {
    name,
    tags,
    w: 1.05,
    fits: n => n >= 1,
    plan(rng, cut, st) {
      const pool = (J.fontsOf && st) ? J.fontsOf(st, ['display', 'serif', 'body']) : ['sans'];
      const font = pool && pool.length ? rng.pick(pool) : 'sans';
      return { font, ox: 0, oy: 0 };
    },
    render(env) {
      const mDraw = (J.mainDraw && env && env.plan) ? (it => J.mainDraw(env, it)) : env.draw;
      const wrappedEnv = Object.assign({}, env, { draw: mDraw });
      return renderFn(wrappedEnv);
    },
  };
}

reg('layout', 'cinAnamorphicSplit', basicLayout('Diptyque Anamorphique 2.39:1', ['editorial', 'emotional'], env => {
  const { W, H, sc, st, cut, draw } = env;
  const fD = (cut.params && cut.params.font) || J.fontsOf(st, ['display', 'serif'])[0], fS = J.fontsOf(st, ['serif', 'body'])[0];
  const txt = smartWrap(cut.text, W < H ? 10 : 16), s0 = fitFontSize(txt, W, H, 0.088);
  const b1 = draw({ text: txt, font: fD, size: s0, x: W / 2, y: H * 0.5, color: sc.fg, align: 'center', track: 0.06 });
  if (cut.sub && !env.hideNo) {
    const subDraw = (env.plan && J.drawItem) ? (it => J.drawItem(env, it)) : draw;
    const b2 = subDraw({ text: cut.sub, font: fS, size: s0 * 0.32, x: W / 2, y: H * 0.68, color: sc.accent, align: 'center', ghost: false, role: 'sub' });
    return U([b1, b2].filter(Boolean)) || makeBox(env.ctx, W * 0.2, H * 0.4, W * 0.6, H * 0.2);
  }
  return b1 || makeBox(env.ctx, W * 0.2, H * 0.4, W * 0.6, H * 0.2);
}));

reg('layout', 'cinLetterboxPoem', basicLayout('Poème CinémaScope Bas-Cadre', ['calm', 'emotional'], env => {
  const { W, H, sc, st, cut, draw } = env;
  const f = (cut.params && cut.params.font) || J.fontsOf(st, ['serif', 'body'])[0], txt = smartWrap(cut.text, W < H ? 12 : 20), s0 = fitFontSize(txt, W, H, 0.068);
  return draw({ text: txt, font: f, size: s0, x: W / 2, y: H * 0.72, color: sc.fg, align: 'center', track: 0.08 }) || makeBox(env.ctx, W * 0.2, H * 0.65, W * 0.6, H * 0.14);
}));

reg('layout', 'cinPosterMonument', basicLayout('Affiche Monumentale Centrée', ['editorial', 'pop'], env => {
  const { W, H, sc, st, cut, draw } = env;
  const f = (cut.params && cut.params.font) || J.fontsOf(st, ['display'])[0], txt = smartWrap(cut.text, W < H ? 8 : 13), s0 = fitFontSize(txt, W, H, 0.102);
  return draw({ text: txt, font: f, size: s0, x: W / 2, y: H * 0.48, color: sc.fg, align: 'center', lead: 1.05 }) || makeBox(env.ctx, W * 0.18, H * 0.35, W * 0.64, H * 0.3);
}));

reg('layout', 'cinTrailerStagger', basicLayout('Bande-Annonce Espacée', ['editorial', 'pop', 'graphic'], env => {
  const { W, H, sc, st, cut, draw } = env;
  const f = (cut.params && cut.params.font) || J.fontsOf(st, ['display', 'body'])[0], txt = String(cut.text || '').trim();
  const s0 = fitFontSize(txt, W, H, 0.072, 1);
  return draw({ text: txt, font: f, size: s0, x: W / 2, y: H * 0.5, color: sc.fg, track: 0.22, align: 'center' }) || makeBox(env.ctx, W * 0.15, H * 0.4, W * 0.7, H * 0.2);
}));

reg('layout', 'cinTwinAxisCross', basicLayout('Axes Croisés Géométriques', ['graphic', 'editorial'], env => {
  const { W, H, sc, st, cut, draw } = env;
  const words = String(cut.text || '').trim().split(/\s+/).filter(Boolean);
  const fD = (cut.params && cut.params.font) || J.fontsOf(st, ['display'])[0], fB = J.fontsOf(st, ['serif', 'body'])[0];
  if (words.length >= 2) {
    const mid = Math.ceil(words.length / 2), a = words.slice(0, mid).join(' '), b = words.slice(mid).join(' ');
    const s0 = fitFontSize(a.length > b.length ? a : b, W, H, 0.078, 1);
    const b1 = draw({ text: a, font: fD, size: s0, x: W * 0.42, y: H * 0.43, color: sc.fg, align: 'center' });
    const b2 = draw({ text: b, font: fB, size: s0 * 0.88, x: W * 0.58, y: H * 0.58, color: sc.accent, align: 'center', mi: 2 });
    return U([b1, b2].filter(Boolean)) || makeBox(env.ctx, W * 0.2, H * 0.4, W * 0.6, H * 0.2);
  }
  return draw({ text: cut.text, font: fD, size: fitFontSize(cut.text, W, H, 0.088), x: W / 2, y: H / 2, color: sc.fg }) || makeBox(env.ctx, W * 0.2, H * 0.4, W * 0.6, H * 0.2);
}));

reg('layout', 'cinGalleryWatermark', basicLayout('Cartouche + Filigrane Galerie', ['calm', 'editorial'], env => {
  const { W, H, sc, st, cut, draw } = env;
  const fD = (cut.params && cut.params.font) || J.fontsOf(st, ['display', 'serif'])[0], txt = smartWrap(cut.text, 16), s0 = fitFontSize(txt, W, H, 0.075);
  return draw({ text: txt, font: fD, size: s0, x: W / 2, y: H * 0.52, color: sc.fg, track: 0.1 }) || makeBox(env.ctx, W * 0.2, H * 0.4, W * 0.6, H * 0.2);
}));

reg('layout', 'artMuseumPlacard', basicLayout('Cartel d’Exposition Musée', ['editorial', 'calm'], env => {
  const { W, H, sc, st, cut, draw } = env;
  const f = (cut.params && cut.params.font) || J.fontsOf(st, ['serif', 'display'])[0], txt = smartWrap(cut.text, 15), s0 = fitFontSize(txt, W, H, 0.076);
  const b1 = draw({ text: txt, font: f, size: s0, x: W * 0.14, y: H * 0.52, color: sc.fg, align: 'left' });
  return b1 || makeBox(env.ctx, W * 0.14, H * 0.4, W * 0.72, H * 0.22);
}));

reg('layout', 'artGalleryArch', basicLayout('Arche Sommet d’Autel', ['calm', 'emotional'], env => {
  const { W, H, sc, st, cut, draw } = env;
  const f = (cut.params && cut.params.font) || J.fontsOf(st, ['serif', 'display'])[0], txt = smartWrap(cut.text, 14), s0 = fitFontSize(txt, W, H, 0.078);
  return draw({ text: txt, font: f, size: s0, x: W / 2, y: H * 0.44, color: sc.fg, align: 'center', track: 0.05 }) || makeBox(env.ctx, W * 0.2, H * 0.32, W * 0.6, H * 0.24);
}));

reg('layout', 'artTriptychCanvas', basicLayout('Triptyque Beaux-Arts', ['editorial', 'graphic'], env => {
  const { W, H, sc, st, cut, draw } = env;
  const words = String(cut.text || '').trim().split(/\s+/).filter(Boolean), f = (cut.params && cut.params.font) || J.fontsOf(st, ['display', 'serif'])[0];
  if (words.length >= 3) {
    const s0 = fitFontSize(words[0], W, H, 0.068, 1);
    const cols = [0.22, 0.5, 0.78], boxes = [];
    for (let i = 0; i < 3; i++) {
      const part = i === 2 ? words.slice(2).join(' ') : words[i];
      const bx = draw({ text: smartWrap(part, 8), font: f, size: s0, x: W * cols[i], y: H * 0.5, color: i === 1 ? sc.accent : sc.fg, align: 'center', mi: i * 1.5 });
      if (bx) boxes.push(bx);
    }
    if (boxes.length) return U(boxes);
    return makeBox(env.ctx, W * 0.16, H * 0.4, W * 0.68, H * 0.2);
  }
  return draw({ text: smartWrap(cut.text, 14), font: f, size: fitFontSize(cut.text, W, H, 0.082), x: W / 2, y: H * 0.5, color: sc.fg }) || makeBox(env.ctx, W * 0.2, H * 0.4, W * 0.6, H * 0.2);
}));

reg('layout', 'artEditorialSpread', basicLayout('Double Page Éditoriale Mode', ['editorial', 'calm'], env => {
  const { W, H, sc, st, cut, draw } = env;
  const f = (cut.params && cut.params.font) || J.fontsOf(st, ['display', 'serif'])[0], txt = smartWrap(cut.text, 14), s0 = fitFontSize(txt, W, H, 0.082);
  return draw({ text: txt, font: f, size: s0, x: W * 0.5, y: H * 0.48, color: sc.fg, align: 'center', track: 0.07 }) || makeBox(env.ctx, W * 0.18, H * 0.36, W * 0.64, H * 0.24);
}));

reg('layout', 'artSwissAsymmetric', basicLayout('Grille Asymétrique Suisse', ['editorial', 'graphic'], env => {
  const { W, H, sc, st, cut, draw } = env;
  const f = (cut.params && cut.params.font) || J.fontsOf(st, ['display', 'body'])[0], txt = smartWrap(cut.text, 12), s0 = fitFontSize(txt, W, H, 0.084);
  const flip = ((cut.index ?? cut.i ?? 0) % 2) === 1;
  return draw({ text: txt, font: f, size: s0, x: flip ? W * 0.86 : W * 0.14, y: flip ? H * 0.62 : H * 0.38, color: sc.fg, align: flip ? 'right' : 'left' }) || makeBox(env.ctx, W * 0.14, H * 0.3, W * 0.7, H * 0.3);
}));

reg('layout', 'artKineticOrbit', basicLayout('Orbite Typographique Dynamique', ['pop', 'graphic'], env => {
  const { W, H, sc, st, cut, draw } = env;
  const f = (cut.params && cut.params.font) || J.fontsOf(st, ['display'])[0], txt = smartWrap(cut.text, 12), s0 = fitFontSize(txt, W, H, 0.086);
  return draw({ text: txt, font: f, size: s0, x: W / 2, y: H / 2, color: sc.fg, rot: -4, align: 'center' }) || makeBox(env.ctx, W * 0.2, H * 0.38, W * 0.6, H * 0.24);
}));

reg('layout', 'artPrismShardsLayout', basicLayout('Éclats Prismatiques Superposés', ['pop', 'glitch'], env => {
  const { W, H, sc, st, cut, draw } = env;
  const f = (cut.params && cut.params.font) || J.fontsOf(st, ['display'])[0], txt = smartWrap(cut.text, 12), s0 = fitFontSize(txt, W, H, 0.09);
  return draw({ text: txt, font: f, size: s0, x: W / 2, y: H * 0.5, color: sc.fg, align: 'center' }) || makeBox(env.ctx, W * 0.2, H * 0.38, W * 0.6, H * 0.24);
}));

reg('layout', 'artSonicCascade', basicLayout('Cascade Rythmique par Mots', ['pop', 'graphic'], env => {
  const { W, H, sc, st, cut, draw } = env;
  const words = String(cut.text || '').trim().split(/\s+/).filter(Boolean), f = (cut.params && cut.params.font) || J.fontsOf(st, ['display'])[0];
  if (words.length >= 2 && words.length <= 5) {
    const s0 = fitFontSize(words.reduce((a, b) => a.length > b.length ? a : b, ''), W, H, 0.072, 1), boxes = [];
    words.forEach((w, idx) => {
      const y = H * (0.3 + (idx / Math.max(1, words.length - 1)) * 0.4), x = W * (0.36 + (idx % 2) * 0.28);
      const b = draw({ text: w, font: f, size: s0, x, y, color: idx % 2 ? sc.accent : sc.fg, align: 'center', mi: idx * 1.4 });
      if (b) boxes.push(b);
    });
    if (boxes.length) return U(boxes);
    return makeBox(env.ctx, W * 0.2, H * 0.3, W * 0.6, H * 0.4);
  }
  return draw({ text: smartWrap(cut.text, 12), font: f, size: fitFontSize(cut.text, W, H, 0.084), x: W / 2, y: H / 2, color: sc.fg }) || makeBox(env.ctx, W * 0.2, H * 0.35, W * 0.6, H * 0.3);
}));

reg('layout', 'cinDiagonalPoster', basicLayout('Affiche Diagonale Dynamique', ['pop', 'graphic'], env => {
  const { W, H, sc, st, cut, draw } = env;
  const f = (cut.params && cut.params.font) || J.fontsOf(st, ['display'])[0], txt = smartWrap(cut.text, 12), s0 = fitFontSize(txt, W, H, 0.088);
  return draw({ text: txt, font: f, size: s0, x: W / 2, y: H / 2, color: sc.fg, rot: -6, align: 'center' }) || makeBox(env.ctx, W * 0.2, H * 0.35, W * 0.6, H * 0.3);
}));

reg('layout', 'cinVerticalPoemAxis', basicLayout('Stèle Verticale Poétique', ['calm', 'editorial'], env => {
  const { W, H, sc, st, cut, draw } = env;
  const f = (cut.params && cut.params.font) || J.fontsOf(st, ['serif', 'display'])[0], txt = smartWrap(cut.text, 10), s0 = fitFontSize(txt, W, H, 0.076);
  return draw({ text: txt, font: f, size: s0, x: W * 0.5, y: H * 0.5, color: sc.fg, align: 'center', lead: 1.25 }) || makeBox(env.ctx, W * 0.25, H * 0.3, W * 0.5, H * 0.4);
}));

reg('layout', 'cinStackedHeadline', basicLayout('Empilement Titre Cinéma', ['editorial', 'graphic'], env => {
  const { W, H, sc, st, cut, draw } = env;
  const f = (cut.params && cut.params.font) || J.fontsOf(st, ['display'])[0], txt = smartWrap(cut.text, 9), s0 = fitFontSize(txt, W, H, 0.095, 3);
  return draw({ text: txt, font: f, size: s0, x: W / 2, y: H * 0.5, color: sc.fg, align: 'center', lead: 0.96 }) || makeBox(env.ctx, W * 0.2, H * 0.3, W * 0.6, H * 0.4);
}));

reg('layout', 'cinDualContrastBand', basicLayout('Bandeau Contraste Double', ['editorial', 'pop'], env => {
  const { W, H, sc, st, cut, draw } = env;
  const f = (cut.params && cut.params.font) || J.fontsOf(st, ['display', 'serif'])[0], txt = smartWrap(cut.text, 15), s0 = fitFontSize(txt, W, H, 0.08);
  return draw({ text: txt, font: f, size: s0, x: W / 2, y: H * 0.5, color: sc.fg, align: 'center' }) || makeBox(env.ctx, W * 0.18, H * 0.38, W * 0.64, H * 0.24);
}));

/* ============================================================================
   3. ENTRANCES (18)
   ============================================================================ */
reg('enter', 'cinShutterFade', { name: 'Ouverture Obturateur Douce', tags: ['editorial', 'calm'], w: 1.15,
  apply(env, it, p) { const q = E.outCubic(p); it.alpha = (it.alpha ?? 1) * q; it.blur = (1 - q) * 8; it.sx *= 0.96 + 0.04 * q; it.sy *= 0.96 + 0.04 * q; } });

reg('enter', 'cinAnamorphicReveal', { name: 'Déploiement Anamorphique', tags: ['editorial', 'emotional'], w: 1.15,
  apply(env, it, p) { const q = E.outExpo(p); it.alpha = (it.alpha ?? 1) * clamp(q * 1.4, 0, 1); it.track = (it.track || 0) + (1 - q) * 0.28; it.blur = (1 - q) * 5; } });

reg('enter', 'cinCurtainPart', { name: 'Ouverture Rideau Scène', tags: ['calm', 'editorial'], w: 1.0,
  apply(env, it, p) { const q = E.outCubic(p); it.alpha = (it.alpha ?? 1) * q; it.y += (1 - q) * it.size * 0.45; } });

reg('enter', 'cinPrismAssemble', { name: 'Convergence Prismatique', tags: ['pop', 'graphic'], w: 1.05,
  apply(env, it, p) { const q = E.outBack(p, 1.3); it.alpha = (it.alpha ?? 1) * clamp(p * 2, 0, 1); it.sx *= q; it.sy *= q; } });

reg('enter', 'cinReelDropIn', { name: 'Chute Bobine Amortie', tags: ['pop', 'editorial'], w: 1.0,
  apply(env, it, p) { const q = E.outQuart(p); it.alpha = (it.alpha ?? 1) * clamp(p * 2.2, 0, 1); it.y -= (1 - q) * env.H * 0.12; } });

reg('enter', 'cinLetterTrackRise', { name: 'Élévation Lettre à Lettre', tags: ['editorial', 'calm'], w: 1.1,
  apply(env, it, p) {
    it.charFns.push((gi, g, N) => {
      const q = E.outCubic(clamp((p * (1 + N * 0.03) - gi * 0.03), 0, 1));
      return { dy: (1 - q) * it.size * 0.38, a: q };
    });
  } });

reg('enter', 'cinIrisSnapIn', { name: 'Claquement Optique Net', tags: ['pop', 'graphic'], w: 1.0,
  apply(env, it, p) { const q = E.outExpo(p); it.sx *= 1.32 - 0.32 * q; it.sy *= 1.32 - 0.32 * q; it.alpha = (it.alpha ?? 1) * clamp(p * 3, 0, 1); } });

reg('enter', 'cinBeatStaggerPop', { name: 'Apparition Cadencée par Lettre', tags: ['pop', 'graphic'], w: 1.05,
  apply(env, it, p) {
    it.charFns.push((gi, g, N) => {
      const q = E.outBack(clamp((p * (1 + N * 0.035) - gi * 0.035), 0, 1), 1.6);
      return { s: Math.max(0.01, q), a: clamp(q * 1.4, 0, 1) };
    });
  } });

reg('enter', 'artBrushWashIn', { name: 'Lavis Pinceau Progressif', tags: ['calm', 'emotional'], w: 1.1,
  apply(env, it, p) { const q = E.outSine(p); it.alpha = (it.alpha ?? 1) * q; it.blur = (1 - q) * 10; it.x -= (1 - q) * it.size * 0.25; } });

reg('enter', 'artGoldLeafUnfold', { name: 'Déploiement Feuille d’Or', tags: ['calm', 'editorial'], w: 1.1,
  apply(env, it, p) { const q = E.outCubic(p); it.alpha = (it.alpha ?? 1) * q; it.sx *= 0.85 + 0.15 * q; it.rot += (1 - q) * -2; } });

reg('enter', 'artSilkVeilLift', { name: 'Lever de Voile Soie', tags: ['editorial', 'calm'], w: 1.1,
  apply(env, it, p) { const q = E.outQuart(p); it.alpha = (it.alpha ?? 1) * q; it.y += (1 - q) * it.size * 0.3; it.blur = (1 - q) * 4; } });

reg('enter', 'artPrismSnapIn', { name: 'Verrouillage Prisme Vif', tags: ['pop', 'graphic'], w: 1.05,
  apply(env, it, p) { const q = E.outExpo(p); it.alpha = (it.alpha ?? 1) * clamp(p * 2.5, 0, 1); it.rot += (1 - q) * 6; it.sx *= 0.7 + 0.3 * q; it.sy *= 0.7 + 0.3 * q; } });

reg('enter', 'artHarmonicCascadeIn', { name: 'Cascade Harmonique par Glyphe', tags: ['pop', 'emotional'], w: 1.05,
  apply(env, it, p) {
    it.charFns.push((gi, g, N) => {
      const q = E.outCubic(clamp((p * (1 + N * 0.04) - gi * 0.04), 0, 1));
      return { dy: Math.sin((1 - q) * Math.PI) * it.size * 0.4, s: 0.7 + 0.3 * q, a: q };
    });
  } });

reg('enter', 'cinTiltUpFocus', { name: 'Redressement Mise au Point', tags: ['editorial', 'emotional'], w: 1.0,
  apply(env, it, p) { const q = E.outCubic(p); it.alpha = (it.alpha ?? 1) * q; it.rot += (1 - q) * 3.5; it.blur = (1 - q) * 6; } });

reg('enter', 'cinSliceAssemble', { name: 'Assemblage Glissé Horizontal', tags: ['graphic', 'editorial'], w: 0.95,
  apply(env, it, p) { const q = E.outExpo(p); it.alpha = (it.alpha ?? 1) * clamp(p * 2, 0, 1); it.x += (1 - q) * env.W * 0.08 * ((it.mi || 0) % 2 ? -1 : 1); } });

reg('enter', 'cinGlowMaterialize', { name: 'Matérialisation Lumineuse', tags: ['emotional', 'calm'], w: 1.05,
  apply(env, it, p) { const q = E.outQuad(p); it.alpha = (it.alpha ?? 1) * q; it.blur = (1 - q) * 14; } });

reg('enter', 'cinWhipBrakeIn', { name: 'Freinage Latéral Nerveux', tags: ['pop', 'glitch'], w: 0.95,
  apply(env, it, p) { const q = E.outExpo(p); it.alpha = (it.alpha ?? 1) * clamp(p * 3, 0, 1); it.x -= (1 - q) * env.W * 0.16; it.skew = (it.skew || 0) + (1 - q) * -12; } });

reg('enter', 'cinWaveUnroll', { name: 'Déroulement Ondulant', tags: ['calm', 'pop'], w: 0.95,
  apply(env, it, p) {
    it.charFns.push((gi, g, N) => {
      const q = E.outSine(clamp((p * (1 + N * 0.03) - gi * 0.03), 0, 1));
      return { rot: (1 - q) * -14, a: q, s: 0.8 + 0.2 * q };
    });
  } });

/* ============================================================================
   4. HOLDS (16)
   ============================================================================ */
reg('hold', 'cinCameraBreath', { name: 'Respiration Optique Subtile', tags: ['calm', 'editorial'], w: 1.15,
  apply(env, it, amt) { const k = 1 + 0.025 * Math.sin((env.t || 0) * 1.6) * amt; it.sx *= k; it.sy *= k; } });

reg('hold', 'cinLensDrift', { name: 'Dérive Lente Panavision', tags: ['calm', 'emotional'], w: 1.1,
  apply(env, it, amt) { const t = env.t || 0; it.x += Math.sin(t * 0.7) * env.W * 0.008 * amt; it.y += Math.cos(t * 0.5) * env.H * 0.006 * amt; } });

reg('hold', 'cinFilmJitter', { name: 'Grain Vivant 24ips', tags: ['editorial', 'glitch'], w: 0.9,
  apply(env, it, amt) { const f = Math.floor((env.t || 0) * 16); it.x += J.rs(f, 1) * 1.8 * amt; it.y += J.rs(f, 2) * 1.8 * amt; } });

reg('hold', 'cinPulseScale', { name: 'Pulsation Rythmique Beat', tags: ['pop', 'graphic'], w: 1.1,
  apply(env, it, amt) { const h = beatHit(env) * amt; const k = 1 + 0.055 * h; it.sx *= k; it.sy *= k; } });

reg('hold', 'cinKineticWave', { name: 'Onde Typographique Continue', tags: ['pop', 'calm'], w: 1.0,
  apply(env, it, amt) {
    const t = env.t || 0;
    it.charFns.push(gi => ({ dy: Math.sin(t * 3.2 + gi * 0.45) * it.size * 0.07 * amt }));
  } });

reg('hold', 'cinPrismOrbitHold', { name: 'Flottement Orbital Spatial', tags: ['editorial', 'pop'], w: 0.95,
  apply(env, it, amt) { const t = env.t || 0; it.x += Math.cos(t * 1.1) * it.size * 0.08 * amt; it.y += Math.sin(t * 1.1) * it.size * 0.05 * amt; } });

reg('hold', 'cinVerticalFloat', { name: 'Lévitation Aérienne', tags: ['calm', 'emotional'], w: 1.05,
  apply(env, it, amt) { it.y += Math.sin((env.t || 0) * 1.4 + (it.mi || 0)) * it.size * 0.09 * amt; } });

reg('hold', 'cinRotationalSway', { name: 'Balancement Doux', tags: ['calm', 'emotional'], w: 1.0,
  apply(env, it, amt) { it.rot += Math.sin((env.t || 0) * 1.1) * 1.8 * amt; } });

reg('hold', 'artChiaroscuroSway', { name: 'Mouvement Chiaroscuro', tags: ['calm', 'editorial'], w: 1.05,
  apply(env, it, amt) { const t = env.t || 0; it.x += Math.sin(t * 0.65) * it.size * 0.06 * amt; it.alpha = (it.alpha ?? 1) * (0.94 + 0.06 * Math.sin(t * 1.2)); } });

reg('hold', 'artWatercolorRipple', { name: 'Frémissement Aquarelle', tags: ['calm', 'emotional'], w: 1.0,
  apply(env, it, amt) {
    const t = env.t || 0;
    it.charFns.push(gi => ({ dy: Math.sin(t * 2 + gi * 0.6) * it.size * 0.045 * amt, rot: Math.cos(t * 1.5 + gi * 0.4) * 1.8 * amt }));
  } });

reg('hold', 'artSatinShimmer', { name: 'Miroitement Soie Satinée', tags: ['editorial', 'calm'], w: 1.05,
  apply(env, it, amt) { const s = 1 + 0.018 * Math.sin((env.t || 0) * 1.8) * amt; it.sx *= s; it.y += Math.cos((env.t || 0) * 1.1) * 2.5 * amt; } });

reg('hold', 'artEditorialFloat', { name: 'Suspension Éditoriale', tags: ['editorial', 'calm'], w: 1.05,
  apply(env, it, amt) { it.y += Math.sin((env.t || 0) * 0.95) * it.size * 0.06 * amt; } });

reg('hold', 'artBeatHarmonicOsc', { name: 'Oscillation Harmonique BPM', tags: ['pop', 'graphic'], w: 1.1,
  apply(env, it, amt) {
    const t = env.t || 0, h = beatHit(env);
    it.charFns.push(gi => ({ dy: Math.sin(t * 4 + gi * 0.5) * it.size * (0.04 + 0.05 * h) * amt, s: 1 + 0.04 * h * amt }));
  } });

reg('hold', 'artOpArtMoirePulse', { name: 'Vibration Optique Op-Art', tags: ['graphic', 'pop'], w: 1.0,
  apply(env, it, amt) { const b = Math.sin((env.t || 0) * 4.5) * amt; it.track = (it.track || 0) + 0.015 * b; it.skew = (it.skew || 0) + 1.4 * b; } });

reg('hold', 'cinBeatAccentGlow', { name: 'Respiration Éclatante Beat', tags: ['pop', 'emotional'], w: 0.95,
  apply(env, it, amt) { const k = 1 + 0.04 * beatHit(env) * amt; it.sx *= k; it.sy *= k; } });

reg('hold', 'cinSubtleSkewBreath', { name: 'Inclinaison Cinétique Douce', tags: ['graphic', 'editorial'], w: 0.9,
  apply(env, it, amt) { it.skew = (it.skew || 0) + Math.sin((env.t || 0) * 1.2) * 2.2 * amt; } });

/* ============================================================================
   5. EXITS (16)
   ============================================================================ */
reg('exit', 'cinReelFade', { name: 'Fondu Sortie Pellicule', tags: ['editorial', 'calm'], w: 1.15,
  apply(env, it, p) { const q = E.inCubic(p); it.alpha = (it.alpha ?? 1) * (1 - q); it.blur = (it.blur || 0) + q * 8; } });

reg('exit', 'cinShutterClose', { name: 'Fermeture Obturateur Sec', tags: ['editorial', 'graphic'], w: 1.1,
  apply(env, it, p) { const q = E.inExpo(p); it.sy *= Math.max(0.02, 1 - q); it.alpha = (it.alpha ?? 1) * (1 - q * 0.8); } });

reg('exit', 'cinWhipOut', { name: 'Éjection Fouettée Latérale', tags: ['pop', 'glitch'], w: 1.0,
  apply(env, it, p) { const q = E.inExpo(p); it.x += q * env.W * 0.22; it.skew = (it.skew || 0) + q * 12; it.alpha = (it.alpha ?? 1) * (1 - q); } });

reg('exit', 'cinPrismScatter', { name: 'Dispersion Prismatique Sortie', tags: ['pop', 'glitch'], w: 1.05,
  apply(env, it, p) {
    it.charFns.push(gi => {
      const q = E.inCubic(p);
      return { dx: J.rs(gi, 3) * it.size * 1.6 * q, dy: J.rs(gi, 7) * it.size * 1.2 * q, a: 1 - q, s: 1 + 0.3 * q };
    });
  } });

reg('exit', 'cinIrisShrinkOut', { name: 'Contraction Iris Finale', tags: ['editorial', 'pop'], w: 1.0,
  apply(env, it, p) { const q = E.inCubic(p); it.sx *= 1 - 0.65 * q; it.sy *= 1 - 0.65 * q; it.alpha = (it.alpha ?? 1) * (1 - q); } });

reg('exit', 'cinTrackDriftOut', { name: 'Écartement Espacement Sortie', tags: ['editorial', 'calm'], w: 1.05,
  apply(env, it, p) { const q = E.inQuad(p); it.track = (it.track || 0) + q * 0.35; it.alpha = (it.alpha ?? 1) * (1 - q); } });

reg('exit', 'cinSliceDropOut', { name: 'Chute Parallèle Vers le Bas', tags: ['pop', 'graphic'], w: 0.95,
  apply(env, it, p) { const q = E.inCubic(p); it.y += q * env.H * 0.16; it.alpha = (it.alpha ?? 1) * (1 - q); } });

reg('exit', 'cinBlurEvaporate', { name: 'Évaporation Brume Optique', tags: ['calm', 'emotional'], w: 1.1,
  apply(env, it, p) { const q = E.inQuad(p); it.blur = (it.blur || 0) + q * 16; it.y -= q * it.size * 0.25; it.alpha = (it.alpha ?? 1) * (1 - q); } });

reg('exit', 'artInkDissolve', { name: 'Dilution Encre dans l’Eau', tags: ['calm', 'emotional'], w: 1.1,
  apply(env, it, p) { const q = E.inSine(p); it.blur = (it.blur || 0) + q * 12; it.sx *= 1 + 0.08 * q; it.alpha = (it.alpha ?? 1) * (1 - q); } });

reg('exit', 'artParchmentFold', { name: 'Repli Parchemin Musée', tags: ['calm', 'editorial'], w: 1.0,
  apply(env, it, p) { const q = E.inCubic(p); it.sx *= Math.max(0.05, 1 - q); it.alpha = (it.alpha ?? 1) * (1 - q); } });

reg('exit', 'artRunwayCurtainOut', { name: 'Sortie Podium Couture', tags: ['editorial', 'calm'], w: 1.05,
  apply(env, it, p) { const q = E.inQuart(p); it.y -= q * it.size * 0.4; it.alpha = (it.alpha ?? 1) * (1 - q); } });

reg('exit', 'artPrismShatterOut', { name: 'Éclat de Verre Sortie', tags: ['pop', 'glitch'], w: 1.0,
  apply(env, it, p) { const q = E.inExpo(p); it.sx *= 1 + 0.35 * q; it.sy *= 1 + 0.35 * q; it.rot += q * 5; it.alpha = (it.alpha ?? 1) * (1 - q); } });

reg('exit', 'artSpectralFlyOut', { name: 'Envol Spectral Rapide', tags: ['pop', 'emotional'], w: 1.0,
  apply(env, it, p) {
    it.charFns.push((gi, g, N) => {
      const q = E.inCubic(clamp((p * (1 + N * 0.03) - gi * 0.03), 0, 1));
      return { dy: -q * it.size * 0.9, a: 1 - q };
    });
  } });

reg('exit', 'cinCurtainDrop', { name: 'Rideau Descendant Cinéma', tags: ['editorial', 'emotional'], w: 0.95,
  apply(env, it, p) { const q = E.inCubic(p); it.y += q * it.size * 0.45; it.alpha = (it.alpha ?? 1) * (1 - q); } });

reg('exit', 'cinHorizonCollapse', { name: 'Réduction Ligne Horizon', tags: ['editorial', 'graphic'], w: 0.95,
  apply(env, it, p) { const q = E.inExpo(p); it.sy *= Math.max(0.03, 1 - q); it.sx *= 1 + 0.18 * q; it.alpha = (it.alpha ?? 1) * (1 - q); } });

reg('exit', 'cinGlowBurnOut', { name: 'Extinction Luminescente', tags: ['emotional', 'calm'], w: 1.05,
  apply(env, it, p) { const q = E.inCubic(p); it.blur = (it.blur || 0) + q * 18; it.alpha = (it.alpha ?? 1) * (1 - q); } });
})();
