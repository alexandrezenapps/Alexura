import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';

const ROOT = process.cwd();
const readText = (relPath) => fs.readFileSync(path.join(ROOT, relPath), 'utf8');

function createMockGrad() {
  return { addColorStop() {} };
}

function createMockCanvas(width = 1280, height = 720) {
  const noop = () => {};
  const ctx = {
    canvas: null,
    fillStyle: '#ffffff',
    strokeStyle: '#ffffff',
    shadowColor: 'transparent',
    shadowBlur: 0,
    shadowOffsetX: 0,
    shadowOffsetY: 0,
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    miterLimit: 10,
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    filter: 'none',
    font: '600 48px sans-serif',
    textAlign: 'center',
    textBaseline: 'middle',
    save: noop,
    restore: noop,
    scale: noop,
    rotate: noop,
    translate: noop,
    transform: noop,
    setTransform: noop,
    resetTransform: noop,
    clearRect: noop,
    fillRect: noop,
    strokeRect: noop,
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    quadraticCurveTo: noop,
    bezierCurveTo: noop,
    arc: noop,
    arcTo: noop,
    ellipse: noop,
    rect: noop,
    roundRect: noop,
    fill: noop,
    stroke: noop,
    clip: noop,
    setLineDash: noop,
    getLineDash: () => [],
    fillText: noop,
    strokeText: noop,
    measureText: (txt) => ({ width: Math.max(12, String(txt || '').length * 22) }),
    createLinearGradient: createMockGrad,
    createRadialGradient: createMockGrad,
    createConicGradient: createMockGrad,
    createPattern: () => ({}),
    drawImage: noop,
    createImageData: (w = 16, h = 16) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
    getImageData: (x = 0, y = 0, w = 16, h = 16) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
    putImageData: noop,
  };
  const canvas = {
    width,
    height,
    getContext: () => ctx,
    cloneNode: () => createMockCanvas(width, height),
  };
  ctx.canvas = canvas;
  return { canvas, ctx };
}

function loadFullEngine() {
  const stubEl = () => ({
    value: '',
    textContent: '',
    innerHTML: '',
    checked: false,
    hidden: false,
    disabled: false,
    dataset: {},
    style: {},
    classList: { add: () => {}, remove: () => {}, toggle: () => {}, contains: () => false },
    addEventListener: () => {},
    setAttribute: () => {},
    getAttribute: () => null,
    querySelectorAll: () => [],
    querySelector: () => null,
    appendChild: () => {},
  });
  const doc = {
    documentElement: { lang: 'fr', style: {} },
    head: { appendChild: () => {} },
    body: { appendChild: () => {} },
    readyState: 'complete',
    createElement: (tag) => (tag === 'canvas' ? createMockCanvas(1280, 720).canvas : stubEl()),
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: () => {},
  };
  const { ctx } = createMockCanvas(1280, 720);
  const sandbox = {
    window: null,
    document: doc,
    navigator: { language: 'fr-FR' },
    location: { href: 'http://127.0.0.1:3000/' },
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    performance: { now: () => 1000 },
    Math,
    Number,
    String,
    Array,
    Object,
    Boolean,
    Promise,
    Set,
    Map,
    RegExp,
    Error,
    JSON,
    Float32Array,
    Uint8ClampedArray,
    Uint8Array,
    Intl,
    setTimeout,
    clearTimeout,
    console,
    FontFace: class { constructor() {} load() { return Promise.resolve(this); } },
  };
  sandbox.window = sandbox;

  const files = fs
    .readdirSync(path.join(ROOT, 'src'))
    .filter((f) => f.endsWith('.js') && f !== '12_ui.js')
    .sort();

  for (const file of files) {
    const code = readText(path.join('src', file));
    vm.runInNewContext(code, sandbox, { filename: `src/${file}` });
  }
  return { J: sandbox.J, mockCtx: ctx, mockCanvas: ctx.canvas };
}

