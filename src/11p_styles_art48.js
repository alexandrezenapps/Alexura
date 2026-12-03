/* ============================================================================
   ALEXURA STUDIO — 11p_styles_art48.js
   48 Artistic & Cinematic Styles (4 collections × 12) for Random Draw & Themes:
   - cinema35  (12): 35mm / 70mm / Anamorphic / Chiaroscuro / Film Lab
   - fineart   (12): Beaux-Arts / Baroque / Impressionism / Ukiyo-e / Brutalism
   - couture   (12): Haute Couture / Luxury Editorial / Swiss Typography
   - kineticart(12): Kinetic Sculpture / Prismatic / Laser Stage / Op-Art
   ============================================================================ */
(() => {
'use strict';

if (!J || !J.STYLES) return;

const PROFILES = {
  cinema35: {
    moods: ['emotional', 'editorial'],
    texture: { grain: 0.72, paper: 0.08, scan: 0.12 },
    ghost: 0.58,
    glow: 1.48,
    bias: {
      layout: { cinAnamorphicSplit: 2.4, cinLetterboxPoem: 2.3, splitScreen: 2.0, lowerThird: 2.1, depthStack: 1.9, frameBox: 1.8 },
      enter: { cinShutterFade: 2.4, cinAnamorphicReveal: 2.3, trackIn: 2.0, blurStagger: 1.9, shutter: 1.8 },
      exit: { cinReelFade: 2.4, cinShutterClose: 2.2, dissolve: 2.0, sweepCover: 1.8 },
      hold: { cinCameraBreath: 2.4, cinLensDrift: 2.2, breathe: 1.9, xkFocusBreath: 1.8 },
      treat: { cinSilverHalide: 2.5, cinAnamorphicHalo: 2.4, softShadow: 2.0, glow: 1.8, wide: 1.8 },
      bg: { cinAnamorphicBeam: 2.6, cinVolumetricMist: 2.4, cinFilmGateGrain: 2.3, letterbox: 2.0, spotlight: 1.9 },
      cam: { cinAnamorphicTrack: 2.6, cinSlowDolly: 2.4, cinHandheldBreath: 2.0, dollyIn: 1.8 },
      fx: { cin35mmHalation: 2.6, cinAnamorphicFlare: 2.5, cinGateWeave: 2.2, lightSweep: 1.8 },
      trans: { cinAnamorphicWipe: 2.6, cinCelluloidBurn: 2.4, cinApertureIris: 2.2, irisOpen: 1.8 },
    },
    decor: { cinFilmSprockets: 2.5, cinTimecodeLeader: 2.4, cinCrosshairLens: 2.1, cropMarks: 1.9 },
  },
  fineart: {
    moods: ['calm', 'emotional', 'editorial'],
    texture: { grain: 0.45, paper: 0.78, scan: 0 },
    ghost: 0.42,
    glow: 0.92,
    bias: {
      layout: { artMuseumPlacard: 2.5, artGalleryArch: 2.4, artTriptychCanvas: 2.3, frameBox: 2.0, vcols: 1.9 },
      enter: { artBrushWashIn: 2.5, artGoldLeafUnfold: 2.4, fadeStagger: 2.0, riseMask: 1.9 },
      exit: { artInkDissolve: 2.5, artParchmentFold: 2.3, dissolve: 2.0, drift: 1.8 },
      hold: { artChiaroscuroSway: 2.4, artWatercolorRipple: 2.3, breathe: 1.9, drift: 1.8 },
      treat: { artGoldLeafFoil: 2.6, artEngravingHatch: 2.4, artImpastoStroke: 2.3, softShadow: 1.9 },
      bg: { artChiaroscuroOil: 2.6, artMuseumArchBg: 2.5, artInkWashHorizon: 2.4, spotlight: 1.9 },
      cam: { artGalleryGlide: 2.5, artTableauTilt: 2.3, xqLongLens: 1.9, panL: 1.7 },
      fx: { artOilVarnishGlaze: 2.5, artGildedDustMotes: 2.4, artRisoPaperGrain: 2.2 },
      trans: { artGalleryCurtain: 2.5, artPigmentWashTrans: 2.4, xqSoftSweep: 2.0 },
    },
    decor: { artGildedCornerFiligree: 2.6, artMuseumFrameMatte: 2.5, artCalligraphicStroke: 2.3 },
  },
  couture: {
    moods: ['editorial', 'graphic', 'calm'],
    texture: { grain: 0.24, paper: 0.32, scan: 0 },
    ghost: 0.48,
    glow: 1.05,
    bias: {
      layout: { artEditorialSpread: 2.6, artSwissAsymmetric: 2.4, splitScreen: 2.1, vcols: 2.0, lowerThird: 2.0 },
      enter: { artSilkVeilLift: 2.5, cinAnamorphicReveal: 2.2, trackIn: 2.1, wipe: 1.9 },
      exit: { artRunwayCurtainOut: 2.5, trackOutWide: 2.1, dissolve: 1.9 },
      hold: { artSatinShimmer: 2.4, artEditorialFloat: 2.3, breathe: 1.9, still: 1.7 },
      treat: { artChampagneBevel: 2.6, artVelvetEmbossed: 2.4, wide: 2.0, outlineFill: 1.8 },
      bg: { artRunwaySpotGrid: 2.6, artSilkPleatsBg: 2.4, borderFrame: 2.1, spotlight: 2.0 },
      cam: { artRunwayDolly: 2.5, artEditorialDrift: 2.3, dollyIn: 1.8, panR: 1.8 },
      fx: { artPearlDiffuseBloom: 2.5, artDiamondCaustics: 2.3, lightSweep: 2.0 },
      trans: { artSilkFoldWipe: 2.5, artMagazineSpreadFlip: 2.4, wipe: 1.9 },
    },
    decor: { artAtelierRulerTicks: 2.6, artCoutureMonogram: 2.4, cropMarks: 2.1 },
  },
  kineticart: {
    moods: ['pop', 'graphic', 'glitch'],
    texture: { grain: 0.28, paper: 0.05, scan: 0.18 },
    ghost: 1.25,
    glow: 1.62,
    bias: {
      layout: { artKineticOrbit: 2.5, artPrismShardsLayout: 2.4, artSonicCascade: 2.3, diag: 2.1, perspective: 2.0 },
      enter: { artPrismSnapIn: 2.5, artHarmonicCascadeIn: 2.4, knWordSpin: 2.1, fold: 2.0 },
      exit: { artPrismShatterOut: 2.5, artSpectralFlyOut: 2.3, foldOut: 2.0, zoomThrough: 1.9 },
      hold: { artBeatHarmonicOsc: 2.6, artOpArtMoirePulse: 2.4, xkParallax: 2.1, kzSlinky: 2.0 },
      treat: { artPrismaticSplit: 2.6, artLaserNeonRim: 2.5, extrude: 2.1, doubleOutline: 2.0 },
      bg: { artPrismaticRayField: 2.6, artLaserStageMatrix: 2.5, artOpArtWaveGrid: 2.4, squareTunnel: 2.0 },
      cam: { artKineticPendulum: 2.5, artBeatSnapZoom: 2.4, barrelRoll: 2.0, dutch: 1.9 },
      fx: { artPrismaticChromaBurst: 2.6, artLaserScanPrism: 2.5, chroma: 2.1, perspectiveTilt: 2.0 },
      trans: { artPrismaticRefract: 2.6, artKineticShutterSpin: 2.4, cubeTurn: 2.0 },
    },
    decor: { artAudioSpectrumArc: 2.6, artKineticCompass: 2.4, artPrismaticReticle: 2.3 },
  },
};

const ART48_DEFS = {
  /* ==================== 1. CINEMA 35MM & GRAND ECRAN (12) ==================== */
  artAnamorphic70: {
    cat: 'cinema35', name: 'Anamorphique 70mm',
    desc: 'Format Panavision large, saphir profond, reflets bleutés et ambre pellicule.',
    schemes: [
      { bg: '#070A12', fg: '#F4F1EA', sub: '#9FB0C9', accent: '#4FA8FF', accent2: '#F59E0B', ink: '#0F172A', dim: '#111827', ghostA: '#38BDF8', ghostB: '#FB923C', grad: ['#070A12', '#111C33'] },
      { bg: '#0C0F14', fg: '#FAF6EE', sub: '#9CA3AF', accent: '#60A5FA', accent2: '#FBBF24', ink: '#1E293B', dim: '#171E2E', ghostA: '#3B82F6', ghostB: '#F59E0B' },
    ],
    fonts: { display: ['cin_cormorant_sc', 'cin_cinzel_dec', 'cin_forum'], serif: ['cin_cormorant_gar', 'cin_spectral'], body: ['knt_plus_jakarta', 'gothic_bold'], mono: ['knt_azeret_mono', 'mono'] },
  },
  artTechnicolor3Strip: {
    cat: 'cinema35', name: 'Technicolor 3-Bandes',
    desc: 'Riche saturation Kodak classique — vermillon rubis, bleu paon et crème chaleureux.',
    schemes: [
      { bg: '#150B0E', fg: '#FFF6E8', sub: '#E2C6B0', accent: '#E63946', accent2: '#00B4D8', ink: '#2B1117', dim: '#241418', ghostA: '#FF4D6D', ghostB: '#22D3EE', grad: ['#150B0E', '#2B151B'] },
      { bg: '#1B140C', fg: '#FFF8EC', sub: '#D6BFA2', accent: '#D97706', accent2: '#06B6D4', ink: '#3B2814', dim: '#291E12', ghostA: '#EF4444', ghostB: '#38BDF8' },
    ],
    fonts: { display: ['am_limelight', 'am_poiret', 'cin_cinzel_dec'], serif: ['cin_baskerville', 'cin_spectral'], body: ['am_outfit', 'gothic_bold'], mono: ['knt_kode_mono', 'mono'] },
  },
  artChiaroscuroFilm: {
    cat: 'cinema35', name: 'Clair-Obscur Argentique',
    desc: 'Contraste sculptural façon Caravage et film noir européen sur noir velours.',
    schemes: [
      { bg: '#050506', fg: '#F7F3EA', sub: '#9A9284', accent: '#D8B467', accent2: '#F4F4F5', ink: '#171512', dim: '#11100E', ghostA: '#EAB308', ghostB: '#94A3B8', grad: ['#050506', '#16130E'] },
      { bg: '#11100F', fg: '#FAF5EB', sub: '#A8A095', accent: '#E5C17B', accent2: '#B91C1C', ink: '#221E19', dim: '#1A1816', ghostA: '#F59E0B', ghostB: '#CBD5E1' },
    ],
    fonts: { display: ['cin_cormorant_gar', 'cin_cormorant_sc', 'cin_aboreto'], serif: ['cal_cormorant_inf', 'gal_federo'], body: ['gal_tenorsans', 'gothic_bold'], mono: ['knt_kode_mono', 'mono'] },
  },
  artBleachBypass: {
    cat: 'cinema35', name: 'Traitement Sans Blanchiment',
    desc: 'Grains argentiques durs, teintes d’acier désaturées et halation chrome.',
    schemes: [
      { bg: '#14171A', fg: '#EAEEF2', sub: '#8F9AA3', accent: '#C5D1DC', accent2: '#B45309', ink: '#23282E', dim: '#1D2126', ghostA: '#64748B', ghostB: '#D97706' },
      { bg: '#0D1012', fg: '#E2E8F0', sub: '#7C8792', accent: '#93C5FD', accent2: '#A3A3A3', ink: '#1E2429', dim: '#161A1E', ghostA: '#38BDF8', ghostB: '#E11D48' },
    ],
    fonts: { display: ['am_bebas', 'am_oswald', 'cin_rozha'], serif: ['gal_bellefair', 'cin_baskerville'], body: ['knt_manrope', 'gothic_bold'], mono: ['knt_azeret_mono', 'mono'] },
  },
  artGodardNouvelle: {
    cat: 'cinema35', name: 'Nouvelle Vague 1965',
    desc: 'Intertitres tranchants rouge carmin, blanc papier glacé et bleu cobalt.',
    schemes: [
      { bg: '#F4F1EA', fg: '#111216', sub: '#4E545E', accent: '#DC2626', accent2: '#1D4ED8', ink: '#111216', dim: '#E4DFD4', ghostA: '#EF4444', ghostB: '#2563EB' },
      { bg: '#0E172A', fg: '#FAF8F5', sub: '#9EB1CC', accent: '#EF4444', accent2: '#FACC15', ink: '#1E293B', dim: '#17223B', ghostA: '#F43F5E', ghostB: '#38BDF8' },
    ],
    fonts: { display: ['am_bodoni', 'am_poiret', 'knt_archivo_nar'], serif: ['gal_playfair_sc', 'gal_oranienbaum'], body: ['gal_tenorsans', 'gothic_bold'], mono: ['knt_kode_mono', 'mono'] },
  },
  artKubrickSymmetry: {
    cat: 'cinema35', name: 'Symétrie Perspective',
    desc: 'Point de fuite central monumental, rouge écarlate, ivoire clinique et laiton.',
    schemes: [
      { bg: '#0F0709', fg: '#FAF5EF', sub: '#C7AEB3', accent: '#E11D48', accent2: '#EAB308', ink: '#291016', dim: '#1C0D11', ghostA: '#FB7185', ghostB: '#38BDF8', grad: ['#0F0709', '#250D12'] },
      { bg: '#EBE6DC', fg: '#141210', sub: '#5B534A', accent: '#B91C1C', accent2: '#1E3A8A', ink: '#141210', dim: '#DBD4C7', ghostA: '#DC2626', ghostB: '#2563EB' },
    ],
    fonts: { display: ['cin_cinzel_dec', 'knt_julius', 'am_big_shoulders'], serif: ['cin_cormorant_sc', 'cin_marcellus'], body: ['knt_dm_sans', 'gothic_bold'], mono: ['knt_azeret_mono', 'mono'] },
  },
  artNeonNoirRain: {
    cat: 'cinema35', name: 'Néon Noir Pluie',
    desc: 'Asphalte mouillé, reflets cyan électrique et magenta cinéma nocturne.',
    schemes: [
      { bg: '#060811', fg: '#F0F7FF', sub: '#8EA5C4', accent: '#06B6D4', accent2: '#F43F5E', ink: '#0F172A', dim: '#0C1222', ghostA: '#22D3EE', ghostB: '#EC4899', grad: ['#060811', '#140C24'] },
      { bg: '#0A0D16', fg: '#FDF2F8', sub: '#A3A8C3', accent: '#EC4899', accent2: '#38BDF8', ink: '#1D1830', dim: '#121726', ghostA: '#F472B6', ghostB: '#0EA5E9' },
    ],
    fonts: { display: ['knt_epilogue', 'am_bebas', 'knt_lexend_tera'], serif: ['cin_cormorant_gar', 'cin_prata'], body: ['knt_plus_jakarta', 'gothic_bold'], mono: ['knt_azeret_mono', 'mono'] },
  },
  artImaxOchre: {
    cat: 'cinema35', name: 'Ocre Monumental 65mm',
    desc: 'Dunes solaires, bronze brûlé, poussière dorée et profondeur grand angle.',
    schemes: [
      { bg: '#160E07', fg: '#FDF4E3', sub: '#CBB18D', accent: '#F59E0B', accent2: '#EA580C', ink: '#2B1B0D', dim: '#21150B', ghostA: '#FBBF24', ghostB: '#FB923C', grad: ['#160E07', '#2E1C0D'] },
      { bg: '#26170A', fg: '#FFF7EA', sub: '#D7BEA0', accent: '#FBBF24', accent2: '#38BDF8', ink: '#3B2410', dim: '#311E0D', ghostA: '#F59E0B', ghostB: '#F97316' },
    ],
    fonts: { display: ['cin_forum', 'cin_cormorant_sc', 'cin_marcellus'], serif: ['cin_baskerville', 'cin_spectral'], body: ['knt_manrope', 'gothic_bold'], mono: ['knt_kode_mono', 'mono'] },
  },
  artSilverGelatin: {
    cat: 'cinema35', name: 'Gélatine Argentique',
    desc: 'Monochrome pur salle noire, blancs nacrés, noirs veloutés et halation subtile.',
    schemes: [
      { bg: '#0A0A0C', fg: '#FAFAFA', sub: '#A1A1AA', accent: '#E4E4E7', accent2: '#71717A', ink: '#18181B', dim: '#141417', ghostA: '#D4D4D8', ghostB: '#52525B' },
      { bg: '#F4F4F5', fg: '#09090B', sub: '#52525B', accent: '#18181B', accent2: '#71717A', ink: '#09090B', dim: '#E4E4E7', ghostA: '#3F3F46', ghostB: '#A1A1AA' },
    ],
    fonts: { display: ['gal_italiana', 'gal_gilda', 'am_bodoni'], serif: ['gal_bellefair', 'cin_yeseva'], body: ['knt_dm_sans', 'gothic_bold'], mono: ['knt_kode_mono', 'mono'] },
  },
  artGoldenHourFilm: {
    cat: 'cinema35', name: 'Heure Dorée Pellicule',
    desc: 'Lumière rasante 16mm chaude, miel ambré, sauge douce et contre-jour soyeux.',
    schemes: [
      { bg: '#1D140E', fg: '#FFF6E9', sub: '#D6BBA1', accent: '#F6AD55', accent2: '#F687B3', ink: '#322217', dim: '#271B13', ghostA: '#FBBF24', ghostB: '#FB7185', grad: ['#1D140E', '#332014'] },
      { bg: '#F8EFE2', fg: '#261810', sub: '#735847', accent: '#C2410C', accent2: '#0F766E', ink: '#261810', dim: '#ECDFCE', ghostA: '#EA580C', ghostB: '#14B8A6' },
    ],
    fonts: { display: ['cin_fraunces', 'cin_cormorant_gar', 'cal_sacramento'], serif: ['gal_lustria', 'cin_spectral'], body: ['knt_plus_jakarta', 'gothic_bold'], mono: ['knt_kode_mono', 'mono'] },
  },
  artVelvetGiallo: {
    cat: 'cinema35', name: 'Giallo Velours 1974',
    desc: 'Psychédélisme italien — pourpre profond, jaune safran et magenta théâtral.',
    schemes: [
      { bg: '#120714', fg: '#FFF5FA', sub: '#C79EC4', accent: '#FACC15', accent2: '#E11D48', ink: '#261029', dim: '#1C0B1F', ghostA: '#EC4899', ghostB: '#FDE047', grad: ['#120714', '#2A0F2E'] },
      { bg: '#1B0B10', fg: '#FFF2F4', sub: '#D4A5B0', accent: '#FB7185', accent2: '#FBBF24', ink: '#31141C', dim: '#260F16', ghostA: '#F43F5E', ghostB: '#A855F7' },
    ],
    fonts: { display: ['am_limelight', 'cin_yeseva', 'cin_prata'], serif: ['gal_vidaloka', 'cin_cormorant_sc'], body: ['am_outfit', 'gothic_bold'], mono: ['knt_azeret_mono', 'mono'] },
  },
  artWidescreenCyan: {
    cat: 'cinema35', name: 'Scope Nuit Polaire',
    desc: 'Bleu nuit arctique, lueur glacier et cyan anamorphique haute définition.',
    schemes: [
      { bg: '#040C14', fg: '#ECFEFF', sub: '#87B5C9', accent: '#22D3EE', accent2: '#A5F3FC', ink: '#0A1D2E', dim: '#071522', ghostA: '#06B6D4', ghostB: '#6366F1', grad: ['#040C14', '#0B2236'] },
      { bg: '#0A1622', fg: '#F0F9FF', sub: '#93B4CE', accent: '#38BDF8', accent2: '#F472B6', ink: '#142B42', dim: '#0F2031', ghostA: '#0EA5E9', ghostB: '#818CF8' },
    ],
    fonts: { display: ['am_barlow_cond', 'am_oswald', 'cin_forum'], serif: ['cin_cormorant_gar', 'cin_spectral'], body: ['knt_manrope', 'gothic_bold'], mono: ['knt_kode_mono', 'mono'] },
  },

  /* ==================== 2. BEAUX-ARTS & MUSEE (12) ==================== */
  artBaroqueGoldLeaf: {
    cat: 'fineart', name: 'Baroque Feuille d’Or',
    desc: 'Dorure à la feuille sur ébène patiné et pourpre de Venise, dignité muséale.',
    schemes: [
      { bg: '#110D0A', fg: '#FAF1DC', sub: '#C4AF86', accent: '#E5B94E', accent2: '#B91C1C', ink: '#241B14', dim: '#1B140F', ghostA: '#FBBF24', ghostB: '#DC2626', grad: ['#110D0A', '#241B13'] },
      { bg: '#1D1114', fg: '#FDF5E6', sub: '#CEB4B0', accent: '#F3C969', accent2: '#F59E0B', ink: '#311D22', dim: '#26171B', ghostA: '#D97706', ghostB: '#FB7185' },
    ],
    fonts: { display: ['cin_cinzel_dec', 'gal_alegreya_sc', 'cin_cormorant_sc'], serif: ['cin_cormorant_gar', 'cal_cormorant_inf'], body: ['cin_baskerville', 'mincho'], mono: ['knt_kode_mono', 'mono'] },
  },
  artImpressionistMist: {
    cat: 'fineart', name: 'Brume Impressionniste',
    desc: 'Pastel Monet à l’aube — lin doux, bleu lavande, vert nénuphar et rose poudré.',
    schemes: [
      { bg: '#EAEFF4', fg: '#1F2A37', sub: '#5A6B7D', accent: '#3B6E8C', accent2: '#D97757', ink: '#1F2A37', dim: '#DCE3EC', ghostA: '#60A5FA', ghostB: '#F472B6' },
      { bg: '#1B2531', fg: '#F4F7FA', sub: '#A3B4C6', accent: '#93C5FD', accent2: '#F9A8D4', ink: '#293748', dim: '#222E3D', ghostA: '#60A5FA', ghostB: '#A7F3D0' },
    ],
    fonts: { display: ['cal_cormorant_inf', 'cin_fraunces', 'cal_parisienne'], serif: ['cin_spectral', 'gal_viaoda'], body: ['knt_plus_jakarta', 'gothic_bold'], mono: ['mono', 'knt_kode_mono'] },
  },
  artSumieVermilion: {
    cat: 'fineart', name: 'Encre Sumi & Vermillon',
    desc: 'Papier washi brut, encre de Chine profonde et sceau rouge vermillon.',
    schemes: [
      { bg: '#F2EDE2', fg: '#171513', sub: '#645D53', accent: '#C8281D', accent2: '#8B5E34', ink: '#171513', dim: '#E5DEC9', ghostA: '#DC2626', ghostB: '#57534E' },
      { bg: '#151412', fg: '#F3EEE3', sub: '#A8A095', accent: '#EF4444', accent2: '#D97706', ink: '#24221F', dim: '#1C1B18', ghostA: '#DC2626', ghostB: '#E5E7EB' },
    ],
    fonts: { display: ['cal_kaisei_dec', 'cal_zen_maru', 'cal_tangerine'], serif: ['gal_bellefair', 'cin_spectral'], body: ['mincho', 'knt_manrope'], mono: ['knt_kode_mono', 'mono'] },
  },
  artArtDecoGatsby: {
    cat: 'fineart', name: 'Art Déco 1925',
    desc: 'Géométrie dorée sur obsidienne laquée, éventails symétriques et cuivre.',
    schemes: [
      { bg: '#0A0D10', fg: '#F9F2E2', sub: '#B5A888', accent: '#D4AF37', accent2: '#2DD4BF', ink: '#171D24', dim: '#11161C', ghostA: '#FACC15', ghostB: '#14B8A6', grad: ['#0A0D10', '#161E26'] },
      { bg: '#0B1D1B', fg: '#FAF4E6', sub: '#9EBDB8', accent: '#EAB308', accent2: '#FDE68A', ink: '#14312E', dim: '#102724', ghostA: '#FBBF24', ghostB: '#2DD4BF' },
    ],
    fonts: { display: ['am_poiret', 'am_limelight', 'cin_cinzel_dec'], serif: ['cin_marcellus', 'gal_federo'], body: ['gal_tenorsans', 'gothic_bold'], mono: ['knt_azeret_mono', 'mono'] },
  },
  artUkiyoeWoodblock: {
    cat: 'fineart', name: 'Gravure Ukiyo-e',
    desc: 'Bleu de Prusse Hokusai, papier mûrier antique et corail gravé sur bois.',
    schemes: [
      { bg: '#EFE7D6', fg: '#142336', sub: '#4D5F75', accent: '#D1493B', accent2: '#1E4E79', ink: '#142336', dim: '#E0D5BE', ghostA: '#E11D48', ghostB: '#0284C7' },
      { bg: '#0F2238', fg: '#F6EFE0', sub: '#A3B6CC', accent: '#F26B5B', accent2: '#FBBF24', ink: '#193556', dim: '#142C47', ghostA: '#FB7185', ghostB: '#38BDF8' },
    ],
    fonts: { display: ['cal_kaisei_dec', 'cal_yusei', 'cin_forum'], serif: ['cal_hachi_maru', 'cin_cormorant_gar'], body: ['mincho', 'knt_plus_jakarta'], mono: ['knt_kode_mono', 'mono'] },
  },
  artFrescoMarble: {
    cat: 'fineart', name: 'Fresque & Marbre Blanc',
    desc: 'Pierre de Carrare veinée, graphite statuaire et bleu lapis-lazuli.',
    schemes: [
      { bg: '#F4F2EE', fg: '#1C1D20', sub: '#6A6C72', accent: '#1D4ED8', accent2: '#B45309', ink: '#1C1D20', dim: '#E5E2DC', ghostA: '#3B82F6', ghostB: '#D97706' },
      { bg: '#1A1C20', fg: '#F7F5F0', sub: '#9CA0A8', accent: '#60A5FA', accent2: '#FCD34D', ink: '#262930', dim: '#212328', ghostA: '#3B82F6', ghostB: '#F59E0B' },
    ],
    fonts: { display: ['cin_cormorant_sc', 'gal_italiana', 'cin_forum'], serif: ['cin_cormorant_gar', 'cin_baskerville'], body: ['knt_manrope', 'gothic_bold'], mono: ['mono', 'knt_kode_mono'] },
  },
  artRenoirPastel: {
    cat: 'fineart', name: 'Pastel de Salon',
    desc: 'Camaïeu floral délicat — pêche veloutée, sauge poudrée et prune douce.',
    schemes: [
      { bg: '#F7EFEA', fg: '#2D1E27', sub: '#79626D', accent: '#BE4B66', accent2: '#4A7C6F', ink: '#2D1E27', dim: '#EBDCD4', ghostA: '#F43F5E', ghostB: '#14B8A6' },
      { bg: '#22171D', fg: '#FCF3EE', sub: '#C4A8B4', accent: '#F472B6', accent2: '#86EFAC', ink: '#34232C', dim: '#2B1D24', ghostA: '#FB7185', ghostB: '#34D399' },
    ],
    fonts: { display: ['cal_parisienne', 'cal_cormorant_inf', 'cin_fraunces'], serif: ['gal_playfair_sc', 'gal_chonburi'], body: ['knt_plus_jakarta', 'gothic_bold'], mono: ['knt_kode_mono', 'mono'] },
  },
  artMonolithBrutalist: {
    cat: 'fineart', name: 'Monolithe Brutaliste',
    desc: 'Béton architectural gris chaud, typographie sculptée et orange signalétique.',
    schemes: [
      { bg: '#262729', fg: '#F5F5F4', sub: '#A8A8A5', accent: '#FF5500', accent2: '#E4E4E7', ink: '#141516', dim: '#313235', ghostA: '#FB923C', ghostB: '#71717A' },
      { bg: '#D6D4CE', fg: '#141413', sub: '#52524E', accent: '#EA580C', accent2: '#18181B', ink: '#141413', dim: '#C4C2BB', ghostA: '#F97316', ghostB: '#52525B' },
    ],
    fonts: { display: ['knt_archivo_nar', 'am_big_shoulders', 'knt_work_sans'], serif: ['gal_alegreya_sc', 'gal_oranienbaum'], body: ['knt_figtree', 'gothic_black'], mono: ['knt_azeret_mono', 'mono'] },
  },
  artStainedGlassGothic: {
    cat: 'fineart', name: 'Vitrail Cathédrale',
    desc: 'Bleu Chartres, rubis translucide et plomb obscur irradiés de lumière.',
    schemes: [
      { bg: '#090914', fg: '#FAF7FF', sub: '#9FA3C9', accent: '#3B82F6', accent2: '#E11D48', ink: '#14142B', dim: '#101022', ghostA: '#60A5FA', ghostB: '#F43F5E', grad: ['#090914', '#161130'] },
      { bg: '#140B1A', fg: '#FFF6FB', sub: '#BFA9CC', accent: '#A855F7', accent2: '#F59E0B', ink: '#241430', dim: '#1C0F24', ghostA: '#C084FC', ghostB: '#FBBF24' },
    ],
    fonts: { display: ['cin_cinzel_dec', 'gal_alegreya_sc', 'cal_kaisei_dec'], serif: ['cin_cormorant_gar', 'cin_spectral'], body: ['cin_baskerville', 'gothic_bold'], mono: ['knt_kode_mono', 'mono'] },
  },
  artConstructivistRed: {
    cat: 'fineart', name: 'Constructivisme 1924',
    desc: 'Affiche avant-garde — rouge géométrique, noir d’imprimerie et papier craft.',
    schemes: [
      { bg: '#EFE8D8', fg: '#141210', sub: '#5C5449', accent: '#D62828', accent2: '#111111', ink: '#141210', dim: '#DED5C1', ghostA: '#EF4444', ghostB: '#44403C' },
      { bg: '#171513', fg: '#F7F1E3', sub: '#ACA394', accent: '#EF4444', accent2: '#F59E0B', ink: '#292522', dim: '#201D1B', ghostA: '#F87171', ghostB: '#FBBF24' },
    ],
    fonts: { display: ['am_big_shoulders', 'knt_archivo_nar', 'knt_work_sans'], serif: ['am_bodoni', 'cin_rozha'], body: ['gal_tenorsans', 'gothic_bold'], mono: ['mono', 'knt_azeret_mono'] },
  },
  artBotanicalSepia: {
    cat: 'fineart', name: 'Herbier Botanique Sépia',
    desc: 'Planche naturaliste XIXe — vélin ivoire, encre sépia et vert mousse.',
    schemes: [
      { bg: '#F4EFE4', fg: '#2C2118', sub: '#766454', accent: '#3F6212', accent2: '#9A3412', ink: '#2C2118', dim: '#E5DEC9', ghostA: '#65A30D', ghostB: '#C2410C' },
      { bg: '#1D1813', fg: '#F7F0E4', sub: '#B8A895', accent: '#A3E635', accent2: '#F59E0B', ink: '#2E261E', dim: '#251E18', ghostA: '#84CC16', ghostB: '#FB923C' },
    ],
    fonts: { display: ['cal_pinyon', 'cal_cormorant_inf', 'cin_cormorant_gar'], serif: ['gal_lustria', 'cin_spectral'], body: ['cin_baskerville', 'mincho'], mono: ['knt_kode_mono', 'mono'] },
  },
  artSculptureIvory: {
    cat: 'fineart', name: 'Sculpture Bas-Relief',
    desc: 'Albâtre sculpté, ombre portée douce et typographie gravée dans la pierre.',
    schemes: [
      { bg: '#ECEAE4', fg: '#1D1D1B', sub: '#696862', accent: '#854D0E', accent2: '#334155', ink: '#1D1D1B', dim: '#DDDAD2', ghostA: '#A16207', ghostB: '#64748B' },
      { bg: '#1F1E1C', fg: '#F7F5F0', sub: '#A3A098', accent: '#FACC15', accent2: '#CBD5E1', ink: '#2D2C29', dim: '#262522', ghostA: '#EAB308', ghostB: '#94A3B8' },
    ],
    fonts: { display: ['cin_marcellus', 'cin_cormorant_sc', 'gal_italiana'], serif: ['gal_gilda', 'cin_baskerville'], body: ['knt_manrope', 'gothic_bold'], mono: ['mono', 'knt_azeret_mono'] },
  },

  /* ==================== 3. HAUTE COUTURE & EDITORIAL (12) ==================== */
  artHauteCoutureVogue: {
    cat: 'couture', name: 'Haute Couture Paris',
    desc: 'Mise en page maison de couture — contraste noir d’encre et blanc éditorial.',
    schemes: [
      { bg: '#FFFFFF', fg: '#0A0A0C', sub: '#64646E', accent: '#111115', accent2: '#B91C1C', ink: '#0A0A0C', dim: '#F0F0F3', ghostA: '#DC2626', ghostB: '#71717A' },
      { bg: '#09090B', fg: '#FFFFFF', sub: '#A1A1AA', accent: '#F4F4F5', accent2: '#F43F5E', ink: '#18181B', dim: '#131317', ghostA: '#FB7185', ghostB: '#52525B' },
    ],
    fonts: { display: ['am_bodoni', 'gal_italiana', 'cin_prata'], serif: ['gal_playfair_sc', 'cin_cormorant_gar'], body: ['knt_plus_jakarta', 'gothic_bold'], mono: ['knt_azeret_mono', 'mono'] },
  },
  artChampagneAtelier: {
    cat: 'couture', name: 'Atelier Champagne',
    desc: 'Satin champagne doré, brun espresso et lueurs nacrées haute joaillerie.',
    schemes: [
      { bg: '#16110E', fg: '#FBF5EC', sub: '#C4B29D', accent: '#E2C08D', accent2: '#FDE68A', ink: '#29201A', dim: '#201914', ghostA: '#F59E0B', ghostB: '#E2E8F0', grad: ['#16110E', '#291E16'] },
      { bg: '#F7EFE4', fg: '#261B14', sub: '#786254', accent: '#9A6B2F', accent2: '#334155', ink: '#261B14', dim: '#EADEC9', ghostA: '#D97706', ghostB: '#64748B' },
    ],
    fonts: { display: ['cin_prata', 'cin_cormorant_sc', 'cal_alex_brush'], serif: ['cin_cormorant_gar', 'cin_spectral'], body: ['knt_dm_sans', 'gothic_bold'], mono: ['knt_kode_mono', 'mono'] },
  },
  artObsidianVelvet: {
    cat: 'couture', name: 'Velours Obsidienne',
    desc: 'Noir absolu mat, reflets argent brossé et bordeaux couture.',
    schemes: [
      { bg: '#060608', fg: '#F4F4F6', sub: '#94949E', accent: '#D4D4D8', accent2: '#9F1239', ink: '#141418', dim: '#0E0E12', ghostA: '#E11D48', ghostB: '#A1A1AA', grad: ['#060608', '#141216'] },
      { bg: '#160B10', fg: '#FFF5F7', sub: '#BF9FA8', accent: '#FB7185', accent2: '#E4E4E7', ink: '#28141D', dim: '#1F0F16', ghostA: '#F43F5E', ghostB: '#94A3B8' },
    ],
    fonts: { display: ['gal_italiana', 'cin_cormorant_gar', 'gal_vidaloka'], serif: ['gal_federo', 'gal_playfair_sc'], body: ['knt_manrope', 'gothic_bold'], mono: ['knt_kode_mono', 'mono'] },
  },
  artEmeraldSalon: {
    cat: 'couture', name: 'Salon Émeraude',
    desc: 'Vert impérial profond, laiton poli et ivoire raffiné.',
    schemes: [
      { bg: '#071B16', fg: '#F5FAF7', sub: '#92B8AD', accent: '#34D399', accent2: '#FBBF24', ink: '#0E2E26', dim: '#0B241E', ghostA: '#10B981', ghostB: '#F59E0B', grad: ['#071B16', '#0E3027'] },
      { bg: '#0D2620', fg: '#FAF8F0', sub: '#A3C4BA', accent: '#EAB308', accent2: '#6EE7B7', ink: '#163D34', dim: '#113129', ghostA: '#34D399', ghostB: '#FDE047' },
    ],
    fonts: { display: ['cin_yeseva', 'cin_cormorant_sc', 'cin_prata'], serif: ['cin_baskerville', 'gal_oranienbaum'], body: ['knt_plus_jakarta', 'gothic_bold'], mono: ['mono', 'knt_azeret_mono'] },
  },
  artPearlEditorial: {
    cat: 'couture', name: 'Nacre Éditoriale',
    desc: 'Minimalisme galerie suisse — gris perle chaud, anthracite fin et cobalt discret.',
    schemes: [
      { bg: '#F6F5F2', fg: '#15161A', sub: '#6A6D75', accent: '#2563EB', accent2: '#0F172A', ink: '#15161A', dim: '#EAE8E2', ghostA: '#3B82F6', ghostB: '#94A3B8' },
      { bg: '#15171C', fg: '#F8F7F4', sub: '#9CA3AF', accent: '#93C5FD', accent2: '#F9FAFB', ink: '#22262E', dim: '#1B1E25', ghostA: '#60A5FA', ghostB: '#CBD5E1' },
    ],
    fonts: { display: ['gal_tenorsans', 'knt_plus_jakarta', 'gal_italiana'], serif: ['gal_playfair_sc', 'gal_bellefair'], body: ['knt_dm_sans', 'gothic_bold'], mono: ['mono', 'knt_kode_mono'] },
  },
  artAmberSilk: {
    cat: 'couture', name: 'Soie Ambrée',
    desc: 'Drapés mordorés, caramel brûlé et lumière dorée fluide.',
    schemes: [
      { bg: '#1E120A', fg: '#FFF6EB', sub: '#D4B494', accent: '#F59E0B', accent2: '#FDE68A', ink: '#331F12', dim: '#28180E', ghostA: '#FBBF24', ghostB: '#EA580C', grad: ['#1E120A', '#382212'] },
      { bg: '#F8EFE2', fg: '#2D1A0E', sub: '#7C5D49', accent: '#B45309', accent2: '#DC2626', ink: '#2D1A0E', dim: '#EBDEC9', ghostA: '#D97706', ghostB: '#EF4444' },
    ],
    fonts: { display: ['cal_italianno', 'cin_fraunces', 'cin_cormorant_gar'], serif: ['cin_baskerville', 'cin_spectral'], body: ['am_outfit', 'gothic_bold'], mono: ['knt_kode_mono', 'mono'] },
  },
  artCobaltGallery: {
    cat: 'couture', name: 'Bleu Klein Galerie',
    desc: 'Pigment outremer vibrant face au blanc pur de galerie contemporaine.',
    schemes: [
      { bg: '#0722A8', fg: '#FFFFFF', sub: '#BAC8FF', accent: '#FDE047', accent2: '#FFFFFF', ink: '#05197A', dim: '#0A2BC7', ghostA: '#60A5FA', ghostB: '#FACC15', grad: ['#0722A8', '#0D33D9'] },
      { bg: '#F9FAFC', fg: '#0722A8', sub: '#475569', accent: '#0722A8', accent2: '#DC2626', ink: '#0722A8', dim: '#E2E8F0', ghostA: '#2563EB', ghostB: '#EF4444' },
    ],
    fonts: { display: ['knt_epilogue', 'gal_tenorsans', 'knt_archivo_nar'], serif: ['am_bodoni', 'cin_cormorant_sc'], body: ['knt_plus_jakarta', 'gothic_bold'], mono: ['knt_azeret_mono', 'mono'] },
  },
  artMidnightOpera: {
    cat: 'couture', name: 'Opéra de Minuit',
    desc: 'Bleu roi crépusculaire, rouge rideau de scène et or lyrique.',
    schemes: [
      { bg: '#0A0D20', fg: '#FAF7F0', sub: '#9FA7C7', accent: '#EAB308', accent2: '#F43F5E', ink: '#141A3D', dim: '#0F1430', ghostA: '#FACC15', ghostB: '#FB7185', grad: ['#0A0D20', '#161C40'] },
      { bg: '#1C0A14', fg: '#FFF6F8', sub: '#CC9EAD', accent: '#F43F5E', accent2: '#FBBF24', ink: '#311224', dim: '#260E1C', ghostA: '#FB7185', ghostB: '#F59E0B' },
    ],
    fonts: { display: ['cal_pinyon', 'cin_cinzel_dec', 'cin_yeseva'], serif: ['cin_cormorant_gar', 'cal_cormorant_inf'], body: ['cin_baskerville', 'mincho'], mono: ['knt_kode_mono', 'mono'] },
  },
  artTerracottaSun: {
    cat: 'couture', name: 'Soleil Terracotta',
    desc: 'Méditerranée couture — argile cuite, lin écru et azur profond.',
    schemes: [
      { bg: '#F5ECE3', fg: '#2C1810', sub: '#7C5E50', accent: '#C2410C', accent2: '#1D4ED8', ink: '#2C1810', dim: '#E8D9CA', ghostA: '#EA580C', ghostB: '#2563EB' },
      { bg: '#2A150D', fg: '#FFF6EE', sub: '#D4B09E', accent: '#FB923C', accent2: '#38BDF8', ink: '#422216', dim: '#361B11', ghostA: '#F97316', ghostB: '#0EA5E9' },
    ],
    fonts: { display: ['cin_fraunces', 'cin_marcellus', 'cal_sacramento'], serif: ['cin_baskerville', 'cin_spectral'], body: ['knt_dm_sans', 'gothic_bold'], mono: ['knt_kode_mono', 'mono'] },
  },
  artPlatineSwiss: {
    cat: 'couture', name: 'Platine Suisse',
    desc: 'Grille typographique rigoureuse, gris titane et rouge vermillon précision.',
    schemes: [
      { bg: '#1D1E22', fg: '#F5F6F8', sub: '#9EA2AC', accent: '#EF4444', accent2: '#E5E7EB', ink: '#2B2D33', dim: '#24262B', ghostA: '#F87171', ghostB: '#60A5FA' },
      { bg: '#ECEEF2', fg: '#111216', sub: '#5A5E68', accent: '#DC2626', accent2: '#111216', ink: '#111216', dim: '#DCE0E6', ghostA: '#EF4444', ghostB: '#3B82F6' },
    ],
    fonts: { display: ['am_space_grotesk', 'knt_archivo_nar', 'knt_figtree'], serif: ['am_bodoni', 'gal_bellefair'], body: ['knt_manrope', 'gothic_bold'], mono: ['mono', 'knt_azeret_mono'] },
  },
  artRoseQuartzSatin: {
    cat: 'couture', name: 'Satin Quartz Rose',
    desc: 'Éclat minéral rose fumé, prune profonde et calligraphie aérienne.',
    schemes: [
      { bg: '#1F141A', fg: '#FDF4F8', sub: '#CBA8B8', accent: '#F472B6', accent2: '#FDE68A', ink: '#32202A', dim: '#291A22', ghostA: '#EC4899', ghostB: '#C084FC', grad: ['#1F141A', '#341F2B'] },
      { bg: '#FAF1F4', fg: '#2D1622', sub: '#7C5B6B', accent: '#BE185D', accent2: '#7C3AED', ink: '#2D1622', dim: '#EEDDE3', ghostA: '#EC4899', ghostB: '#8B5CF6' },
    ],
    fonts: { display: ['cal_alex_brush', 'cal_great_vibes', 'cal_cormorant_inf'], serif: ['cin_cormorant_gar', 'cin_spectral'], body: ['knt_plus_jakarta', 'gothic_bold'], mono: ['knt_azeret_mono', 'mono'] },
  },
  artNoirGalaxie: {
    cat: 'couture', name: 'Noir Galaxie Haute Mode',
    desc: 'Constellation d’argent fin et saphir nuit sur velours cosmique.',
    schemes: [
      { bg: '#05060C', fg: '#F8FAFC', sub: '#94A3B8', accent: '#818CF8', accent2: '#FDE047', ink: '#0F1322', dim: '#0B0E1A', ghostA: '#6366F1', ghostB: '#38BDF8', grad: ['#05060C', '#10142A'] },
      { bg: '#0D101E', fg: '#FFFFFF', sub: '#A3AED0', accent: '#38BDF8', accent2: '#E879F9', ink: '#181E38', dim: '#12172B', ghostA: '#818CF8', ghostB: '#F472B6' },
    ],
    fonts: { display: ['gal_italiana', 'am_poiret', 'knt_megrim'], serif: ['gal_playfair_sc', 'cin_cormorant_sc'], body: ['knt_dm_sans', 'gothic_bold'], mono: ['knt_kode_mono', 'mono'] },
  },

  /* ==================== 4. ART CINETIQUE & SCENE 8K (12) ==================== */
  artKineticPrisme: {
    cat: 'kineticart', name: 'Prisme Cinétique',
    desc: 'Dispersion optique spectrale, géométrie en rotation et éclat cristallin.',
    schemes: [
      { bg: '#090A10', fg: '#FFFFFF', sub: '#9CA3B8', accent: '#38BDF8', accent2: '#F43F5E', ink: '#131624', dim: '#0F121D', ghostA: '#22D3EE', ghostB: '#A855F7', grad: ['#090A10', '#16182A'] },
      { bg: '#F8FAFC', fg: '#0F172A', sub: '#475569', accent: '#2563EB', accent2: '#EC4899', ink: '#0F172A', dim: '#E2E8F0', ghostA: '#06B6D4', ghostB: '#F43F5E' },
    ],
    fonts: { display: ['knt_epilogue', 'am_syne', 'am_unbounded'], serif: ['am_bodoni', 'cin_cinzel_dec'], body: ['knt_plus_jakarta', 'gothic_bold'], mono: ['knt_azeret_mono', 'mono'] },
  },
  artHoloRefraction: {
    cat: 'kineticart', name: 'Réfraction Holographique',
    desc: 'Iridescence nacrée cyan-lilas-menthe et typographie architecturale.',
    schemes: [
      { bg: '#080C14', fg: '#F5FAFF', sub: '#93AFCB', accent: '#2DD4BF', accent2: '#C084FC', ink: '#11192A', dim: '#0D1422', ghostA: '#22D3EE', ghostB: '#E879F9', grad: ['#080C14', '#16122B'] },
      { bg: '#101424', fg: '#FFFFFF', sub: '#A5B4FC', accent: '#67E8F9', accent2: '#F9A8D4', ink: '#1B223D', dim: '#151B31', ghostA: '#38BDF8', ghostB: '#C084FC' },
    ],
    fonts: { display: ['am_unbounded', 'knt_lexend_tera', 'am_syncopate'], serif: ['gal_italiana', 'cin_cormorant_sc'], body: ['am_outfit', 'gothic_bold'], mono: ['knt_kode_mono', 'mono'] },
  },
  artChromostereopsis: {
    cat: 'kineticart', name: 'Chromostéréopsie 3D',
    desc: 'Illusion optique rouge pur contre bleu profond — profondeur rétinienne vive.',
    schemes: [
      { bg: '#040826', fg: '#FFFFFF', sub: '#9AB0FF', accent: '#FF1E42', accent2: '#00E5FF', ink: '#0B134D', dim: '#070D38', ghostA: '#FF2A4D', ghostB: '#00D9FF', grad: ['#040826', '#0A134A'] },
      { bg: '#0A0208', fg: '#FFF5F7', sub: '#D494A6', accent: '#00D9FF', accent2: '#FF2A4D', ink: '#240819', dim: '#180511', ghostA: '#06B6D4', ghostB: '#F43F5E' },
    ],
    fonts: { display: ['knt_archivo_nar', 'am_big_shoulders', 'knt_epilogue'], serif: ['cin_yeseva', 'am_bodoni'], body: ['am_space_grotesk', 'gothic_black'], mono: ['knt_azeret_mono', 'mono'] },
  },
  artVaporChromatic: {
    cat: 'kineticart', name: 'Onde Chromatique Nocturne',
    desc: 'Indigo nocturne, corail solaire et turquoise synthétique rétro-futur.',
    schemes: [
      { bg: '#0E081C', fg: '#FFF8FE', sub: '#BBA8DB', accent: '#FF5E7E', accent2: '#2EE6D6', ink: '#1D1138', dim: '#150C2A', ghostA: '#FB7185', ghostB: '#2DD4BF', grad: ['#0E081C', '#241142'] },
      { bg: '#160B29', fg: '#F5FAFF', sub: '#B4B8E0', accent: '#38BDF8', accent2: '#F472B6', ink: '#281547', dim: '#1E0F37', ghostA: '#E879F9', ghostB: '#22D3EE' },
    ],
    fonts: { display: ['am_audiowide', 'am_syncopate', 'am_bricolage'], serif: ['am_limelight', 'cin_fraunces'], body: ['am_outfit', 'gothic_bold'], mono: ['mono', 'knt_kode_mono'] },
  },
  artLaserStage8K: {
    cat: 'kineticart', name: 'Scène Laser 8K',
    desc: 'Faisceaux scéniques verts émeraude, cyan et blanc stroboscopique sur noir.',
    schemes: [
      { bg: '#030607', fg: '#F2FFF9', sub: '#87B5A5', accent: '#10B981', accent2: '#22D3EE', ink: '#081412', dim: '#060E0D', ghostA: '#34D399', ghostB: '#06B6D4', grad: ['#030607', '#061A16'] },
      { bg: '#060510', fg: '#F8FAFF', sub: '#99A1C9', accent: '#6366F1', accent2: '#22D3EE', ink: '#100E29', dim: '#0B091D', ghostA: '#818CF8', ghostB: '#34D399' },
    ],
    fonts: { display: ['knt_lexend_tera', 'knt_megrim', 'am_big_shoulders'], serif: ['am_bebas', 'am_oswald'], body: ['knt_manrope', 'gothic_black'], mono: ['knt_kode_mono', 'mono'] },
  },
  artKineticSwissPoster: {
    cat: 'kineticart', name: 'Affiche Cinétique Suisse',
    desc: 'Typographie modulaire animée — jaune cadmium, noir profond et blanc pur.',
    schemes: [
      { bg: '#F7D02C', fg: '#111111', sub: '#3F3610', accent: '#111111', accent2: '#DC2626', ink: '#111111', dim: '#E5BF20', ghostA: '#DC2626', ghostB: '#2563EB' },
      { bg: '#111113', fg: '#F8FAFC', sub: '#A1A1AA', accent: '#FACC15', accent2: '#EF4444', ink: '#222226', dim: '#1A1A1E', ghostA: '#EAB308', ghostB: '#F43F5E' },
    ],
    fonts: { display: ['am_bricolage', 'knt_archivo_nar', 'am_space_grotesk'], serif: ['am_bodoni', 'gal_alegreya_sc'], body: ['gal_tenorsans', 'gothic_black'], mono: ['mono', 'knt_azeret_mono'] },
  },
  artGlitchSculpture: {
    cat: 'kineticart', name: 'Sculpture Glitch RGB',
    desc: 'Tranches temporelles nettes, séparation RVB millimétrée et blanc acide.',
    schemes: [
      { bg: '#0A0B0E', fg: '#FFFFFF', sub: '#9CA3AF', accent: '#22D3EE', accent2: '#F43F5E', ink: '#15171D', dim: '#111218', ghostA: '#FF1E42', ghostB: '#00E5FF' },
      { bg: '#121318', fg: '#F4F4F5', sub: '#A1A1AA', accent: '#A3E635', accent2: '#EC4899', ink: '#1E2028', dim: '#181A21', ghostA: '#22C55E', ghostB: '#F43F5E' },
    ],
    fonts: { display: ['am_syne', 'am_audiowide', 'am_unbounded'], serif: ['am_bebas', 'am_bodoni'], body: ['knt_dm_sans', 'gothic_bold'], mono: ['knt_azeret_mono', 'mono'] },
  },
  artAudioReactivePulse: {
    cat: 'kineticart', name: 'Onde Audio-Réactive',
    desc: 'Battements synchronisés au BPM — orange corail, indigo et spectre brillant.',
    schemes: [
      { bg: '#0B0B14', fg: '#FFFDF9', sub: '#A5A8C2', accent: '#FF6B35', accent2: '#38BDF8', ink: '#171729', dim: '#111120', ghostA: '#FB923C', ghostB: '#22D3EE', grad: ['#0B0B14', '#18132B'] },
      { bg: '#110E1A', fg: '#FFFFFF', sub: '#B4ACC9', accent: '#A855F7', accent2: '#FBBF24', ink: '#211B33', dim: '#191426', ghostA: '#C084FC', ghostB: '#FB923C' },
    ],
    fonts: { display: ['knt_epilogue', 'am_bricolage', 'knt_lexend_tera'], serif: ['cin_fraunces', 'cin_cormorant_sc'], body: ['am_outfit', 'gothic_bold'], mono: ['knt_kode_mono', 'mono'] },
  },
  artRisographDuotone: {
    cat: 'kineticart', name: 'Risographie Duotone',
    desc: 'Superposition d’encres fluorescentes sur papier texturé façon atelier d’art.',
    schemes: [
      { bg: '#F4EFE6', fg: '#162660', sub: '#4E5D94', accent: '#FF4F79', accent2: '#162660', ink: '#162660', dim: '#E6DFD2', ghostA: '#FB7185', ghostB: '#2563EB' },
      { bg: '#152252', fg: '#FAF5EC', sub: '#A5B4E0', accent: '#FF5D8F', accent2: '#FDE047', ink: '#203275', dim: '#1A2A63', ghostA: '#F472B6', ghostB: '#38BDF8' },
    ],
    fonts: { display: ['am_bricolage', 'cin_fraunces', 'knt_work_sans'], serif: ['cin_yeseva', 'gal_bellefair'], body: ['knt_plus_jakarta', 'gothic_bold'], mono: ['knt_kode_mono', 'mono'] },
  },
  artOpArtIllusion: {
    cat: 'kineticart', name: 'Op Art Vasarely',
    desc: 'Contrastes optiques hypnotiques — damiers cinétiques noir, blanc et or.',
    schemes: [
      { bg: '#080808', fg: '#FFFFFF', sub: '#A3A3A3', accent: '#FACC15', accent2: '#FFFFFF', ink: '#1A1A1A', dim: '#121212', ghostA: '#EAB308', ghostB: '#525252' },
      { bg: '#F5F5F5', fg: '#0A0A0A', sub: '#525252', accent: '#111111', accent2: '#E11D48', ink: '#0A0A0A', dim: '#E5E5E5', ghostA: '#F43F5E', ghostB: '#737373' },
    ],
    fonts: { display: ['am_syncopate', 'am_big_shoulders', 'knt_julius'], serif: ['am_bodoni', 'cin_cinzel_dec'], body: ['knt_figtree', 'gothic_black'], mono: ['mono', 'knt_azeret_mono'] },
  },
  artSonicShockwave: {
    cat: 'kineticart', name: 'Onde de Choc Sonore',
    desc: 'Impulsions 808 violentes — bleu électrique, blanc glacial et ombre profonde.',
    schemes: [
      { bg: '#040914', fg: '#F8FAFF', sub: '#8EA8D6', accent: '#3B82F6', accent2: '#22D3EE', ink: '#0A1733', dim: '#071024', ghostA: '#60A5FA', ghostB: '#06B6D4', grad: ['#040914', '#0A1A3A'] },
      { bg: '#0C0818', fg: '#FFFFFF', sub: '#A9A2D4', accent: '#8B5CF6', accent2: '#38BDF8', ink: '#1B1236', dim: '#130D26', ghostA: '#A78BFA', ghostB: '#22D3EE' },
    ],
    fonts: { display: ['knt_epilogue', 'knt_archivo_nar', 'am_bebas'], serif: ['am_oswald', 'cin_marcellus'], body: ['knt_manrope', 'gothic_black'], mono: ['knt_azeret_mono', 'mono'] },
  },
  artAuroraSymphony: {
    cat: 'kineticart', name: 'Symphonie Boréale',
    desc: 'Voiles d’aurore émeraude-indigo-magenta en mouvement symphonique continu.',
    schemes: [
      { bg: '#050E17', fg: '#F4FFFC', sub: '#92C7BE', accent: '#34D399', accent2: '#A78BFA', ink: '#0C2136', dim: '#081826', ghostA: '#2DD4BF', ghostB: '#C084FC', grad: ['#050E17', '#0C2632'] },
      { bg: '#091224', fg: '#FAF7FF', sub: '#9DB0D4', accent: '#38BDF8', accent2: '#F472B6', ink: '#142447', dim: '#0E1B36', ghostA: '#34D399', ghostB: '#E879F9' },
    ],
    fonts: { display: ['am_syne', 'cal_cormorant_inf', 'am_unbounded'], serif: ['cin_cormorant_gar', 'cin_spectral'], body: ['knt_plus_jakarta', 'gothic_bold'], mono: ['knt_kode_mono', 'mono'] },
  },
};

const KEYS = [];
for (const [key, def] of Object.entries(ART48_DEFS)) {
  const prof = PROFILES[def.cat] || PROFILES.cinema35;
  J.STYLES[key] = {
    name: def.name,
    desc: def.desc,
    cat: def.cat,
    pack: 'art48',
    art48: true,
    schemes: def.schemes,
    fonts: def.fonts,
    moods: prof.moods,
    texture: Object.assign({}, prof.texture),
    ghost: prof.ghost,
    glow: prof.glow,
    bias: prof.bias,
    decor: prof.decor,
    hud: false,
  };
  if (!J.STYLE_ORDER.includes(key)) J.STYLE_ORDER.push(key);
  KEYS.push(key);
}
J.ART48_STYLE_KEYS = KEYS;
})();
