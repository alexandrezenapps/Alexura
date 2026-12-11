import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';

const ROOT = process.cwd();
const readText = (relPath) => fs.readFileSync(path.join(ROOT, relPath), 'utf8');

function loadAudioModule() {
  const ctx = {
    J: {
      clamp: (v, lo, hi) => Math.max(lo, Math.min(hi, v)),
    },
    window: {},
    Math,
    Number,
    String,
    Array,
    Object,
    Boolean,
    Promise,
    Set,
    Map,
    Float32Array,
    Uint8Array,
    TextEncoder,
    TextDecoder,
    AbortController,
    AbortSignal,
    setTimeout,
    clearTimeout,
    console,
  };
  const code = readText('src/10_audio.js');
  vm.runInNewContext(code, ctx, { filename: 'src/10_audio.js' });
  return ctx.J;
}

test('Master Skills registry remains intact with all 20 skills active', () => {
  const raw = readText('skills/index.json');
  const parsed = JSON.parse(raw);
  assert.ok(Array.isArray(parsed.skills), 'skills array must exist');
  assert.equal(parsed.skills.length, 20);
});

test('Server sync & transcription pipelines enforce payload validation, timeouts, anchors, and official Gemini models', () => {
  const srv = readText('server.ts');
  assert.match(srv, /const MAX_AUDIO_BASE64_CHARS\s*=\s*28_000_000/);
  assert.match(srv, /const MAX_ALIGN_LINES\s*=\s*500/);
  assert.match(srv, /function normalizeBase64Audio\(/);
  assert.match(srv, /function withApiTimeout</);
  assert.match(srv, /gemini-3\.5-transcribe/);
  assert.match(srv, /gemini-4-hydrogen/);
  assert.doesNotMatch(srv, /gemini-1\.5|gemini-2\.0|gemini-2\.5/);
  assert.match(srv, /lockedStart/);
});

test('Built HTML localized editions include coordinated 3-button markup and clean French copy', () => {
  const indexHtml = readText('index.html');
  const frHtml = readText('fr/index.html');
  const enHtml = readText('en/index.html');

  for (const html of [indexHtml, frHtml]) {
    assert.match(html, /id="btnAiTranscribe"[^>]*aria-busy="false"/);
    assert.match(html, /id="btnAiTranscribeLbl"[^>]*>Détecter les paroles par IA</);
    assert.match(html, /id="btnVocalSync"[^>]*aria-busy="false"/);
    assert.match(html, /id="btnVocalSyncLbl"[^>]*>Synchro Voix &amp; Paroles</);
    assert.match(html, /id="btnTap"[^>]*aria-pressed="false"/);
    assert.match(html, /id="btnTapLbl"[^>]*>Synchro au Tap</);
    assert.doesNotMatch(html, /SYNCRO VOIX ET PAROLE/);
  }

  assert.match(enHtml, /id="btnAiTranscribeLbl"[^>]*>AI Transcribe Lyrics</);
  assert.match(enHtml, /id="btnVocalSyncLbl"[^>]*>Voice Sync</);
  assert.match(enHtml, /id="btnTapLbl"[^>]*>Tap to sync</);
});

test('UI orchestration shares S.syncTask lock, preserves SVG label nodes, and coordinates tap readiness', () => {
  const ui = readText('src/12_ui.js');
  assert.match(ui, /function syncAiActionButtonsState\(\)/);
  assert.match(ui, /S\.syncTask\s*=\s*\{\s*kind:\s*'ai_transcribe'/);
  assert.match(ui, /S\.syncTask\s*=\s*\{\s*kind:\s*'vocal_sync'/);
  assert.match(ui, /\$?\('btnAiTranscribeLbl'\)/);
  assert.match(ui, /\$?\('btnVocalSyncLbl'\)/);
  assert.match(ui, /\$?\('btnTapLbl'\)/);
  assert.match(ui, /existingWordTimes:\s*S\.project\.timing\s*&&\s*S\.project\.timing\.wordTimes/);
});

test('Audio DSP alignment handles duplicate lines, snaps vocal onsets at 100Hz, and coordinates word timings', () => {
  const J = loadAudioModule();

  // Build synthetic 10-second 100Hz vocal envelope with 2 clear vocal attacks at 1.20s and 4.60s
  const envRate = 100;
  const totalFrames = 1000;
  const vocalEnv100 = new Float32Array(totalFrames);
  const wordAttack100 = new Float32Array(totalFrames);

  for (let i = 120; i < 360; i += 1) vocalEnv100[i] = 0.72;
  for (let i = 460; i < 820; i += 1) vocalEnv100[i] = 0.78;
  wordAttack100[120] = 0.92;
  wordAttack100[210] = 0.80;
  wordAttack100[460] = 0.95;
  wordAttack100[600] = 0.85;

  const energyRate = 25;
  const vocalOnset = new Float32Array(10 * energyRate);
  vocalOnset[Math.round(1.2 * energyRate)] = 0.92;
  vocalOnset[Math.round(4.6 * energyRate)] = 0.95;

  const syntheticAudio = {
    duration: 10.0,
    energyRate,
    vocalOnset,
    envRate,
    vocalEnv: vocalEnv100,
    vocalEnv100,
    wordAttack100,
    flux: new Float32Array(totalFrames),
    beats: [0.5, 1.0, 1.5, 2.0, 4.5, 5.0],
    vocalSegments: [
      { start: 1.2, end: 3.6, energy: 0.72 },
      { start: 4.6, end: 8.2, energy: 0.78 },
    ],
  };

  // Identical repeated chorus lines used to break lines.indexOf(l) — verify monotonic alignment
  const duplicateLines = [
    { text: 'Je chante dans la nuit', interlude: false },
    { text: 'Je chante dans la nuit', interlude: false },
  ];
  const lineTimes = J.alignLinesToVocals(syntheticAudio, duplicateLines);
  assert.ok(Math.abs(lineTimes[0] - 1.2) <= 0.15, `line 0 aligned near 1.2s, got ${lineTimes[0]}`);
  assert.ok(lineTimes[1] > lineTimes[0] + 1.0, `duplicate line 1 must strictly follow line 0, got ${lineTimes[1]}`);
  assert.ok(Math.abs(lineTimes[1] - 4.6) <= 0.25, `line 1 aligned near 4.6s, got ${lineTimes[1]}`);

  // Verify word acoustic coordination keeps monotonicity within segment
  const words = J.optimizeLineVocalCoordination(
    syntheticAudio,
    [
      { text: 'Je', start: 1.15, end: 1.55, confidence: 0.8 },
      { text: 'chante', start: 1.65, end: 2.35, confidence: 0.8 },
    ],
    1.2,
    3.5,
    'fr',
    'Lead',
  );
  assert.equal(words.length, 2);
  assert.ok(words[0].start >= 1.0 && words[0].end <= words[1].start);
  assert.ok(words[1].end <= 3.5);
});

test('About button (#btnTerms) and modal (#termsDlg) render clean informative UI and localization', () => {
  const indexHtml = readText('index.html');
  const frHtml = readText('fr/index.html');
  const enHtml = readText('en/index.html');
  const ui = readText('src/12_ui.js');

  for (const html of [indexHtml, frHtml]) {
    assert.match(html, /id="btnTerms"[^>]*aria-haspopup="dialog"[^>]*aria-controls="termsDlg"/);
    assert.match(html, /id="btnTermsLbl"[^>]*>À propos</);
    assert.doesNotMatch(html, /À propos \/ Droits/);
    assert.match(html, /id="termsTitle"[^>]*>À propos d’Alexura Motion Studio</);
    assert.match(html, /id="termsMetaLine"[^>]*>Version \d+\.\d+\.\d+ · Studio vidéo &amp; synchronisation vocale · Licence MIT</);
    assert.match(html, /id="termsRightsTitle"[^>]*>Droits de création &amp; export</);
    assert.match(html, /id="termsPrivacyTitle"[^>]*>Confidentialité &amp; traitement</);
    assert.match(html, /id="termsTechTitle"[^>]*>Synchronisation &amp; moteur artistique</);
    assert.match(html, /id="termsCompatTitle"[^>]*>Formats &amp; flux professionnels</);
    assert.match(html, /id="btnTermsNotice"[^>]*>Consulter la Notice</);
    assert.doesNotMatch(html, /© 2026 hakoniwa/);
  }

  assert.match(enHtml, /id="btnTermsLbl"[^>]*>About</);
  assert.doesNotMatch(enHtml, /About \/ rights/);

  assert.match(ui, /function applyTermsCopy\(\)|const applyTermsCopy = \(\) =>/);
  assert.match(ui, /const openTerms = \(\) => \{\s*\n\s*applyTermsCopy\(\);\s*\n\s*if \(dlg\.showModal\)/);
  assert.match(ui, /\$?\('btnTermsNotice'\)\.addEventListener\('click'[\s\S]*?openNotice\(\)/);
});

test('Multilingual AI post-processor repairs FR/ZH/EN orthography, syncs word tokens, detects code-switching, and filters hallucinations', async () => {
  const { postProcessTranscribedLines, classifyLineLanguage } = await import(
    '../server/services/aiTranscriptionPostProcessor.ts'
  );

  const res = postProcessTranscribedLines({
    langHint: 'auto',
    qualityConditions: { isNoisy: true, isReverberated: false, isDistorted: false, hasOverlappingSingers: false },
    lines: [
      {
        start: 1.0,
        end: 3.2,
        text: 'jai rever dans la lumiere',
        recognitionConfidence: 0.92,
        alignmentConfidence: 0.9,
        words: [
          { text: 'jai', start: 1.0, end: 1.4, recognitionConfidence: 0.9, alignmentConfidence: 0.9 },
          { text: 'rever', start: 1.4, end: 1.95, recognitionConfidence: 0.9, alignmentConfidence: 0.9 },
          { text: 'dans', start: 1.95, end: 2.3, recognitionConfidence: 0.9, alignmentConfidence: 0.9 },
          { text: 'la', start: 2.3, end: 2.55, recognitionConfidence: 0.9, alignmentConfidence: 0.9 },
          { text: 'lumiere', start: 2.55, end: 3.2, recognitionConfidence: 0.9, alignmentConfidence: 0.9 },
        ],
      },
      {
        start: 3.4,
        end: 5.0,
        text: 'Sous-titres réalisés par la communauté Amara.org',
        recognitionConfidence: 0.4,
        words: [],
      },
      {
        start: 5.1,
        end: 7.4,
        text: '我 在 星 光 里 奔 跑',
        recognitionConfidence: 0.91,
        alignmentConfidence: 0.88,
        words: [
          { text: '我', start: 5.1, end: 5.4, recognitionConfidence: 0.9, alignmentConfidence: 0.9 },
        ],
      },
      {
        start: 7.6,
        end: 9.8,
        text: 'dont say youre gonna stop now',
        recognitionConfidence: 0.55,
        alignmentConfidence: 0.5,
        words: [
          { text: 'dont', start: 7.6, end: 8.0, recognitionConfidence: 0.55, alignmentConfidence: 0.5 },
          { text: 'say', start: 8.0, end: 8.4, recognitionConfidence: 0.55, alignmentConfidence: 0.5 },
          { text: 'youre', start: 8.4, end: 8.85, recognitionConfidence: 0.55, alignmentConfidence: 0.5 },
          { text: 'gonna', start: 8.85, end: 9.25, recognitionConfidence: 0.55, alignmentConfidence: 0.5 },
          { text: 'stop', start: 9.25, end: 9.55, recognitionConfidence: 0.55, alignmentConfidence: 0.5 },
          { text: 'now', start: 9.55, end: 9.8, recognitionConfidence: 0.55, alignmentConfidence: 0.5 },
        ],
      },
      {
        start: 10.0,
        end: 11.5,
        text: '请不吝点赞 谢谢观看',
        recognitionConfidence: 0.3,
        words: [],
      },
    ],
  });

  assert.equal(res.filteredHallucinationCount, 2, 'Should strip FR and ZH ASR hallucinations');
  assert.equal(res.lines.length, 3);
  assert.equal(res.primaryLanguage, 'multi');
  assert.ok(res.detectedLanguages.includes('fr'));
  assert.ok(res.detectedLanguages.includes('zh-Hans'));
  assert.ok(res.detectedLanguages.includes('en'));

  // French orthography fix propagated into both text and word tokens while keeping acoustic timings
  const frLine = res.lines[0];
  assert.match(frLine.text, /^J['’]ai rêver? dans la lumière$/i);
  assert.equal(frLine.words.length, 5);
  assert.equal(frLine.words[4].text, 'lumière');
  assert.equal(frLine.words[4].start, 2.55);
  assert.equal(frLine.words[4].end, 3.2);
  assert.ok(frLine.recognitionConfidence <= 0.98, 'Honest confidence cap < 1.0 under noise');

  // Chinese spaces collapsed and words resynchronized at Hanzi level
  const zhLine = res.lines[1];
  assert.equal(zhLine.text, '我在星光里奔跑');
  assert.equal(zhLine.words.map((w) => w.text).join(''), '我在星光里奔跑');
  assert.equal(classifyLineLanguage('我在星光里奔跑'), 'zh-Hans');
  assert.equal(classifyLineLanguage('讓夜風吹過你的夢境'), 'zh-Hant');

  // English contractions fixed and low confidence flagged for review
  const enLine = res.lines[2];
  assert.match(enLine.text, /don['’]t/i);
  assert.match(enLine.text, /you['’]re/i);
  assert.equal(enLine.reviewRequired, true);
  assert.ok(res.reviewRequiredCount >= 1);
});

test('AI transcription studio markup and client pipeline integrate #btnAiLangTag, telemetry, cancel control, and multilingual auto-detect', () => {
  const bodyHtml = readText('app/body.html');
  const ui = readText('src/12_ui.js');
  const audioJs = readText('src/10_audio.js');

  assert.match(bodyHtml, /id="btnAiLangTag"/);
  assert.match(bodyHtml, /id="aiDetectCapabilities"/);
  assert.match(bodyHtml, /id="aiProgressTime"/);
  assert.match(bodyHtml, /id="aiProgressMeta"/);
  assert.match(bodyHtml, /id="btnCancelAiTranscribe"/);

  assert.match(ui, /function syncAiLangTag\(\)/);
  assert.match(ui, /btnCancelAiTranscribe/);
  assert.match(ui, /aiProgressTime/);
  assert.match(ui, /aiProgressMeta/);
  assert.doesNotMatch(ui, /if\s*\(\/\[\\u4e00-\\u9fff\]\/\.test\(hintTxt\)\)\s*lang\s*=\s*'zh-Hans'/);
  assert.match(audioJs, /qualityConditions:\s*prep\.qualityConditions/);
  assert.match(audioJs, /postProcessing:\s*\{/);
});

test('Tap Studio 6-step workflow and best-moment convergence engine find vocal+beat peaks and localize editions', () => {
  const J = loadAudioModule();
  const fineRate = 100;
  const total = 800;
  const vocalEnv100 = new Float32Array(total);
  const wordAttack100 = new Float32Array(total);
  const voicing100 = new Float32Array(total);

  // Peak 1 (vocal only, off-beat at 1.72s) vs Peak 2 (strong vocal attack converging with beat at 2.50s)
  for (let i = 172; i < 210; i++) { vocalEnv100[i] = 0.45; voicing100[i] = 0.65; }
  wordAttack100[172] = 0.45;
  for (let i = 250; i < 360; i++) { vocalEnv100[i] = 0.88; voicing100[i] = 0.92; }
  wordAttack100[250] = 0.92;

  const beats = [0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 3.5, 4.0];
  const analysis = {
    duration: 8.0,
    fineRate,
    vocalEnv100,
    wordAttack100,
    voicing100,
    beats,
  };

  const found = J.findOptimalSyncMoments(analysis, beats, { start: 2.1, end: 4.0 }, {
    minBound: 1.4,
    maxBound: 3.4,
    limit: 3,
  });
  assert.ok(found.best, 'Must return a best convergence moment');
  assert.ok(Math.abs(found.best.time - 2.5) <= 0.04, `Best moment should lock near 2.50s beat+vocal fusion, got ${found.best.time}`);
  assert.equal(found.best.kind, 'fusion');
  assert.equal(found.best.converged, true);
  assert.ok(found.best.score >= 80);
  assert.ok(Number.isFinite(found.best.vocalAttackPct) && found.best.vocalAttackPct >= 70);
  assert.ok(Number.isFinite(found.best.beatMatchPct) && found.best.beatMatchPct >= 70);
  assert.ok(Number.isFinite(found.best.sustainPct) && found.best.sustainPct >= 50);

  const upcoming = J.getNextOptimalMoment(analysis, beats, 2.15, null, 2.0);
  assert.ok(upcoming.next, 'Must report upcoming convergence window');
  assert.ok(Math.abs(upcoming.next.time - 2.5) <= 0.05);

  const audit = J.evaluateSongCoordination(analysis, beats, [
    { text: 'Première phrase', start: 2.5, end: 3.6, interlude: false, wordsTimed: [{ text: 'Première', start: 2.5, end: 3.0, validated: true }, { text: 'phrase', start: 3.05, end: 3.55, validated: true }] },
    { text: 'Deuxième phrase', start: 5.5, end: 6.4, interlude: false, wordsTimed: [{ text: 'Deuxième', start: 5.5, end: 5.9, validated: false }] },
  ]);
  assert.equal(audit.totalLines, 2);
  assert.ok(audit.avgScore >= 50 && audit.avgScore <= 100);
  assert.equal(audit.weakestLineIdx, 1);
  assert.ok(Number.isFinite(audit.weakestScore) && audit.weakestScore <= audit.avgScore);

  const anchored = J.autoAnchorAllLinesOptimal(
    analysis,
    beats,
    [
      { text: 'Début chant', start: 2.38, end: 3.5, interlude: false },
      { text: 'Instrumental', start: 3.8, end: 4.2, interlude: true },
      { text: 'Suite chant', start: 5.2, end: 6.3, interlude: false },
    ],
    {},
    true,
  );
  assert.equal(anchored.anchoredCount, 2);
  assert.ok(Math.abs(anchored.lineTimes[0] - 2.5) <= 0.08, `Expected line 0 to snap near 2.50s, got ${anchored.lineTimes[0]}`);
  assert.ok(anchored.lineTimes[2] > anchored.lineTimes[0], 'Auto-anchored lines must remain strictly monotonic');
  assert.ok(anchored.avgScore >= 50);

  const indexHtml = readText('index.html');
  const enHtml = readText('en/index.html');
  assert.match(indexHtml, /id="btnTapStepTag"[^>]*>6 ÉTAPES</);
  assert.match(enHtml, /id="btnTapStepTag"[^>]*>6 STEPS</);
  for (const step of [1, 2, 3, 4, 5, 6]) {
    assert.match(indexHtml, new RegExp(`data-tap-step="${step}"`));
    assert.match(indexHtml, new RegExp(`data-tap-pane="${step}"`));
    assert.match(indexHtml, new RegExp(`data-step-chrono="${step}"`));
  }
  assert.match(indexHtml, /id="tapChronoBar"/);
  assert.match(indexHtml, /id="tapStepProgressFill"/);
  assert.match(indexHtml, /id="tapDurationTotal"/);
  assert.match(indexHtml, /id="tapStep1Bpm"/);
  assert.match(indexHtml, /id="tapMomentBreakdown"/);
  assert.match(indexHtml, /id="tapAutoAnchorAll"/);
  assert.match(indexHtml, /id="tapPresetMusic"/);
  assert.match(indexHtml, /id="tapCalibLatencyBtn"/);
  assert.match(indexHtml, /id="tapShiftEarly50"/);
  assert.match(indexHtml, /id="tapShiftLate10"/);
  assert.match(indexHtml, /id="tapSnapTailBtn"/);
  assert.match(indexHtml, /id="tapAuditChronoVal"/);
  assert.match(indexHtml, /id="tapResetSessionBtn"/);
  assert.match(indexHtml, /<option value="mix">/);
  assert.match(indexHtml, /id="tapApplyBestMoment"/);
  assert.match(indexHtml, /id="tapPhraseBestMoment"/);
  assert.match(indexHtml, /id="tapOptimizeAllBtn"/);
});

test('Tri-lingual adaptive learner, differential alignment, PCM onset/closure snap, and instrumental-gap non-stretching work end-to-end', async () => {
  const { postProcessTranscribedLines } = await import('../server/services/aiTranscriptionPostProcessor.ts');
  const { snapWordBoundariesToPcm16k } = await import('../server/services/whisperEngine.ts');

  // 1) Differential word timestamp preservation when "j ai" collapses to "J'ai" + glossary & chorus harmonization
  const processed = postProcessTranscribedLines({
    lines: [
      {
        start: 1.0,
        end: 3.4,
        text: "j ai chanté sous l etoile d or",
        recognitionConfidence: 0.91,
        words: [
          { text: 'j', start: 1.0, end: 1.18, recognitionConfidence: 0.9 },
          { text: 'ai', start: 1.18, end: 1.4, recognitionConfidence: 0.9 },
          { text: 'chanté', start: 1.42, end: 2.05, recognitionConfidence: 0.94 },
          { text: 'sous', start: 2.06, end: 2.38, recognitionConfidence: 0.93 },
          { text: 'l', start: 2.4, end: 2.52, recognitionConfidence: 0.9 },
          { text: 'etoile', start: 2.52, end: 3.02, recognitionConfidence: 0.89 },
          { text: 'd', start: 3.04, end: 3.16, recognitionConfidence: 0.9 },
          { text: 'or', start: 3.16, end: 3.4, recognitionConfidence: 0.92 },
        ],
      },
      {
        start: 10.0,
        end: 12.4,
        text: "J'ai chanté sous l'Étoile d'Or",
        recognitionConfidence: 0.95,
      },
    ],
    learnedGlossary: { fr: ["l'Étoile d'Or"], zh: ['星光大道'], en: ['Moonlight'] },
  });
  assert.equal(processed.lines.length, 2);
  const firstLine = processed.lines[0];
  assert.equal(firstLine.isRepeatedChorus, true);
  assert.match(firstLine.text, /^J'ai chanté sous l'Étoile d'Or$/);
  const wordChante = firstLine.words.find((w) => w.text.toLowerCase() === 'chanté');
  assert.ok(wordChante, 'Exact untouched token chanté must be present');
  assert.equal(wordChante.start, 1.42, 'Differential merge must preserve untouched acoustic start timestamp');
  assert.equal(wordChante.end, 2.05, 'Differential merge must preserve untouched acoustic end timestamp');
  assert.equal(firstLine.words[0].start, 1.0);
  assert.equal(firstLine.words[0].end, 1.4, 'Span of "j" + "ai" merged cleanly into "J\'ai"');

  // 2) Whisper 16kHz PCM onset & trailing mouth-closure trimming
  const sr = 16000;
  const pcm = new Float32Array(sr * 2);
  for (let i = Math.floor(0.5 * sr); i < Math.floor(0.85 * sr); i++) {
    pcm[i] = 0.25 * Math.sin((2 * Math.PI * 220 * i) / sr);
  }
  const snapped = snapWordBoundariesToPcm16k(
    [{ text: 'Lumière', start: 0.56, end: 1.25 }],
    pcm,
    2.0,
    sr
  );
  assert.ok(Math.abs(snapped[0].start - 0.5) <= 0.03, `Expected snapped onset near 0.50s, got ${snapped[0].start}`);
  assert.ok(snapped[0].end <= 0.92, `Expected trailing silent hang trimmed near 0.85s, got ${snapped[0].end}`);
  assert.ok(snapped[0].alignConf >= 0.82);

  // 3) Client precision refiner must NOT stretch line end across long instrumental breaks
  const J = loadAudioModule();
  const fineRate = 100;
  const nFrames = 1400;
  const vocalEnv100 = new Float32Array(nFrames);
  const wordAttack100 = new Float32Array(nFrames);
  const voicing100 = new Float32Array(nFrames);
  for (let f = 100; f <= 315; f++) { vocalEnv100[f] = 0.8; voicing100[f] = 0.9; }
  wordAttack100[100] = 0.85;
  for (let f = 950; f <= 1120; f++) { vocalEnv100[f] = 0.78; voicing100[f] = 0.88; }
  wordAttack100[950] = 0.82;

  const precisionRes = J.refineTranscribedLinesPrecision(
    {
      duration: 14.0,
      fineRate,
      vocalEnv100,
      wordAttack100,
      voicing100,
    },
    [
      {
        start: 1.04,
        end: 3.15,
        text: 'Première phrase',
        language: 'fr',
        words: [
          { text: 'Première', start: 1.04, end: 2.0 },
          { text: 'phrase', start: 2.02, end: 3.15 },
        ],
      },
      {
        start: 9.52,
        end: 11.2,
        text: 'Deuxième phrase',
        language: 'fr',
        words: [
          { text: 'Deuxième', start: 9.52, end: 10.35 },
          { text: 'phrase', start: 10.36, end: 11.2 },
        ],
      },
    ],
    { totalDur: 14.0, lang: 'fr' }
  );
  assert.equal(precisionRes.lines.length, 2);
  assert.ok(
    precisionRes.lines[0].end <= 3.4,
    `Line 0 must not stretch across 6.3s instrumental gap; got end=${precisionRes.lines[0].end}`
  );
  assert.ok(precisionRes.lipSyncStats && typeof precisionRes.lipSyncStats.avgDriftMs === 'number');

  // 4) Tri-lingual J.aiVocabLearner works in-memory and exports bounded glossary
  J.aiVocabLearner.clear();
  const learnedCount = J.aiVocabLearner.learnFromEdits(
    'Je veux voir les etoiles et starlight',
    "Je veux voir les Étoiles d'Or et Moonlight 星光大道",
    'multi'
  );
  assert.ok(learnedCount >= 2);
  const glossary = J.aiVocabLearner.getGlossary(10);
  assert.ok(glossary.zh.includes('星光大道'));
  assert.ok(glossary.fr.some((t) => /Étoiles/i.test(t)));

  // 5) Server pipeline includes ThinkingLevel.LOW optimization and learnedGlossary forwarding
  const serverSrc = readText('server.ts');
  assert.match(serverSrc, /ThinkingLevel\.LOW/);
  assert.match(serverSrc, /learnedGlossary/);
  assert.match(serverSrc, /previousLinesTail/);
});

test('Tap Studio parabolic sub-frame refinement, O(log N) peak cache, beat subdivisions, groove propagator & UI controls work cleanly', () => {
  const J = loadAudioModule();

  // 1) Parabolic vertex achieves <10ms sub-frame resolution between adjacent 100Hz bins
  const attArr = new Float32Array(300);
  attArr[149] = 0.72;
  attArr[150] = 0.90;
  attArr[151] = 0.84;
  const subT = J.refinePeakParabolic100(attArr, 150, 100);
  assert.ok(subT > 1.500 && subT < 1.505, `Expected sub-frame peak between 1.501 and 1.504, got ${subT}`);

  // 2) Beat subdivision grid & O(log N) cached peak lookup
  const grid = J.buildBeatSubdivisionGrid([1.0, 1.5, 2.0, 2.5, 3.0], 2);
  assert.equal(grid.length, 9);
  assert.equal(grid[1].time, 1.25);
  assert.equal(grid[0].isDownbeat, true);
  assert.equal(grid[2].isDownbeat, false);

  const fineRate = 100;
  const nFrames = 800;
  const vocalEnv100 = new Float32Array(nFrames);
  const wordAttack100 = new Float32Array(nFrames);
  for (let i = 123; i < 200; i++) vocalEnv100[i] = 0.8;
  wordAttack100[124] = 0.72;
  wordAttack100[125] = 0.94;
  wordAttack100[126] = 0.80;
  const beats = [0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 3.5, 4.0, 4.5, 5.0];
  const analysis = { duration: 8.0, fineRate, vocalEnv100, wordAttack100, beats };

  const cachedPeaks = J.getOptimalPeakCache(analysis, beats, 2);
  assert.ok(Array.isArray(cachedPeaks) && cachedPeaks.length >= 1);
  assert.ok(analysis._optPeakCache && Array.isArray(analysis._optPeakCache.peaks));

  const optNext = J.getNextOptimalMoment(analysis, beats, 1.0, null, 2.0, 2);
  assert.ok(optNext.next && Math.abs(optNext.next.time - 1.25) <= 0.04, `Subdiv 1/2 peak should fuse at ~1.25s, got ${optNext.next && optNext.next.time}`);
  assert.equal(optNext.next.converged, true);

  // 3) Tap-driven rhythmic groove propagator learns user offset and projects monotonic lines
  const lines = [
    { text: 'Ligne un', start: 1.0, end: 1.8, interlude: false },
    { text: 'Ligne deux', start: 2.0, end: 2.8, interlude: false },
    { text: 'Ligne trois', start: 3.0, end: 3.9, interlude: false },
    { text: 'Ligne quatre', start: 4.0, end: 4.9, interlude: false },
  ];
  const propagated = J.propagateGrooveFromTaps(
    analysis,
    beats,
    lines,
    [{ kind: 'line', i: 0 }, { kind: 'line', i: 1 }],
    { 0: 1.04, 1: 2.04 },
    { subdiv: 2, fromLine: 0 },
  );
  assert.equal(propagated.grooveOffsetMs, 40);
  assert.equal(propagated.propagatedCount, 2);
  assert.ok(propagated.lineTimes[2] > propagated.lineTimes[1]);
  assert.ok(propagated.lineTimes[3] > propagated.lineTimes[2]);

  // 4) Built HTML & UI bindings include interactive radar, line-coupled shift, groove propagator, and real Skills Coach
  const indexHtml = readText('index.html');
  const enHtml = readText('en/index.html');
  const ui = readText('src/12_ui.js');
  for (const id of ['tapBeatSubdiv', 'tapSnapPeakBtn', 'tapPropagateGrooveBtn', 'tapSkillsCoachBtn', 'tapSkillsAdvice']) {
    assert.match(indexHtml, new RegExp(`id="${id}"`));
    assert.match(enHtml, new RegExp(`id="${id}"`));
  }
  assert.match(ui, /function getTapRadarTimeFromEvent\(/);
  assert.match(ui, /function snapTapLinePeak\(/);
  assert.match(ui, /function propagateTapGroove\(/);
  assert.match(ui, /async function runTapSkillsCoach\(/);
  assert.match(ui, /fetch\('\/api\/skills\/load-context'/);
  assert.match(ui, /BracketLeft/);
  assert.match(ui, /BracketRight/);
});

test('Word+Beat pro coordinator, auto video-cut beat/voice alignment, live #btnTap readiness, and dynamic 20-skill coach work end-to-end', () => {
  const J = loadAudioModule();
  const fineRate = 100;
  const nFrames = 600;
  const vocalEnv100 = new Float32Array(nFrames);
  const wordAttack100 = new Float32Array(nFrames);
  const voicing100 = new Float32Array(nFrames);

  for (let f = 100; f < 420; f++) {
    vocalEnv100[f] = 0.78;
    voicing100[f] = 0.85;
  }
  wordAttack100[100] = 0.90;
  wordAttack100[199] = 0.72;
  wordAttack100[200] = 0.92;
  wordAttack100[201] = 0.80;
  wordAttack100[300] = 0.88;

  const beats = [0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 3.5, 4.0];
  const analysis = { duration: 6.0, fineRate, vocalEnv100, wordAttack100, voicing100, beats };

  // 1) Beat + Subdivision + Vocal word coordinator snaps beat-adjacent words monotonically
  const wordsIn = [
    { text: 'Chanter', start: 1.0, end: 1.97 },
    { text: 'toujours', start: 2.03, end: 3.0 },
  ];
  const proWords = J.coordinatePhraseWordsPro(analysis, beats, wordsIn, 1.0, 3.0, 'fr', { subdiv: 2 });
  assert.equal(proWords.length, 2);
  assert.ok(Math.abs(proWords[1].start - 2.0) <= 0.045, `Expected word "toujours" to coordinate near 2.0s beat+vocal fusion, got ${proWords[1].start}`);
  assert.ok(proWords[0].end <= proWords[1].start);
  assert.ok(proWords.every((w) => (w.end - w.start) >= 0.045));

  // 2) Auto video-cut alignment snaps internal "/" cuts onto vocal + beat peaks within bounds
  const cutRes = J.suggestCutTimesOnMusic(analysis, beats, { start: 1.0, end: 3.6 }, 3, 2);
  assert.equal(cutRes.offsets.length, 2);
  assert.ok(cutRes.cutTime[1] > 0.2 && cutRes.cutTime[2] > cutRes.cutTime[1]);
  assert.ok(Math.abs((1.0 + cutRes.cutTime[1]) - 2.0) <= 0.12, `Cut 1 should anchor near 2.0s fusion peak, got ${1.0 + cutRes.cutTime[1]}`);
  assert.equal(cutRes.alignedToBeats, true);

  // 3) UI & built editions include tapSnapCutsBtn, readiness summary, hit pins, throttled chronos, and dynamic /api/skills/select
  const indexHtml = readText('index.html');
  const enHtml = readText('en/index.html');
  const ui = readText('src/12_ui.js');
  assert.match(indexHtml, /id="tapSnapCutsBtn"/);
  assert.match(enHtml, /id="tapSnapCutsBtn"/);
  assert.match(ui, /function getTapReadinessSummary\(/);
  assert.match(ui, /function autoSnapTapCuts\(/);
  assert.match(ui, /tap\._chronoEls/);
  assert.match(ui, /tap\.hitPins/);
  assert.match(ui, /fetch\('\/api\/skills\/select'/);
});