test('48 new Google fonts and 48 new artistic styles are registered and wired into randomOk', () => {
  const { J } = loadFullEngine();
  const baseProj = J.defaultProject();

  const artFonts = Object.entries(J.FONTS).filter(([, f]) => f && f.artPool === true);
  assert.ok(artFonts.length >= 48, `Expected >= 48 artPool fonts, got ${artFonts.length}`);

  for (const [k] of artFonts) {
    assert.equal(J.randomOk(baseProj, 'font', k), true, `Font ${k} must be eligible in randomOk`);
  }

  assert.ok(Array.isArray(J.ART48_STYLE_KEYS), 'ART48_STYLE_KEYS must exist');
  assert.equal(J.ART48_STYLE_KEYS.length, 48, 'Expected exactly 48 art48 styles');

  for (const sk of J.ART48_STYLE_KEYS) {
    const st = J.STYLES[sk];
    assert.ok(st, `Missing style definition ${sk}`);
    assert.ok(J.STYLE_ORDER.includes(sk), `Style ${sk} missing from STYLE_ORDER`);
    assert.ok(J.BASE_STYLES.includes(sk), `Style ${sk} missing from BASE_STYLES`);
    assert.equal(J.randomOk(baseProj, 'style', sk), true, `Style ${sk} must pass randomOk`);

    for (const role of ['display', 'serif', 'body', 'mono']) {
      for (const fk of (st.fonts && st.fonts[role]) || []) {
        assert.ok(J.FONTS[fk], `Style ${sk} role ${role} references missing font key "${fk}"`);
      }
    }
  }
});

test('At least 200 new cinema & artistic effects exist in cinema200 across all 10 groups and execute cleanly on Canvas2D', () => {
  const { J, mockCtx } = loadFullEngine();
  const baseProj = J.defaultProject();

  assert.ok(J.BASE_PACKS.includes('art48'), 'BASE_PACKS must include art48');
  assert.ok(J.BASE_PACKS.includes('cinema200'), 'BASE_PACKS must include cinema200');

  let cinemaCount = 0;
  const perGroup = {};
  const sampleWords = [
    { text: 'Lumière', t0: 0, t1: 0.9 },
    { text: 'Éternelle', t0: 0.9, t1: 1.8 },
    { text: 'Cinéma', t0: 1.8, t1: 2.7 },
  ];
  const sampleStyle = J.STYLES.artAnamorphic70 || J.STYLES.noir;
  const sampleScheme = sampleStyle.schemes[0];
  const { canvas: canvasA } = createMockCanvas(1280, 720);
  const { canvas: canvasB } = createMockCanvas(1280, 720);
  const sampleBbox = { x0: 200, y0: 220, x1: 1080, y1: 500, cx: 640, cy: 360, boxes: [] };
  const sampleCut = { text: 'Lumière Éternelle Cinéma', lineText: 'Lumière Éternelle Cinéma', sub: 'Acte I', dur: 2.8, params: {} };
  const makeEnv = (p) => ({
    ctx: mockCtx,
    W: 1280,
    H: 720,
    t: 0.4 + p,
    lt: p * 2.0,
    pIn: p,
    pOut: 0,
    sc: sampleScheme,
    st: sampleStyle,
    S: 0.8,
    D: 0.8,
    B: 0.7,
    energy: 0.75,
    beat: { phase: p % 1, hit: 0.8 },
    cut: sampleCut,
    hideNo: false,
    hideTime: false,
    draw: () => sampleBbox,
    line: () => {},
    box: () => sampleBbox,
  });

  for (const g of J.GROUP_KEYS) {
    const reg = J.registry(g);
    const entries = Object.entries(reg).filter(([, def]) => def && def.pack === 'cinema200');
    perGroup[g] = entries.length;
    cinemaCount += entries.length;
    assert.ok(entries.length >= 16, `Expected >= 16 cinema200 entries in group "${g}", got ${entries.length}`);

    for (const [k, def] of entries) {
      assert.equal(J.randomOk(baseProj, g, k), true, `cinema200 effect ${g}.${k} must pass randomOk`);

      for (const p of [0.05, 0.35, 0.65, 0.95]) {
        const env = makeEnv(p);
        const it = {
          text: 'Lumière',
          size: 54,
          x: 640,
          y: 360,
          sx: 1,
          sy: 1,
          rot: 0,
          skew: 0,
          alpha: 1,
          fill: true,
          track: 0.05,
          mi: 0,
          charFns: [],
          post: null,
          pre: null,
        };
        if (g === 'cam' && typeof def.get === 'function') {
          const r = def.get(env, { amp: 0.03, dir: 1 });
          assert.equal(typeof r, 'object', `cam.${k} returned invalid frame`);
        } else if (g === 'fx' && typeof def.draw === 'function') {
          def.draw(mockCtx, { amp: 1, seed: 42 }, p, { cw: 1280, ch: 720, sc: sampleScheme, t: 0.4 + p, beat: 0.7 });
        } else if (g === 'trans' && typeof def.draw === 'function') {
          def.draw(mockCtx, canvasA, canvasB, p, { cw: 1280, ch: 720, sc: sampleScheme, t: 0.4 + p });
        } else if (g === 'bg' && typeof def.draw === 'function') {
          def.draw(env, { amp: 1, seed: 42 });
        } else if (g === 'decor' && typeof def.draw === 'function') {
          def.draw(env, sampleBbox, { amp: 1, seed: 42 });
        } else if (g === 'treat' && typeof def.apply === 'function') {
          def.apply(env, it);
          if (typeof it.pre === 'function') it.pre(env, it);
          if (typeof it.post === 'function') it.post(env, it, sampleBbox);
        } else if (g === 'layout' && typeof def.render === 'function') {
          const out = def.render(env);
          assert.ok(out, `layout.${k} should return a bounding box`);
        } else if ((g === 'enter' || g === 'hold' || g === 'exit') && typeof def.apply === 'function') {
          def.apply(env, it, g === 'hold' ? 0.85 : p);
          for (const fn of it.charFns) fn(0, 'L', 7);
        }
      }
    }
  }

  assert.ok(cinemaCount >= 200, `Expected >= 200 new cinema200 effects, got ${cinemaCount} (${JSON.stringify(perGroup)})`);
});

test('Random draw (J.omakase) and the 5 new artistic/cinema themes sample the new pools across draws', () => {
  const { J } = loadFullEngine();
  const baseProj = J.defaultProject();
  const newStyleSet = new Set(J.ART48_STYLE_KEYS);
  const newFontSet = new Set(Object.entries(J.FONTS).filter(([, f]) => f && f.artPool).map(([k]) => k));

  const newThemes = ['atelier35mm', 'beauxarts', 'clairObscur', 'cinetique8k', 'skills20'];
  for (const thId of newThemes) {
    assert.ok(J.THEMES[thId], `Theme ${thId} missing from J.THEMES`);
    let seed = 1337 + thId.length * 17;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0x100000000;
    };

    let hitNewStyle = false;
    let hitNewEffect = false;
    for (let i = 0; i < 6; i++) {
      const pick = J.omakase(baseProj, rnd, thId, { bpm: 118, energy: [0.6, 0.7] });
      assert.ok(J.STYLES[pick.style], `Invalid picked style ${pick.style}`);
      if (newStyleSet.has(pick.style)) hitNewStyle = true;
      for (const g of J.GROUP_KEYS) {
        const reg = J.registry(g);
        for (const [k, on] of Object.entries(pick.enabled[g] || {})) {
          if (on && reg[k] && reg[k].pack === 'cinema200') hitNewEffect = true;
        }
      }
    }
    assert.equal(hitNewStyle, true, `Theme ${thId} must sample art48 styles`);
    assert.equal(hitNewEffect, true, `Theme ${thId} must activate cinema200 effects`);
  }

  // General un-themed omakase also draws from the enriched 48-style / 48-font / 200+ effect pools
  let s2 = 9001;
  const rndGeneral = () => {
    s2 = (s2 * 1664525 + 1013904223) >>> 0;
    return s2 / 0x100000000;
  };
  let genFontHit = false;
  let genEffectHit = false;
  for (let i = 0; i < 18; i++) {
    const pick = J.omakase(baseProj, rndGeneral, null, null);
    for (const val of Object.values(pick.fonts || {})) {
      if (typeof val === 'string' && newFontSet.has(val)) genFontHit = true;
      if (Array.isArray(val) && val.some((fk) => newFontSet.has(fk))) genFontHit = true;
    }
    for (const g of J.GROUP_KEYS) {
      const reg = J.registry(g);
      for (const [k, on] of Object.entries(pick.enabled[g] || {})) {
        if (on && reg[k] && reg[k].pack === 'cinema200') genEffectHit = true;
      }
    }
  }
  assert.equal(genFontHit, true, 'General omakase random draw must sample the new 48 Google fonts');
  assert.equal(genEffectHit, true, 'General omakase random draw must enable cinema200 effects');
});

test('Rebuilt HTML editions include all 5 new themes and the 20 Master Skills atelier bar', () => {
  for (const rel of ['index.html', 'fr/index.html', 'en/index.html']) {
    const html = readText(rel);
    for (const thId of ['atelier35mm', 'beauxarts', 'clairObscur', 'cinetique8k', 'skills20']) {
      assert.match(html, new RegExp(`option value="${thId}"`), `${rel} missing option for theme ${thId}`);
    }
    assert.match(html, /id="skillsThemeBar"/, `${rel} missing #skillsThemeBar`);
    assert.match(html, /id="skillsThemeProof"/, `${rel} missing #skillsThemeProof`);
    assert.match(html, /id="btnOpenSkillsFromTheme"/, `${rel} missing #btnOpenSkillsFromTheme`);
  }
});

test('Every registered layout implements plan/fits/render and full J.plan + Renderer.frame succeed end-to-end', () => {
  const { J, mockCtx } = loadFullEngine();
  const renderer = new J.Renderer();

  for (const [k, def] of Object.entries(J.LAYOUTS)) {
    assert.equal(typeof def.plan, 'function', `Layout ${k} missing .plan(rng, cut, st)`);
    assert.equal(typeof def.fits, 'function', `Layout ${k} missing .fits(n)`);
    assert.equal(typeof def.render, 'function', `Layout ${k} missing .render(env)`);
  }

  // 1. Default project boot path (replan() -> J.plan())
  const baseProj = J.defaultProject();
  const basePlan = J.plan(baseProj, null);
  assert.ok(basePlan && basePlan.W > 0 && basePlan.H > 0, 'Default J.plan must return valid dimensions');
  assert.ok(Array.isArray(basePlan.cuts) && basePlan.cuts.length > 0, 'Default J.plan must emit cuts');
  const firstCut = basePlan.cuts.find((c) => c.line >= 0) || basePlan.cuts[0];
  renderer.frame(mockCtx, basePlan, firstCut.start + Math.min(0.4, firstCut.dur * 0.5), { scale: 1 });

  // 2. Center-free splitCut + forced style / theme planning across all 5 new themes
  for (const [idx, thId] of ['atelier35mm', 'beauxarts', 'clairObscur', 'cinetique8k', 'skills20'].entries()) {
    const proj = Object.assign(J.defaultProject(), {
      themeId: thId,
      centerFree: idx % 2 === 1,
      style: J.ART48_STYLE_KEYS[idx * 8],
    });
    const pick = J.omakase(proj, () => 0.42 + idx * 0.09, thId, { bpm: 124, energy: [0.7, 0.7] });
    Object.assign(proj, pick);
    const plan = J.plan(proj, null);
    assert.ok(plan && plan.cuts.length > 0, `J.plan failed for theme ${thId}`);
    const cut = plan.cuts.find((c) => c.line >= 0) || plan.cuts[0];
    renderer.frame(mockCtx, plan, cut.start + cut.dur * 0.5, { scale: 1 });
  }

  // 3. Every cinema200 layout via full J.plan override + J.previewPlan + Renderer.frame
  const cinemaLayouts = Object.entries(J.LAYOUTS)
    .filter(([, def]) => def && def.pack === 'cinema200')
    .map(([k]) => k);
  assert.equal(cinemaLayouts.length, 18, 'Expected 18 cinema200 layouts');

  for (const lk of cinemaLayouts) {
    const proj = Object.assign(J.defaultProject(), {
      lyrics: '0:00.50 Lumière éternelle sur scène\n0:03.20 Nocturne doré sans fin',
      overrides: { 0: { layout: lk }, 1: { layout: lk } },
    });
    const plan = J.plan(proj, null);
    assert.ok(plan.cuts.some((c) => c.layout === lk), `J.plan did not apply forced layout ${lk}`);
    const c = plan.cuts.find((x) => x.layout === lk);
    renderer.frame(mockCtx, plan, c.start + c.dur * 0.5, { scale: 1 });

    const pPlan = J.previewPlan(proj, 'layout', lk);
    assert.ok(pPlan && pPlan.cuts.length > 0, `J.previewPlan failed for layout ${lk}`);
    renderer.frame(mockCtx, pPlan, pPlan.cuts[0].start + 1.0, { scale: 1 });
  }

  // 4. Verify UI null-plan guards in sizeViewport / draw / updateTimeUI
  const uiSrc = readText('src/12_ui.js');
  assert.match(uiSrc, /function sizeViewport\(\)\s*\{\s*const vp = \$\('viewport'\), c = \$\('view'\);\s*if \(!vp \|\| !c \|\| !S\.plan\) return;/);
  assert.match(uiSrc, /function draw\(\)\s*\{\s*if \(!S\.plan \|\| !S\.renderer\) return;/);
  assert.match(uiSrc, /function updateTimeUI\(\)\s*\{\s*if \(!S\.plan\) return;/);
});
