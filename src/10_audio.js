/* ============================================================
   JIZURA — audio: decode, energy envelope, onset, BPM & beat grid
   ============================================================ */
(() => {
'use strict';

J.analyzeAudio = async (file) => {
  const buf = await file.arrayBuffer();
  const AC = window.AudioContext || window.webkitAudioContext;
  const ac = new AC();
  let audioBuffer;
  try { audioBuffer = await ac.decodeAudioData(buf.slice(0)); } finally { try { ac.close(); } catch (e) {} }
  const sr = audioBuffer.sampleRate, len = audioBuffer.length, ch = audioBuffer.numberOfChannels;
  const mono = new Float32Array(len);
  const sideMono = ch >= 2 ? new Float32Array(len) : null;
  if (ch >= 2) {
    const chL = audioBuffer.getChannelData(0), chR = audioBuffer.getChannelData(1);
    for (let i = 0; i < len; i++) {
      mono[i] = 0.5 * (chL[i] + chR[i]);       // Mid (center lead vocal focus)
      sideMono[i] = 0.5 * (chL[i] - chR[i]);   // Side (stereo instruments, harmonies, reverb)
    }
    if (ch > 2) {
      for (let c = 2; c < ch; c++) { const d = audioBuffer.getChannelData(c); for (let i = 0; i < len; i++) mono[i] = (mono[i] * c + d[i]) / (c + 1); }
    }
  } else {
    const d = audioBuffer.getChannelData(0);
    for (let i = 0; i < len; i++) mono[i] = d[i];
  }

  // Stage 1: Non-destructive audio normalization for analysis ONLY (original audioBuffer stays 100% untouched for playback & export)
  let rawPeak = 0, rawSqSum = 0, clippedSamples = 0;
  for (let i = 0; i < len; i++) {
    const x = mono[i];
    const ax = x < 0 ? -x : x;
    if (ax > rawPeak) rawPeak = ax;
    if (ax >= 0.985) clippedSamples++;
    rawSqSum += x * x;
  }
  const clipRatio = clippedSamples / Math.max(1, len);
  const rawRms = Math.sqrt(rawSqSum / Math.max(1, len));
  const targetRms = 0.14;
  const normGain = rawRms > 1e-5 ? Math.min(8.0, Math.min(0.92 / Math.max(1e-4, rawPeak), targetRms / rawRms)) : 1.0;
  const normMono = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const v = mono[i] * normGain;
    normMono[i] = v > 1 ? 1 : v < -1 ? -1 : v;
  }

  const rate = 50, hop = Math.round(sr / rate), n = Math.floor(len / hop);
  const energy = new Float32Array(n), flux = new Float32Array(n);
  const vocalEnergy = new Float32Array(n);

  // High-resolution 100 Hz (10ms) acoustic features for word & character forced alignment & VAD
  const fineRate = 100, fineHop = Math.max(1, Math.round(sr / fineRate)), fn = Math.floor(len / fineHop);
  const vocalEnv100 = new Float32Array(fn);
  const consonantFlux100 = new Float32Array(fn);
  const voicing100 = new Float32Array(fn);
  const wordAttack100 = new Float32Array(fn);
  const sideRatio100 = new Float32Array(fn);

  // Filter constants:
  // 1) Vocal formant bandpass (~300Hz - ~3400Hz)
  // 2) Consonant/plosive/sibilant attack bandpass (~2200Hz - ~6500Hz)
  const dt = 1 / sr;
  const aVHP = (1 / (2 * Math.PI * 300)) / (1 / (2 * Math.PI * 300) + dt);
  const aVLP = dt / (1 / (2 * Math.PI * 3400) + dt);
  const aCHP = (1 / (2 * Math.PI * 2200)) / (1 / (2 * Math.PI * 2200) + dt);
  const aCLP = dt / (1 / (2 * Math.PI * 6500) + dt);

  let prevHP = 0, prevX = 0;
  let prevVHP = 0, prevVX = 0, prevVLP = 0;
  let prevCHP = 0, prevCX = 0, prevCLP = 0;

  for (let f = 0; f < fn; f++) {
    let e = 0, eh = 0, ve = 0, ce = 0, se = 0;
    const i0 = f * fineHop;
    const end = Math.min(len, (f + 1) * fineHop);
    const cnt = Math.max(1, end - i0);
    for (let i = i0; i < end; i++) {
      const x = normMono[i];
      e += x * x;
      if (sideMono) {
        const sx = sideMono[i] * normGain;
        se += sx * sx;
      }
      const hp = 0.92 * (prevHP + x - prevX); prevHP = hp; prevX = x; eh += hp * hp;

      const vhp = aVHP * (prevVHP + x - prevVX); prevVHP = vhp; prevVX = x;
      const vlp = prevVLP + aVLP * (vhp - prevVLP); prevVLP = vlp;
      ve += vlp * vlp;

      const chp = aCHP * (prevCHP + x - prevCX); prevCHP = chp; prevCX = x;
      const clp = prevCLP + aCLP * (chp - prevCLP); prevCLP = clp;
      ce += clp * clp;
    }
    const rmsAll = Math.sqrt(e / cnt);
    const rmsVoc = Math.sqrt(ve / cnt);
    const rmsCon = Math.sqrt(ce / cnt);
    const rmsHp = Math.sqrt(eh / cnt);
    const rmsSide = sideMono ? Math.sqrt(se / cnt) : 0;

    vocalEnv100[f] = rmsVoc;
    consonantFlux100[f] = rmsCon;
    voicing100[f] = rmsAll > 1e-5 ? Math.min(1, rmsVoc / (rmsAll + 1e-5)) : 0;
    sideRatio100[f] = sideMono && (rmsAll + rmsSide) > 1e-5 ? Math.min(1, rmsSide / (rmsAll + 1e-5)) : 0;

    // Downsample 2x into 50Hz song-level buffers cleanly without second pass
    const f50 = f >> 1;
    if (f50 < n) {
      if ((f & 1) === 0) {
        energy[f50] = rmsAll * rmsAll;
        flux[f50] = rmsHp * rmsHp;
        vocalEnergy[f50] = rmsVoc * rmsVoc;
      } else {
        energy[f50] = Math.sqrt(0.5 * (energy[f50] + rmsAll * rmsAll));
        flux[f50] = Math.sqrt(0.5 * (flux[f50] + rmsHp * rmsHp));
        vocalEnergy[f50] = Math.sqrt(0.5 * (vocalEnergy[f50] + rmsVoc * rmsVoc));
      }
    }
  }
  if ((fn & 1) === 1 && n > 0 && (fn >> 1) < n) {
    const last50 = fn >> 1;
    energy[last50] = Math.sqrt(energy[last50]);
    flux[last50] = Math.sqrt(flux[last50]);
    vocalEnergy[last50] = Math.sqrt(vocalEnergy[last50]);
  }

  // Word pronunciation attack strength at 100Hz (10ms)
  for (let f = 1; f < fn; f++) {
    let vMean = 0, cMean = 0, k = 0;
    for (let j = Math.max(0, f - 5); j < f; j++) {
      vMean += Math.log(1e-4 + vocalEnv100[j]);
      cMean += Math.log(1e-4 + consonantFlux100[j]);
      k++;
    }
    const vJump = Math.max(0, Math.log(1e-4 + vocalEnv100[f]) - vMean / Math.max(1, k));
    const cJump = Math.max(0, Math.log(1e-4 + consonantFlux100[f]) - cMean / Math.max(1, k));
    wordAttack100[f] = +(0.68 * vJump + 0.52 * cJump).toFixed(5);
  }

  // onset strength: positive change of log high-passed energy vs local mean
  const onset = new Float32Array(n), vocalOnset = new Float32Array(n);
  for (let f = 1; f < n; f++) {
    const cur = Math.log(1e-4 + flux[f]);
    let m = 0, k = 0; for (let j = Math.max(0, f - 4); j < f; j++) { m += Math.log(1e-4 + flux[j]); k++; }
    onset[f] = Math.max(0, cur - m / Math.max(1, k));

    const vcur = Math.log(1e-4 + vocalEnergy[f]);
    let vm = 0, vk = 0; for (let j = Math.max(0, f - 6); j < f; j++) { vm += Math.log(1e-4 + vocalEnergy[j]); vk++; }
    vocalOnset[f] = Math.max(0, vcur - vm / Math.max(1, vk));
  }

  // Stage 1: Detect silence sections (RMS below adaptive floor >= 0.35s) on original timeline
  const sortedTotal = Array.from(energy).sort((a, b) => a - b);
  const p95Total = sortedTotal[Math.floor(sortedTotal.length * 0.95)] || 1e-3;
  const silenceThr = Math.max(1e-6, p95Total * 0.025);
  const silenceSegments = [];
  let inSil = false, silStart = 0;
  for (let f = 0; f < n; f++) {
    const isSil = energy[f] < silenceThr;
    const t = f / rate;
    if (isSil && !inSil) { inSil = true; silStart = t; }
    else if (!isSil && inSil) {
      if (t - silStart >= 0.35) silenceSegments.push({ start: +silStart.toFixed(3), end: +t.toFixed(3) });
      inSil = false;
    }
  }
  if (inSil && len / sr - silStart >= 0.35) silenceSegments.push({ start: +silStart.toFixed(3), end: +(len / sr).toFixed(3) });

  // Detect vocal active phrase segments & potential overlapping backing/stereo vocal regions
  const sortedVocal = Array.from(vocalEnergy).sort((a, b) => a - b);
  const vFloor20 = sortedVocal[Math.floor(sortedVocal.length * 0.2)] || 1e-5;
  const vPeak95 = sortedVocal[Math.floor(sortedVocal.length * 0.95)] || 1e-3;
  const vThresh = Math.max(silenceThr * 1.35, vFloor20 * 1.6, vPeak95 * 0.14);
  const vocalSegments = [];
  const overlapSegments = [];
  let inSeg = false, segStart = 0;
  let inOv = false, ovStart = 0;
  for (let f = 0; f < n; f++) {
    const isVoice = vocalEnergy[f] > vThresh;
    const t = f / rate;
    if (isVoice && !inSeg) { inSeg = true; segStart = t; }
    else if (!isVoice && inSeg) {
      if (t - segStart >= 0.35) vocalSegments.push({ start: +segStart.toFixed(3), end: +t.toFixed(3) });
      inSeg = false;
    }
    const f100 = Math.min(fn - 1, f * 2);
    const isOvFrame = isVoice && sideMono && sideRatio100[f100] > 0.38 && voicing100[f100] > 0.34;
    if (isOvFrame && !inOv) { inOv = true; ovStart = t; }
    else if (!isOvFrame && inOv) {
      if (t - ovStart >= 0.4) overlapSegments.push({ start: +ovStart.toFixed(3), end: +t.toFixed(3) });
      inOv = false;
    }
  }
  if (inSeg && len / sr - segStart >= 0.35) vocalSegments.push({ start: +segStart.toFixed(3), end: +(len / sr).toFixed(3) });
  if (inOv && len / sr - ovStart >= 0.4) overlapSegments.push({ start: +ovStart.toFixed(3), end: +(len / sr).toFixed(3) });
  // Fallback segmentation from vocal onset peaks for heavily compressed tracks without true silence
  if (vocalSegments.length === 0 && audioBuffer.duration > 2) {
    const segStep = Math.max(2.5, Math.min(4.5, audioBuffer.duration / 8));
    for (let t = 0.5; t < audioBuffer.duration - 1.0; t += segStep) {
      vocalSegments.push({ start: +t.toFixed(3), end: +Math.min(audioBuffer.duration, t + segStep - 0.2).toFixed(3) });
    }
  }

  // tempo via autocorrelation (70..180 BPM) — used strictly for video cut/visual pulse, NEVER to override vocal forced alignment
  const minLag = Math.round(rate * 60 / 180), maxLag = Math.round(rate * 60 / 70);
  let best = 0, bestLag = Math.round(rate * 0.5);
  const scores = [];
  for (let lag = minLag; lag <= maxLag; lag++) {
    let s = 0; for (let f = lag; f < n; f++) s += onset[f] * onset[f - lag];
    const bpm = 60 * rate / lag;
    const w = Math.exp(-0.5 * Math.pow(Math.log2(bpm / 125) / 0.7, 2));
    s *= w; scores[lag] = s;
    if (s > best) { best = s; bestLag = lag; }
  }
  let lagF = bestLag;
  if (scores[bestLag - 1] != null && scores[bestLag + 1] != null) {
    const a = scores[bestLag - 1], b = scores[bestLag], c = scores[bestLag + 1];
    const d = (a - 2 * b + c); if (d !== 0) lagF = bestLag + 0.5 * (a - c) / d;
  }
  const period = lagF / rate;
  // phase
  let bestPh = 0, bestPS = -1;
  for (let ph = 0; ph < lagF; ph += 0.5) {
    let s = 0; for (let t = ph; t < n; t += lagF) s += onset[Math.round(t)] || 0;
    if (s > bestPS) { bestPS = s; bestPh = ph; }
  }
  const beats = [];
  for (let t = bestPh / rate; t < audioBuffer.duration; t += period) beats.push(+t.toFixed(4));
  // normalised energy (0..1, 95th percentile)
  const energyN = new Float32Array(n);
  for (let f = 0; f < n; f++) energyN[f] = Math.min(1, energy[f] / p95Total);
  // waveform peaks for the timeline
  const bins = 1600, peaks = new Float32Array(bins), per = Math.max(1, Math.floor(len / bins));
  for (let b = 0; b < bins; b++) { let m = 0; for (let i = b * per, e = Math.min(len, (b + 1) * per); i < e; i += 4) { const v = Math.abs(mono[i]); if (v > m) m = v; } peaks[b] = m; }

  // Acoustic classification: singing vs speech vs instrumental vs combination + instrumental gap detection
  const durSec = audioBuffer.duration;
  const rawAudioExt = ((file.name || '').match(/\.([^.]+)$/) || ['', ''])[1].toUpperCase();
  const mimeSub = (file.type || '').split('/').pop() || '';
  const format = rawAudioExt || (mimeSub ? mimeSub.replace(/^x-/, '').toUpperCase() : 'AUDIO');

  const instrumentalSegments = [];
  let cursor = 0;
  for (const seg of vocalSegments) {
    if (seg.start - cursor >= 2.4) {
      instrumentalSegments.push({ start: +cursor.toFixed(3), end: +seg.start.toFixed(3) });
    }
    cursor = Math.max(cursor, seg.end);
  }
  if (durSec - cursor >= 2.8) {
    instrumentalSegments.push({ start: +cursor.toFixed(3), end: +durSec.toFixed(3) });
  }

  let vocalActiveFrames = 0;
  let totalEnergySum = 0;
  let vocalEnergySum = 0;
  let onsetDensitySum = 0;
  for (let f = 0; f < n; f++) {
    totalEnergySum += energy[f];
    vocalEnergySum += vocalEnergy[f];
    onsetDensitySum += onset[f];
    if (vocalEnergy[f] > vThresh) vocalActiveFrames++;
  }
  const vocalRatio = n > 0 ? vocalActiveFrames / n : 0;
  const vocalFormantShare = totalEnergySum > 1e-6 ? vocalEnergySum / totalEnergySum : 0;
  const beatLocked = best > 0 && beats.length >= 4;
  let acousticType = 'singing';
  if (vocalRatio < 0.08 || (vocalFormantShare < 0.14 && beatLocked)) {
    acousticType = 'instrumental';
  } else if (!beatLocked && vocalRatio > 0.18 && instrumentalSegments.length <= 1 && (onsetDensitySum / Math.max(1, n)) < 0.14) {
    acousticType = 'speech';
  } else if (instrumentalSegments.length >= 2 && vocalRatio < 0.72) {
    acousticType = 'combination';
  }

  // FUNCTION 08 Track-level & 100Hz frame-level Audio Clarity, Noise, Clipping/Distortion & Reverberation Metrics
  const vFloor10 = sortedVocal[Math.floor(sortedVocal.length * 0.12)] || 1e-5;
  const vMed50 = sortedVocal[Math.floor(sortedVocal.length * 0.50)] || 1e-4;
  const trackSnrRatio = vPeak95 / Math.max(1e-5, vFloor10);
  const trackNoiseScore = J.clamp(1 - Math.log10(Math.max(1.2, trackSnrRatio)) / 1.85, 0, 1);

  // Estimate reverberation via persistence ratio after vocal peaks (high sustained tail / sluggish decay vs dry consonants)
  let decaySum = 0, decayCnt = 0;
  for (let f = 6; f < fn - 6; f++) {
    if (vocalEnv100[f] > vFloor10 * 2.5 && wordAttack100[f] < 0.08) {
      const ratio = Math.min(1, vocalEnv100[f] / Math.max(1e-5, vocalEnv100[f - 5]));
      if (ratio > 0.72 && ratio < 1.06) { decaySum += ratio; decayCnt++; }
    }
  }
  const reverbTailScore = decayCnt > 8 ? J.clamp((decaySum / decayCnt - 0.74) / 0.22, 0, 1) : 0.18;
  const clarity100 = new Float32Array(fn);
  let claritySum = 0, ovFrames = 0;
  for (let f = 0; f < fn; f++) {
    const localSnr = J.clamp((vocalEnv100[f] / Math.max(1e-5, Math.sqrt(vFloor10) * 1.4) - 0.5) / 5.0, 0.08, 1.0);
    const vadClarity = 0.55 * localSnr + 0.45 * voicing100[f];
    const ovDrag = sideRatio100[f] > 0.36 ? (sideRatio100[f] - 0.36) * 0.6 : 0;
    const revDrag = reverbTailScore * 0.22;
    const clipDrag = clipRatio > 0.008 ? Math.min(0.35, clipRatio * 12) : 0;
    const c = J.clamp(vadClarity * (1 - 0.35 * trackNoiseScore) - ovDrag - revDrag - clipDrag, 0.08, 0.97);
    clarity100[f] = +c.toFixed(3);
    claritySum += c;
    if (sideRatio100[f] > 0.38 && voicing100[f] > 0.34) ovFrames++;
  }
  const avgClarity = +(claritySum / Math.max(1, fn)).toFixed(3);
  const overlapRatio = +(ovFrames / Math.max(1, fn)).toFixed(3);
  const qualityConditions = {
    isNoisy: trackNoiseScore > 0.54 || trackSnrRatio < 6.5,
    noiseScore: +trackNoiseScore.toFixed(3),
    isDistorted: clipRatio > 0.006,
    clipRatio: +clipRatio.toFixed(4),
    isReverberated: reverbTailScore > 0.52,
    reverbScore: +reverbTailScore.toFixed(3),
    hasOverlappingSingers: overlapSegments.length > 0 || overlapRatio > 0.08,
    overlapRatio,
    avgClarity,
  };

  const preprocessing = {
    sampleRate: sr,
    duration: +durSec.toFixed(3),
    channels: ch,
    normGain: +normGain.toFixed(3),
    rmsDb: +(20 * Math.log10(Math.max(1e-5, rawRms))).toFixed(1),
    peakDb: +(20 * Math.log10(Math.max(1e-5, rawPeak))).toFixed(1),
    silenceCount: silenceSegments.length,
    vocalPhraseCount: vocalSegments.length,
    instrumentalGapCount: instrumentalSegments.length,
    overlapSegmentCount: overlapSegments.length,
    shouldSeparate: ch >= 2 || vocalFormantShare < 0.45,
    timelinePreserved: true,
    qualityConditions,
  };

  const acousticSummary = {
    audioType: acousticType,
    vocalRatio: +vocalRatio.toFixed(3),
    vocalFormantShare: +vocalFormantShare.toFixed(3),
    silenceCount: silenceSegments.length,
    instrumentalGapCount: instrumentalSegments.length,
    vocalPhraseCount: vocalSegments.length,
    overlapSegmentCount: overlapSegments.length,
    avgClarity,
    qualityConditions,
    sampleRate: sr,
    channels: ch,
    format,
  };

  return {
    name: file.name, format, duration: audioBuffer.duration, sampleRate: sr, channels: ch, buffer: audioBuffer,
    bpm: Math.round(60 / period * 10) / 10, beats, energy: energyN, energyRate: rate, peaks,
    vocalEnergy, vocalOnset, silenceSegments, vocalSegments, instrumentalSegments, overlapSegments,
    preprocessing, acousticSummary, qualityConditions,
    fineRate, vocalEnv100, consonantFlux100, voicing100, wordAttack100, sideRatio100, clarity100,
  };
};

/* Language-aware tokenization for karaoke word & character alignment:
   - Chinese: individual Chinese characters as separate aligned tokens
   - Japanese: kanji individually, kana + small yoon/sokuon/prolonged mark as mora clusters
   - Thai / Lao / Khmer / Myanmar (no-space scripts): Intl.Segmenter word segmentation when supported
   - Korean & Latin/Vietnamese: words preserved with apostrophe contractions & trailing light punctuation */
J.tokenizeKaraokeWords = (text, lang) => {
  const clean = String(text || '').trim();
  if (!clean) return [];
  const normLang = String(lang || '').toLowerCase();
  const hasCjk = /[\u4e00-\u9fff\u3400-\u4dbf\u3040-\u309f\u30a0-\u30ff]/.test(clean);
  const hasNoSpaceSea = /[\u0e00-\u0e7f\u0e80-\u0eff\u1780-\u17ff\u1000-\u109f]/.test(clean);

  const tokens = [];
  if (hasNoSpaceSea && typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
    const segLocale = normLang.startsWith('th') ? 'th' : normLang.startsWith('km') ? 'km' : normLang.startsWith('lo') ? 'lo' : 'th';
    try {
      const segmenter = new Intl.Segmenter(segLocale, { granularity: 'word' });
      for (const part of segmenter.segment(clean)) {
        const s = part.segment.trim();
        if (!s) continue;
        if (hasCjk && /[\u4e00-\u9fff\u3400-\u4dbf]/.test(s)) {
          for (const ch of s) tokens.push(ch);
        } else {
          tokens.push(s);
        }
      }
      if (tokens.length) return tokens;
    } catch (e) {}
  }

  const re = /[¿¡]?[A-Za-zÀ-ÿ\u0100-\u024f\u1e00-\u1eff0-9]+(?:['’\-][A-Za-zÀ-ÿ\u0100-\u024f\u1e00-\u1eff0-9]+)*[,.;:!?…]?|[\uac00-\ud7af]+[,.;:!?…]?|[\u3040-\u309f\u30a0-\u30ff][\u3041\u3043\u3045\u3047\u3049\u3063\u3083\u3085\u3087\u308e\u30a1\u30a3\u30a5\u30a7\u30a9\u30c3\u30e3\u30e5\u30e7\u30ee\u30fc]*[、。，．！？…]?|[\u4e00-\u9fff\u3400-\u4dbf][、。，．！？…]?|[^\s]/g;
  const rawTokens = clean.match(re) || [clean];
  for (const tk of rawTokens) {
    if (/^[.,!?;:…、。，．！？」』）)]+$/.test(tk) && tokens.length) {
      tokens[tokens.length - 1] += tk;
    } else if (/^[\u4e00-\u9fff\u3400-\u4dbf]{2,}$/.test(tk)) {
      for (const ch of tk) tokens.push(ch);
    } else {
      tokens.push(tk);
    }
  }
  return tokens;
};

/* Build character-level timestamps inside a word, warping along real 10ms vocal acoustic energy when available */
J.buildCharTimings = (wordText, start, end, analysis) => {
  const chars = Array.from(String(wordText || ''));
  const n = chars.length;
  const s = Math.max(0, Number(start) || 0);
  const e = Math.max(s + 0.015, Number(end) || s + 0.16);
  if (!n) return [];
  if (n === 1) return [{ ch: chars[0], start: +s.toFixed(3), end: +e.toFixed(3) }];

  const weights = chars.map(ch => {
    if (/[aeiouyàâäéèêëîïôöùûüÿæœáàảãạăắằẳẵặâấầẩẫậéèẻẽẹêếềểễệíìỉĩịóòỏõọôốồổỗộơớờởỡợúùủũụưứừửữựýỳỷỹỵ]/i.test(ch)) return 1.38;
    if (/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/.test(ch)) return 1.4;
    if (/[bcdfgjklmnpqrstvwxz]/i.test(ch)) return 0.85;
    if (/[0-9]/.test(ch)) return 1.0;
    return 0.28;
  });
  const totalW = weights.reduce((a, b) => a + b, 0) || n;

  const env = analysis && analysis.vocalEnv100;
  const att = analysis && analysis.wordAttack100;
  const fr = (analysis && analysis.fineRate) || 100;
  const dur = e - s;
  if (env && env.length && fr > 0 && dur >= 0.06) {
    const steps = Math.max(n * 3, Math.min(48, Math.round(dur * fr)));
    const cdf = new Float64Array(steps + 1);
    for (let i = 1; i <= steps; i++) {
      const t = s + ((i - 0.5) / steps) * dur;
      const fi = Math.min(env.length - 1, Math.max(0, Math.round(t * fr)));
      const ac = Math.pow(Math.max(1e-4, env[fi]), 0.5) + (att ? Math.min(1.5, att[fi]) * 0.25 : 0);
      cdf[i] = cdf[i - 1] + (0.45 + 0.55 * ac);
    }
    const cdfTot = cdf[steps] || 1;
    const sampleT = (frac) => {
      const tgt = Math.max(0, Math.min(1, frac)) * cdfTot;
      let lo = 0, hi = steps;
      while (lo < hi) { const m = (lo + hi) >> 1; if (cdf[m] < tgt) lo = m + 1; else hi = m; }
      const prev = lo > 0 ? cdf[lo - 1] : 0;
      const seg = Math.max(1e-6, cdf[lo] - prev);
      const pos = Math.max(0, (lo - 1 + (lo > 0 ? (tgt - prev) / seg : 0)) / steps);
      return s + pos * dur;
    };
    let acc = 0;
    let prevEnd = s;
    return chars.map((ch, idx) => {
      acc += weights[idx];
      const cs = +prevEnd.toFixed(3);
      const rawEnd = idx === n - 1 ? e : sampleT(acc / totalW);
      const remain = n - 1 - idx;
      const maxEnd = e - remain * 0.006;
      const ce = idx === n - 1 ? +e.toFixed(3) : +Math.min(maxEnd, Math.max(cs + 0.006, rawEnd)).toFixed(3);
      prevEnd = ce;
      return { ch, start: cs, end: ce };
    });
  }

  let cur = s;
  return chars.map((ch, idx) => {
    const step = (weights[idx] / totalW) * dur;
    const cs = +cur.toFixed(3);
    cur += step;
    const ce = idx === n - 1 ? +e.toFixed(3) : +Math.max(cs + 0.008, cur).toFixed(3);
    return { ch, start: cs, end: ce };
  });
};

/* Phonetic word statistics used by Viterbi DP acoustic forced alignment */
function wordPhoneticStats(tk) {
  const stripped = String(tk || '').replace(/[^\p{L}\p{N}]/gu, '');
  if (!stripped) return { weight: 0.35, hasStrongOnset: false };
  const hasStrongOnset = /^[bcdfghjkpqstvwxzBCDFGHJKPQSTVWXZ\u00c7\u00e7\u0111\u0110]/.test(stripped);
  if (/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/.test(stripped)) {
    return { weight: Math.max(0.85, [...stripped].length * 1.15), hasStrongOnset: true };
  }
  const vowelGroups = stripped.match(/[aeiouyàâäéèêëîïôöùûüÿæœáàảãạăắằẳẵặâấầẩẫậéèẻẽẹêếềểễệíìỉĩịóòỏõọôốồổỗộơớờởỡợúùủũụưứừửữựýỳỷỹỵ]+/gi);
  const syl = vowelGroups ? vowelGroups.length : 1;
  return { weight: Math.max(0.65, syl * 0.85 + stripped.length * 0.14), hasStrongOnset };
}

/* Viterbi Dynamic Programming Acoustic Forced Alignment (NOT uniform, NOT text-length-only, NOT beat-only):
   Places word & character boundaries on detected 10ms vocal formant sustains + consonant/plosive attacks,
   trims inter-word pauses/silences, and computes real acoustic alignmentConfidence & speaker metadata. */
J.alignWordsAcoustic = (analysis, text, tStart, tEnd, lang, speaker = 'Lead', recConf = 0.9) => {
  const tokens = J.tokenizeKaraokeWords(text, lang);
  const s = Math.max(0, Number(tStart) || 0);
  const e = Math.max(s + 0.15, Number(tEnd) || s + 2.0);
  if (!tokens.length) return [];

  const stats = tokens.map(wordPhoneticStats);
  const weights = stats.map(st => st.weight);
  const totalW = weights.reduce((a, b) => a + b, 0) || tokens.length;

  const env = analysis && (analysis.vocalEnv100 || analysis.vocalEnergy);
  const att = analysis && (analysis.wordAttack100 || analysis.vocalOnset);
  const con = analysis && analysis.consonantFlux100;
  const sideMap = analysis && analysis.sideRatio100;
  const er = (analysis && analysis.vocalEnv100 ? analysis.fineRate : analysis && analysis.energyRate) || 100;
  const useAcoustic = !!(env && env.length && er > 0);

  if (!useAcoustic) {
    let cur = s;
    return tokens.map((tk, wi) => {
      const dur = (weights[wi] / totalW) * (e - s);
      const ws = +cur.toFixed(3);
      cur += dur;
      const we = wi === tokens.length - 1 ? +e.toFixed(3) : +Math.max(ws + 0.02, cur).toFixed(3);
      return {
        text: tk,
        start: ws,
        end: we,
        chars: J.buildCharTimings(tk, ws, we),
        recognitionConfidence: +Math.max(0, Math.min(1, recConf)).toFixed(3),
        alignmentConfidence: 0.62,
        speaker,
      };
    });
  }

  // 1. Detect true vocal boundaries inside [tStart, tEnd] (trim leading/trailing silence)
  const fStart = Math.max(0, Math.floor(s * er));
  const fEnd = Math.min(env.length - 1, Math.ceil(e * er));
  let maxE = 0;
  const localVals = [];
  for (let f = fStart; f <= fEnd; f++) {
    if (env[f] > maxE) maxE = env[f];
    localVals.push(env[f]);
  }
  localVals.sort((a, b) => a - b);
  const p20 = localVals[Math.floor(localVals.length * 0.2)] || 1e-4;
  // Cap threshold strictly below vocal sustain plateau so compressed/loud choruses aren't clipped
  const silenceThr = Math.min(maxE * 0.38, Math.max(p20 * 1.25, maxE * 0.14, 1e-4));

  let activeStartF = fStart;
  let activeEndF = fEnd;
  if (maxE > 1e-4) {
    while (activeStartF < fEnd - tokens.length && env[activeStartF] < silenceThr && (activeStartF - fStart) / er < (e - s) * 0.35) {
      activeStartF++;
    }
    while (activeEndF > activeStartF + Math.max(2, tokens.length) && env[activeEndF] < silenceThr && (fEnd - activeEndF) / er < (e - s) * 0.38) {
      activeEndF--;
    }
  }
  const activeS = Math.max(s, activeStartF / er);
  const activeE = Math.min(e, Math.max(activeS + 0.12, activeEndF / er));

  // If single token/word, return trimmed span + real SNR confidence directly
  if (tokens.length === 1) {
    const ws = +activeS.toFixed(3);
    const we = +Math.max(ws + 0.04, activeE).toFixed(3);
    const snr = Math.min(1, maxE / Math.max(1e-4, p20 * 3));
    const acConf = +(0.65 + 0.31 * snr).toFixed(3);
    return [{
      text: tokens[0],
      start: ws,
      end: we,
      chars: J.buildCharTimings(tokens[0], ws, we, analysis),
      recognitionConfidence: +Math.max(0, Math.min(1, recConf)).toFixed(3),
      alignmentConfidence: acConf,
      speaker,
      flags: acConf < 0.7 ? ['uncertain_boundary'] : [],
    }];
  }

  // 2. Build Viterbi DP grid across K words and M frames (downsampled safely if > 320 frames)
  const K = tokens.length;
  const rawSpanF = Math.max(K, activeEndF - activeStartF);
  const strideF = Math.max(1, Math.ceil(rawSpanF / 320));
  const M = Math.max(K, Math.floor(rawSpanF / strideF));
  const dtStep = strideF / er;

  const prefEnergy = new Float64Array(M + 1);
  const frameAttack = new Float64Array(M + 1);
  const frameLowEnergy = new Uint8Array(M + 1);

  for (let m = 0; m <= M; m++) {
    const fi = Math.min(env.length - 1, activeStartF + m * strideF);
    const sidePenalty = sideMap ? Math.min(0.35, sideMap[fi] * 0.42) : 0;
    const eNorm = maxE > 1e-5 ? Math.max(0.02, (env[fi] / maxE) * (1 - sidePenalty)) : 0.5;
    const attNorm = att ? Math.min(1.5, att[fi]) : 0;
    const conBoost = con && maxE > 1e-5 ? Math.min(0.95, con[fi] / maxE) : 0;
    frameAttack[m] = Math.max(0, attNorm + 0.45 * conBoost - 0.18 * sidePenalty);
    frameLowEnergy[m] = env[fi] < silenceThr ? 1 : 0;
    if (m > 0) prefEnergy[m] = prefEnergy[m - 1] + (0.25 + 0.75 * Math.pow(eNorm, 0.7));
  }

  // DP maximize score: sum of onset attack rewards + vocal sustain fit - log duration mismatch penalty
  const NEG = -1e12;
  const dp = Array.from({ length: K + 1 }, () => new Float64Array(M + 1).fill(NEG));
  const back = Array.from({ length: K + 1 }, () => new Int32Array(M + 1));
  dp[0][0] = 0;

  const minFramesPerWord = Math.max(1, Math.min(Math.floor(M / K), Math.round(0.035 / dtStep)));
  const totalEnergySpan = Math.max(1e-4, prefEnergy[M]);

  for (let w = 0; w < K; w++) {
    const targetFrac = weights[w] / totalW;
    const expDurFrames = Math.max(minFramesPerWord, targetFrac * M);
    const expDurEnergy = Math.max(0.05, targetFrac * totalEnergySpan);
    const remainMin = (K - 1 - w) * minFramesPerWord;
    const onsetWeight = stats[w].hasStrongOnset ? 1.35 : 0.9;

    const prevMin = w * minFramesPerWord;
    const prevMax = M - (K - w) * minFramesPerWord;

    for (let j = prevMin + minFramesPerWord; j <= M - remainMin; j++) {
      let bestVal = NEG;
      let bestI = prevMin;
      // Search plausible duration window around phonetic expectation
      const loI = Math.max(prevMin, j - Math.round(expDurFrames * 3.4) - 4);
      const hiI = Math.min(prevMax, j - minFramesPerWord);
      for (let i = loI; i <= hiI; i++) {
        if (dp[w][i] <= NEG * 0.5) continue;
        const wordE = prefEnergy[j] - prefEnergy[i];
        const eRatio = Math.log(Math.max(0.15, (wordE + 0.08) / (expDurEnergy + 0.08)));
        const durRatio = Math.log(Math.max(0.15, (j - i) / Math.max(1, expDurFrames)));
        // Reward word start sitting right on a real vocal onset / consonant transient peak
        const onsetScore = onsetWeight * frameAttack[i];
        const pauseCutBonus = i > 0 && frameLowEnergy[i - 1] && !frameLowEnergy[i] ? 0.55 : 0;
        const score = dp[w][i] + onsetScore + pauseCutBonus + 0.25 * wordE - 1.15 * eRatio * eRatio - 0.55 * durRatio * durRatio;
        if (score > bestVal) {
          bestVal = score;
          bestI = i;
        }
      }
      dp[w + 1][j] = bestVal;
      back[w + 1][j] = bestI;
    }
  }

  // Backtrack boundary frames
  const bounds = new Int32Array(K + 1);
  bounds[K] = M;
  for (let w = K; w >= 1; w--) {
    bounds[w - 1] = back[w][bounds[w]];
  }
  bounds[0] = 0;

  // 3. Emit words, trim interior silent pause gaps between words, compute real acoustic confidence + chars
  const out = [];
  let prevWordEnd = s;
  for (let w = 0; w < K; w++) {
    let rawF0 = activeStartF + bounds[w] * strideF;
    let rawF1 = w === K - 1 ? activeEndF : activeStartF + bounds[w + 1] * strideF;

    // Trim trailing silence frames before the next word begins to preserve genuine breath/pause gaps
    if (w < K - 1) {
      let trimmedEnd = rawF1;
      const minKeep = rawF0 + Math.max(2, Math.round(0.03 * er));
      while (trimmedEnd > minKeep && env[trimmedEnd - 1] < silenceThr && (rawF1 - trimmedEnd) < Math.round(0.45 * er)) {
        trimmedEnd--;
      }
      if (rawF1 - trimmedEnd >= Math.round(0.035 * er)) rawF1 = trimmedEnd;
    }
    // Trim leading silence frames on internal words after a pause
    if (w > 0) {
      let trimmedStart = rawF0;
      const maxAdvance = rawF1 - Math.max(2, Math.round(0.03 * er));
      while (trimmedStart < maxAdvance && env[trimmedStart] < silenceThr && (trimmedStart - rawF0) < Math.round(0.35 * er)) {
        trimmedStart++;
      }
      rawF0 = trimmedStart;
    }

    const ws = +Math.max(prevWordEnd, Math.min(e - 0.02, rawF0 / er)).toFixed(3);
    const we = w === K - 1
      ? +Math.max(ws + 0.025, Math.min(e, activeE)).toFixed(3)
      : +Math.max(ws + 0.025, Math.min(e - (K - 1 - w) * 0.02, rawF1 / er)).toFixed(3);
    prevWordEnd = we;

    // Local word alignment confidence from peak vocal onset & SNR inside [rawF0, rawF1]
    let wMaxE = 0, wMaxAtt = 0;
    for (let f = Math.max(0, rawF0 - 2); f <= Math.min(env.length - 1, rawF1); f++) {
      if (env[f] > wMaxE) wMaxE = env[f];
    }
    if (att) {
      for (let f = Math.max(0, rawF0 - 2); f <= Math.min(att.length - 1, rawF0 + 3); f++) {
        if (att[f] > wMaxAtt) wMaxAtt = att[f];
      }
    }
    const snrScore = maxE > 1e-5 ? Math.min(1, wMaxE / (silenceThr * 2.2)) : 0.6;
    const onsetMatchScore = Math.min(1, wMaxAtt / 0.85);
    const alignConf = +(J.clamp(0.54 + 0.24 * snrScore + 0.2 * onsetMatchScore, 0.45, 0.98)).toFixed(3);

    out.push({
      text: tokens[w],
      start: ws,
      end: we,
      chars: J.buildCharTimings(tokens[w], ws, we, analysis),
      recognitionConfidence: +J.clamp(recConf, 0, 1).toFixed(3),
      alignmentConfidence: alignConf,
      speaker,
      flags: alignConf < 0.7 ? ['uncertain_boundary'] : [],
    });
  }
  return out;
};

/* Stage 5: Hybrid AI + Phoneme + 10ms Acoustic Refinement Pipeline:
   - Splits grouped CJK multi-char strings into individual aligned characters
   - Uses phoneme boundaries when present (w.phonemes), vocal onsets (wordAttack100), VAD (voicing100), and vocal energy
   - Trims unvoiced inter-word breaths/pauses cleanly without beat snapping */
J.refineWordTimingsAcoustic = (analysis, rawWords, lineStart, lineEnd, lang, defaultSpeaker = 'Lead') => {
  if (!Array.isArray(rawWords) || !rawWords.length) return [];
  const sLine = Math.max(0, Number(lineStart) || 0);
  const eLine = Math.max(sLine + 0.1, Number(lineEnd) || sLine + 2.0);
  const normLang = String(lang || '').toLowerCase();
  const isZh = normLang.startsWith('zh');

  const expanded = [];
  for (const w of rawWords) {
    const txt = String(w && w.text || '').trim();
    if (!txt) continue;
    let ws = Math.max(sLine, Number(w.start) || sLine);
    let we = Math.min(eLine, Math.max(ws + 0.015, Number(w.end) || ws + 0.2));
    // Anchor on explicit phoneme boundary span if available (Stage 4 phoneme derivation)
    const ph = Array.isArray(w.phonemes) ? w.phonemes.filter(p => p && Number.isFinite(+p.start) && Number.isFinite(+p.end)) : [];
    if (ph.length) {
      const phS = Math.max(sLine, Number(ph[0].start));
      const phE = Math.min(eLine, Number(ph[ph.length - 1].end));
      if (phE > phS + 0.015) {
        ws = phS;
        we = phE;
      }
    }
    const spk = String(w.speaker || defaultSpeaker || 'Lead').trim();
    const recC = Number.isFinite(Number(w.recognitionConfidence)) ? J.clamp(Number(w.recognitionConfidence), 0, 1) : 0.92;
    const alignC = Number.isFinite(Number(w.alignmentConfidence)) ? J.clamp(Number(w.alignmentConfidence), 0, 1) : 0.9;
    const baseFlags = Array.isArray(w.flags) ? w.flags.slice() : [];

    if ((isZh || /[\u4e00-\u9fff\u3400-\u4dbf]{2,}/.test(txt)) && Array.from(txt).filter(c => /[\u4e00-\u9fff\u3400-\u4dbf]/.test(c)).length >= 2) {
      const subTokens = J.tokenizeKaraokeWords(txt, lang);
      if (subTokens.length > 1) {
        const subAligned = J.alignWordsAcoustic(analysis, subTokens.join(' '), ws, we, lang, spk, recC);
        if (subAligned.length === subTokens.length) {
          subAligned.forEach((sw, si) => {
            sw.text = subTokens[si];
            sw.alignmentConfidence = +Math.max(sw.alignmentConfidence, alignC * 0.92).toFixed(3);
            sw.flags = baseFlags.slice();
            expanded.push(sw);
          });
          continue;
        }
      }
    }
    expanded.push({ text: txt, start: ws, end: we, chars: w.chars, phonemes: ph, recognitionConfidence: recC, alignmentConfidence: alignC, speaker: spk, flags: baseFlags });
  }

  const att = analysis && analysis.wordAttack100;
  const env = analysis && analysis.vocalEnv100;
  const con = analysis && analysis.consonantFlux100;
  const vad = analysis && analysis.voicing100;
  const ovMap = analysis && analysis.sideRatio100;
  const fr = (analysis && analysis.fineRate) || 100;
  const canSnap = !!(att && env && att.length && fr > 0);

  let prevEnd = sLine;
  return expanded.map(w => {
    let ws = Math.max(prevEnd, w.start);
    let we = Math.min(eLine, Math.max(ws + 0.018, w.end));

    if (canSnap) {
      // 1) Snap onset onto crisp vocal/consonant attack peak within ±80ms using composite vocal-center score
      const centerF = Math.round(ws * fr);
      const loF = Math.max(Math.ceil(prevEnd * fr), centerF - 8);
      const hiF = Math.min(Math.floor((we - 0.02) * fr), att.length - 1, centerF + 8);
      let maxLocalE = 1e-4;
      for (let f = loF; f <= hiF; f++) { if (env[f] > maxLocalE) maxLocalE = env[f]; }
      let bestF = centerF, bestScore = -1, meanScore = 0, cntA = 0;
      for (let f = loF; f <= hiF; f++) {
        const cBoost = con ? Math.min(0.8, con[f] / maxLocalE) : 0;
        const sidePen = ovMap ? Math.min(0.2, ovMap[f] * 0.25) : 0;
        const comp = att[f] + 0.32 * cBoost - sidePen;
        meanScore += comp; cntA++;
        if (comp > bestScore) { bestScore = comp; bestF = f; }
      }
      const avgScore = cntA > 0 ? meanScore / cntA : 0;
      if (bestScore > Math.max(0.16, avgScore * 1.38)) {
        const snapped = bestF / fr;
        if (snapped >= prevEnd && snapped < we - 0.02) {
          ws = snapped;
        }
      }
      // 2) Trim trailing low-VAD / unvoiced tail (keeping authentic pause gap before next word)
      if (vad && vad.length) {
        let fEnd = Math.min(vad.length - 1, Math.round(we * fr));
        const fMin = Math.ceil((ws + 0.03) * fr);
        while (fEnd > fMin && vad[fEnd] < 0.16 && env[fEnd] < 0.009 && (Math.round(we * fr) - fEnd) < 14) {
          fEnd--;
        }
        const trimmedEnd = fEnd / fr;
        if (trimmedEnd >= ws + 0.025 && trimmedEnd <= we) we = trimmedEnd;
      }
    }

    ws = +ws.toFixed(3);
    we = +Math.max(ws + 0.018, we).toFixed(3);
    prevEnd = we;

    let finalAlignC = w.alignmentConfidence;
    const flagSet = new Set(Array.isArray(w.flags) ? w.flags : []);
    if (canSnap) {
      const f0 = Math.max(0, Math.min(env.length - 1, Math.round(ws * fr)));
      const f1 = Math.max(f0, Math.min(env.length - 1, Math.round(we * fr)));
      let wPeak = 0, vadSum = 0, ovSum = 0, nF = 0;
      for (let f = f0; f <= f1; f++) {
        if (env[f] > wPeak) wPeak = env[f];
        if (vad) vadSum += vad[f];
        if (ovMap) ovSum += ovMap[f];
        nF++;
      }
      const avgVad = nF ? vadSum / nF : 0.5;
      const avgOv = nF ? ovSum / nF : 0;
      const acBonus = (wPeak > 0.004 ? 0.65 : 0.4) + 0.35 * Math.min(1, avgVad * 1.4);
      finalAlignC = +J.clamp(0.62 * w.alignmentConfidence + 0.38 * acBonus, 0.35, 0.99).toFixed(3);
      if (wPeak < 0.0025 || avgVad < 0.16) flagSet.add('uncertain_boundary');
      if (avgOv > 0.42) flagSet.add('overlapping_vocals');
    }
    if (w.recognitionConfidence < 0.72) flagSet.add('uncertain_word');
    if (w.recognitionConfidence < 0.52) flagSet.add('misrecognized_word');
    if (finalAlignC < 0.70) flagSet.add('uncertain_boundary');

    const chars = (Array.isArray(w.chars) && w.chars.length === Array.from(w.text).length)
      ? w.chars.map((ch, ci) => {
          const cs = Math.max(ws, Math.min(we - 0.005, Number(ch.start) || ws));
          const ce = ci === w.chars.length - 1 ? we : Math.min(we, Math.max(cs + 0.005, Number(ch.end) || cs + 0.02));
          return { ch: ch.ch, start: +cs.toFixed(3), end: +ce.toFixed(3) };
        })
      : J.buildCharTimings(w.text, ws, we, analysis);

    return {
      text: w.text,
      start: ws,
      end: we,
      chars,
      phonemes: w.phonemes && w.phonemes.length ? w.phonemes : undefined,
      recognitionConfidence: +w.recognitionConfidence.toFixed(3),
      alignmentConfidence: finalAlignC,
      speaker: w.speaker,
      flags: Array.from(flagSet),
      validated: Boolean(w.validated),
    };
  });
};

/* Align lyric lines instantly to detected vocal singing onsets (10ms attack resolution) and phrase boundaries */
J.alignLinesToVocals = (analysis, lines, options = {}) => {
  if (!analysis || !lines || !lines.length) return {};
  const { vocalSegments, vocalOnset, vocalEnergy, duration, energyRate, beats } = analysis;
  const lockedLineTimes = (options && options.lockedLineTimes && typeof options.lockedLineTimes === 'object') ? options.lockedLineTimes : {};
  const lineTimes = {};
  const rawSegs = (vocalSegments || []).slice();
  const er = Number(energyRate) || 25;
  const validLines = lines.map((l, i) => ({ i, ...l })).filter(l => !l.interlude && l.text);
  if (!validLines.length) return lineTimes;

  // Subdivide long unbroken vocal segments at internal vocal attacks/breath valleys when lyric lines outnumber segments
  let segs = rawSegs.slice();
  if (segs.length > 0 && validLines.length > segs.length) {
    const expanded = [];
    const totalSegDur = segs.reduce((s, g) => s + Math.max(0.2, (g.end || 0) - (g.start || 0)), 0);
    for (const seg of segs) {
      const s0 = Math.max(0, Number(seg.start) || 0);
      const s1 = Math.max(s0 + 0.2, Number(seg.end) || s0 + 0.5);
      const span = s1 - s0;
      const quota = Math.round((span / Math.max(0.5, totalSegDur)) * validLines.length);
      const nSub = Math.min(10, Math.max(1, quota));
      if (nSub <= 1 || span < 2.2) {
        expanded.push({ start: s0, end: s1 });
        continue;
      }
      let prevSplit = s0;
      for (let sub = 0; sub < nSub; sub++) {
        let candStart = s0 + (span * sub) / nSub;
        const candEnd = sub === nSub - 1 ? s1 : s0 + (span * (sub + 1)) / nSub;
        if (sub > 0 && (vocalOnset && vocalOnset.length || vocalEnergy && vocalEnergy.length)) {
          const searchLo = Math.max(prevSplit + 0.45, candStart - 0.55);
          const searchHi = Math.min(candEnd - 0.35, candStart + 0.55);
          if (searchHi > searchLo) {
            const f0 = Math.max(0, Math.floor(searchLo * er));
            const f1 = Math.min(((vocalOnset || vocalEnergy).length) - 1, Math.floor(searchHi * er));
            let bestSc = -1, bestF = Math.round(candStart * er);
            for (let f = f0; f <= f1; f++) {
              const on = vocalOnset ? vocalOnset[f] : 0;
              const prevDip = (vocalEnergy && f > 1) ? Math.max(0, vocalEnergy[f] - vocalEnergy[f - 2]) : 0;
              const distPen = 1 - 0.25 * Math.abs((f / er) - candStart) / 0.55;
              const sc = (on * 0.75 + prevDip * 0.65) * distPen;
              if (sc > bestSc) { bestSc = sc; bestF = f; }
            }
            if (bestSc > 0.04) candStart = bestF / er;
          }
        }
        const cleanStart = Math.max(sub === 0 ? s0 : prevSplit + 0.35, candStart);
        expanded.push({ start: +cleanStart.toFixed(3), end: +Math.max(cleanStart + 0.25, candEnd).toFixed(3) });
        prevSplit = cleanStart;
      }
    }
    segs = expanded;
  }

  let prevAssigned = 0;
  if (segs.length > 0) {
    // Map lyric lines across detected active vocal bounds [firstSegStart .. lastSegStart] to avoid intro/outro skew
    const firstSegStart = Math.max(0, Number(segs[0].start) || 0);
    const lastSegStart = segs.length > 1
      ? Math.max(firstSegStart + 1.0, Number(segs[segs.length - 1].start) || (duration * 0.85))
      : Math.max(firstSegStart + 1.0, (Number(segs[0].end) || duration * 0.85) - 0.5);
    const activeSpan = Math.max(1.0, lastSegStart - firstSegStart);

    for (let k = 0; k < validLines.length; k++) {
      const line = validLines[k];
      const lockedT = Number(lockedLineTimes[line.i]);
      if (Number.isFinite(lockedT) && lockedT >= (k === 0 ? 0 : prevAssigned + 0.15)) {
        lineTimes[line.i] = +lockedT.toFixed(3);
        prevAssigned = lineTimes[line.i];
        continue;
      }
      const targetRatio = validLines.length > 1 ? (k / (validLines.length - 1)) : 0;
      const estTime = firstSegStart + targetRatio * activeSpan;

      let bestSeg = null, bestDist = 1e9;
      for (const seg of segs) {
        const d = Math.abs(seg.start - estTime);
        if (d < bestDist && seg.start >= (k === 0 ? 0 : prevAssigned + 0.25)) {
          bestDist = d; bestSeg = seg;
        }
      }
      if (bestSeg) {
        let bestT = bestSeg.start;
        if (vocalOnset && vocalOnset.length) {
          const f0 = Math.max(0, Math.floor((bestSeg.start - 0.25) * er));
          const f1 = Math.min(vocalOnset.length - 1, Math.floor((bestSeg.start + 0.35) * er));
          let maxO = -1;
          for (let f = f0; f <= f1; f++) {
            if (vocalOnset[f] > maxO) { maxO = vocalOnset[f]; bestT = f / er; }
          }
        }
        if (J.estimateVocalAttackNear) {
          const minB = k === 0 ? Math.max(0, bestSeg.start - 0.3) : prevAssigned + 0.25;
          const fine = J.estimateVocalAttackNear(analysis, bestT, 0.16, minB, Math.max(0.5, duration - 0.25));
          if (fine && fine.found) bestT = fine.attackTime;
        }
        bestT = Math.max(k === 0 ? 0 : prevAssigned + 0.25, bestT);
        lineTimes[line.i] = +bestT.toFixed(3);
        prevAssigned = lineTimes[line.i];
      }
    }
  }

  let prevT = Math.max(0.15, (segs[0] && segs[0].start != null) ? Math.max(0.15, segs[0].start - 0.15) : 0.4);
  for (let i = 0; i < lines.length; i++) {
    if (lineTimes[i] == null) {
      let nextT = Math.max(prevT + 0.8, duration - 0.6);
      for (let j = i + 1; j < lines.length; j++) {
        if (lineTimes[j] != null) { nextT = lineTimes[j]; break; }
      }
      let remain = 0;
      for (let j = i; j < lines.length; j++) {
        if (lineTimes[j] != null) break;
        remain++;
      }
      remain = Math.max(1, remain);
      let t = prevT + Math.min(3.5, Math.max(0.65, (nextT - prevT) / remain));
      if (lines[i] && !lines[i].interlude) {
        if (J.findOptimalSyncMoments && Array.isArray(beats) && beats.length) {
          const opt = J.findOptimalSyncMoments(analysis, beats, lines[i], {
            centerTime: t,
            minBound: prevT + 0.2,
            maxBound: Math.max(prevT + 0.5, nextT - 0.2),
            limit: 1,
          });
          if (opt && opt.best && Number.isFinite(opt.best.time)) t = opt.best.time;
        } else if (J.estimateVocalAttackNear) {
          const snap = J.estimateVocalAttackNear(analysis, t, 0.22, prevT + 0.2, Math.max(prevT + 0.5, nextT - 0.2));
          if (snap && snap.found) t = snap.attackTime;
        }
      }
      lineTimes[i] = +t.toFixed(3);
    }
    prevT = lineTimes[i];
  }
  return lineTimes;
};

/* Sub-frame parabolic vertex interpolation around discrete 100Hz peak (~2-3ms precision) */
J.refinePeakParabolic100 = (arr, frameIdx, rate = 100) => {
  const f = Math.max(0, Math.min((arr && arr.length ? arr.length - 1 : 0), frameIdx | 0));
  const fr = Number(rate) > 0 ? Number(rate) : 100;
  if (!arr || arr.length < 3 || f <= 0 || f >= arr.length - 1) return +(f / fr).toFixed(3);
  const y0 = Number(arr[f - 1]) || 0;
  const y1 = Number(arr[f]) || 0;
  const y2 = Number(arr[f + 1]) || 0;
  let delta = 0;
  if (y1 >= y0 && y1 >= y2) {
    const denom = y0 - 2 * y1 + y2;
    if (Math.abs(denom) > 1e-6) {
      delta = J.clamp(0.5 * (y0 - y2) / denom, -0.48, 0.48);
    }
  }
  return +Math.max(0, (f + delta) / fr).toFixed(3);
};

/* Find nearest genuine vocal/consonant attack transient around targetTime (±radiusSec)
   Used by Tap Studio Adaptive Latency Calibration, Vocal Coordination Radar, and live micro-snapping. */
J.estimateVocalAttackNear = (analysis, targetTime, radiusSec = 0.22, minBound = 0, maxBound = Infinity) => {
  const t = Math.max(minBound, Number(targetTime) || 0);
  const att = analysis && (analysis.wordAttack100 || analysis.vocalOnset);
  const env = analysis && (analysis.vocalEnv100 || analysis.vocalEnergy);
  const con = analysis && analysis.consonantFlux100;
  const vad = analysis && analysis.voicing100;
  const cla = analysis && analysis.clarity100;
  const fr = (analysis && (analysis.vocalEnv100 ? analysis.fineRate : analysis.energyRate)) || 100;
  if (!att || !att.length || !(fr > 0)) {
    return { found: false, attackTime: +t.toFixed(3), driftMs: 0, strength: 0, voicing: 0, clarity: 0.5 };
  }
  const rad = Math.max(0.04, Number(radiusSec) || 0.22);
  const loT = Math.max(minBound, t - rad);
  const hiT = Math.min(maxBound, t + rad);
  const idx0 = Math.max(0, Math.floor(loT * fr));
  const idx1 = Math.min(att.length - 1, Math.ceil(hiT * fr));
  let bestF = -1, bestScore = -1, maxEnv = 1e-4;
  if (env) {
    for (let f = idx0; f <= idx1; f++) if (env[f] > maxEnv) maxEnv = env[f];
  }
  for (let f = idx0; f <= idx1; f++) {
    const ft = f / fr;
    if (ft < minBound || ft > maxBound) continue;
    const distNorm = Math.min(1, Math.abs(ft - t) / rad);
    const distWeight = 1 - 0.28 * distNorm;
    const eNorm = env ? Math.min(1, env[f] / Math.max(1e-4, maxEnv)) : 0.4;
    const cNorm = con ? Math.min(1, con[f] / Math.max(1e-4, maxEnv)) : 0;
    const score = (0.64 * att[f] + 0.22 * cNorm + 0.14 * eNorm) * distWeight;
    if (score > bestScore) { bestScore = score; bestF = f; }
  }
  if (bestF >= 0 && att[bestF] > 0.025 && bestScore > 0.032) {
    const refined = J.refinePeakParabolic100(att, bestF, fr);
    const atkT = +Math.max(minBound, Math.min(maxBound, refined)).toFixed(3);
    return {
      found: true,
      attackTime: atkT,
      driftMs: Math.round((t - atkT) * 1000),
      strength: +att[bestF].toFixed(3),
      voicing: vad ? +vad[bestF].toFixed(3) : 0.72,
      clarity: cla ? +cla[bestF].toFixed(3) : 0.74,
    };
  }
  return { found: false, attackTime: +t.toFixed(3), driftMs: 0, strength: 0, voicing: 0, clarity: 0.5 };
};

/* Snap vocal release / hold end onto genuine voicing decay around approxEndTime */
J.alignVocalTailEnd = (analysis, approxEndTime, minStart = 0, maxEnd = Infinity) => {
  const raw = Math.max(minStart + 0.05, Math.min(maxEnd, Number(approxEndTime) || minStart + 0.2));
  const env = analysis && analysis.vocalEnv100;
  const vad = analysis && analysis.voicing100;
  const fr = (analysis && analysis.fineRate) || 100;
  if (!env || !env.length || !(fr > 0)) return +raw.toFixed(3);

  const idxCenter = Math.max(0, Math.min(env.length - 1, Math.round(raw * fr)));
  const idx0 = Math.max(Math.ceil((minStart + 0.04) * fr), idxCenter - 14);
  const idx1 = Math.min(env.length - 1, Math.floor(Math.min(maxEnd, raw + 0.14) * fr));
  let peakE = 0;
  for (let f = idx0; f <= idxCenter; f++) if (env[f] > peakE) peakE = env[f];
  if (peakE <= 1e-4) return +raw.toFixed(3);

  const dropThr = peakE * 0.28;
  for (let f = Math.max(idx0, idxCenter - 4); f <= idx1; f++) {
    const lowV = vad ? vad[f] < 0.18 : false;
    if (env[f] <= dropThr || lowV) {
      return +Math.max(minStart + 0.05, Math.min(maxEnd, f / fr)).toFixed(3);
    }
  }
  return +raw.toFixed(3);
};

/* Constrained Anchor-Warp Word Alignment:
   Preserves manually tapped/validated anchor words intact while snapping every remaining word
   between anchors onto 10ms acoustic vocal attack & consonant peaks via Viterbi DP. */
J.alignLineWordsAnchored = (analysis, words, lineStart, lineEnd, lang, defaultSpeaker = 'Lead') => {
  if (!Array.isArray(words) || !words.length) return [];
  const sLine = Math.max(0, Number(lineStart) || 0);
  const eLine = Math.max(sLine + 0.08 * words.length, Number(lineEnd) || sLine + 2.0);
  const cloned = words.map(w => Object.assign({}, w, {
    text: String((w && w.text) || ''),
    start: Number(w && w.start) || sLine,
    end: Number(w && w.end) || (sLine + 0.2),
    speaker: String((w && w.speaker) || defaultSpeaker || 'Lead'),
    validated: Boolean(w && w.validated),
  }));

  // Partition into contiguous unvalidated runs separated by validated anchors
  let idx = 0;
  while (idx < cloned.length) {
    if (cloned[idx].validated) {
      if (!Array.isArray(cloned[idx].chars) || !cloned[idx].chars.length) {
        cloned[idx].chars = J.buildCharTimings(cloned[idx].text, cloned[idx].start, cloned[idx].end, analysis);
      }
      idx++;
      continue;
    }
    let endIdx = idx;
    while (endIdx + 1 < cloned.length && !cloned[endIdx + 1].validated) endIdx++;

    const leftT = idx === 0
      ? sLine
      : Math.max(sLine, cloned[idx - 1].end + 0.006);
    const rightLimit = endIdx === cloned.length - 1
      ? eLine
      : Math.min(eLine, Math.max(leftT + 0.06 * (endIdx - idx + 1), cloned[endIdx + 1].start - 0.006));
    const spanText = cloned.slice(idx, endIdx + 1).map(w => w.text).join(' ');
    const avgRec = cloned.slice(idx, endIdx + 1).reduce((s, w) => s + (Number(w.recognitionConfidence) || 0.9), 0) / (endIdx - idx + 1);
    const aligned = J.alignWordsAcoustic(analysis, spanText, leftT, rightLimit, lang, defaultSpeaker, avgRec);

    const count = endIdx - idx + 1;
    if (aligned.length === count) {
      for (let k = 0; k < count; k++) {
        const tgt = cloned[idx + k];
        const src = aligned[k];
        tgt.start = src.start;
        tgt.end = src.end;
        tgt.chars = src.chars;
        tgt.alignmentConfidence = src.alignmentConfidence;
        tgt.flags = src.flags;
      }
    } else {
      // Fallback: distribute phonetically & build chars if tokenizer split differs
      const totalWeights = cloned.slice(idx, endIdx + 1).reduce((s, w) => s + wordPhoneticStats(w.text).weight, 0) || count;
      let cur = leftT;
      for (let k = 0; k < count; k++) {
        const tgt = cloned[idx + k];
        const dur = (wordPhoneticStats(tgt.text).weight / totalWeights) * Math.max(0.06 * count, rightLimit - leftT);
        tgt.start = +cur.toFixed(3);
        cur += dur;
        tgt.end = k === count - 1 ? +Math.max(tgt.start + 0.025, rightLimit).toFixed(3) : +Math.max(tgt.start + 0.025, cur).toFixed(3);
        tgt.chars = J.buildCharTimings(tgt.text, tgt.start, tgt.end, analysis);
        tgt.alignmentConfidence = analysis ? 0.82 : 0.64;
      }
    }
    idx = endIdx + 1;
  }
  return cloned;
};

/* Per-word Vocal-to-Lyric Coherence Analyzer:
   Evaluates how tightly each displayed word aligns with genuine vocal onset, voicing, and envelope in [lineStart, lineEnd]. */
J.analyzeLineVocalCoordination = (analysis, words, lineStart = 0, lineEnd = 0) => {
  const list = Array.isArray(words) ? words : [];
  const env = analysis && analysis.vocalEnv100;
  const vad = analysis && analysis.voicing100;
  const fr = (analysis && analysis.fineRate) || 100;
  const hasAudio = Boolean(env && env.length && fr > 0);
  if (!list.length) {
    return { score: 0, syncedCount: 0, total: 0, avgAbsErrMs: 0, hasAudio, words: [] };
  }

  let peakLineEnv = 1e-4;
  if (hasAudio) {
    const s0 = Math.max(0, Math.floor(Math.max(0, lineStart) * fr));
    const s1 = Math.min(env.length - 1, Math.ceil(Math.max(lineStart + 0.3, lineEnd || (list[list.length - 1].end || 1)) * fr));
    for (let f = s0; f <= s1; f++) if (env[f] > peakLineEnv) peakLineEnv = env[f];
  }

  let scoreSum = 0;
  let errSum = 0;
  let syncedCount = 0;
  const analyzedWords = list.map((w, idx) => {
    const ws = Math.max(0, Number(w && w.start) || 0);
    const we = Math.max(ws + 0.02, Number(w && w.end) || (ws + 0.2));
    const dur = we - ws;
    const minBound = idx > 0 ? Math.max(0, (Number(list[idx - 1].start) || 0) + 0.03) : Math.max(0, ws - 0.22);

    let onsetErrorMs = 0;
    let avgEnvNorm = 0.72;
    let maxVoicing = 0.75;
    let nearestAttack = ws;
    let attackFound = false;

    if (hasAudio) {
      const atk = J.estimateVocalAttackNear(analysis, ws, 0.20, minBound, we);
      attackFound = Boolean(atk && atk.found);
      if (attackFound) {
        nearestAttack = atk.attackTime;
        onsetErrorMs = Math.round((ws - atk.attackTime) * 1000);
      }
      const f0 = Math.max(0, Math.floor(ws * fr));
      const f1 = Math.min(env.length - 1, Math.max(f0, Math.ceil(we * fr)));
      let sumE = 0, cntE = 0, bestV = 0;
      for (let f = f0; f <= f1; f++) {
        sumE += env[f];
        cntE++;
        if (vad && vad[f] > bestV) bestV = vad[f];
      }
      avgEnvNorm = cntE ? Math.min(1, (sumE / cntE) / Math.max(1e-4, peakLineEnv * 0.55)) : 0;
      maxVoicing = vad ? bestV : avgEnvNorm;
    }

    const validated = Boolean(w && w.validated);
    const cleanTextLen = String((w && w.text) || '').replace(/\s+/g, '').length;
    let status = 'synced';
    if (hasAudio) {
      if (avgEnvNorm < 0.14 && maxVoicing < 0.22 && !validated) status = 'silence';
      else if (dur < 0.055 && cleanTextLen >= 4) status = 'crowded';
      else if (Math.abs(onsetErrorMs) <= 45 || (validated && Math.abs(onsetErrorMs) <= 65)) status = 'synced';
      else if (onsetErrorMs < -45) status = 'early';
      else status = 'late';
    } else if (!validated) {
      status = 'estimated';
    }

    const absErr = Math.abs(onsetErrorMs);
    let wordScore = hasAudio
      ? Math.max(0.15, 1 - Math.min(1, absErr / 180) * 0.65 - (status === 'silence' ? 0.35 : status === 'crowded' ? 0.2 : 0))
      : (validated ? 0.94 : 0.72);
    if (validated) wordScore = Math.max(wordScore, 0.88);
    if (status === 'synced') syncedCount++;
    scoreSum += wordScore;
    errSum += absErr;

    return {
      index: idx,
      text: String((w && w.text) || ''),
      status,
      validated,
      onsetErrorMs,
      nearestAttack: +nearestAttack.toFixed(3),
      attackFound,
      vocalPresence: +avgEnvNorm.toFixed(2),
      score: Math.round(wordScore * 100),
    };
  });

  return {
    score: Math.round((scoreSum / list.length) * 100),
    syncedCount,
    total: list.length,
    avgAbsErrMs: Math.round(errSum / list.length),
    hasAudio,
    words: analyzedWords,
  };
};

/* Two-Pass Vocal-to-Lyric Optimizer:
   Pass 1 runs anchored 10ms Viterbi alignment; Pass 2 pulls residual >24ms unvalidated words onto parabolic sub-frame
   vocal transients while respecting internal breath pauses and enforcing zero-overlap. */
J.optimizeLineVocalCoordination = (analysis, words, lineStart, lineEnd, lang, defaultSpeaker = 'Lead') => {
  const pass1 = J.alignLineWordsAnchored(analysis, words, lineStart, lineEnd, lang, defaultSpeaker);
  if (!analysis || !(analysis.wordAttack100 && analysis.wordAttack100.length) || !pass1.length) {
    return pass1;
  }
  const sLine = Math.max(0, Number(lineStart) || 0);
  const eLine = Math.max(sLine + 0.08 * pass1.length, Number(lineEnd) || (pass1[pass1.length - 1].end || sLine + 1));
  const env = analysis.vocalEnv100;
  const vad = analysis.voicing100;
  const fr = analysis.fineRate || 100;

  for (let i = 0; i < pass1.length; i++) {
    const cur = pass1[i];
    if (cur.validated) continue;
    const prevEnd = i > 0 ? pass1[i - 1].end + 0.008 : sLine;
    const nextStart = i + 1 < pass1.length ? pass1[i + 1].start - 0.008 : eLine;
    const lo = Math.max(sLine, i > 0 ? pass1[i - 1].start + 0.04 : sLine);
    const hi = Math.min(eLine, i + 1 < pass1.length ? pass1[i + 1].end - 0.04 : eLine);
    if (hi - lo < 0.05) continue;

    const atk = J.estimateVocalAttackNear(analysis, cur.start, 0.14, lo, hi - 0.035);
    if (atk.found && Math.abs(atk.driftMs) >= 22 && Math.abs(atk.driftMs) <= 155) {
      const snappedS = +J.clamp(atk.attackTime, prevEnd - 0.04, hi - 0.045).toFixed(3);
      if (i > 0 && pass1[i - 1].end > snappedS - 0.008) {
        if (pass1[i - 1].validated) continue;
        pass1[i - 1].end = +Math.max(pass1[i - 1].start + 0.03, snappedS - 0.008).toFixed(3);
        pass1[i - 1].chars = J.buildCharTimings(pass1[i - 1].text, pass1[i - 1].start, pass1[i - 1].end, analysis);
      }
      const nextE = Math.min(nextStart, Math.max(snappedS + 0.05, cur.end));
      cur.start = snappedS;
      cur.end = +Math.max(snappedS + 0.04, nextE).toFixed(3);
      cur.alignmentConfidence = +Math.min(0.97, Math.max(Number(cur.alignmentConfidence) || 0.78, 0.90 + 0.06 * atk.clarity)).toFixed(3);
      cur.flags = (cur.flags || []).filter(f => f !== 'uncertain_boundary');
      cur.chars = J.buildCharTimings(cur.text, cur.start, cur.end, analysis);
    }

    // Trim long internal breath/silence tails before a clean pause so karaoke fill rests naturally between clauses
    if (env && env.length && cur.end - cur.start >= 0.34) {
      const fS = Math.max(0, Math.round((cur.start + 0.12) * fr));
      const fE = Math.min(env.length - 1, Math.round(cur.end * fr));
      let quietRun = 0, quietStartF = -1;
      for (let f = fS; f <= fE; f++) {
        const silent = env[f] < 0.012 && (!vad || vad[f] < 0.18);
        if (silent) {
          if (quietRun === 0) quietStartF = f;
          quietRun++;
        } else {
          quietRun = 0;
          quietStartF = -1;
        }
      }
      if (quietRun >= 10 && quietStartF > fS) {
        const trimmedEnd = +Math.max(cur.start + 0.10, (quietStartF / fr) + 0.02).toFixed(3);
        if (trimmedEnd < cur.end - 0.06) {
          cur.end = trimmedEnd;
          cur.chars = J.buildCharTimings(cur.text, cur.start, cur.end, analysis);
        }
      }
    }
  }
  return pass1;
};

/* O(1) Real-Time Playback Moment Coordination Telemetry (zero allocations per frame):
   Evaluates voice presence, onset lock ±ms, and vocal-lyric coherence at exact playback moment t. */
J.getMomentCoordinationSnapshot = (analysis, lineObj, activeWord, t) => {
  const env = analysis && analysis.vocalEnv100;
  const vad = analysis && analysis.voicing100;
  const att = analysis && analysis.wordAttack100;
  const fr = (analysis && analysis.fineRate) || 100;
  const hasAudio = Boolean(env && env.length && fr > 0);
  const wConf = activeWord && typeof activeWord.alignmentConfidence === 'number'
    ? activeWord.alignmentConfidence
    : (lineObj && Array.isArray(lineObj.wordsTimed) && lineObj.wordsTimed.length
      ? lineObj.wordsTimed.reduce((a, w) => a + (w.alignmentConfidence ?? 0.86), 0) / lineObj.wordsTimed.length
      : 0.86);

  if (!hasAudio || !Number.isFinite(t)) {
    return {
      hasAudio: false,
      vocalActive: Boolean(activeWord),
      locked: Boolean(activeWord),
      driftMs: 0,
      momentScore: Math.round(wConf * 100),
    };
  }

  const idx = Math.max(0, Math.min(env.length - 1, Math.round(t * fr)));
  const curEnv = env[idx] || 0;
  const curVad = vad ? (vad[idx] || 0) : 0.65;
  const vocalActive = curEnv > 0.004 || curVad > 0.24;

  let driftMs = 0;
  if (activeWord && att && att.length) {
    const cF = Math.max(0, Math.min(att.length - 1, Math.round(activeWord.start * fr)));
    const f0 = Math.max(0, cF - 10);
    const f1 = Math.min(att.length - 1, cF + 10);
    let bestF = cF, bestA = -1;
    for (let f = f0; f <= f1; f++) {
      if (att[f] > bestA) { bestA = att[f]; bestF = f; }
    }
    if (bestA > 0.04) {
      driftMs = Math.round((activeWord.start - bestF / fr) * 1000);
    }
  }
  const absDrift = Math.abs(driftMs);
  const baseScore = activeWord
    ? Math.max(40, Math.min(99, Math.round((0.55 * wConf + 0.45 * (1 - Math.min(1, absDrift / 140))) * 100)))
    : Math.round(wConf * 100);
  const locked = Boolean(activeWord && vocalActive && absDrift <= 40);

  return {
    hasAudio: true,
    vocalActive,
    locked,
    driftMs,
    momentScore: baseScore,
  };
};

/* Beat Subdivision Helper (1 = quarter beat, 2 = eighth note / half-beat, 4 = sixteenth note) */
J.buildBeatSubdivisionGrid = (beats, subdiv = 1) => {
  const base = Array.isArray(beats) ? beats : [];
  const sub = subdiv === 4 ? 4 : (subdiv === 2 ? 2 : 1);
  if (sub === 1 || base.length < 2) {
    return base.map((t, idx) => ({ time: Number(t) || 0, isPrimary: true, isDownbeat: idx % 4 === 0, beatIdx: idx }));
  }
  const out = [];
  for (let i = 0; i < base.length; i++) {
    const b0 = Number(base[i]) || 0;
    out.push({ time: +b0.toFixed(3), isPrimary: true, isDownbeat: i % 4 === 0, beatIdx: i });
    if (i + 1 < base.length) {
      const b1 = Number(base[i + 1]) || b0;
      const span = b1 - b0;
      if (span >= 0.16 && span <= 2.4) {
        for (let k = 1; k < sub; k++) {
          out.push({
            time: +(b0 + (span * k) / sub).toFixed(3),
            isPrimary: false,
            isDownbeat: false,
            beatIdx: i + k / sub,
          });
        }
      }
    }
  }
  return out;
};

/* Music + Lyrics Best-Moment Convergence Engine:
   Blends parabolic sub-frame vocal attack transients, sustained harmonic voicing, and musical beat/subdivision grid
   to pinpoint the strongest entry/anchor timestamps around a lyric line. */
J.findOptimalSyncMoments = (analysis, beats = null, lineObj = null, options = {}) => {
  const duration = Number(analysis && analysis.duration) || Number(options.duration) || 0;
  const att = analysis && (analysis.wordAttack100 || analysis.vocalOnset);
  const env = analysis && (analysis.vocalEnv100 || analysis.vocalEnergy);
  const vad = analysis && analysis.voicing100;
  const con = analysis && analysis.consonantFlux100;
  const fr = (analysis && (analysis.vocalEnv100 ? analysis.fineRate : analysis.energyRate)) || 100;
  const rawBeats = Array.isArray(beats) && beats.length
    ? beats
    : (Array.isArray(analysis && analysis.beats) ? analysis.beats : []);
  const subdiv = options.subdiv === 4 ? 4 : (options.subdiv === 2 ? 2 : 1);
  const grid = J.buildBeatSubdivisionGrid(rawBeats, subdiv);

  const anchor = Number.isFinite(Number(options.centerTime))
    ? Number(options.centerTime)
    : (lineObj && Number.isFinite(Number(lineObj.start)) ? Number(lineObj.start) : 0);
  const minBound = Math.max(0, Number.isFinite(Number(options.minBound)) ? Number(options.minBound) : anchor - 2.2);
  const maxBound = Math.max(
    minBound + 0.4,
    Math.min(
      duration > 0 ? duration : Infinity,
      Number.isFinite(Number(options.maxBound)) ? Number(options.maxBound) : anchor + 2.6,
    ),
  );
  const maxResults = Math.max(1, Math.min(6, Number(options.limit) || 3));

  const nearestBeatInfo = (sec) => {
    if (!grid.length) return { beatTime: null, distMs: 999, beatScore: 0, isDownbeat: false, isPrimary: true };
    let lo = 0, hi = grid.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (grid[mid].time < sec) lo = mid + 1; else hi = mid;
    }
    let bestD = Infinity, bestNode = grid[lo];
    for (let k = Math.max(0, lo - 1); k <= Math.min(grid.length - 1, lo + 1); k++) {
      const d = Math.abs(grid[k].time - sec);
      if (d < bestD) { bestD = d; bestNode = grid[k]; }
    }
    const distMs = Math.round(bestD * 1000);
    const tol = bestNode.isPrimary ? 0.14 : 0.085;
    let beatScore = bestD <= tol ? Math.max(0, 1 - bestD / tol) : 0;
    if (!bestNode.isPrimary) beatScore *= 0.88;
    else if (bestNode.isDownbeat) beatScore = Math.min(1, beatScore * 1.06);
    return {
      beatTime: +bestNode.time.toFixed(3),
      distMs,
      beatScore,
      isDownbeat: Boolean(bestNode.isDownbeat),
      isPrimary: Boolean(bestNode.isPrimary),
    };
  };

  const candidates = [];
  const hasAcoustic = Boolean(att && att.length && env && env.length && fr > 0);

  if (hasAcoustic) {
    const idx0 = Math.max(0, Math.floor(minBound * fr));
    const idx1 = Math.min(att.length - 1, Math.ceil(maxBound * fr));
    let maxEnv = 1e-4;
    for (let f = idx0; f <= idx1; f++) if (env[f] > maxEnv) maxEnv = env[f];

    // Evaluate every 20ms step to detect vocal attack peaks + sustained follow-through
    const step = Math.max(1, Math.round(fr / 50));
    for (let f = idx0; f <= idx1; f += step) {
      const p0 = Math.max(idx0, f - Math.round(0.03 * fr));
      const p1 = Math.min(idx1, f + Math.round(0.03 * fr));
      let peakF = f, peakA = att[f];
      for (let p = p0; p <= p1; p++) {
        if (att[p] > peakA) { peakA = att[p]; peakF = p; }
      }
      const peakSec = J.refinePeakParabolic100(att, peakF, fr);
      if (peakSec < minBound || peakSec > maxBound) continue;

      // Sustain energy over next 180ms confirms real singing rather than transient click
      const s0 = peakF;
      const s1 = Math.min(env.length - 1, peakF + Math.round(0.18 * fr));
      let sumEnv = 0, sumVad = 0, cnt = 0;
      for (let s = s0; s <= s1; s++) {
        sumEnv += env[s];
        if (vad) sumVad += vad[s];
        cnt++;
      }
      const sustainEnv = cnt ? Math.min(1, (sumEnv / cnt) / Math.max(1e-4, maxEnv * 0.72)) : 0;
      const sustainVad = (cnt && vad) ? (sumVad / cnt) : sustainEnv;
      const consPeak = con ? Math.min(1, con[peakF] / Math.max(1e-4, maxEnv)) : 0;
      const vocalScore = Math.min(1, 0.52 * peakA + 0.28 * sustainEnv + 0.12 * sustainVad + 0.08 * consPeak);

      const bInfo = nearestBeatInfo(peakSec);
      const anchorProximity = Math.max(0, 1 - Math.min(1, Math.abs(peakSec - anchor) / 2.2));
      const beatDistMs = bInfo.distMs;
      const hasBeatLock = beatDistMs <= (bInfo.isPrimary ? 75 : 52);
      const hasStrongVocal = peakA >= 0.10 && sustainEnv >= 0.22;

      if (!hasStrongVocal && bInfo.beatScore < 0.72) continue;

      const downbeatBoost = (hasBeatLock && bInfo.isDownbeat && hasStrongVocal) ? 0.04 : 0;
      const fusionBonus = (hasBeatLock && hasStrongVocal) ? (0.18 + downbeatBoost) : 0;
      const total = Math.min(
        0.99,
        0.54 * vocalScore + 0.28 * bInfo.beatScore + 0.10 * anchorProximity + fusionBonus,
      );

      let kind = 'vocal';
      if (hasBeatLock && hasStrongVocal) kind = 'fusion';
      else if (!hasStrongVocal && bInfo.beatScore >= 0.72) kind = 'beat';

      candidates.push({
        time: +peakSec.toFixed(3),
        score: Math.round(total * 100),
        kind,
        converged: kind === 'fusion',
        isDownbeat: bInfo.isDownbeat,
        beatTime: bInfo.beatTime,
        beatDistMs,
        attackStrength: +peakA.toFixed(3),
        vocalPresence: +sustainEnv.toFixed(2),
        vocalAttackPct: Math.round(Math.min(1, peakA / 0.85) * 100),
        beatMatchPct: Math.round(bInfo.beatScore * 100),
        sustainPct: Math.round(sustainEnv * 100),
      });
    }
  }

  // Include grid beat / subdivision candidates when acoustic peaks are sparse or music-led
  if (grid.length) {
    for (let i = 0; i < grid.length; i++) {
      const node = grid[i];
      const b = node.time;
      if (b < minBound || b > maxBound) continue;
      if (!node.isPrimary && candidates.length >= 2) continue;
      const anchorProx = Math.max(0, 1 - Math.min(1, Math.abs(b - anchor) / 2.2));
      let envAtB = 0.25, attAtB = 0;
      if (hasAcoustic) {
        const bf = Math.max(0, Math.min(env.length - 1, Math.round(b * fr)));
        envAtB = Math.min(1, (env[bf] || 0) * 2.5);
        attAtB = att[bf] || 0;
      }
      const primaryBias = node.isPrimary ? (node.isDownbeat ? 0.03 : 0) : -0.08;
      const bScore = Math.min(0.95, 0.50 + primaryBias + 0.26 * envAtB + 0.12 * attAtB + 0.12 * anchorProx);
      candidates.push({
        time: +b.toFixed(3),
        score: Math.round(bScore * 100),
        kind: (attAtB >= 0.12 && envAtB >= 0.25) ? 'fusion' : 'beat',
        converged: attAtB >= 0.12 && envAtB >= 0.25,
        isDownbeat: node.isDownbeat,
        beatTime: +b.toFixed(3),
        beatDistMs: 0,
        attackStrength: +attAtB.toFixed(3),
        vocalPresence: +envAtB.toFixed(2),
        vocalAttackPct: Math.round(Math.min(1, attAtB / 0.85) * 100),
        beatMatchPct: node.isPrimary ? 100 : 88,
        sustainPct: Math.round(envAtB * 100),
      });
    }
  }

  candidates.sort((a, b) => b.score - a.score || Math.abs(a.time - anchor) - Math.abs(b.time - anchor));
  const deduped = [];
  for (const cand of candidates) {
    if (deduped.some(existing => Math.abs(existing.time - cand.time) < 0.22)) continue;
    deduped.push(cand);
    if (deduped.length >= maxResults) break;
  }

  if (!deduped.length && Number.isFinite(anchor)) {
    deduped.push({
      time: +Math.max(0, anchor).toFixed(3),
      score: 62,
      kind: 'anchor',
      converged: false,
      isDownbeat: false,
      beatTime: null,
      beatDistMs: 999,
      attackStrength: 0,
      vocalPresence: 0.5,
    });
  }

  return {
    best: deduped[0] || null,
    candidates: deduped,
    hasAudio: hasAcoustic,
    hasBeats: rawBeats.length > 0,
    subdiv,
  };
};

/* Precomputed whole-track convergence peak index cached on analysis object for O(log N) 60fps radar */
J.getOptimalPeakCache = (analysis, beats = null, subdiv = 1) => {
  const beatArr = Array.isArray(beats) && beats.length
    ? beats
    : (Array.isArray(analysis && analysis.beats) ? analysis.beats : []);
  const att = analysis && (analysis.wordAttack100 || analysis.vocalOnset);
  const env = analysis && (analysis.vocalEnv100 || analysis.vocalEnergy);
  const fr = (analysis && (analysis.vocalEnv100 ? analysis.fineRate : analysis.energyRate)) || 100;
  const sub = subdiv === 4 ? 4 : (subdiv === 2 ? 2 : 1);
  const sig = `${att ? att.length : 0}:${env ? env.length : 0}:${beatArr.length}:${sub}:${Math.round(fr)}`;
  if (analysis && analysis._optPeakCache && analysis._optPeakCache.sig === sig) {
    return analysis._optPeakCache.peaks;
  }

  const grid = J.buildBeatSubdivisionGrid(beatArr, sub);
  const peaks = [];
  let gi = 0;

  if (att && att.length && fr > 0) {
    const step = Math.max(1, Math.round(fr / 50));
    for (let f = 0; f < att.length; f += step) {
      if (att[f] < 0.12) continue;
      // Local peak refinement over ±1 frame + parabolic sub-frame vertex
      let bestF = f;
      if (f > 0 && att[f - 1] > att[bestF]) bestF = f - 1;
      if (f + 1 < att.length && att[f + 1] > att[bestF]) bestF = f + 1;
      const ft = J.refinePeakParabolic100(att, bestF, fr);

      while (gi < grid.length && grid[gi].time < ft - 0.08) gi++;
      let nearBeat = false, isDownbeat = false;
      for (let k = Math.max(0, gi - 1); k < grid.length && grid[k].time <= ft + 0.08; k++) {
        if (Math.abs(grid[k].time - ft) <= (grid[k].isPrimary ? 0.07 : 0.05)) {
          nearBeat = true;
          if (grid[k].isDownbeat) isDownbeat = true;
        }
      }
      const eVal = env ? Math.min(1, (env[bestF] || 0) * 3) : 0.5;
      const sc = Math.round(Math.min(99, (0.58 * att[bestF] + 0.22 * eVal + (nearBeat ? (isDownbeat ? 0.26 : 0.22) : 0)) * 100));
      if (!peaks.length || ft - peaks[peaks.length - 1].time >= 0.16) {
        peaks.push({
          time: ft,
          score: sc,
          converged: nearBeat,
          isDownbeat,
          kind: nearBeat ? 'fusion' : 'vocal',
        });
      } else if (sc > peaks[peaks.length - 1].score) {
        peaks[peaks.length - 1] = {
          time: ft,
          score: sc,
          converged: nearBeat,
          isDownbeat,
          kind: nearBeat ? 'fusion' : 'vocal',
        };
      }
    }
  }

  if (grid.length) {
    // Merge grid markers only when not covered by nearby acoustic peaks
    for (let i = 0; i < grid.length; i++) {
      const g = grid[i];
      if (!g.isPrimary && peaks.length) continue;
      let hasClose = false;
      // Binary search around g.time
      let lo = 0, hi = peaks.length - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const dt = peaks[mid].time - g.time;
        if (Math.abs(dt) < 0.14) { hasClose = true; break; }
        if (dt < 0) lo = mid + 1; else hi = mid - 1;
      }
      if (!hasClose && (!peaks.length || !att || !att.length)) {
        peaks.push({
          time: g.time,
          score: g.isDownbeat ? 78 : 74,
          converged: false,
          isDownbeat: g.isDownbeat,
          kind: 'beat',
        });
      }
    }
    peaks.sort((a, b) => a.time - b.time);
  }

  if (analysis) {
    analysis._optPeakCache = { sig, peaks };
  }
  return peaks;
};

/* Real-time O(log N) upcoming optimal convergence window relative to playhead t */
J.getNextOptimalMoment = (analysis, beats, t, targetTime = null, lookAhead = 2.4, subdiv = 1) => {
  const now = Number(t) || 0;
  const loT = Math.max(0, now - 0.08);
  const hiT = now + Math.max(0.5, lookAhead);
  const allPeaks = J.getOptimalPeakCache(analysis, beats, subdiv);

  // Binary search first index >= loT
  let lo = 0, hi = allPeaks.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (allPeaks[mid].time < loT) lo = mid + 1; else hi = mid;
  }
  const peaks = [];
  for (let i = lo; i < allPeaks.length && allPeaks[i].time <= hiT; i++) {
    peaks.push(allPeaks[i]);
  }

  let next = null;
  if (Number.isFinite(targetTime) && targetTime >= loT && targetTime <= hiT) {
    const matchPeak = peaks.find(p => Math.abs(p.time - targetTime) <= 0.14);
    next = {
      time: +targetTime.toFixed(3),
      deltaSec: +(targetTime - now).toFixed(3),
      score: matchPeak ? Math.max(82, matchPeak.score) : 80,
      converged: Boolean(matchPeak && matchPeak.converged),
      isDownbeat: Boolean(matchPeak && matchPeak.isDownbeat),
      kind: matchPeak ? matchPeak.kind : 'target',
    };
  } else if (peaks.length) {
    const chosen = peaks.find(p => p.time >= now - 0.06) || peaks[0];
    next = {
      time: chosen.time,
      deltaSec: +(chosen.time - now).toFixed(3),
      score: chosen.score,
      converged: chosen.converged,
      isDownbeat: Boolean(chosen.isDownbeat),
      kind: chosen.kind,
    };
  }

  return { next, markers: peaks.slice(0, 14) };
};

/* Whole-song Music + Lyrics Coordination Audit (Step 6 Validation summary) */
J.evaluateSongCoordination = (analysis, beats, lines = []) => {
  const lyricLines = (Array.isArray(lines) ? lines : []).filter(l => l && !l.interlude && String(l.text || '').trim());
  const totalLines = lyricLines.length;
  if (!totalLines) {
    return {
      totalLines: 0,
      syncedLines: 0,
      avgScore: 0,
      avgDriftMs: 0,
      beatLockedPct: 0,
      readyToFinish: false,
      weakestLineIdx: -1,
    };
  }
  const beatArr = Array.isArray(beats) && beats.length
    ? beats
    : (Array.isArray(analysis && analysis.beats) ? analysis.beats : []);

  let scoreSum = 0;
  let driftSum = 0;
  let syncedLines = 0;
  let beatLocked = 0;
  let weakestScore = 101;
  let weakestLineIdx = -1;

  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    if (!ln || ln.interlude || !String(ln.text || '').trim()) continue;
    const words = Array.isArray(ln.wordsTimed) && ln.wordsTimed.length
      ? ln.wordsTimed
      : [{ text: ln.text, start: ln.start, end: ln.end, validated: !!ln.validated }];
    const coh = J.analyzeLineVocalCoordination(analysis, words, ln.start, ln.visEnd || ln.end);
    scoreSum += coh.score;
    driftSum += coh.avgAbsErrMs;
    if (coh.score >= 75) syncedLines++;
    if (coh.score < weakestScore) {
      weakestScore = coh.score;
      weakestLineIdx = i;
    }
    if (beatArr.length) {
      let minD = Infinity;
      for (let b = 0; b < beatArr.length; b++) {
        const d = Math.abs(beatArr[b] - ln.start);
        if (d < minD) minD = d;
        if (beatArr[b] > ln.start + 0.18) break;
      }
      if (minD <= 0.085) beatLocked++;
    }
  }

  const avgScore = Math.round(scoreSum / totalLines);
  const avgDriftMs = Math.round(driftSum / totalLines);
  const beatLockedPct = beatArr.length ? Math.round((beatLocked / totalLines) * 100) : 0;

  return {
    totalLines,
    syncedLines,
    avgScore,
    avgDriftMs,
    beatLockedPct,
    readyToFinish: avgScore >= 72 || syncedLines >= Math.ceil(totalLines * 0.6),
    weakestLineIdx,
    weakestScore: weakestScore <= 100 ? weakestScore : 0,
  };
};

/* Snap untimed (or optionally all unlocked) lyric lines onto their highest-scoring Voice+Beat convergence anchors monotonically */
J.autoAnchorAllLinesOptimal = (analysis, beats, lines = [], existingLineTimes = {}, overwriteExisting = false, subdiv = 1) => {
  const out = Object.assign({}, existingLineTimes || {});
  if (!Array.isArray(lines) || !lines.length) return { lineTimes: out, anchoredCount: 0, avgScore: 0 };
  let prevAnchor = 0;
  let anchoredCount = 0;
  let scoreSum = 0;

  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    if (!ln || ln.interlude) {
      if (out[i] != null) prevAnchor = Math.max(prevAnchor, Number(out[i]) + 0.2);
      continue;
    }
    if (!overwriteExisting && out[i] != null) {
      prevAnchor = Math.max(prevAnchor, Number(out[i]) + 0.15);
      continue;
    }
    const base = Number.isFinite(Number(ln.start)) ? Number(ln.start) : prevAnchor + 0.4;
    const nextLn = i + 1 < lines.length ? lines[i + 1] : null;
    const upperCap = nextLn && Number.isFinite(Number(nextLn.start)) ? Math.max(base + 0.35, Number(nextLn.start) - 0.12) : base + 1.4;
    const minB = Math.max(prevAnchor + 0.12, base - 0.65);
    const maxB = Math.max(minB + 0.3, Math.min(upperCap, base + 0.95));
    const found = J.findOptimalSyncMoments(analysis, beats, ln, {
      centerTime: Math.max(minB, base),
      minBound: minB,
      maxBound: maxB,
      limit: 1,
      subdiv,
    });
    if (found && found.best && found.best.score >= 55) {
      out[i] = found.best.time;
      prevAnchor = Math.max(prevAnchor, found.best.time + 0.15);
      scoreSum += found.best.score;
      anchoredCount++;
    } else {
      prevAnchor = Math.max(prevAnchor, base + 0.15);
    }
  }
  return {
    lineTimes: out,
    anchoredCount,
    avgScore: anchoredCount ? Math.round(scoreSum / anchoredCount) : 0,
  };
};

/* Tap-Driven Rhythmic Groove Propagator:
   Learns user rhythmic offset & cadence from >= 1 live taps relative to beats/baseline lines,
   and projects monotonic Voice+Beat synchronized entries onto subsequent untapped lines. */
J.propagateGrooveFromTaps = (analysis, beats, lines = [], doneTaps = [], existingLineTimes = {}, options = {}) => {
  const out = Object.assign({}, existingLineTimes || {});
  if (!Array.isArray(lines) || !lines.length) {
    return { lineTimes: out, propagatedCount: 0, grooveOffsetMs: 0, avgScore: 0 };
  }
  const beatArr = Array.isArray(beats) && beats.length
    ? beats
    : (Array.isArray(analysis && analysis.beats) ? analysis.beats : []);
  const grid = J.buildBeatSubdivisionGrid(beatArr, options.subdiv || 1);
  const startFromLine = Math.max(0, Number(options.fromLine) || 0);

  // Measure systematic offset between user's tapped timestamps and line baseline / nearest grid
  const deltas = [];
  let maxTappedLine = -1;
  for (const d of (Array.isArray(doneTaps) ? doneTaps : [])) {
    if (!d || d.kind === 'skip' || d.kind === 'cut') continue;
    const li = d.kind === 'word' ? d.li : d.i;
    if (!Number.isFinite(li) || li < 0 || li >= lines.length) continue;
    if (li > maxTappedLine) maxTappedLine = li;
    const tVal = out[li];
    if (tVal == null || !grid.length) continue;
    let bestD = Infinity, signedD = 0;
    for (let g = 0; g < grid.length; g++) {
      const diff = tVal - grid[g].time;
      if (Math.abs(diff) < bestD) { bestD = Math.abs(diff); signedD = diff; }
      if (grid[g].time > tVal + 0.3) break;
    }
    if (bestD <= 0.18) deltas.push(signedD);
  }
  deltas.sort((a, b) => a - b);
  const medianOffset = deltas.length ? deltas[Math.floor(deltas.length / 2)] : 0;
  const clampedOffset = J.clamp(medianOffset, -0.14, 0.14);

  const anchorStartIdx = Math.max(startFromLine, maxTappedLine + 1);
  let prevAnchor = 0;
  for (let i = 0; i < anchorStartIdx && i < lines.length; i++) {
    const tExisting = out[i] != null ? Number(out[i]) : Number(lines[i] && lines[i].start);
    if (Number.isFinite(tExisting)) prevAnchor = Math.max(prevAnchor, tExisting + 0.15);
  }

  let propagatedCount = 0;
  let scoreSum = 0;
  for (let i = anchorStartIdx; i < lines.length; i++) {
    const ln = lines[i];
    if (!ln || ln.interlude) {
      const baseInter = out[i] != null ? Number(out[i]) : Number(ln && ln.start);
      if (Number.isFinite(baseInter)) prevAnchor = Math.max(prevAnchor, baseInter + 0.2);
      continue;
    }
    const base = Number.isFinite(Number(ln.start)) ? Number(ln.start) : prevAnchor + 0.5;
    const shiftedCenter = Math.max(prevAnchor + 0.14, base + clampedOffset);
    const nextLn = i + 1 < lines.length ? lines[i + 1] : null;
    const upperCap = nextLn && Number.isFinite(Number(nextLn.start))
      ? Math.max(shiftedCenter + 0.35, Number(nextLn.start) - 0.10)
      : shiftedCenter + 1.1;

    if (analysis && (analysis.wordAttack100 || grid.length)) {
      const found = J.findOptimalSyncMoments(analysis, beatArr, ln, {
        centerTime: shiftedCenter,
        minBound: Math.max(prevAnchor + 0.12, shiftedCenter - 0.42),
        maxBound: Math.min(upperCap, shiftedCenter + 0.55),
        limit: 1,
        subdiv: options.subdiv || 1,
      });
      if (found && found.best) {
        out[i] = +Math.max(prevAnchor + 0.12, found.best.time).toFixed(3);
        prevAnchor = out[i] + 0.15;
        scoreSum += found.best.score || 70;
        propagatedCount++;
        continue;
      }
    }
    out[i] = +Math.max(prevAnchor + 0.12, shiftedCenter).toFixed(3);
    prevAnchor = out[i] + 0.15;
    scoreSum += 70;
    propagatedCount++;
  }

  return {
    lineTimes: out,
    propagatedCount,
    grooveOffsetMs: Math.round(clampedOffset * 1000),
    avgScore: propagatedCount ? Math.round(scoreSum / propagatedCount) : 0,
  };
};

/* Beat + Subdivision + Parabolic Vocal Word Coordinator:
   First runs 2-pass vocal-to-lyric optimization, then locks stressed/initial unvalidated words onto nearby
   Voice+Beat convergence nodes matching the user's rhythmic subdivision (1/1, 1/2, or 1/4) while enforcing
   strict monotonicity and >=45ms word duration. */
J.coordinatePhraseWordsPro = (analysis, beats, words, lineStart, lineEnd, lang, options = {}) => {
  const spk = (options && options.speaker) || 'Lead';
  const subdiv = (options && (options.subdiv === 4 || options.subdiv === 2)) ? options.subdiv : 1;
  const coordinated = J.optimizeLineVocalCoordination(analysis, words, lineStart, lineEnd, lang, spk);
  if (!Array.isArray(coordinated) || !coordinated.length) return coordinated;

  const beatArr = Array.isArray(beats) && beats.length
    ? beats
    : (Array.isArray(analysis && analysis.beats) ? analysis.beats : []);
  if (!beatArr.length) return coordinated;

  const grid = J.buildBeatSubdivisionGrid(beatArr, subdiv);
  if (!grid.length) return coordinated;

  const sLine = Math.max(0, Number(lineStart) || 0);
  const eLine = Math.max(sLine + 0.08 * coordinated.length, Number(lineEnd) || coordinated[coordinated.length - 1].end || sLine + 1);
  const att = analysis && analysis.wordAttack100;
  const fr = (analysis && analysis.fineRate) || 100;
  const baseBeatTol = subdiv >= 4 ? 0.045 : (subdiv === 2 ? 0.055 : 0.068);
  const maxSearchTol = 0.115;

  for (let i = 0; i < coordinated.length; i++) {
    const w = coordinated[i];
    if (!w || w.validated) continue;
    const prevEnd = i > 0 ? coordinated[i - 1].end + 0.008 : sLine;
    const nextStart = i + 1 < coordinated.length ? coordinated[i + 1].start - 0.008 : eLine;
    const curStart = Number(w.start) || sLine;

    // Find closest beat/subdivision node inside maxSearchTol
    let lo = 0, hi = grid.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (grid[mid].time < curStart) lo = mid + 1; else hi = mid;
    }
    let bestNode = null, bestDist = Infinity;
    for (let k = Math.max(0, lo - 1); k <= Math.min(grid.length - 1, lo + 1); k++) {
      const d = Math.abs(grid[k].time - curStart);
      if (d < bestDist) { bestDist = d; bestNode = grid[k]; }
    }
    if (!bestNode || bestDist > maxSearchTol) continue;

    // Require either primary beat inside baseBeatTol OR strong vocal transient confirmation inside maxSearchTol
    let hasVocalConfirm = (bestNode.isPrimary || bestNode.isDownbeat) && bestDist <= baseBeatTol;
    let targetT = bestNode.time;
    if (att && att.length && fr > 0) {
      const bf = Math.max(0, Math.min(att.length - 1, Math.round(bestNode.time * fr)));
      let peakF = bf, peakA = 0;
      for (let f = Math.max(0, bf - 3); f <= Math.min(att.length - 1, bf + 3); f++) {
        if (att[f] > peakA) { peakA = att[f]; peakF = f; }
      }
      if (peakA >= (bestDist <= baseBeatTol ? 0.08 : 0.25)) {
        hasVocalConfirm = true;
        const vPeak = J.refinePeakParabolic100(att, peakF, fr);
        if (Math.abs(vPeak - bestNode.time) <= 0.03) {
          targetT = 0.55 * bestNode.time + 0.45 * vPeak;
        }
      }
    }
    if (!hasVocalConfirm) continue;

    const minAllowed = Math.max(sLine, prevEnd);
    const maxAllowed = Math.min(nextStart - 0.045, w.end - 0.045);
    if (maxAllowed <= minAllowed) continue;

    const snappedS = +J.clamp(targetT, minAllowed, maxAllowed).toFixed(3);
    if (Math.abs(snappedS - curStart) >= 0.008) {
      w.start = snappedS;
      w.end = +Math.max(snappedS + 0.045, w.end).toFixed(3);
      w.alignmentConfidence = +Math.min(0.98, Math.max(Number(w.alignmentConfidence) || 0.82, 0.92)).toFixed(3);
      w.chars = J.buildCharTimings(w.text, w.start, w.end, analysis);
    }
  }
  return coordinated;
};

/* Auto Video-Cut Coordination on Music + Vocals:
   Aligns internal multi-cut "/" transitions (cutTime[1..cutCount-1]) onto Voice+Beat convergence peaks
   or phrase-proportional beat grid nodes inside a lyric line. */
J.suggestCutTimesOnMusic = (analysis, beats, lineObj, cutCount = 2, subdiv = 1) => {
  const nCuts = Math.max(1, Math.floor(Number(cutCount) || 1));
  if (nCuts <= 1 || !lineObj) {
    return { cutTime: {}, offsets: [], score: 0, alignedToBeats: false };
  }
  const lnStart = Math.max(0, Number(lineObj.start) || 0);
  const lnEnd = Math.max(lnStart + 0.55, Number(lineObj.visEnd || lineObj.end) || lnStart + 2.2);
  const span = lnEnd - lnStart;
  const sub = subdiv === 4 ? 4 : (subdiv === 2 ? 2 : 1);
  const beatArr = Array.isArray(beats) && beats.length
    ? beats
    : (Array.isArray(analysis && analysis.beats) ? analysis.beats : []);
  const minGap = Math.max(0.24, Math.min(0.45, span / (nCuts * 1.65)));

  const cutTime = {};
  const offsets = [];
  let prevAbs = lnStart;
  let scoreSum = 0;

  for (let k = 1; k < nCuts; k++) {
    const remainingCuts = nCuts - k;
    const nominal = lnStart + (span * k) / nCuts;
    const minB = prevAbs + minGap;
    const maxB = lnEnd - remainingCuts * minGap;
    if (maxB <= minB + 0.02) {
      const fallbackAbs = +(minB).toFixed(3);
      const off = +Math.max(0.18, fallbackAbs - lnStart).toFixed(3);
      cutTime[k] = off;
      offsets.push(off);
      prevAbs = fallbackAbs;
      scoreSum += 65;
      continue;
    }

    let chosenAbs = nominal;
    let sc = 72;
    if (analysis || beatArr.length) {
      const searchSpan = Math.min(0.65, Math.max(0.24, span / (nCuts * 1.4)));
      const found = J.findOptimalSyncMoments(analysis, beatArr, lineObj, {
        centerTime: nominal,
        minBound: Math.max(minB, nominal - searchSpan),
        maxBound: Math.min(maxB, nominal + searchSpan),
        limit: 1,
        subdiv: sub,
      });
      if (found && found.best) {
        chosenAbs = J.clamp(found.best.time, minB, maxB);
        sc = found.best.score || 78;
      }
    }
    const off = +Math.max(0.18, chosenAbs - lnStart).toFixed(3);
    cutTime[k] = off;
    offsets.push(off);
    prevAbs = chosenAbs;
    scoreSum += sc;
  }

  return {
    cutTime,
    offsets,
    score: offsets.length ? Math.round(scoreSum / offsets.length) : 0,
    alignedToBeats: beatArr.length > 0,
  };
};

const blobToBase64 = (blob) => new Promise((res, rej) => {
  const reader = new FileReader();
  reader.onload = () => {
    const result = String(reader.result || '');
    const comma = result.indexOf(',');
    res(comma >= 0 ? result.slice(comma + 1) : result);
  };
  reader.onerror = rej;
  reader.readAsDataURL(blob);
});

/* Stage 2: High-Precision Spectral Vocal Mask WAV Generator
   Combines cascaded 165Hz 2nd-order sub-bass cut + 6800Hz LPF + 2.4kHz consonant presence shelf
   + adaptive Mid-Side stereo vocal mask + RMS normalization, leaving playback buffer 100% untouched. */
J.audioVocalSeparatedWavWindow = (buffer, startSec = 0, durationSec = 140, targetSampleRate = 16000) => {
  const chn = buffer.numberOfChannels;
  const origSr = buffer.sampleRate;
  const s0 = Math.max(0, Number(startSec) || 0);
  const availDur = Math.max(0.05, buffer.duration - s0);
  const dur = Math.min(availDur, Math.max(0.1, Number(durationSec) || availDur));
  const targetSr = targetSampleRate;
  const targetLength = Math.max(1, Math.floor(dur * targetSr));
  const step = origSr / targetSr;
  const srcStart = Math.floor(s0 * origSr);
  const ch0 = buffer.getChannelData(0);
  const ch1 = chn >= 2 ? buffer.getChannelData(1) : null;

  const bytes = targetLength * 2;
  const ab = new ArrayBuffer(44 + bytes);
  const v = new DataView(ab);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + bytes, true); str(8, 'WAVE'); str(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, targetSr, true);
  v.setUint32(28, targetSr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, bytes, true);

  // Cascaded 165Hz HPF (-12dB/oct removes kick/808 bleed) + 6800Hz LPF + 2.4kHz vocal clarity boost
  const dt = 1 / targetSr;
  const rcHP = 1 / (2 * Math.PI * 165);
  const aHP = rcHP / (rcHP + dt);
  const aLP = dt / (1 / (2 * Math.PI * 6800) + dt);
  const rcPresence = 1 / (2 * Math.PI * 1900);
  const aPres = rcPresence / (rcPresence + dt);

  let pHP1 = 0, pX1 = 0, pHP2 = 0, pX2 = 0, pLP = 0, pPres = 0, pPX = 0;
  let smoothMask = 1.0, fastEnv = 0.02, slowFloor = 0.008;
  const maskedSamples = new Float32Array(targetLength);
  let sqSum = 0, peak = 0;

  for (let i = 0; i < targetLength; i++) {
    const srcIdx = srcStart + Math.floor(i * step);
    let raw = 0;
    if (ch1) {
      const l = srcIdx < ch0.length ? ch0[srcIdx] : 0;
      const r = srcIdx < ch1.length ? ch1[srcIdx] : 0;
      const mid = 0.5 * (l + r);
      const side = 0.5 * (l - r);
      // Smooth temporal stereo vocal mask attenuating wide-panned instruments/reverb
      const instMask = Math.min(1, Math.max(0.14, (Math.abs(mid) * 1.08) / (Math.abs(mid) + 0.88 * Math.abs(side) + 1e-4)));
      smoothMask = 0.92 * smoothMask + 0.08 * instMask;
      raw = mid * (0.28 + 0.72 * smoothMask);
    } else {
      raw = srcIdx < ch0.length ? ch0[srcIdx] : 0;
    }
    const hp1 = aHP * (pHP1 + raw - pX1); pHP1 = hp1; pX1 = raw;
    const hp2 = aHP * (pHP2 + hp1 - pX2); pHP2 = hp2; pX2 = hp1;
    const lp = pLP + aLP * (hp2 - pLP); pLP = lp;
    const presHP = aPres * (pPres + lp - pPX); pPres = presHP; pPX = lp;
    let shaped = lp + 0.34 * presHP;

    // Adaptive soft vocal-envelope floor gate: attenuates instrumental bleed between vocal phrases
    const absS = shaped < 0 ? -shaped : shaped;
    fastEnv = 0.985 * fastEnv + 0.015 * absS;
    if (absS < slowFloor * 1.35) {
      slowFloor = 0.9992 * slowFloor + 0.0008 * absS;
    }
    const gateThr = Math.max(0.0035, slowFloor * 1.45);
    const gateGain = fastEnv >= gateThr ? 1.0 : Math.max(0.22, fastEnv / gateThr);
    shaped *= gateGain;

    maskedSamples[i] = shaped;
    const a = shaped < 0 ? -shaped : shaped;
    if (a > peak) peak = a;
    sqSum += shaped * shaped;
  }

  const rms = Math.sqrt(sqSum / Math.max(1, targetLength));
  const normGain = rms > 1e-5 ? Math.min(6.0, Math.min(0.90 / Math.max(1e-4, peak), 0.16 / rms)) : 1.45;
  let o = 44;
  for (let i = 0; i < targetLength; i++) {
    const boosted = Math.max(-0.98, Math.min(0.98, maskedSamples[i] * normGain));
    v.setInt16(o, boosted < 0 ? boosted * 0x8000 : boosted * 0x7fff, true);
    o += 2;
  }
  return new Blob([ab], { type: 'audio/wav' });
};

/* FUNCTION 08: Estimate all 5 Quality Control dimensions for an individual word & classify into
   HIGH CONFIDENCE / MEDIUM CONFIDENCE / LOW CONFIDENCE. Never claims 100% accuracy. */
J.evaluateWordQuality = (w, analysis = null, lineMeta = null) => {
  const recRaw = w && w.recognitionConfidence != null ? Number(w.recognitionConfidence) : (w && w.validated ? 0.94 : 0.80);
  const alignRaw = w && w.alignmentConfidence != null ? Number(w.alignmentConfidence) : (w && w.validated ? 0.95 : 0.78);
  const env = analysis && analysis.vocalEnv100;
  const clMap = analysis && analysis.clarity100;
  const ovMap = analysis && analysis.sideRatio100;
  const vad = analysis && analysis.voicing100;
  const fr = (analysis && analysis.fineRate) || 100;
  const qCond = (analysis && analysis.qualityConditions) || {};

  let audioClarity = w && w.audioClarity != null ? Number(w.audioClarity) : (qCond.avgClarity != null ? qCond.avgClarity : 0.78);
  let vocalOverlap = w && w.vocalOverlap != null ? Number(w.vocalOverlap) : 0.08;
  let peakE = 0, avgVad = 0.5;

  if (env && env.length && Number.isFinite(Number(w && w.start)) && Number.isFinite(Number(w && w.end))) {
    const f0 = Math.max(0, Math.min(env.length - 1, Math.round(Number(w.start) * fr)));
    const f1 = Math.max(f0, Math.min(env.length - 1, Math.round(Number(w.end) * fr)));
    let clSum = 0, ovSum = 0, vadSum = 0, cnt = 0;
    for (let f = f0; f <= f1; f++) {
      if (env[f] > peakE) peakE = env[f];
      if (clMap) clSum += clMap[f] || 0;
      if (ovMap) ovSum += ovMap[f] || 0;
      if (vad) vadSum += vad[f] || 0;
      cnt++;
    }
    if (cnt > 0) {
      if (clMap) audioClarity = clSum / cnt;
      if (ovMap) vocalOverlap = Math.max(vocalOverlap * 0.5, ovSum / cnt);
      if (vad) avgVad = vadSum / cnt;
    }
  }
  if (analysis && Array.isArray(analysis.overlapSegments) && w) {
    const mid = (Number(w.start) + Number(w.end)) * 0.5;
    if (analysis.overlapSegments.some(s => mid >= s.start && mid <= s.end)) {
      vocalOverlap = Math.max(vocalOverlap, 0.58);
    }
  }
  if (lineMeta && (lineMeta.vocalType === 'overlapping' || lineMeta.vocalType === 'harmony' || lineMeta.vocalType === 'backing' || lineMeta.backingText)) {
    vocalOverlap = Math.max(vocalOverlap, 0.55);
  }

  const flags = Array.isArray(w && w.flags) ? w.flags.slice() : [];
  if (flags.includes('overlapping_vocals')) vocalOverlap = Math.max(vocalOverlap, 0.56);

  // Degrade clarity/certainty honestly when noisy, distorted, or heavily reverberated
  if (qCond.isDistorted) audioClarity = Math.min(audioClarity, 0.62);
  if (qCond.isNoisy) audioClarity = Math.min(audioClarity, 0.66);
  if (qCond.isReverberated) audioClarity = Math.min(audioClarity, 0.70);

  const transcriptionConfidence = +J.clamp(recRaw, 0.05, 0.98).toFixed(3);
  const alignmentConfidence = +J.clamp(alignRaw, 0.05, 0.98).toFixed(3);
  audioClarity = +J.clamp(audioClarity, 0.05, 0.97).toFixed(3);
  vocalOverlap = +J.clamp(vocalOverlap, 0, 1).toFixed(3);

  const hasUncWord = flags.includes('uncertain_word') || flags.includes('misrecognized_word') || flags.includes('missing_word');
  const hasUncBound = flags.includes('uncertain_boundary');

  const envUncertainty = (qCond.isNoisy ? 0.14 : 0) + (qCond.isDistorted ? 0.16 : 0) + (qCond.isReverberated ? 0.10 : 0) + (vocalOverlap > 0.42 ? 0.18 * vocalOverlap : 0);
  const rawComposite = (0.40 * transcriptionConfidence + 0.36 * alignmentConfidence + 0.24 * audioClarity) - 0.55 * envUncertainty;
  const compositeScore = +J.clamp(rawComposite, 0.05, 0.97).toFixed(3);
  const recognitionUncertainty = +J.clamp((1 - compositeScore) + (hasUncWord ? 0.14 : 0), 0.02, 0.96).toFixed(3);

  let qualityTier = 'MEDIUM';
  if (w && w.validated) {
    // Human-verified words keep honest acoustic metrics; if clarity/overlap is severe, reflect medium acoustic confidence while marked validated
    qualityTier = (audioClarity < 0.45 || qCond.isDistorted) ? 'MEDIUM' : 'HIGH';
  } else if (
    !hasUncWord &&
    !hasUncBound &&
    transcriptionConfidence >= 0.78 &&
    alignmentConfidence >= 0.78 &&
    audioClarity >= 0.64 &&
    vocalOverlap <= 0.36 &&
    compositeScore >= 0.77
  ) {
    qualityTier = 'HIGH';
  } else if (
    hasUncWord ||
    transcriptionConfidence < 0.66 ||
    alignmentConfidence < 0.64 ||
    audioClarity < 0.48 ||
    compositeScore < 0.59 ||
    (peakE > 0 && peakE < 0.002 && avgVad < 0.15)
  ) {
    qualityTier = 'LOW';
  }

  const conditionWarnings = [];
  if (qCond.isNoisy) conditionWarnings.push('noisy');
  if (qCond.isDistorted) conditionWarnings.push('distorted');
  if (qCond.isReverberated) conditionWarnings.push('reverberated');
  if (vocalOverlap > 0.38 || qCond.hasOverlappingSingers) conditionWarnings.push('overlapping_vocals');

  return {
    transcriptionConfidence,
    alignmentConfidence,
    audioClarity,
    vocalOverlap,
    recognitionUncertainty,
    compositeScore,
    qualityTier,
    conditionWarnings,
  };
};

J.classifyWordQuality = (w, analysis = null, lineMeta = null) => J.evaluateWordQuality(w, analysis, lineMeta);

/* Stage 6: Cross-Validate Detected Lyrics & Timestamps Against Acoustic Vocal Evidence + FUNCTION 08 Quality Control.
   Flags uncertain/missing/misrecognized/overlapping/boundary issues — NEVER invents fake lyrics & NEVER claims 100% accuracy. */
J.validateKaraokeAlignment = (analysis, lines, serverValidation = null) => {
  const vocalSegs = (analysis && analysis.vocalSegments) || [];
  const env = analysis && analysis.vocalEnv100;
  const vad = analysis && analysis.voicing100;
  const ovMap = analysis && analysis.sideRatio100;
  const fr = (analysis && analysis.fineRate) || 100;
  const serverGaps = (serverValidation && Array.isArray(serverValidation.missingVocalGaps)) ? serverValidation.missingVocalGaps : [];
  const qualityConditions = (analysis && analysis.qualityConditions) || {
    isNoisy: false, isDistorted: false, isReverberated: false, hasOverlappingSingers: false, avgClarity: 0.78,
  };

  const nonInstLines = (lines || []).filter(l => l && !l.isInstrumentalSection && l.vocalType !== 'instrumental');
  const covIntervals = [];
  for (const ln of nonInstLines) {
    if (Array.isArray(ln.words) && ln.words.length) {
      for (const w of ln.words) {
        const ws = Number(w.start), we = Number(w.end);
        if (Number.isFinite(ws) && Number.isFinite(we) && we > ws) covIntervals.push([ws - 0.15, we + 0.15]);
      }
    } else if (Number.isFinite(Number(ln.start)) && Number.isFinite(Number(ln.end)) && ln.end > ln.start) {
      covIntervals.push([ln.start - 0.15, ln.end + 0.15]);
    }
  }
  covIntervals.sort((a, b) => a[0] - b[0]);
  const mergedCov = [];
  for (const iv of covIntervals) {
    if (!mergedCov.length || iv[0] > mergedCov[mergedCov.length - 1][1]) mergedCov.push([iv[0], iv[1]]);
    else if (iv[1] > mergedCov[mergedCov.length - 1][1]) mergedCov[mergedCov.length - 1][1] = iv[1];
  }

  const uncoveredSegs = [];
  for (const seg of vocalSegs) {
    if ((seg.end - seg.start) < 0.85) continue;
    let cursor = seg.start;
    for (const [cs, ce] of mergedCov) {
      if (ce <= cursor) continue;
      if (cs >= seg.end) break;
      if (cs - cursor >= 0.90) {
        uncoveredSegs.push({
          start: +cursor.toFixed(3),
          end: +Math.min(seg.end, cs).toFixed(3),
          reason: 'active_vocal_segment_without_transcribed_lyrics',
        });
      }
      if (ce > cursor) cursor = ce;
    }
    if (seg.end - cursor >= 0.90) {
      uncoveredSegs.push({
        start: +cursor.toFixed(3),
        end: +seg.end.toFixed(3),
        reason: 'active_vocal_segment_without_transcribed_lyrics',
      });
    }
  }
  const missingVocalGaps = serverGaps.concat(uncoveredSegs);

  let uncertainWords = 0, misrecognizedWords = 0, overlappingWords = 0, uncertainBoundaries = 0, totalWords = 0;
  let highConfidenceWords = 0, mediumConfidenceWords = 0, lowConfidenceWords = 0;
  let claritySum = 0, uncertaintySum = 0, overlapSum = 0;

  const validatedLines = (lines || []).map(ln => {
    if (!ln || ln.isInstrumentalSection || ln.vocalType === 'instrumental') return ln;
    const lineFlagSet = new Set(Array.isArray(ln.flags) ? ln.flags : []);
    const words = (ln.words || []).map(w => {
      totalWords++;
      const fSet = new Set(Array.isArray(w.flags) ? w.flags : []);
      if (w.validated) {
        fSet.delete('uncertain_word');
        fSet.delete('misrecognized_word');
        fSet.delete('uncertain_boundary');
      } else {
        if (env && vad && env.length) {
          const f0 = Math.max(0, Math.min(env.length - 1, Math.round(w.start * fr)));
          const f1 = Math.max(f0, Math.min(env.length - 1, Math.round(w.end * fr)));
          let peakE = 0, avgVad = 0, avgOv = 0, cnt = 0;
          for (let f = f0; f <= f1; f++) {
            if (env[f] > peakE) peakE = env[f];
            avgVad += vad[f] || 0;
            avgOv += ovMap ? (ovMap[f] || 0) : 0;
            cnt++;
          }
          avgVad /= Math.max(1, cnt);
          avgOv /= Math.max(1, cnt);
          if (peakE < 0.002 && avgVad < 0.14) fSet.add('uncertain_boundary');
          if (avgOv > 0.42) fSet.add('overlapping_vocals');
        }
        if (w.recognitionConfidence != null && w.recognitionConfidence < 0.72) fSet.add('uncertain_word');
        if (w.recognitionConfidence != null && w.recognitionConfidence < 0.52) fSet.add('misrecognized_word');
        if (w.alignmentConfidence != null && w.alignmentConfidence < 0.70) fSet.add('uncertain_boundary');
      }

      const wFlags = Array.from(fSet);
      const qm = J.evaluateWordQuality(Object.assign({}, w, { flags: wFlags }), analysis, ln);
      if (fSet.has('uncertain_word')) uncertainWords++;
      if (fSet.has('misrecognized_word')) misrecognizedWords++;
      if (fSet.has('overlapping_vocals') || qm.vocalOverlap > 0.42) overlappingWords++;
      if (fSet.has('uncertain_boundary')) uncertainBoundaries++;
      if (qm.qualityTier === 'HIGH') highConfidenceWords++;
      else if (qm.qualityTier === 'LOW') lowConfidenceWords++;
      else mediumConfidenceWords++;
      claritySum += qm.audioClarity;
      uncertaintySum += qm.recognitionUncertainty;
      overlapSum += qm.vocalOverlap;
      wFlags.forEach(fl => lineFlagSet.add(fl));
      return Object.assign({}, w, {
        flags: wFlags,
        validated: Boolean(w.validated),
        recognitionConfidence: qm.transcriptionConfidence,
        alignmentConfidence: qm.alignmentConfidence,
        audioClarity: qm.audioClarity,
        vocalOverlap: qm.vocalOverlap,
        recognitionUncertainty: qm.recognitionUncertainty,
        qualityTier: qm.qualityTier,
      });
    });
    if (ln.unclear || ln.vocalType === 'unclear') lineFlagSet.add('uncertain_word');
    if (ln.backingText || ln.vocalType === 'overlapping' || ln.vocalType === 'harmony') lineFlagSet.add('overlapping_vocals');
    return Object.assign({}, ln, { words, flags: Array.from(lineFlagSet) });
  });

  const avgClarity = totalWords ? +(claritySum / totalWords).toFixed(3) : (qualityConditions.avgClarity ?? 0.78);
  const avgUncertainty = totalWords ? +(uncertaintySum / totalWords).toFixed(3) : 0.25;
  const avgOverlap = totalWords ? +(overlapSum / totalWords).toFixed(3) : (qualityConditions.overlapRatio ?? 0);
  // Honest track score capped strictly below 1.00 (never claims 100%)
  const overallConfidence = +J.clamp(1 - avgUncertainty, 0.05, 0.97).toFixed(3);

  return {
    lines: validatedLines,
    validationSummary: {
      totalWords,
      highConfidenceWords,
      mediumConfidenceWords,
      lowConfidenceWords,
      uncertainWords,
      missingWords: missingVocalGaps.length,
      misrecognizedWords,
      overlappingWords,
      uncertainBoundaries,
      missingVocalGaps,
      avgClarity,
      avgUncertainty,
      avgOverlap,
      overallConfidence,
      qualityConditions,
    },
  };
};

/* FUNCTION 08: Automatic High-Resolution Re-Analysis of Low-Confidence Segments */
J.reanalyzeLowConfidenceSegments = async (analysis, lines, lang = 'auto', onProgress = null) => {
  const inputLines = Array.isArray(lines) ? lines : [];
  if (!inputLines.length) return { lines: inputLines, reanalyzedCount: 0, upgradedCount: 0, source: 'none', validationSummary: null };

  const targetIndices = [];
  inputLines.forEach((ln, idx) => {
    if (!ln || ln.interlude || ln.isInstrumentalSection) return;
    const words = Array.isArray(ln.words) ? ln.words : (Array.isArray(ln.wordsTimed) ? ln.wordsTimed : []);
    const hasLow = words.some(w => {
      if (w.validated) return false;
      const tier = w.qualityTier || J.evaluateWordQuality(w, analysis, ln).qualityTier;
      return tier === 'LOW';
    });
    const f = Array.isArray(ln.flags) ? ln.flags : [];
    if (hasLow || ln.unclear || f.includes('uncertain_word') || f.includes('misrecognized_word') || f.includes('missing_word')) {
      targetIndices.push(idx);
    }
  });

  if (!targetIndices.length) {
    const val = J.validateKaraokeAlignment(analysis, inputLines);
    return { lines: val.lines, reanalyzedCount: 0, upgradedCount: 0, source: 'none', validationSummary: val.validationSummary };
  }

  const outLines = inputLines.map(ln => Object.assign({}, ln, {
    words: Array.isArray(ln.words) ? ln.words.map(w => Object.assign({}, w)) : [],
  }));
  let upgradedCount = 0;
  let usedAi = false;

  for (let k = 0; k < targetIndices.length; k++) {
    const idx = targetIndices[k];
    const ln = outLines[idx];
    if (typeof onProgress === 'function') {
      try { onProgress(k + 1, targetIndices.length, ln); } catch (e) {}
    }
    const padS = Math.max(0, (Number(ln.start) || 0) - 0.35);
    const padE = Math.min((analysis && analysis.duration) || (Number(ln.end) + 1), (Number(ln.end) || padS + 2) + 0.35);
    let updatedWords = null;

    if (analysis && analysis.buffer && typeof fetch === 'function') {
      try {
        const sr = 24000;
        const wavBlob = J.audioMonoWavWindow(analysis.buffer, padS, Math.max(0.25, padE - padS), sr);
        const audioBase64 = await blobToBase64(wavBlob);
        let separatedVocalBase64 = '';
        if (analysis.preprocessing && analysis.preprocessing.shouldSeparate !== false) {
          const sepBlob = J.audioVocalSeparatedWavWindow(analysis.buffer, padS, Math.max(0.25, padE - padS), sr);
          separatedVocalBase64 = await blobToBase64(sepBlob);
        }
        const resp = await fetch('/api/reanalyze-segment', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            audioBase64,
            separatedVocalBase64,
            startSec: padS,
            endSec: padE,
            existingWords: ln.words || [],
            qualityConditions: analysis.qualityConditions || null,
            lang,
          }),
        });
        if (resp.ok) {
          const data = await resp.json();
          if (data && data.success && Array.isArray(data.lines) && data.lines.length) {
            usedAi = true;
            const aiWords = data.lines.flatMap(dl => dl.words || []);
            if (aiWords.length) {
              updatedWords = J.refineWordTimingsAcoustic(analysis, aiWords, ln.start, ln.end, ln.language || lang, ln.speaker || 'Lead');
              const txtNew = data.lines.map(dl => dl.text).filter(Boolean).join(' ').trim();
              if (txtNew && !/^\[?unclear/i.test(txtNew)) ln.text = txtNew;
            }
          }
        }
      } catch (e) {}
    }

    if (!updatedWords) {
      // High-precision acoustic re-alignment pass (preserves validated anchors)
      updatedWords = J.realignLineWords
        ? J.realignLineWords(analysis, ln.text, ln.start, ln.end, ln.language || lang, ln.speaker || 'Lead', ln.words)
        : J.alignWordsAcoustic(analysis, ln.text, ln.start, ln.end, ln.language || lang, ln.speaker || 'Lead', 0.86);
    }

    if (Array.isArray(updatedWords) && updatedWords.length) {
      // Never overwrite user-validated words; update uncertain/low-confidence words cleanly
      const oldLow = (ln.words || []).filter(w => (w.qualityTier || 'MEDIUM') === 'LOW').length;
      const merged = updatedWords.map((nw, wi) => {
        const ow = ln.words[wi];
        if (ow && ow.validated) return ow;
        return nw;
      });
      ln.words = merged;
      const postQ = merged.map(mw => J.evaluateWordQuality(mw, analysis, ln));
      const newLow = postQ.filter(q => q.qualityTier === 'LOW').length;
      if (newLow < oldLow) upgradedCount += (oldLow - newLow);
    }
  }

  const finalVal = J.validateKaraokeAlignment(analysis, outLines);
  return {
    lines: finalVal.lines,
    reanalyzedCount: targetIndices.length,
    upgradedCount,
    remainingLowCount: finalVal.validationSummary.lowConfidenceWords,
    source: usedAi ? 'ai+acoustic' : 'acoustic_deep',
    validationSummary: finalVal.validationSummary,
  };
};

/* Automated Coordination Analyzer (Voice vs Displayed Video Lyrics):
   Measures exact singing onset vs displayed karaoke video timing (accounting for intentional typeset read-ahead),
   low-confidence bottlenecks, overlaps, and choppy micro-gaps. */
J.analyzeVocalToVideoCoordination = (analysis, planLines = [], projectTiming = null, options = {}) => {
  const lines = Array.isArray(planLines) ? planLines : [];
  const env = analysis && analysis.vocalEnv100;
  const vad = analysis && analysis.voicing100;
  const att = analysis && analysis.wordAttack100;
  const fr = (analysis && analysis.fineRate) || 100;
  const hasAudio = Boolean(env && env.length && att && att.length && fr > 0);
  const globalOffsetMs = Math.round(Number(projectTiming && projectTiming.globalOffsetMs) || 0);
  const expectedLeadSec = Number.isFinite(Number(options && options.expectedLeadSec))
    ? Math.max(0, Number(options.expectedLeadSec))
    : (options && options.typeset ? 0.2 : 0);

  const rawWordMap = (projectTiming && projectTiming.wordTimes) || {};
  const drifts = [];
  const absErrors = [];
  let totalWords = 0, highCount = 0, medCount = 0, lowCount = 0;
  let tightSyncedCount = 0, measuredOnsetCount = 0;
  let overlapCount = 0, microGapCount = 0, uncertainBoundaryCount = 0;
  let uncSum = 0;
  const perLine = [];

  for (let li = 0; li < lines.length; li++) {
    const ln = lines[li];
    if (!ln || ln.interlude) continue;
    const dispWords = Array.isArray(ln.wordsTimed) ? ln.wordsTimed : [];
    const rawWords = (Array.isArray(rawWordMap[ln.index]) && rawWordMap[ln.index].length) ? rawWordMap[ln.index] : dispWords;
    if (!dispWords.length && !rawWords.length) continue;

    let lineLow = 0, lineWeak = 0;
    const lineDrifts = [];
    const lineAbs = [];
    const count = Math.max(dispWords.length, rawWords.length);

    for (let wi = 0; wi < count; wi++) {
      const dw = dispWords[wi] || rawWords[wi];
      const rw = rawWords[wi] || dispWords[wi];
      totalWords++;

      const q = J.evaluateWordQuality ? J.evaluateWordQuality(rw, analysis, ln.meta) : { qualityTier: 'MEDIUM', recognitionUncertainty: 0.25 };
      uncSum += q.recognitionUncertainty;
      if (q.qualityTier === 'HIGH') highCount++;
      else if (q.qualityTier === 'LOW') { lowCount++; lineLow++; lineWeak++; }
      else { medCount++; if ((rw.alignmentConfidence ?? 0.8) < 0.80) lineWeak++; }
      if (Array.isArray(rw.flags) && rw.flags.includes('uncertain_boundary')) uncertainBoundaryCount++;

      // Check word-to-word video display overlap / choppy micro-gap fluidity
      if (wi + 1 < count) {
        const curW = dispWords[wi] || rw;
        const nxtW = dispWords[wi + 1] || rawWords[wi + 1];
        const gap = Number(nxtW.start) - Number(curW.end);
        if (gap < -0.004) overlapCount++;
        else if (gap > 0.005 && gap < 0.055) {
          if (hasAudio && vad && vad.length) {
            const vocalMid = ((Number(curW.end) + Number(nxtW.start)) * 0.5) + expectedLeadSec;
            const midF = Math.max(0, Math.min(vad.length - 1, Math.round(vocalMid * fr)));
            if ((vad[midF] || 0) >= 0.30) microGapCount++;
          } else if (gap < 0.018 && !/[,.;:!?、。！？]$/.test(String(curW.text || ''))) {
            microGapCount++;
          }
        }
      }

      if (hasAudio && dw && Number.isFinite(Number(dw.start))) {
        const wsDisp = Number(dw.start);
        const weDisp = Number(dw.end) || (wsDisp + 0.35);
        // Compensate intentional visual read-ahead lead so voice-attack comparison reflects true sync accuracy
        const wsTarget = wsDisp + expectedLeadSec;
        const prevDisp = wi > 0 && dispWords[wi - 1] ? Number(dispWords[wi - 1].start) + expectedLeadSec + 0.02 : Math.max(0, wsTarget - 0.24);
        const minB = Math.max(0, prevDisp);
        const maxB = weDisp + expectedLeadSec + 0.14;
        const atk = J.estimateVocalAttackNear(analysis, wsTarget, 0.22, minB, maxB);
        if (atk && atk.found) {
          const driftMs = Math.round((wsTarget - atk.attackTime) * 1000);
          measuredOnsetCount++;
          drifts.push(driftMs);
          absErrors.push(Math.abs(driftMs));
          lineDrifts.push(driftMs);
          lineAbs.push(Math.abs(driftMs));
          if (Math.abs(driftMs) <= 45) tightSyncedCount++;
        }
      }
    }

    // Check cross-line video overlap
    if (li + 1 < lines.length && lines[li + 1] && !lines[li + 1].interlude) {
      const nextDisp = lines[li + 1].wordsTimed;
      const lastCur = dispWords[dispWords.length - 1];
      const firstNxt = nextDisp && nextDisp[0];
      if (lastCur && firstNxt && Number(lastCur.end) > Number(firstNxt.start) + 0.002) {
        overlapCount++;
      }
    }

    const avgLineDriftMs = lineDrifts.length ? Math.round(lineDrifts.reduce((a, b) => a + b, 0) / lineDrifts.length) : 0;
    const avgLineAbsMs = lineAbs.length ? Math.round(lineAbs.reduce((a, b) => a + b, 0) / lineAbs.length) : 0;
    const needsRepair = lineLow > 0 || lineWeak > 0 || avgLineAbsMs > 42 || (ln.meta && (ln.meta.unclear || (ln.meta.flags || []).includes('uncertain_boundary')));
    const priorityScore = lineLow * 10 + lineWeak * 4 + (avgLineAbsMs > 40 ? avgLineAbsMs / 15 : 0);

    perLine.push({
      index: ln.index,
      text: ln.text || '',
      start: ln.start,
      end: ln.visEnd || ln.end,
      wordCount: count,
      lowWords: lineLow,
      weakWords: lineWeak,
      avgDriftMs: avgLineDriftMs,
      avgAbsErrMs: avgLineAbsMs,
      needsRepair,
      priorityScore,
      flags: (ln.meta && Array.isArray(ln.meta.flags)) ? ln.meta.flags.slice() : [],
    });
  }

  drifts.sort((a, b) => a - b);
  const medianVideoDriftMs = drifts.length
    ? (drifts.length % 2 ? drifts[(drifts.length - 1) >> 1] : Math.round((drifts[(drifts.length >> 1) - 1] + drifts[drifts.length >> 1]) * 0.5))
    : 0;
  const avgAbsErrMs = absErrors.length ? Math.round(absErrors.reduce((a, b) => a + b, 0) / absErrors.length) : 0;
  const tightSyncPct = measuredOnsetCount ? Math.round((tightSyncedCount / measuredOnsetCount) * 100) : (totalWords ? Math.round(((highCount + medCount * 0.6) / totalWords) * 100) : 0);
  const overallConfidencePct = totalWords ? Math.min(97, Math.max(5, Math.round((1 - uncSum / totalWords) * 100))) : 0;
  const weakLineIndices = perLine
    .filter(l => l.needsRepair)
    .sort((a, b) => b.priorityScore - a.priorityScore)
    .map(l => l.index);

  return {
    hasAudio,
    typesetLeadActive: expectedLeadSec > 0,
    expectedLeadMs: Math.round(expectedLeadSec * 1000),
    totalWords,
    highCount,
    medCount,
    lowCount,
    uncertainBoundaryCount,
    overlapCount,
    microGapCount,
    measuredOnsetCount,
    tightSyncedCount,
    tightSyncPct,
    medianVideoDriftMs,
    avgAbsErrMs,
    globalOffsetMs,
    overallConfidencePct,
    weakLineIndices,
    perLine,
  };
};

/* Multi-Pass Automated Quality Control, Acoustic Re-Anchor & Karaoke Video Fluidity Optimizer */
J.autoOptimizeKaraokePrecision = (analysis, inputLines = [], options = {}) => {
  const lines = Array.isArray(inputLines) ? inputLines : [];
  if (!lines.length) {
    return {
      lines: [],
      validationSummary: null,
      stats: { reanalyzedLines: 0, upgradedWords: 0, fixedOverlaps: 0, smoothedGaps: 0 },
    };
  }

  const langDefault = options.lang || 'auto';
  const repairedMap = new Map();
  if (Array.isArray(options.repairedSlices)) {
    for (const sl of options.repairedSlices) {
      if (sl && Number.isFinite(Number(sl.lineIdx)) && Array.isArray(sl.lines) && sl.lines.length) {
        repairedMap.set(Number(sl.lineIdx), sl);
      }
    }
  }
  const orthoMap = new Map();
  if (Array.isArray(options.orthographyFixes)) {
    for (const fx of options.orthographyFixes) {
      if (fx && Number.isFinite(Number(fx.lineIdx)) && fx.text) {
        orthoMap.set(Number(fx.lineIdx), String(fx.text).trim());
      }
    }
  }
  const prioritySet = new Set(Array.isArray(options.targetLineIndices) ? options.targetLineIndices : []);
  const durMax = (analysis && analysis.duration) || 600;
  const env = analysis && analysis.vocalEnv100;
  const vad = analysis && analysis.voicing100;
  const att = analysis && analysis.wordAttack100;
  const clMap = analysis && analysis.clarity100;
  const fr = (analysis && analysis.fineRate) || 100;
  const hasAudioMaps = Boolean(env && env.length && att && att.length && fr > 0);
  const qCond = (analysis && analysis.qualityConditions) || {};

  let reanalyzedLines = 0;
  let upgradedWords = 0;
  let fixedOverlaps = 0;
  let smoothedGaps = 0;

  // Pass 1 & 2: AI Merge + High-Precision 10ms Vocal Re-Anchor + Honest Score Recalibration
  let prevLineEndCursor = 0;
  const outLines = lines.map((ln, idx) => {
    if (!ln || ln.interlude || ln.isInstrumentalSection) {
      if (ln && Number.isFinite(Number(ln.end))) prevLineEndCursor = Math.max(prevLineEndCursor, Number(ln.end));
      return Object.assign({}, ln);
    }

    const lineIdx = Number.isInteger(Number(ln.index)) ? Number(ln.index) : idx;
    const sLine = Math.max(0, Number(ln.start) || 0);
    const eLine = Math.max(sLine + 0.14, Math.min(durMax, Number(ln.end) || sLine + 2.5));
    const lineLang = ln.language || langDefault;
    const spk = ln.speaker || 'Lead';
    let curText = String(ln.text || '');
    let words = Array.isArray(ln.words) ? ln.words.map(w => Object.assign({}, w)) : [];
    const oldLow = words.filter(w => !w.validated && (w.qualityTier || (J.evaluateWordQuality ? J.evaluateWordQuality(w, analysis, ln).qualityTier : 'MEDIUM')) === 'LOW').length;

    // Apply verified orthography normalization if word token count matches cleanly
    const orthoTxt = orthoMap.get(lineIdx);
    if (orthoTxt && orthoTxt !== curText) {
      const orthoTokens = J.tokenizeKaraokeWords ? J.tokenizeKaraokeWords(orthoTxt, lineLang) : orthoTxt.split(/\s+/);
      if (orthoTokens.length === words.length && !words.some(w => w.validated)) {
        curText = orthoTxt;
        words = words.map((w, wi) => Object.assign({}, w, {
          text: orthoTokens[wi] || w.text,
          recognitionConfidence: Math.max(Number(w.recognitionConfidence) || 0.75, 0.84),
        }));
      }
    }

    const aiSlice = repairedMap.get(lineIdx);
    const hasWeakWord = words.some(w => {
      if (w.validated) return false;
      const q = J.evaluateWordQuality ? J.evaluateWordQuality(w, analysis, ln) : { qualityTier: 'MEDIUM', alignmentConfidence: 0.78 };
      return q.qualityTier === 'LOW' || q.alignmentConfidence < 0.82 || (Array.isArray(w.flags) && w.flags.some(f => f === 'uncertain_boundary' || f === 'uncertain_word'));
    });

    let nextActiveStart = Infinity;
    for (let j = idx + 1; j < lines.length; j++) {
      if (lines[j] && !lines[j].interlude && !lines[j].isInstrumentalSection) {
        nextActiveStart = Number(lines[j].start);
        break;
      }
    }
    const minSafeStart = idx === 0 ? 0 : prevLineEndCursor + 0.012;
    const maxSafeEnd = Number.isFinite(nextActiveStart) ? Math.max(eLine, nextActiveStart - 0.012) : durMax;
    let optSLine = sLine;
    let optELine = eLine;

    if (aiSlice || prioritySet.has(lineIdx) || hasWeakWord || ln.unclear) {
      reanalyzedLines++;
      let candidateWords = null;

      if (hasAudioMaps && words.length && !words[0].validated && !aiSlice && J.estimateVocalAttackNear) {
        const probeMin = Math.max(minSafeStart, sLine - 0.24);
        if (probeMin < sLine - 0.02) {
          const atkHead = J.estimateVocalAttackNear(analysis, Math.max(probeMin, sLine - 0.08), 0.16, probeMin, sLine + 0.04);
          if (atkHead && atkHead.found && atkHead.strength >= 0.045 && atkHead.attackTime < sLine - 0.02) {
            optSLine = Math.max(minSafeStart, +(atkHead.attackTime - 0.015).toFixed(3));
          }
        }
      }

      if (aiSlice && Array.isArray(aiSlice.lines)) {
        const aiWords = aiSlice.lines.flatMap(dl => dl.words || []);
        if (aiWords.length) {
          const aiFirstS = Number(aiWords[0].start);
          const aiLastE = Number(aiWords[aiWords.length - 1].end);
          if (Number.isFinite(aiFirstS)) {
            optSLine = Math.max(minSafeStart, Math.min(optSLine, Math.max(sLine - 0.35, aiFirstS - 0.015)));
          }
          if (Number.isFinite(aiLastE)) {
            optELine = Math.min(maxSafeEnd, Math.max(eLine, Math.min(eLine + 0.35, aiLastE + 0.015)));
          }
          if (optELine <= optSLine + 0.14) optELine = optSLine + 0.14;

          const aiTxt = aiSlice.lines.map(dl => dl.text).filter(Boolean).join(' ').trim();
          const shouldAdoptAiText = Boolean(
            aiTxt &&
            !/^\[?unclear/i.test(aiTxt) &&
            (words.some(w => /\[?unclear/i.test(w.text) || (w.recognitionConfidence ?? 1) < 0.62) || ln.unclear)
          );
          if (shouldAdoptAiText && !words.some(w => w.validated)) {
            candidateWords = J.refineWordTimingsAcoustic
              ? J.refineWordTimingsAcoustic(analysis, aiWords, optSLine, optELine, lineLang, spk)
              : aiWords;
            curText = aiTxt;
          } else if (aiWords.length === words.length) {
            // Merge AI word timestamps cleanly onto existing tokens without overwriting human-validated words
            candidateWords = words.map((ow, wi) => {
              if (ow.validated) return ow;
              const aw = aiWords[wi];
              if (!aw) return ow;
              const ws = Math.max(optSLine, Math.min(optELine - 0.03, Number(aw.start) || ow.start));
              const we = Math.min(optELine, Math.max(ws + 0.025, Number(aw.end) || ow.end));
              return Object.assign({}, ow, {
                start: +ws.toFixed(3),
                end: +we.toFixed(3),
                recognitionConfidence: Math.max(Number(ow.recognitionConfidence) || 0.72, Math.min(0.95, Number(aw.recognitionConfidence) || 0.86)),
                alignmentConfidence: Math.max(Number(ow.alignmentConfidence) || 0.72, Math.min(0.95, Number(aw.alignmentConfidence) || 0.87)),
                audioClarity: aw.audioClarity ?? ow.audioClarity,
              });
            });
          }
        }
      }

      if (!candidateWords) {
        candidateWords = words;
      }

      // Pass 1b: 10ms Anchored Viterbi + Transient Snap Optimization (respects validated anchors!)
      if (hasAudioMaps && J.optimizeLineVocalCoordination && candidateWords.length) {
        words = J.optimizeLineVocalCoordination(analysis, candidateWords, optSLine, optELine, lineLang, spk);
      } else if (hasAudioMaps && J.realignLineWords && candidateWords.length) {
        words = J.realignLineWords(analysis, curText, optSLine, optELine, lineLang, spk, candidateWords);
      } else {
        words = candidateWords;
      }

      // Pass 2: Sequential Acoustic Attack & Clarity Verification -> Honest Confidence Calibration (strictly < 0.97)
      const mappedWords = [];
      for (let wi = 0; wi < words.length; wi++) {
        const w = words[wi];
        if (w.validated) { mappedWords.push(w); continue; }
        const nextW = Object.assign({}, w);
        const fSet = new Set(Array.isArray(nextW.flags) ? nextW.flags : []);
        if (hasAudioMaps) {
          const prevMapped = wi > 0 ? mappedWords[wi - 1] : null;
          const minB = prevMapped ? Math.max(optSLine, prevMapped.end + 0.002) : optSLine;
          const maxB = wi + 1 < words.length ? Math.min(optELine, words[wi + 1].end - 0.02) : optELine;
          const atk = minB <= maxB ? J.estimateVocalAttackNear(analysis, nextW.start, 0.075, minB, maxB) : null;
          const f0 = Math.max(0, Math.min(env.length - 1, Math.round(nextW.start * fr)));
          const f1 = Math.max(f0, Math.min(env.length - 1, Math.round(nextW.end * fr)));
          let maxE = 0, sumVad = 0, sumCl = 0, cnt = 0;
          for (let f = f0; f <= f1; f++) {
            if (env[f] > maxE) maxE = env[f];
            if (vad) sumVad += vad[f] || 0;
            if (clMap) sumCl += clMap[f] || 0;
            cnt++;
          }
          const avgVad = cnt ? sumVad / cnt : 0.6;
          const avgCl = (cnt && clMap) ? sumCl / cnt : (qCond.avgClarity ?? 0.78);

          // Fine-tune onset within ±55ms if a crisp attack is adjacent
          if (atk && atk.found && Math.abs(atk.driftMs) <= 55 && atk.strength >= 0.045) {
            const snapped = +J.clamp(atk.attackTime, minB, Math.max(minB, nextW.end - 0.028)).toFixed(3);
            if (!prevMapped || snapped >= prevMapped.end - 0.004) {
              nextW.start = snapped;
            }
            const envCap = (qCond.isDistorted ? 0.78 : qCond.isNoisy ? 0.84 : 0.96);
            const verifiedAlign = Math.min(envCap, Math.max(Number(nextW.alignmentConfidence) || 0.72, 0.85 + 0.09 * Math.min(1, avgVad * 1.2)));
            nextW.alignmentConfidence = +verifiedAlign.toFixed(3);
            if (avgCl >= 0.62 && avgVad >= 0.25) {
              fSet.delete('uncertain_boundary');
            }
          }

          if (maxE >= 0.005 && avgVad >= 0.34 && avgCl >= 0.62 && !/\[?unclear/i.test(nextW.text)) {
            const recFloor = aiSlice ? 0.86 : 0.81;
            const envCap = (qCond.isDistorted ? 0.80 : qCond.isNoisy ? 0.85 : 0.95);
            nextW.recognitionConfidence = +Math.min(envCap, Math.max(Number(nextW.recognitionConfidence) || 0.72, recFloor)).toFixed(3);
            nextW.audioClarity = +Math.min(0.96, avgCl).toFixed(3);
            if (nextW.recognitionConfidence >= 0.78) {
              fSet.delete('uncertain_word');
              fSet.delete('misrecognized_word');
            }
          }
        }
        nextW.flags = Array.from(fSet);
        mappedWords.push(nextW);
      }
      words = mappedWords;
    }

    // Pass 3a: Intra-line Karaoke Overlap Repair & Continuous Vocal Fluidity Smoothing
    for (let wi = 0; wi < words.length - 1; wi++) {
      const cur = words[wi];
      const nxt = words[wi + 1];
      if (!cur || !nxt) continue;

      if (cur.end > nxt.start + 0.002) {
        fixedOverlaps++;
        if (!cur.validated) {
          cur.end = +Math.max(cur.start + 0.022, nxt.start - 0.004).toFixed(3);
        } else if (!nxt.validated) {
          nxt.start = +Math.min(nxt.end - 0.022, cur.end + 0.004).toFixed(3);
        }
      } else if (!cur.validated && !nxt.validated) {
        const gap = nxt.start - cur.end;
        if (hasAudioMaps && vad && vad.length) {
          if (gap > 0.005 && gap <= 0.060) {
            const midF = Math.max(0, Math.min(vad.length - 1, Math.round(((cur.end + nxt.start) * 0.5) * fr)));
            if ((vad[midF] || 0) >= 0.28) {
              cur.end = +nxt.start.toFixed(3);
              smoothedGaps++;
            }
          }
        } else if (gap > 0.002 && gap <= 0.018 && !/[,.;:!?、。！？]$/.test(String(cur.text || ''))) {
          cur.end = +nxt.start.toFixed(3);
          smoothedGaps++;
        }
      }
    }

    // Rebuild character sweeps cleanly after smoothing
    words = words.map(w => Object.assign({}, w, {
      start: +Math.max(0, Number(w.start) || optSLine).toFixed(3),
      end: +Math.max((Number(w.start) || optSLine) + 0.02, Number(w.end) || (optSLine + 0.08)).toFixed(3),
      chars: J.buildCharTimings ? J.buildCharTimings(w.text, w.start, w.end, analysis) : w.chars,
    }));

    const lineStartOut = words.length ? words[0].start : optSLine;
    const lineEndOut = words.length ? Math.max(lineStartOut + 0.12, words[words.length - 1].end) : optELine;
    prevLineEndCursor = Math.max(prevLineEndCursor, lineEndOut);
    const postLow = words.filter(w => !w.validated && (J.evaluateWordQuality ? J.evaluateWordQuality(w, analysis, ln).qualityTier : 'MEDIUM') === 'LOW').length;
    if (postLow < oldLow) upgradedWords += (oldLow - postLow);

    const lineFlagSet = new Set(Array.isArray(ln.flags) ? ln.flags : []);
    if (!words.some(w => (w.flags || []).includes('uncertain_boundary'))) lineFlagSet.delete('uncertain_boundary');
    if (!words.some(w => (w.flags || []).includes('uncertain_word'))) lineFlagSet.delete('uncertain_word');
    if (!words.some(w => (w.flags || []).includes('misrecognized_word'))) lineFlagSet.delete('misrecognized_word');

    return Object.assign({}, ln, {
      index: lineIdx,
      text: curText,
      start: +lineStartOut.toFixed(3),
      end: +lineEndOut.toFixed(3),
      unclear: postLow > 0 && Boolean(ln.unclear),
      flags: Array.from(lineFlagSet),
      words,
    });
  });

  // Pass 3b: Cross-line overlap prevention for clean subtitle transitions
  for (let i = 0; i < outLines.length - 1; i++) {
    const curL = outLines[i];
    if (!curL || curL.interlude || curL.isInstrumentalSection || !curL.words || !curL.words.length) continue;
    let nextL = null;
    for (let j = i + 1; j < outLines.length; j++) {
      if (outLines[j] && !outLines[j].interlude && !outLines[j].isInstrumentalSection && outLines[j].words && outLines[j].words.length) {
        nextL = outLines[j];
        break;
      }
    }
    if (!nextL) continue;
    const lastW = curL.words[curL.words.length - 1];
    const firstN = nextL.words[0];
    if (lastW.end > firstN.start - 0.010) {
      fixedOverlaps++;
      if (!lastW.validated) {
        lastW.end = +Math.max(lastW.start + 0.025, firstN.start - 0.012).toFixed(3);
        lastW.chars = J.buildCharTimings ? J.buildCharTimings(lastW.text, lastW.start, lastW.end, analysis) : lastW.chars;
        curL.end = lastW.end;
      }
    }
  }

  const finalVal = J.validateKaraokeAlignment(analysis, outLines);
  return {
    lines: finalVal.lines,
    validationSummary: finalVal.validationSummary,
    stats: {
      reanalyzedLines,
      upgradedWords,
      fixedOverlaps,
      smoothedGaps,
    },
  };
};

/* CORE FUNCTION 06 — Realign an edited word & unvalidated surrounding words locally against acoustic vocal onsets
   while preserving original audio AND all previously validated timestamps. */
J.realignSurroundingWords = (analysis, existingWords, editedIdx, newWordText, lineStart, lineEnd, lang = 'auto', defaultSpeaker = 'Lead') => {
  const sLine = Math.max(0, Number(lineStart) || 0);
  const eLine = Math.max(sLine + 0.15, Number(lineEnd) || sLine + 2.5);
  const list = Array.isArray(existingWords) ? existingWords.map(w => Object.assign({}, w)) : [];
  const k = Math.max(0, Math.min(list.length - 1, editedIdx | 0));

  if (!list.length) {
    const clean = String(newWordText || '').trim();
    if (!clean) return [];
    const aligned = J.alignWordsAcoustic(analysis, clean, sLine, eLine, lang, defaultSpeaker, 0.99);
    return aligned.map(w => Object.assign(w, { validated: true, flags: [] }));
  }

  // Determine nearest validated anchor before k and nearest validated anchor after k (never destroy validated words!)
  // Realignment touches only [leftBound .. rightBound], preferring unvalidated immediate neighbors around k
  let winLeftIdx = Math.max(0, k - 1);
  if (winLeftIdx < k && list[winLeftIdx].validated) winLeftIdx = k;
  let winRightIdx = Math.min(list.length - 1, k + 1);
  if (winRightIdx > k && list[winRightIdx].validated) winRightIdx = k;

  const winStart = winLeftIdx > 0 ? Math.max(sLine, Number(list[winLeftIdx - 1].end) || sLine) : sLine;
  const winEnd = winRightIdx < list.length - 1 ? Math.min(eLine, Math.max(winStart + 0.08, Number(list[winRightIdx + 1].start) || eLine)) : eLine;

  const editedRaw = String(newWordText || '').trim();
  const replacementTokens = editedRaw ? J.tokenizeKaraokeWords(editedRaw, lang) : [];

  const subEntries = [];
  for (let i = winLeftIdx; i <= winRightIdx; i++) {
    if (i === k) {
      const origSpk = list[k].speaker || defaultSpeaker;
      for (const tk of replacementTokens) {
        subEntries.push({ text: tk, speaker: origSpk, isEdited: true });
      }
    } else {
      subEntries.push({ text: list[i].text, speaker: list[i].speaker || defaultSpeaker, isEdited: false, recC: list[i].recognitionConfidence });
    }
  }

  const outBefore = list.slice(0, winLeftIdx);
  const outAfter = list.slice(winRightIdx + 1);
  if (!subEntries.length) {
    return outBefore.concat(outAfter);
  }

  const reAligned = J.alignWordsAcoustic(
    analysis,
    subEntries.map(x => x.text).join(' '),
    winStart,
    Math.max(winStart + 0.05 * subEntries.length, winEnd),
    lang,
    defaultSpeaker,
    0.95,
  );

  const rebuiltMiddle = (reAligned.length === subEntries.length ? reAligned : []).map((rw, idx) => {
    const meta = subEntries[idx];
    return Object.assign({}, rw, {
      text: meta.text,
      speaker: meta.speaker || rw.speaker,
      recognitionConfidence: meta.isEdited ? 0.99 : (meta.recC ?? rw.recognitionConfidence),
      alignmentConfidence: meta.isEdited ? Math.max(0.9, rw.alignmentConfidence) : rw.alignmentConfidence,
      validated: meta.isEdited ? true : false,
      flags: meta.isEdited ? [] : (rw.flags || []),
    });
  });

  if (rebuiltMiddle.length !== subEntries.length) {
    // Fallback weighted distribution preserving existing order inside [winStart, winEnd]
    const span = Math.max(0.05 * subEntries.length, winEnd - winStart);
    const weights = subEntries.map(x => Math.max(1, [...x.text].length));
    const tot = weights.reduce((a, b) => a + b, 0) || subEntries.length;
    let cur = winStart;
    subEntries.forEach((meta, idx) => {
      const d = (weights[idx] / tot) * span;
      const ws = +cur.toFixed(3);
      cur += d;
      const we = idx === subEntries.length - 1 ? +winEnd.toFixed(3) : +Math.max(ws + 0.02, cur).toFixed(3);
      rebuiltMiddle.push({
        text: meta.text,
        start: ws,
        end: we,
        chars: J.buildCharTimings(meta.text, ws, we, analysis),
        recognitionConfidence: meta.isEdited ? 0.99 : (meta.recC ?? 0.9),
        alignmentConfidence: 0.88,
        speaker: meta.speaker,
        flags: [],
        validated: Boolean(meta.isEdited),
      });
    });
  }

  return outBefore.concat(rebuiltMiddle, outAfter);
};

/* Recalculate alignment for a line while respecting already-validated anchor words */
J.realignLineWords = (analysis, lineText, lineStart, lineEnd, lang = 'auto', defaultSpeaker = 'Lead', existingWords = []) => {
  const sLine = Math.max(0, Number(lineStart) || 0);
  const eLine = Math.max(sLine + 0.15, Number(lineEnd) || sLine + 2.5);
  const cur = Array.isArray(existingWords) ? existingWords : [];
  const hasLocked = cur.some(w => w && w.validated);
  const tokens = J.tokenizeKaraokeWords(lineText, lang);
  if (!tokens.length) return [];

  if (!hasLocked || cur.map(w => w.text).join('') !== tokens.join('')) {
    return J.alignWordsAcoustic(analysis, tokens.join(' '), sLine, eLine, lang, defaultSpeaker, 0.94);
  }

  // Partition around validated anchors so validated timestamps remain completely intact
  const out = cur.map(w => Object.assign({}, w));
  let i = 0;
  while (i < out.length) {
    if (out[i].validated) { i++; continue; }
    let j = i;
    while (j < out.length && !out[j].validated) j++;
    const segStart = i > 0 ? Math.max(sLine, out[i - 1].end) : sLine;
    const segEnd = j < out.length ? Math.min(eLine, Math.max(segStart + 0.04, out[j].start)) : eLine;
    const sliceText = out.slice(i, j).map(w => w.text).join(' ');
    const alignedSlice = J.alignWordsAcoustic(analysis, sliceText, segStart, segEnd, lang, defaultSpeaker, 0.92);
    for (let u = 0; u < j - i; u++) {
      if (alignedSlice[u]) {
        out[i + u] = Object.assign({}, alignedSlice[u], {
          text: out[i + u].text,
          speaker: out[i + u].speaker || defaultSpeaker,
          validated: false,
        });
      }
    }
    i = j;
  }
  return out;
};

/* Standalone Stage-A Orthography, Diacritics & Contractions Audit */
J.auditLyricsSpelling = async (linesOrText, lang = 'auto') => {
  try {
    const body = Array.isArray(linesOrText)
      ? { lines: linesOrText, lang }
      : { lyrics: String(linesOrText || ''), lang };
    const resp = await fetch('/api/audit-lyrics', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (resp.ok) {
      const data = await resp.json();
      if (data && data.success) return data;
    }
  } catch (e) {}
  return { success: false, spellingFixCount: 0, changes: [], correctedLines: {}, correctedText: '', detectedLanguage: lang };
};

/* AI Real-Time Streaming Vocal-Lyric Coordination (SSE /api/align-vocals/stream + 10ms Moment Refinement) */
J.aiAlignVocals = async (audioAnalysis, lines, lang = 'auto', onStage = null, onLiveEvent = null, opts = {}) => {
  let requiresBilling = false;
  let errorReason = '';
  let recognizedLines = [];
  let recognizedTranscript = '';
  let corrections = [];
  let spellingFixCount = 0;
  let correctedLines = {};
  let correctedText = '';
  let divergences = [];
  let reformulations = [];
  let unresolvableProblems = [];
  let reconcileSummary = null;
  let lineMatchRatios = {};
  let detectedLanguage = lang;
  const externalSignal = opts && opts.signal ? opts.signal : null;
  const existingWordTimes = (opts && opts.existingWordTimes && typeof opts.existingWordTimes === 'object') ? opts.existingWordTimes : {};
  const existingLineTimes = (opts && opts.existingLineTimes && typeof opts.existingLineTimes === 'object') ? opts.existingLineTimes : {};
  const existingLineMeta = (opts && opts.existingLineMeta && typeof opts.existingLineMeta === 'object') ? opts.existingLineMeta : {};
  const explicitLockedTimes = (opts && opts.lockedLineTimes && typeof opts.lockedLineTimes === 'object') ? opts.lockedLineTimes : {};
  const lockedLineTimes = {};
  const report = (st, msg, meta = null) => { if (typeof onStage === 'function') try { onStage(st, msg, meta); } catch (e) {} };
  const emitLive = (evt) => { if (typeof onLiveEvent === 'function') try { onLiveEvent(evt); } catch (e) {} };
  const vocalSegs = Array.isArray(audioAnalysis && audioAnalysis.vocalSegments)
    ? audioAnalysis.vocalSegments.slice(0, 48).map(s => ({ start: +Number(s.start || 0).toFixed(3), end: +Number(s.end || 0).toFixed(3) }))
    : [];
  const dur = (audioAnalysis && audioAnalysis.duration) || 30;
  const lineTexts = lines.map((l, i) => {
    const prevWords = Array.isArray(existingWordTimes[i]) ? existingWordTimes[i] : [];
    const hasLockedWord = prevWords.some(w => w && w.validated);
    const hasUserLockedLine = Boolean(existingLineMeta[i] && existingLineMeta[i].userLocked) || explicitLockedTimes[i] != null;
    const rawLocked = explicitLockedTimes[i] ?? (existingLineTimes[i] ?? (prevWords[0] && prevWords[0].start));
    const lockedStart = (hasLockedWord || hasUserLockedLine) && rawLocked != null && Number.isFinite(Number(rawLocked))
      ? Number(Number(rawLocked).toFixed(3))
      : undefined;
    if (lockedStart != null) lockedLineTimes[i] = lockedStart;
    return {
      i,
      text: l.interlude ? '[interlude]' : l.text,
      ...(lockedStart != null ? { lockedStart } : {}),
    };
  });

  const makeTimeoutSignal = (ms) => {
    const ctrl = new AbortController();
    const tid = setTimeout(() => ctrl.abort(new Error('timeout')), ms);
    const onExtAbort = () => ctrl.abort(externalSignal ? externalSignal.reason : new Error('aborted'));
    if (externalSignal) {
      if (externalSignal.aborted) ctrl.abort(externalSignal.reason);
      else externalSignal.addEventListener('abort', onExtAbort, { once: true });
    }
    return {
      signal: ctrl.signal,
      cleanup: () => {
        clearTimeout(tid);
        if (externalSignal) externalSignal.removeEventListener('abort', onExtAbort);
      },
    };
  };

  const mergeValidatedAnchors = (idx, alignedWords) => {
    const prevWords = Array.isArray(existingWordTimes[idx]) ? existingWordTimes[idx] : [];
    const curWords = Array.isArray(alignedWords) ? alignedWords : [];
    if (!prevWords.length || !curWords.length || !prevWords.some(w => w && w.validated)) return curWords;
    const prevJoined = prevWords.map(w => String(w.text || '').trim().toLowerCase()).join('|');
    const curJoined = curWords.map(w => String(w.text || '').trim().toLowerCase()).join('|');
    if (prevJoined !== curJoined || prevWords.length !== curWords.length) return curWords;
    return curWords.map((w, wi) => {
      const pw = prevWords[wi];
      if (pw && pw.validated) {
        return Object.assign({}, pw, {
          text: w.text || pw.text,
          validated: true,
          alignmentConfidence: Math.max(0.95, Number(pw.alignmentConfidence) || 0.96),
        });
      }
      return w;
    });
  };

  const tAiStart = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const refineAlignedLinesBatch = (rawLineTimes, rawWordTimes, rawLineMeta, boundLineTimes = null) => {
    const refinedLineTimes = Object.assign({}, rawLineTimes || {});
    const boundLookup = boundLineTimes || refinedLineTimes;
    const refinedWords = {};
    const keys = Object.keys(rawWordTimes || {}).map(Number).filter(n => Number.isFinite(n)).sort((a, b) => a - b);
    let scoreSum = 0, errSum = 0, lineCnt = 0;
    let lastWordEnd = 0;

    for (const idx of keys) {
      const anchoredInput = mergeValidatedAnchors(idx, rawWordTimes[idx]);
      const hasLockedAnchor = anchoredInput.some(w => w && w.validated);
      let s = refinedLineTimes[idx] ?? 0;
      if (hasLockedAnchor && existingLineTimes[idx] != null) {
        s = Number(existingLineTimes[idx]);
      }
      if (lastWordEnd > 0 && s < lastWordEnd + 0.015) {
        s = +(lastWordEnd + 0.015).toFixed(3);
      }
      refinedLineTimes[idx] = s;
      // Look past empty/interlude entries across all accumulated boundaries for next real start bound
      let nextRawStart = Math.min(dur || 300, s + 4);
      for (let nx = idx + 1; nx < lines.length; nx++) {
        if (boundLookup[nx] != null) {
          nextRawStart = boundLookup[nx];
          break;
        }
      }
      const e = Math.max(s + 0.14, nextRawStart - 0.015);
      const metaSpk = (rawLineMeta && rawLineMeta[idx] && rawLineMeta[idx].speaker) || 'Lead';
      const r1 = J.refineWordTimingsAcoustic(audioAnalysis, anchoredInput, s, e, lang, metaSpk);
      const r2 = J.optimizeLineVocalCoordination ? J.optimizeLineVocalCoordination(audioAnalysis, r1, s, e, lang, metaSpk) : r1;
      if (r2.length) {
        if (!hasLockedAnchor) refinedLineTimes[idx] = r2[0].start;
        lastWordEnd = Math.max(lastWordEnd, r2[r2.length - 1].end);
      }
      refinedWords[idx] = r2;
      if (J.analyzeLineVocalCoordination && r2.length) {
        const coh = J.analyzeLineVocalCoordination(audioAnalysis, r2, s, e);
        scoreSum += coh.score; errSum += coh.avgAbsErrMs; lineCnt++;
      }
    }
    return { refinedLineTimes, refinedWords, scoreSum, errSum, lineCnt };
  };

  const readAlignSseStream = async (resp) => {
    if (!resp.body || typeof resp.body.getReader !== 'function') {
      return await resp.json();
    }
    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    let finalData = null;
    const streamAccLineTimes = Object.assign({}, lockedLineTimes);

    const handleBlock = (blk) => {
      const rows = blk.split(/\r?\n/);
      let evtName = 'message';
      const dataLines = [];
      for (const row of rows) {
        if (row.startsWith('event:')) evtName = row.slice(6).trim();
        else if (row.startsWith('data:')) dataLines.push(row.slice(5).trim());
      }
      if (!dataLines.length) return;
      try {
        const parsed = JSON.parse(dataLines.join('\n'));
        if (evtName === 'progress') {
          let partialRefined = null;
          if (parsed.partialLineTimes && parsed.partialWordTimes) {
            Object.assign(streamAccLineTimes, parsed.partialLineTimes);
            partialRefined = refineAlignedLinesBatch(parsed.partialLineTimes, parsed.partialWordTimes, {}, streamAccLineTimes);
          }
          report(parsed.stage || 2, parsed.label || parsed.step || 'align', {
            pct: parsed.pct,
            step: parsed.step,
            matchedCount: parsed.matchedCount,
            totalTokens: parsed.totalTokens,
          });
          emitLive({
            type: 'progress',
            ...parsed,
            refinedLineTimes: partialRefined ? partialRefined.refinedLineTimes : null,
            refinedWordTimes: partialRefined ? partialRefined.refinedWords : null,
          });
        } else if (evtName === 'result' || evtName === 'error') {
          finalData = parsed;
        }
      } catch (e) {}
    };

    while (true) {
      if (externalSignal && externalSignal.aborted) {
        try { await reader.cancel(); } catch (e) {}
        throw new Error('aborted');
      }
      const { value, done } = await reader.read();
      if (value) {
        buf += decoder.decode(value, { stream: true });
        let idx;
        while ((idx = buf.indexOf('\n\n')) !== -1) {
          const blk = buf.slice(0, idx);
          buf = buf.slice(idx + 2);
          handleBlock(blk);
        }
      }
      if (done) break;
    }
    if (buf.trim()) handleBlock(buf);
    return finalData;
  };

  try {
    if (externalSignal && externalSignal.aborted) {
      return { success: false, aborted: true, reason: 'aborted' };
    }
    if (audioAnalysis && audioAnalysis.buffer) {
      report(1, 'Extraction masque vocal 10 ms & orthographe…', { pct: 12 });
      const winDur = Math.min(300, dur);
      const wantDual = Boolean(dur <= 280 && (audioAnalysis.channels >= 2 || (audioAnalysis.preprocessing && audioAnalysis.preprocessing.shouldSeparate)));
      // Pre-budget PCM sample rates to keep combined JSON upload safely < 18MB and avoid 413 retries
      const maxCombinedBytes = 12_500_000;
      const sr = Math.min(16000, Math.max(8000, Math.floor((maxCombinedBytes * (wantDual ? 0.56 : 0.92)) / Math.max(1, winDur * 2))));
      const wavBlob = J.audioMonoWav(audioAnalysis.buffer, winDur, sr);
      const base64Audio = await blobToBase64(wavBlob);
      let separatedVocalBase64 = '';
      if (wantDual && (winDur * 8000 * 2 + wavBlob.size) <= 13_500_000) {
        const sepSr = Math.min(sr, Math.max(8000, Math.floor((maxCombinedBytes * 0.44) / Math.max(1, winDur * 2))));
        const sepBlob = J.audioVocalSeparatedWavWindow(audioAnalysis.buffer, 0, winDur, sepSr);
        separatedVocalBase64 = await blobToBase64(sepBlob);
      }
      if (externalSignal && externalSignal.aborted) {
        return { success: false, aborted: true, reason: 'aborted' };
      }
      report(2, 'Streaming vocal temps réel…', { pct: 22 });
      const buildAlignReqBody = (b64, sepB64) => JSON.stringify({
        audioBase64: b64,
        separatedVocalBase64: sepB64,
        lines: lineTexts,
        lang,
        vocalSegments: vocalSegs,
        durationSec: dur,
      });

      let reqBody = buildAlignReqBody(base64Audio, separatedVocalBase64);
      const tGate = makeTimeoutSignal(95000);
      let resp;
      try {
        resp = await fetch('/api/align-vocals/stream', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: reqBody,
          signal: tGate.signal,
        });
        if (resp.status === 413) {
          const slimMaskBlob = J.audioVocalSeparatedWavWindow(audioAnalysis.buffer, 0, Math.min(300, dur), 8000);
          const slimMaskB64 = await blobToBase64(slimMaskBlob);
          reqBody = buildAlignReqBody(slimMaskB64, '');
          resp = await fetch('/api/align-vocals/stream', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: reqBody,
            signal: tGate.signal,
          });
        }
      } finally {
        tGate.cleanup();
      }
      let data = null;
      if (resp.ok) {
        const ctype = (resp.headers.get('content-type') || '').toLowerCase();
        data = ctype.includes('text/event-stream') ? await readAlignSseStream(resp) : await resp.json();
      }
      if (!data && !(externalSignal && externalSignal.aborted)) {
        const fbGate = makeTimeoutSignal(85000);
        try {
          const fbResp = await fetch('/api/align-vocals', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: reqBody,
            signal: fbGate.signal,
          });
          if (fbResp.ok) data = await fbResp.json();
        } finally {
          fbGate.cleanup();
        }
      }

      if (data) {
        if (data && data.requiresBilling) requiresBilling = true;
        if (data && data.reason) errorReason = data.reason;
        if (data && Array.isArray(data.corrections)) corrections = data.corrections;
        if (data && Number.isFinite(Number(data.spellingFixCount))) spellingFixCount = Number(data.spellingFixCount);
        if (data && data.correctedLines && typeof data.correctedLines === 'object') correctedLines = data.correctedLines;
        if (data && data.correctedText) correctedText = data.correctedText;
        if (data && Array.isArray(data.divergences)) divergences = data.divergences;
        if (data && Array.isArray(data.reformulations)) reformulations = data.reformulations;
        if (data && Array.isArray(data.unresolvableProblems)) unresolvableProblems = data.unresolvableProblems;
        if (data && data.reconcileSummary && typeof data.reconcileSummary === 'object') reconcileSummary = data.reconcileSummary;
        if (data && data.lineMatchRatios && typeof data.lineMatchRatios === 'object') lineMatchRatios = data.lineMatchRatios;
        if (data && data.detectedLanguage) detectedLanguage = data.detectedLanguage;
        if (data && Array.isArray(data.recognizedLines) && data.recognizedLines.length) {
          recognizedLines = data.recognizedLines;
          recognizedTranscript = data.recognizedTranscript || '';
        }
        if (data && data.lineTimes && Object.keys(data.lineTimes).length) {
          report(3, 'Calage acoustique 10 ms & séparation respiratoire…', { pct: 95 });
          const finalRefined = refineAlignedLinesBatch(data.lineTimes, data.wordTimes, data.lineMeta);
          const { refinedLineTimes, refinedWords, scoreSum, errSum, lineCnt } = finalRefined;
          const maskStats = J.evaluateVocalMaskStats ? J.evaluateVocalMaskStats(audioAnalysis) : null;
          const latencyMs = Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - tAiStart);
          report(4, 'Synchronisation prête !', { pct: 100 });
          return {
            lineTimes: refinedLineTimes,
            wordTimes: refinedWords,
            lineMeta: data.lineMeta || {},
            coherenceScore: lineCnt ? Math.round(scoreSum / lineCnt) : 92,
            avgAbsErrMs: lineCnt ? Math.round(errSum / lineCnt) : 14,
            vocalMaskStats: maskStats,
            matchedCount: data.matchedCount ?? 0,
            matchRatio: data.matchRatio ?? 1,
            corrections,
            spellingFixCount: spellingFixCount || corrections.length,
            correctedLines,
            correctedText,
            divergences,
            reformulations,
            unresolvableProblems,
            reconcileSummary,
            lineMatchRatios,
            detectedLanguage,
            recognizedLines,
            recognizedTranscript,
            source: 'ai',
            engineSource: data.source || 'gemini_cloud',
            engineName: data.engine || '',
            latencyMs,
            pipelineMetrics: data.pipelineMetrics || { latencyMs, vocalMaskApplied: Boolean(separatedVocalBase64) },
            requiresBilling: false,
            errorReason: '',
          };
        }
      }
    }
  } catch (e) {
    if ((externalSignal && externalSignal.aborted) || (e && e.message === 'aborted')) {
      return { success: false, aborted: true, reason: 'aborted' };
    }
    errorReason = 'network_or_align_error';
  }

  // Ensure Stage-A orthography corrections still run if /api/align-vocals couldn't complete
  if (!corrections.length && !Object.keys(correctedLines).length) {
    const audit = await J.auditLyricsSpelling(lineTexts, lang);
    if (audit && audit.success) {
      corrections = audit.changes || [];
      spellingFixCount = audit.spellingFixCount || corrections.length;
      correctedLines = audit.correctedLines || {};
      correctedText = audit.correctedText || '';
      if (audit.detectedLanguage) detectedLanguage = audit.detectedLanguage;
    }
  }

  report(3, 'acoustic_viterbi');
  const lineTimes = J.alignLinesToVocals(audioAnalysis, lines, { lockedLineTimes });
  const wordTimes = {};
  const lineMeta = {};
  let scoreSum = 0, errSum = 0, lineCnt = 0;
  let lastWordEndAc = 0;
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    if (!ln || ln.interlude || !ln.text) continue;
    const effectiveText = correctedLines[i] || ln.text;
    const prevAnchored = mergeValidatedAnchors(i, existingWordTimes[i] || []);
    const hasLocked = prevAnchored.some(w => w && w.validated);
    let s = (hasLocked && existingLineTimes[i] != null)
      ? existingLineTimes[i]
      : (lineTimes[i] != null ? lineTimes[i] : (ln.start ?? 0.4));
    if (lastWordEndAc > 0 && s < lastWordEndAc + 0.015) {
      s = +(lastWordEndAc + 0.015).toFixed(3);
    }
    lineTimes[i] = s;
    let nextS = Math.min(dur, s + 3.2);
    for (let nx = i + 1; nx < lines.length; nx++) {
      if (lineTimes[nx] != null) { nextS = lineTimes[nx]; break; }
    }
    const e = Math.max(s + 0.14, nextS - 0.015);
    const pass1 = hasLocked
      ? prevAnchored
      : J.alignWordsAcoustic(audioAnalysis, effectiveText, s, e, lang, 'Lead', 0.85);
    const words = J.optimizeLineVocalCoordination ? J.optimizeLineVocalCoordination(audioAnalysis, pass1, s, e, lang, 'Lead') : pass1;
    if (words.length) {
      if (!hasLocked) lineTimes[i] = words[0].start;
      lastWordEndAc = Math.max(lastWordEndAc, words[words.length - 1].end);
    }
    wordTimes[i] = words;
    if (J.analyzeLineVocalCoordination && words.length) {
      const coh = J.analyzeLineVocalCoordination(audioAnalysis, words, s, e);
      scoreSum += coh.score; errSum += coh.avgAbsErrMs; lineCnt++;
    }
    const avgAlign = words.length ? +(words.reduce((a, w) => a + (w.alignmentConfidence || 0.7), 0) / words.length).toFixed(3) : 0.7;
    const flags = words.some(w => w.alignmentConfidence < 0.7) ? ['uncertain_boundary'] : [];
    lineMeta[i] = { speaker: 'Lead', recognitionConfidence: 0.85, alignmentConfidence: avgAlign, flags };
  }
  const maskStats = J.evaluateVocalMaskStats ? J.evaluateVocalMaskStats(audioAnalysis) : null;
  const hasRealVocalSignal = vocalSegs.length > 0 || Boolean(maskStats && maskStats.vocalSharePct >= 5);
  const cleanedUnresolvable = (hasRealVocalSignal && Object.keys(lineTimes).length > 0)
    ? unresolvableProblems.filter(p => p && p.id !== 'prob_unvoiced_track' && p.category !== 'empty_or_unvoiced')
    : unresolvableProblems;
  const latencyMsAc = Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - tAiStart);
  report(4, 'done');
  return {
    lineTimes,
    wordTimes,
    lineMeta,
    coherenceScore: lineCnt ? Math.round(scoreSum / lineCnt) : 0,
    avgAbsErrMs: lineCnt ? Math.round(errSum / lineCnt) : 0,
    vocalMaskStats: maskStats,
    matchedCount: 0,
    matchRatio: 0,
    corrections,
    spellingFixCount: spellingFixCount || corrections.length,
    correctedLines,
    correctedText,
    divergences,
    reformulations,
    unresolvableProblems: cleanedUnresolvable,
    reconcileSummary,
    lineMatchRatios,
    detectedLanguage,
    recognizedLines,
    recognizedTranscript,
    source: 'acoustic',
    latencyMs: latencyMsAc,
    pipelineMetrics: { latencyMs: latencyMsAc, vocalMaskApplied: Boolean(maskStats) },
    requiresBilling,
    errorReason,
  };
};

/* Sub-10ms acoustic precision tightener that strictly preserves validated locks and eliminates cross-line overlaps */
J.tightenVocalSyncPrecision = (audioAnalysis, lines, timing, lang = 'auto') => {
  if (!audioAnalysis || !Array.isArray(lines) || !lines.length || !timing) {
    return { updatedCount: 0, beforeDriftMs: 0, afterDriftMs: 0, tightSyncPct: 0, validationSummary: null };
  }
  const lineTimes = timing.lineTimes || (timing.lineTimes = {});
  const wordTimes = timing.wordTimes || (timing.wordTimes = {});
  const lineMeta = timing.lineMeta || (timing.lineMeta = {});

  const buildValLines = () => lines.map((ln, idx) => ({
    start: (lineTimes[idx] != null ? Number(lineTimes[idx]) : Number(ln.start)) || 0,
    end: idx < lines.length - 1 && lineTimes[idx + 1] != null ? Math.max((lineTimes[idx] ?? ln.start) + 0.14, Number(lineTimes[idx + 1]) - 0.015) : (Number(ln.end) || ((lineTimes[idx] ?? ln.start) + 2.5)),
    isInstrumentalSection: !!ln.interlude,
    words: wordTimes[idx] || [],
  }));

  const beforeVal = J.validateKaraokeAlignment ? J.validateKaraokeAlignment(audioAnalysis, buildValLines()) : null;
  const beforeDriftMs = beforeVal && beforeVal.validationSummary && beforeVal.validationSummary.lipSync ? beforeVal.validationSummary.lipSync.avgDriftMs : 0;

  let prevEnd = 0;
  let updatedCount = 0;
  lines.forEach((ln, idx) => {
    if (!ln || ln.interlude || !ln.text) return;
    const words = Array.isArray(wordTimes[idx]) ? wordTimes[idx] : [];
    const hasLocked = words.some(w => w && w.validated);
    let s = Number(lineTimes[idx] != null ? lineTimes[idx] : ln.start) || 0;
    if (!hasLocked && prevEnd > 0 && s < prevEnd + 0.015) {
      s = +(prevEnd + 0.015).toFixed(3);
    }
    let e = Number(ln.end) || (s + 2.5);
    for (let nx = idx + 1; nx < lines.length; nx++) {
      const ns = lineTimes[nx];
      if (ns != null) { e = Math.max(s + 0.14, Number(ns) - 0.015); break; }
    }
    if (!hasLocked && J.estimateVocalAttackNear) {
      const minSnapBound = prevEnd > 0 ? +(prevEnd + 0.015).toFixed(3) : 0;
      const maxSnapBound = Math.max(s, e - 0.12);
      const atk = J.estimateVocalAttackNear(audioAnalysis, s, 0.14, minSnapBound, maxSnapBound);
      if (atk && Number.isFinite(atk.time) && atk.score >= 0.32) {
        s = +atk.time.toFixed(3);
      }
    }
    const spk = (lineMeta[idx] && lineMeta[idx].speaker) || 'Lead';
    const srcWords = words.length ? words : J.alignWordsAcoustic(audioAnalysis, ln.text, s, e, lang, spk, 0.88);
    const refined = J.refineWordTimingsAcoustic ? J.refineWordTimingsAcoustic(audioAnalysis, srcWords, s, e, lang, spk) : srcWords;
    const tight = J.optimizeLineVocalCoordination ? J.optimizeLineVocalCoordination(audioAnalysis, refined, s, e, lang, spk) : refined;
    if (tight.length) {
      if (!hasLocked) lineTimes[idx] = tight[0].start;
      prevEnd = Math.max(prevEnd, tight[tight.length - 1].end);
      wordTimes[idx] = tight;
      updatedCount++;
    }
  });

  const afterVal = J.validateKaraokeAlignment ? J.validateKaraokeAlignment(audioAnalysis, buildValLines()) : null;
  const lip = afterVal && afterVal.validationSummary && afterVal.validationSummary.lipSync ? afterVal.validationSummary.lipSync : null;
  return {
    updatedCount,
    beforeDriftMs,
    afterDriftMs: lip ? lip.avgDriftMs : beforeDriftMs,
    tightSyncPct: lip ? lip.tightSyncPct : 0,
    validationSummary: afterVal ? afterVal.validationSummary : null,
  };
};

/* Compute quantitative vocal-mask telemetry from analyzed audio (clarity %, active vocal %, center isolation) */
J.evaluateVocalMaskStats = (analysis) => {
  if (!analysis) return null;
  const prep = analysis.preprocessing || {};
  const qCond = analysis.qualityConditions || prep.qualityConditions || {};
  const sum = analysis.acousticSummary || {};
  const avgClarity = Number.isFinite(Number(qCond.avgClarity)) ? Number(qCond.avgClarity) : (Number(sum.avgClarity) || 0.76);
  const vocalShare = Number.isFinite(Number(sum.vocalRatio)) ? Number(sum.vocalRatio) : 0.52;
  const sideRatio = analysis.sideRatio100;
  let avgSide = 0;
  if (sideRatio && sideRatio.length) {
    let sSum = 0;
    const step = Math.max(1, Math.floor(sideRatio.length / 400));
    let cnt = 0;
    for (let i = 0; i < sideRatio.length; i += step) { sSum += sideRatio[i]; cnt++; }
    avgSide = cnt ? sSum / cnt : 0;
  }
  const stereoMaskGain = (analysis.channels || prep.channels || 2) >= 2 && avgSide > 0.08
    ? Math.round(Math.min(18, avgSide * 28))
    : 6;
  return {
    clarityPct: Math.round(J.clamp(avgClarity, 0.05, 0.99) * 100),
    vocalSharePct: Math.round(J.clamp(vocalShare, 0, 1) * 100),
    stereoMaskGainDb: stereoMaskGain,
    hasStereoMask: (analysis.channels || prep.channels || 1) >= 2,
    isNoisy: Boolean(qCond.isNoisy),
    isReverberated: Boolean(qCond.isReverberated),
    hasOverlappingSingers: Boolean(qCond.hasOverlappingSingers),
  };
};

/* Dedicated On-Demand AI Lyric Reformulation & Diagnostic Reconciliation */
J.reconcileLyricsWithAI = async ({ lines = [], recognizedLines = [], vocalSegments = [], divergences = [], corrections = [], lang = 'auto', durationSec = 0, matchRatio = 1, lineMatchRatios = {} } = {}) => {
  try {
    const resp = await fetch('/api/reconcile-lyrics', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        lines,
        recognizedLines,
        vocalSegments,
        divergences,
        corrections,
        lang,
        durationSec,
        matchRatio,
        lineMatchRatios,
      }),
    });
    if (resp.ok) return await resp.json();
  } catch (e) {}
  return { success: false, reformulations: [], unresolvableProblems: [] };
};

/* Surgical Single-Segment Vocal Re-Analysis for Low-Confidence or Divergent Lines */
J.reanalyzeLineAudio = async (audioAnalysis, startSec, endSec, existingWords = [], lang = 'auto') => {
  if (!audioAnalysis || !audioAnalysis.buffer) return { success: false };
  const s0 = Math.max(0, (Number(startSec) || 0) - 0.35);
  const e0 = Math.min(audioAnalysis.duration || (s0 + 6), Math.max(s0 + 1.2, (Number(endSec) || (s0 + 3)) + 0.45));
  const segDur = Math.max(0.8, e0 - s0);
  try {
    const rawBlob = J.audioMonoWavWindow(audioAnalysis.buffer, s0, segDur, 16000);
    const audioBase64 = await blobToBase64(rawBlob);
    let separatedVocalBase64 = '';
    if (audioAnalysis.preprocessing && audioAnalysis.preprocessing.shouldSeparate && J.audioVocalSeparatedWavWindow) {
      const sepBlob = J.audioVocalSeparatedWavWindow(audioAnalysis.buffer, s0, segDur, 16000);
      separatedVocalBase64 = await blobToBase64(sepBlob);
    }
    const resp = await fetch('/api/reanalyze-segment', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        audioBase64,
        separatedVocalBase64,
        startSec: s0,
        endSec: e0,
        existingWords,
        qualityConditions: (audioAnalysis.preprocessing && audioAnalysis.preprocessing.quality) || {},
        lang,
      }),
    });
    if (!resp.ok) return { success: false };
    const data = await resp.json();
    if (data && data.success && Array.isArray(data.lines) && data.lines.length) {
      const shifted = data.lines.map(ln => ({
        ...ln,
        start: +((Number(ln.start) || 0) + s0).toFixed(3),
        end: +((Number(ln.end) || 0) + s0).toFixed(3),
        words: Array.isArray(ln.words)
          ? ln.words.map(w => ({
              ...w,
              start: +((Number(w.start) || 0) + s0).toFixed(3),
              end: +((Number(w.end) || 0) + s0).toFixed(3),
            }))
          : [],
      }));
      return { success: true, lines: shifted, focusTranscript: data.focusTranscript || '' };
    }
    return data || { success: false };
  } catch (e) {
    return { success: false };
  }
};

/* Downsample a window of an AudioBuffer to mono WAV for high-speed AI speech/lyric recognition */
J.audioMonoWavWindow = (buffer, startSec = 0, durationSec = 140, targetSampleRate = 16000) => {
  const chn = buffer.numberOfChannels;
  const origSr = buffer.sampleRate;
  const s0 = Math.max(0, Number(startSec) || 0);
  const availDur = Math.max(0.05, buffer.duration - s0);
  const dur = Math.min(availDur, Math.max(0.1, Number(durationSec) || availDur));
  const targetSr = targetSampleRate;
  const targetLength = Math.max(1, Math.floor(dur * targetSr));
  const step = origSr / targetSr;
  const srcStart = Math.floor(s0 * origSr);
  const chData = [];
  for (let c = 0; c < chn; c++) chData.push(buffer.getChannelData(c));

  const bytes = targetLength * 2;
  const ab = new ArrayBuffer(44 + bytes);
  const v = new DataView(ab);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + bytes, true); str(8, 'WAVE'); str(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, targetSr, true);
  v.setUint32(28, targetSr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, bytes, true);

  let o = 44;
  for (let i = 0; i < targetLength; i++) {
    const srcIdx = srcStart + Math.floor(i * step);
    let sum = 0;
    for (let c = 0; c < chn; c++) {
      sum += srcIdx < chData[c].length ? chData[c][srcIdx] : 0;
    }
    const avg = chn > 1 ? sum / chn : sum;
    const sample = Math.max(-1, Math.min(1, avg));
    v.setInt16(o, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
    o += 2;
  }
  return new Blob([ab], { type: 'audio/wav' });
};

/* Downsample an AudioBuffer to mono WAV */
J.audioMonoWav = (buffer, maxSeconds = 300, targetSampleRate = 16000) => {
  return J.audioMonoWavWindow(buffer, 0, maxSeconds, targetSampleRate);
};

/* Tri-Lingual Adaptive Vocabulary Learner (French · Chinese · English · Custom)
   Learns user edits, diacritics, elisions, CJK phrases, and artist terms across sessions */
J.aiVocabLearner = (() => {
  const STORAGE_KEY = 'alexura.aiVocab.v1';
  const MAX_PER_BUCKET = 40;
  let memoryCache = null;

  const emptyStore = () => ({ fr: [], zh: [], en: [], custom: [] });

  const readStorage = () => {
    if (memoryCache) return memoryCache;
    try {
      if (typeof localStorage !== 'undefined' && localStorage && typeof localStorage.getItem === 'function') {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') {
            memoryCache = {
              fr: Array.isArray(parsed.fr) ? parsed.fr.slice(0, MAX_PER_BUCKET) : [],
              zh: Array.isArray(parsed.zh) ? parsed.zh.slice(0, MAX_PER_BUCKET) : [],
              en: Array.isArray(parsed.en) ? parsed.en.slice(0, MAX_PER_BUCKET) : [],
              custom: Array.isArray(parsed.custom) ? parsed.custom.slice(0, MAX_PER_BUCKET) : [],
            };
            return memoryCache;
          }
        }
      }
    } catch (e) {}
    memoryCache = emptyStore();
    return memoryCache;
  };

  const writeStorage = (store) => {
    memoryCache = store;
    try {
      if (typeof localStorage !== 'undefined' && localStorage && typeof localStorage.setItem === 'function') {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
      }
    } catch (e) {}
  };

  const FR_HINT_RE = /[àâäéèêëîïôöùûüÿçœæ]|^(?:c'est|j'ai|t'as|l'amour|qu'on|d'un|d'une|jusqu'|lorsqu'|puisqu')/i;
  const CJK_RE = /[\u4e00-\u9fff\u3400-\u4dbf]{2,}/g;
  const WORD_RE = /[A-Za-zÀ-ÿ\u0152\u0153]+(?:['’\-][A-Za-zÀ-ÿ\u0152\u0153]+)*/g;

  const classifyTerm = (term, langHint = 'auto') => {
    const clean = String(term || '').trim();
    if (!clean || clean.length > 44) return null;
    if (/^[\u4e00-\u9fff\u3400-\u4dbf]{2,10}$/.test(clean)) return 'zh';
    if (!/[A-Za-zÀ-ÿ\u0152\u0153]/.test(clean)) return 'custom';
    const lh = String(langHint || '').toLowerCase();
    if (FR_HINT_RE.test(clean)) return 'fr';
    if (lh.startsWith('fr')) return clean.length >= 3 || clean.includes("'") || clean.includes('’') ? 'fr' : null;
    if (lh.startsWith('en')) return clean.length >= 3 || clean.includes("'") || clean.includes('’') ? 'en' : null;
    if (clean.includes("'") || clean.includes('’')) {
      return /^(?:c|j|l|m|t|s|n|d|qu)['’]/i.test(clean) ? 'fr' : 'en';
    }
    if (clean.length >= 4) return 'custom';
    return null;
  };

  const pushTerm = (store, bucket, term) => {
    if (!bucket || !store[bucket]) return false;
    const clean = String(term || '').trim().replace(/\s+/g, ' ');
    if (clean.length < 2 || clean.length > 44) return false;
    const norm = clean.toLowerCase();
    const list = store[bucket];
    const existIdx = list.findIndex(x => String(x).toLowerCase() === norm);
    if (existIdx === 0 && list[0] === clean) return false;
    if (existIdx >= 0) list.splice(existIdx, 1);
    list.unshift(clean);
    if (list.length > MAX_PER_BUCKET) list.length = MAX_PER_BUCKET;
    return true;
  };

  const extractTerms = (text) => {
    const src = String(text || '').replace(/\[interlude[^\]]*\]/gi, ' ');
    const out = [];
    const cjkMatches = src.match(CJK_RE) || [];
    for (const seg of cjkMatches) {
      if (seg.length <= 6) {
        out.push(seg);
      } else {
        for (let i = 0; i <= seg.length - 2; i += 2) {
          out.push(seg.slice(i, Math.min(seg.length, i + 4)));
          if (out.length >= 24) break;
        }
      }
    }
    const wordMatches = src.match(WORD_RE) || [];
    for (const w of wordMatches) {
      if (w.length >= 3 || w.includes("'") || w.includes('’')) out.push(w);
    }
    return out;
  };

  return {
    load: () => {
      const s = readStorage();
      return { fr: s.fr.slice(), zh: s.zh.slice(), en: s.en.slice(), custom: s.custom.slice() };
    },
    learnFromEdits: (prevText, nextText, langHint = 'auto') => {
      const prevStr = String(prevText || '');
      const nextStr = String(nextText || '');
      if (!nextStr.trim() || prevStr.trim() === nextStr.trim()) return 0;
      const prevSet = new Set(extractTerms(prevStr).map(t => t.toLowerCase()));
      const nextTerms = extractTerms(nextStr);
      const store = readStorage();
      let learned = 0;
      for (const term of nextTerms) {
        if (prevSet.has(term.toLowerCase()) && prevStr.includes(term)) continue;
        const bucket = classifyTerm(term, langHint);
        if (bucket && pushTerm(store, bucket, term)) learned++;
      }
      if (learned > 0) writeStorage(store);
      return learned;
    },
    learnFromText: (text, langHint = 'auto') => {
      const clean = String(text || '').trim();
      if (!clean) return 0;
      const terms = extractTerms(clean);
      const store = readStorage();
      let learned = 0;
      for (const term of terms.slice(0, 18)) {
        const bucket = classifyTerm(term, langHint);
        if (bucket && pushTerm(store, bucket, term)) learned++;
      }
      if (learned > 0) writeStorage(store);
      return learned;
    },
    getGlossary: (limitPerLang = 14) => {
      const lim = Math.max(1, Math.min(28, Number(limitPerLang) || 14));
      const s = readStorage();
      return {
        fr: s.fr.slice(0, lim),
        zh: s.zh.slice(0, lim),
        en: s.en.slice(0, lim),
        custom: s.custom.slice(0, lim),
      };
    },
    getStats: () => {
      const s = readStorage();
      return {
        fr: s.fr.length,
        zh: s.zh.length,
        en: s.en.length,
        custom: s.custom.length,
        total: s.fr.length + s.zh.length + s.en.length + s.custom.length,
      };
    },
    clear: () => {
      const empty = emptyStore();
      writeStorage(empty);
      return empty;
    },
  };
})();

/* Precision Line + Word Lip-Sync & Tail-Closure Alignment (Fixes gap stretching + locks 10ms onsets & releases) */
J.refineTranscribedLinesPrecision = (audioAnalysis, rawLines, options = {}) => {
  const input = Array.isArray(rawLines) ? rawLines : [];
  const totalDur = Math.max(
    0.5,
    Number(options.totalDur) || (audioAnalysis && audioAnalysis.duration) || (audioAnalysis && audioAnalysis.buffer && audioAnalysis.buffer.duration) || 600
  );
  const lang = options.lang || 'auto';
  const detectedLang = options.detectedLang || lang;
  const usedModels = options.usedModels || null;

  let workingLines = input.slice();
  const needsAcousticLineSnap = usedModels && usedModels.forcedAlignment === 'client_10ms_vocal_onset_aligner';
  if (needsAcousticLineSnap && workingLines.length && J.alignLinesToVocals) {
    const parsedPseudo = workingLines.map(l => ({ text: l.text, interlude: Boolean(l.isInstrumentalSection) }));
    const snappedTimes = J.alignLinesToVocals(audioAnalysis, parsedPseudo);
    workingLines = workingLines.map((l, idx) => {
      if (l.isInstrumentalSection) return l;
      const ns = snappedTimes[idx] != null ? snappedTimes[idx] : Number(l.start) || 0;
      const naturalSpan = Math.max(0.5, (Number(l.end) || (ns + 2.8)) - (Number(l.start) || ns));
      const naturalEnd = Math.min(totalDur, ns + Math.max(0.4, naturalSpan + 0.12));
      const ne = (idx < workingLines.length - 1 && snappedTimes[idx + 1] != null)
        ? Math.max(ns + 0.35, Math.min(naturalEnd, snappedTimes[idx + 1] - 0.04))
        : naturalEnd;
      return Object.assign({}, l, { start: +ns.toFixed(3), end: +ne.toFixed(3) });
    });
  }

  let prevWordEnd = 0;
  const refined = workingLines.map((l, idx) => {
    const lineLang = (l && l.language) || detectedLang || lang;
    const lineSpk = (l && l.speaker) || 'Lead';
    if (l && (l.isInstrumentalSection || l.vocalType === 'instrumental')) {
      const ls = Math.max(prevWordEnd, Number(l.start) || 0);
      const le = Math.max(ls + 0.5, Math.min(totalDur, Number(l.end) || (ls + 2.0)));
      prevWordEnd = le;
      return Object.assign({}, l, { start: +ls.toFixed(3), end: +le.toFixed(3), speaker: 'Instrumental', words: [] });
    }

    const nextL = workingLines[idx + 1];
    const rawLs = Math.max(0, Number(l && l.start) || 0);
    const rawEnd = Math.max(rawLs + 0.32, Number(l && l.end) || (rawLs + 2.8));
    // Never stretch line end across long instrumental pauses just because nextL starts far later
    const naturalEndCap = Math.min(totalDur, Math.max(rawEnd + 0.16, rawLs + 0.35));
    const hasTightNext = nextL && Number(nextL.start) > rawLs + 0.25;
    const maxEndBound = hasTightNext
      ? Math.max(rawLs + 0.24, Math.min(totalDur, Number(nextL.start) - 0.012, naturalEndCap))
      : naturalEndCap;

    const minBound = prevWordEnd > 0 ? prevWordEnd + 0.012 : 0;
    let ls = Math.max(minBound, rawLs);
    if (J.estimateVocalAttackNear && audioAnalysis && audioAnalysis.wordAttack100) {
      const upperProbe = Math.min(maxEndBound - 0.18, rawLs + 0.11);
      if (upperProbe > minBound) {
        const atk = J.estimateVocalAttackNear(audioAnalysis, rawLs, 0.13, minBound, upperProbe);
        if (atk && atk.found && atk.strength >= 0.04 && Math.abs(atk.driftMs) <= 130) {
          ls = Math.max(minBound, Math.min(upperProbe, atk.attackTime));
        }
      }
    }

    let le = Math.max(ls + 0.18, Math.min(maxEndBound, rawEnd));
    if (J.alignVocalTailEnd && audioAnalysis && audioAnalysis.vocalEnv100) {
      const snappedEnd = J.alignVocalTailEnd(audioAnalysis, rawEnd, ls + 0.10, maxEndBound);
      if (Number.isFinite(snappedEnd) && snappedEnd >= ls + 0.14) {
        le = Math.min(maxEndBound, snappedEnd);
      }
    }

    const pass1 = (Array.isArray(l && l.words) && l.words.length && J.refineWordTimingsAcoustic)
      ? J.refineWordTimingsAcoustic(audioAnalysis, l.words, ls, le, lineLang, lineSpk)
      : (J.alignWordsAcoustic ? J.alignWordsAcoustic(audioAnalysis, (l && l.text) || '', ls, le, lineLang, lineSpk, (l && l.recognitionConfidence) ?? 0.9) : (l && l.words) || []);
    const words = J.optimizeLineVocalCoordination
      ? J.optimizeLineVocalCoordination(audioAnalysis, pass1, ls, le, lineLang, lineSpk)
      : pass1;

    if (words.length && J.alignVocalTailEnd && audioAnalysis && audioAnalysis.vocalEnv100) {
      const lastW = words[words.length - 1];
      if (lastW && !lastW.validated && Number(lastW.end) > Number(lastW.start) + 0.08) {
        const trimmedEnd = J.alignVocalTailEnd(audioAnalysis, lastW.end, Number(lastW.start) + 0.05, Math.min(maxEndBound, Number(lastW.end) + 0.06));
        if (Number.isFinite(trimmedEnd) && trimmedEnd >= Number(lastW.start) + 0.05 && trimmedEnd < Number(lastW.end) - 0.015) {
          lastW.end = +trimmedEnd.toFixed(3);
          if (J.buildCharTimings) {
            lastW.chars = J.buildCharTimings(lastW.text, lastW.start, lastW.end, audioAnalysis);
          }
        }
      }
    }

    const exactStart = words.length ? +Number(words[0].start).toFixed(3) : +ls.toFixed(3);
    const exactEnd = words.length ? +Math.max(exactStart + 0.16, Number(words[words.length - 1].end)).toFixed(3) : +le.toFixed(3);
    prevWordEnd = exactEnd;
    return Object.assign({}, l, { start: exactStart, end: exactEnd, words });
  });

  // Measure acoustic mouth-to-onset sync drift across aligned tokens
  let measuredWords = 0;
  let tightSyncCount = 0;
  let absDriftSum = 0;
  let maxDriftMs = 0;
  if (J.estimateVocalAttackNear && audioAnalysis && audioAnalysis.wordAttack100) {
    for (const ln of refined) {
      if (!ln || ln.isInstrumentalSection || !Array.isArray(ln.words)) continue;
      for (let wi = 0; wi < ln.words.length; wi++) {
        const w = ln.words[wi];
        if (!w || !Number.isFinite(Number(w.start))) continue;
        const minB = wi > 0 ? Math.max(ln.start, Number(ln.words[wi - 1].start) + 0.02) : Math.max(0, Number(w.start) - 0.14);
        const maxB = Math.min(totalDur, (Number(w.end) || (Number(w.start) + 0.2)) + 0.08);
        const atk = J.estimateVocalAttackNear(audioAnalysis, Number(w.start), 0.14, minB, maxB);
        if (atk && atk.found) {
          const absMs = Math.abs(atk.driftMs);
          measuredWords++;
          absDriftSum += absMs;
          if (absMs <= 45) tightSyncCount++;
          if (absMs > maxDriftMs) maxDriftMs = absMs;
        }
      }
    }
  }

  const avgDriftMs = measuredWords ? Math.round(absDriftSum / measuredWords) : 0;
  const tightSyncPct = measuredWords ? Math.round((tightSyncCount / measuredWords) * 100) : 0;
  const grade = !measuredWords
    ? 'estimated'
    : (avgDriftMs <= 35 && tightSyncPct >= 80) ? 'studio_locked' : (avgDriftMs <= 65 ? 'tight' : 'estimated');

  return {
    lines: refined,
    lipSyncStats: {
      measuredWords,
      tightSyncCount,
      tightSyncPct,
      avgDriftMs,
      maxDriftMs,
      grade,
    },
  };
};

/* CORE FUNCTION 05 — Complete 7-Stage Audio Analysis, Vocal Separation, Streaming Singing Transcription,
   Forced Alignment, Refinement, Validation & Synchronized Subtitle Generation Pipeline */
J.aiTranscribeMusic = async (audioAnalysis, lang = 'auto', onStage = null, onPartialResult = null, opts = {}) => {
  if (!audioAnalysis || !audioAnalysis.buffer) {
    return { success: false, reason: 'no_audio', errorMessage: 'No decoded audio buffer available' };
  }
  const externalSignal = opts && opts.signal ? opts.signal : null;
  const totalDur = audioAnalysis.duration || audioAnalysis.buffer.duration || 0;
  const reportStage = (stage, label) => { if (typeof onStage === 'function') try { onStage(stage, label); } catch (e) {} };
  const reportPartial = (payload) => { if (typeof onPartialResult === 'function') try { onPartialResult(payload); } catch (e) {} };
  const prep = audioAnalysis.preprocessing || {};
  const allVocalSegs = Array.isArray(audioAnalysis.vocalSegments)
    ? audioAnalysis.vocalSegments.map(s => ({ start: +Number(s.start || 0).toFixed(3), end: +Number(s.end || 0).toFixed(3) }))
    : [];
  const activeGlossary = (opts && opts.learnedGlossary)
    || (J.aiVocabLearner && typeof J.aiVocabLearner.getGlossary === 'function' ? J.aiVocabLearner.getGlossary(14) : null);

  reportStage(1, 'preprocessing');
  const buildPayload = async (chunkStart, chunkDur, sampleRate, withSeparated, extra = {}) => {
    const wavBlob = J.audioMonoWavWindow(audioAnalysis.buffer, chunkStart, chunkDur, sampleRate);
    const base64Audio = await blobToBase64(wavBlob);
    let separatedVocalBase64 = '';
    if (withSeparated) {
      reportStage(2, 'separation');
      const sepBlob = J.audioVocalSeparatedWavWindow(audioAnalysis.buffer, chunkStart, chunkDur, sampleRate);
      separatedVocalBase64 = await blobToBase64(sepBlob);
    }
    const chunkEnd = chunkStart + chunkDur;
    const windowSegs = allVocalSegs.filter(s => s.end > chunkStart && s.start < chunkEnd);
    const payload = {
      audioBase64: base64Audio,
      separatedVocalBase64,
      lang,
      audioFormat: audioAnalysis.format || 'AUDIO',
      duration: totalDur,
      sampleRate: audioAnalysis.sampleRate,
      chunkStartSec: chunkStart,
      chunkDurationSec: chunkDur,
      preprocessingSummary: prep,
      qualityConditions: prep.qualityConditions || audioAnalysis.qualityConditions || {},
      vocalSegments: windowSegs.slice(0, 48),
    };
    if (activeGlossary) payload.learnedGlossary = activeGlossary;
    if (Array.isArray(extra.previousLinesTail) && extra.previousLinesTail.length) {
      payload.previousLinesTail = extra.previousLinesTail.slice(-3);
    }
    return JSON.stringify(payload);
  };

  const readSseStream = async (resp) => {
    if (!resp.body || typeof resp.body.getReader !== 'function') {
      return resp.json();
    }
    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    let finalData = null;

    const handleBlock = (block) => {
      let evtName = 'message';
      const dataLines = [];
      for (const rawLine of block.split(/\r?\n/)) {
        if (!rawLine || rawLine.startsWith(':')) continue;
        if (rawLine.startsWith('event:')) evtName = rawLine.slice(6).trim();
        else if (rawLine.startsWith('data:')) dataLines.push(rawLine.slice(5).trim());
      }
      if (!dataLines.length) return;
      try {
        const parsed = JSON.parse(dataLines.join('\n'));
        if (evtName === 'stage') {
          reportStage(parsed.stage || 3, parsed.label || 'transcribing');
        } else if (evtName === 'transcript_preview') {
          reportPartial({
            stage: 'preview',
            previewLines: Array.isArray(parsed.previewLines) ? parsed.previewLines : [],
            transcript: parsed.transcript || '',
            offsetSec: parsed.offsetSec || 0,
          });
        } else if (evtName === 'result' || evtName === 'error') {
          finalData = parsed;
        }
      } catch (e) {}
    };

    while (true) {
      if (externalSignal && externalSignal.aborted) {
        try { await reader.cancel(); } catch (e) {}
        throw new Error('aborted');
      }
      const { value, done } = await reader.read();
      if (value) {
        buf += decoder.decode(value, { stream: true });
        let idx;
        while ((idx = buf.indexOf('\n\n')) !== -1) {
          const blk = buf.slice(0, idx);
          buf = buf.slice(idx + 2);
          handleBlock(blk);
        }
      }
      if (done) break;
    }
    if (buf.trim()) handleBlock(buf);
    return finalData;
  };

  const makeTimeoutSignal = (ms) => {
    const ctrl = new AbortController();
    const tid = setTimeout(() => ctrl.abort(new Error('timeout')), ms);
    const onExt = () => ctrl.abort(externalSignal ? externalSignal.reason : new Error('aborted'));
    if (externalSignal) {
      if (externalSignal.aborted) ctrl.abort(externalSignal.reason);
      else externalSignal.addEventListener('abort', onExt, { once: true });
    }
    return {
      signal: ctrl.signal,
      cleanup: () => {
        clearTimeout(tid);
        if (externalSignal) externalSignal.removeEventListener('abort', onExt);
      },
    };
  };

  const transcribeWindow = async (chunkStart, chunkDur, extra = {}) => {
    if (externalSignal && externalSignal.aborted) return { success: false, aborted: true, reason: 'aborted' };
    const qCond = prep.qualityConditions || audioAnalysis.qualityConditions || {};
    const useSep = Boolean(prep.shouldSeparate || qCond.isNoisy || qCond.isReverberated);
    const sr = Number(extra.sampleRateOverride) || (chunkDur > 140 ? 12000 : 16000);
    let bodyJson = await buildPayload(chunkStart, chunkDur, sr, useSep, extra);
    reportStage(3, 'transcription');
    const sseGate = makeTimeoutSignal(95000);
    try {
      let resp = await fetch('/api/transcribe-lyrics/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: bodyJson,
        signal: sseGate.signal,
      });
      if (resp.status === 413) {
        bodyJson = await buildPayload(chunkStart, chunkDur, 8000, false, extra);
        resp = await fetch('/api/transcribe-lyrics/stream', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: bodyJson,
          signal: sseGate.signal,
        });
      }
      if (resp.ok) {
        const ctype = (resp.headers.get('content-type') || '').toLowerCase();
        const streamed = ctype.includes('text/event-stream') ? await readSseStream(resp) : await resp.json();
        if (streamed) return streamed;
      }
    } catch (e) {
      if ((externalSignal && externalSignal.aborted) || (e && e.message === 'aborted')) {
        return { success: false, aborted: true, reason: 'aborted' };
      }
    } finally {
      sseGate.cleanup();
    }

    if (externalSignal && externalSignal.aborted) return { success: false, aborted: true, reason: 'aborted' };
    const fbGate = makeTimeoutSignal(90000);
    try {
      let respFallback = await fetch('/api/transcribe-lyrics', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: bodyJson,
        signal: fbGate.signal,
      });
      if (respFallback.status === 413) {
        bodyJson = await buildPayload(chunkStart, chunkDur, 8000, false, extra);
        respFallback = await fetch('/api/transcribe-lyrics', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: bodyJson,
          signal: fbGate.signal,
        });
      }
      if (!respFallback.ok) {
        return { success: false, reason: 'http_error', errorMessage: `HTTP ${respFallback.status}` };
      }
      return respFallback.json();
    } catch (e) {
      if ((externalSignal && externalSignal.aborted) || (e && e.message === 'aborted')) {
        return { success: false, aborted: true, reason: 'aborted' };
      }
      return { success: false, reason: 'network_error', errorMessage: (e && e.message) || 'Network error' };
    } finally {
      fbGate.cleanup();
    }
  };

  const refineAndValidate = (rawLines, detectedLang, serverValidation, usedModels) => {
    reportStage(5, 'refinement');
    const precisionOut = J.refineTranscribedLinesPrecision(audioAnalysis, rawLines, {
      totalDur,
      detectedLang,
      lang,
      usedModels,
    });
    reportStage(6, 'validation');
    const validated = J.validateKaraokeAlignment(audioAnalysis, precisionOut.lines, serverValidation);
    validated.validationSummary.lipSync = precisionOut.lipSyncStats;
    reportStage(7, 'subtitles');
    const lip = precisionOut.lipSyncStats;
    const syncDetail = lip && lip.measuredWords > 0
      ? `onset+VAD+10ms · ±${lip.avgDriftMs}ms (${lip.tightSyncPct}%)`
      : 'onset+VAD+phoneme_10ms';
    const pipelineReport = {
      stages: [
        { id: 1, key: 'preprocessing', status: 'done', detail: `${prep.sampleRate || audioAnalysis.sampleRate}Hz · ${totalDur.toFixed(1)}s · ${prep.silenceCount ?? 0} silences` },
        { id: 2, key: 'separation', status: 'done', detail: usedModels && usedModels.separation ? usedModels.separation : (prep.shouldSeparate ? 'mid_side_formant' : 'direct_vocal') },
        { id: 3, key: 'transcription', status: 'done', detail: (usedModels && usedModels.transcription) || 'gemini-3.5-transcribe' },
        { id: 4, key: 'forced_alignment', status: 'done', detail: (usedModels && usedModels.forcedAlignment) || 'gemini-4-hydrogen' },
        { id: 5, key: 'refinement', status: 'done', detail: syncDetail },
        { id: 6, key: 'validation', status: 'done', detail: `${validated.validationSummary.uncertainWords} uncertain · ${validated.validationSummary.missingWords} gaps · ${validated.validationSummary.overlappingWords} overlap` },
        { id: 7, key: 'subtitles', status: 'done', detail: `${validated.lines.length} lines · ${validated.validationSummary.totalWords} tokens` },
      ],
    };
    return { lines: validated.lines, validationSummary: validated.validationSummary, pipelineReport };
  };

  // Single cohesive window up to 42s; for longer tracks, stream 36s windows with 3s overlap so lyrics start appearing immediately!
  if (totalDur <= 42) {
    const data = await transcribeWindow(0, totalDur);
    if (!data) return { success: false, reason: 'empty_response', errorMessage: 'Empty server response' };
    if (data.aborted || data.reason === 'aborted') {
      return { success: false, aborted: true, reason: 'aborted', lines: [] };
    }
    if (data.requiresBilling || data.reason === 'billing_required') {
      return { success: false, billingRequired: true, reason: 'billing_required', errorMessage: data.message || '', lines: [] };
    }
    if (data.reason === 'ai_not_configured') {
      return { success: false, notConfigured: true, reason: 'ai_not_configured', errorMessage: data.message || '', lines: [] };
    }
    if (data.success && (Array.isArray(data.lines) || data.isInstrumental)) {
      const rv = refineAndValidate(data.lines || [], data.language, data.validationSummary, data.pipelineModels);
      data.lines = rv.lines;
      data.validationSummary = rv.validationSummary;
      data.pipelineReport = rv.pipelineReport;
      const lineLangs = new Set(
        (Array.isArray(data.detectedLanguages) ? data.detectedLanguages : []).filter(x => x && x !== 'auto' && x !== 'multi' && x !== 'instrumental')
      );
      if (data.language && data.language !== 'auto' && data.language !== 'multi' && data.language !== 'instrumental') lineLangs.add(data.language);
      rv.lines.forEach(l => {
        if (l && !l.isInstrumentalSection && l.language && l.language !== 'auto' && l.language !== 'multi' && l.language !== 'instrumental') {
          lineLangs.add(l.language);
        }
      });
      data.detectedLanguages = Array.from(lineLangs);
      if (data.detectedLanguages.length > 1) data.language = 'multi';
      else if (data.detectedLanguages.length === 1 && (!data.language || data.language === 'auto')) data.language = data.detectedLanguages[0];
      return data;
    }
    return { success: false, reason: data.reason || 'transcription_error', errorMessage: data.message || data.errorMessage || '', lines: [] };
  }

  const winDur = 36;
  const step = 33;
  const totalChunks = Math.max(1, Math.ceil((totalDur - 0.5) / step));
  const mergedLines = [];
  const mergedSections = [];
  const mergedGaps = [];
  const langs = new Set();
  const speakers = new Set();
  const audioTypes = new Set();
  let primaryLang = 'auto';
  let title = '';
  let artist = '';
  let hasBackingVocals = false;
  let hasUnclearSections = false;
  let hasInstrumentalSections = false;
  let hasRepeatedChorus = false;
  let allInstrumental = true;
  let lastModels = null;
  let lastError = null;
  let chunkIndex = 0;
  let totalOrthographyFixes = 0;
  let totalFilteredHallucinations = 0;
  let totalReviewRequired = 0;

  const normChunkCmp = (s) => String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[.,!?;:"'’`~()\[\]{}«»「」『』、。，！？：；·\-\s]+/g, '');

  const chunkSim = (a, b) => {
    const ka = normChunkCmp(a);
    const kb = normChunkCmp(b);
    if (!ka || !kb) return 0;
    if (ka === kb) return 1;
    if (ka.length >= 6 && kb.length >= 6 && (ka.includes(kb) || kb.includes(ka))) {
      return Math.min(ka.length, kb.length) / Math.max(ka.length, kb.length);
    }
    const bigrams = (s) => {
      const m = new Map();
      for (let i = 0; i < s.length - 1; i++) {
        const bg = s.slice(i, i + 2);
        m.set(bg, (m.get(bg) || 0) + 1);
      }
      return m;
    };
    if (ka.length < 2 || kb.length < 2) return 0;
    const ma = bigrams(ka);
    const mb = bigrams(kb);
    let hits = 0;
    ma.forEach((c, bg) => { if (mb.has(bg)) hits += Math.min(c, mb.get(bg)); });
    return (2 * hits) / ((ka.length - 1) + (kb.length - 1));
  };

  for (let t0 = 0; t0 < totalDur - 0.5; t0 += step) {
    chunkIndex++;
    const dur = Math.min(winDur, totalDur - t0);
    const prevTail = mergedLines
      .filter(l => l && !l.isInstrumentalSection && l.text)
      .slice(-3)
      .map(l => String(l.text).trim())
      .filter(Boolean);
    let chunkData = await transcribeWindow(t0, dur, { previousLinesTail: prevTail });
    if (chunkData && (chunkData.aborted || chunkData.reason === 'aborted')) {
      return { success: false, aborted: true, reason: 'aborted', lines: [] };
    }
    if (chunkData && (chunkData.requiresBilling || chunkData.reason === 'billing_required')) {
      return { success: false, billingRequired: true, reason: 'billing_required', errorMessage: chunkData.message || '', lines: [] };
    }
    if (chunkData && chunkData.reason === 'ai_not_configured') {
      return { success: false, notConfigured: true, reason: 'ai_not_configured', errorMessage: chunkData.message || '', lines: [] };
    }
    // Single smart transient recovery retry at 12kHz so no verse drops silently mid-song
    if (!chunkData || !chunkData.success) {
      const retryData = await transcribeWindow(t0, dur, { previousLinesTail: prevTail, sampleRateOverride: 12000 });
      if (retryData && (retryData.aborted || retryData.reason === 'aborted')) {
        return { success: false, aborted: true, reason: 'aborted', lines: [] };
      }
      if (retryData && retryData.success) chunkData = retryData;
      else if (retryData) chunkData = retryData;
    }
    if (!chunkData) continue;
    if (!chunkData.success) {
      lastError = chunkData;
      continue;
    }
    if (chunkData.pipelineModels) lastModels = chunkData.pipelineModels;
    if (chunkData.postProcessing) {
      totalOrthographyFixes += Number(chunkData.postProcessing.orthographyFixCount || 0);
      totalFilteredHallucinations += Number(chunkData.postProcessing.filteredHallucinationCount || 0);
      totalReviewRequired += Number(chunkData.postProcessing.reviewRequiredCount || 0);
    }

    if (chunkData.language && chunkData.language !== 'auto' && chunkData.language !== 'instrumental' && primaryLang === 'auto') {
      primaryLang = chunkData.language;
    }
    (chunkData.detectedLanguages || []).forEach(dl => { if (dl && dl !== 'auto' && dl !== 'instrumental') langs.add(dl); });
    (chunkData.detectedSpeakers || []).forEach(sp => { if (sp) speakers.add(sp); });
    if (chunkData.audioType) audioTypes.add(chunkData.audioType);
    if (!title && chunkData.title) title = chunkData.title;
    if (!artist && chunkData.artist) artist = chunkData.artist;
    if (chunkData.hasBackingVocals) hasBackingVocals = true;
    if (chunkData.hasUnclearSections) hasUnclearSections = true;
    if (chunkData.hasInstrumentalSections) hasInstrumentalSections = true;
    if (chunkData.hasRepeatedChorus) hasRepeatedChorus = true;
    if (!chunkData.isInstrumental) allInstrumental = false;
    if (chunkData.validationSummary && Array.isArray(chunkData.validationSummary.missingVocalGaps)) {
      mergedGaps.push(...chunkData.validationSummary.missingVocalGaps);
    }

    if (Array.isArray(chunkData.sections)) mergedSections.push(...chunkData.sections);
    if (Array.isArray(chunkData.lines)) {
      for (const ln of chunkData.lines) {
        if (ln.speaker && ln.speaker !== 'Instrumental') speakers.add(ln.speaker);
        if (ln.language && ln.language !== 'auto' && ln.language !== 'multi' && ln.language !== 'instrumental') {
          langs.add(ln.language);
        }
        const lnKey = normChunkCmp(ln.text);
        let duplicateIdx = -1;
        for (let k = mergedLines.length - 1; k >= Math.max(0, mergedLines.length - 3); k--) {
          const prevCand = mergedLines[k];
          if (lnKey && ln.start < prevCand.end + 1.4 && chunkSim(prevCand.text, ln.text) >= 0.80) {
            duplicateIdx = k;
            break;
          }
        }
        if (duplicateIdx !== -1) {
          const prevCand = mergedLines[duplicateIdx];
          if ((ln.recognitionConfidence || 0) > (prevCand.recognitionConfidence || 0) + 0.03) {
            mergedLines[duplicateIdx] = ln;
          }
          continue;
        }
        const prev = mergedLines[mergedLines.length - 1];
        if (prev && ln.start < prev.end) {
          // Trim previous line's trailing end instead of pushing new line's vocal onset late
          if (ln.start - prev.start >= 0.16) {
            prev.end = +Math.max(prev.start + 0.14, ln.start - 0.015).toFixed(3);
            if (Array.isArray(prev.words) && prev.words.length) {
              const lastPrevW = prev.words[prev.words.length - 1];
              if (lastPrevW && lastPrevW.end > prev.end) {
                lastPrevW.end = +Math.max(lastPrevW.start + 0.03, prev.end).toFixed(3);
              }
            }
          } else {
            ln.start = +Math.max(prev.end + 0.015, ln.start).toFixed(3);
            if (ln.end <= ln.start) ln.end = +(ln.start + 0.25).toFixed(3);
          }
        }
        mergedLines.push(ln);
      }
    }

    if (mergedLines.length) {
      let confSum = 0;
      let confCount = 0;
      for (const ml of mergedLines) {
        if (!ml.isInstrumentalSection && typeof ml.recognitionConfidence === 'number') {
          confSum += ml.recognitionConfidence;
          confCount++;
        }
      }
      reportPartial({
        stage: 'chunk',
        chunkIndex,
        totalChunks,
        lines: mergedLines.slice(),
        lineCount: mergedLines.length,
        avgConfidence: confCount ? +(confSum / confCount).toFixed(3) : null,
        language: langs.size > 1 ? 'multi' : primaryLang,
        detectedLanguages: Array.from(langs),
      });
    }
  }

  if (!mergedLines.length && !allInstrumental) {
    return {
      success: false,
      reason: (lastError && lastError.reason) || 'transcription_error',
      errorMessage: (lastError && (lastError.message || lastError.errorMessage)) || '',
      lines: [],
    };
  }
  let combinedType = 'singing';
  if (allInstrumental) combinedType = 'instrumental';
  else if (audioTypes.has('combination') || (audioTypes.size > 1) || (audioTypes.has('speech') && audioTypes.has('singing'))) combinedType = 'combination';
  else if (audioTypes.has('speech') && !audioTypes.has('singing')) combinedType = 'speech';

  const rv = refineAndValidate(mergedLines, primaryLang, { missingVocalGaps: mergedGaps }, lastModels);
  const finalLangs = Array.from(langs);
  const resolvedPrimary = finalLangs.length > 1 ? 'multi' : (finalLangs[0] || primaryLang);

  return {
    success: true,
    audioType: combinedType,
    language: resolvedPrimary,
    detectedLanguages: finalLangs,
    detectedSpeakers: Array.from(speakers),
    hasBackingVocals,
    hasUnclearSections: hasUnclearSections || rv.validationSummary.uncertainWords > 0,
    hasInstrumentalSections: hasInstrumentalSections || rv.lines.some(l => l.isInstrumentalSection),
    hasRepeatedChorus,
    title,
    artist,
    isInstrumental: allInstrumental,
    sections: mergedSections,
    validationSummary: rv.validationSummary,
    postProcessing: {
      orthographyFixCount: totalOrthographyFixes,
      filteredHallucinationCount: totalFilteredHallucinations,
      reviewRequiredCount: totalReviewRequired,
    },
    pipelineReport: rv.pipelineReport,
    lines: rv.lines,
  };
};

/* Instant Built-in Browser Voice & Singing Recognition + Automatic Neural Whisper Mic Fallback */
J.isVoiceRecognitionSupported = () => {
  if (typeof window === 'undefined') return false;
  const hasSpeech = Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
  const hasMicRec = Boolean(typeof navigator !== 'undefined' && navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function' && typeof window.MediaRecorder === 'function');
  return hasSpeech || hasMicRec;
};

J.mapLangToSpeechLocale = (lang = 'auto') => {
  const raw = String(lang || 'auto').trim().toLowerCase();
  const map = {
    fr: 'fr-FR',
    en: 'en-US',
    'zh-hans': 'zh-CN',
    'zh-hant': 'zh-TW',
    zh: 'zh-CN',
    ja: 'ja-JP',
    ko: 'ko-KR',
    es: 'es-ES',
    de: 'de-DE',
    it: 'it-IT',
    pt: 'pt-PT',
  };
  if (map[raw]) return map[raw];
  const docLang = (typeof document !== 'undefined' && document.documentElement.lang || '').toLowerCase();
  return map[docLang] || (typeof navigator !== 'undefined' && navigator.language) || 'fr-FR';
};

J.createLiveVoiceRecognizer = (opts = {}) => {
  const SpeechCtor = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);
  const onInterim = typeof opts.onInterim === 'function' ? opts.onInterim : () => {};
  const onPhrase = typeof opts.onPhrase === 'function' ? opts.onPhrase : () => {};
  const onLevel = typeof opts.onLevel === 'function' ? opts.onLevel : () => {};
  const onStatus = typeof opts.onStatus === 'function' ? opts.onStatus : () => {};
  const getClock = typeof opts.getClock === 'function' ? opts.getClock : () => (performance.now() / 1000);

  let active = false;
  let mode = 'speech'; // 'speech' | 'whisper_mic'
  let recognition = null;
  let startClockSec = 0;
  let phraseStartSec = null;
  let pauseFlushTimer = null;
  let lastInterimText = '';
  let mediaStream = null;
  let audioCtx = null;
  let rafId = 0;
  let restartTimer = 0;
  let mediaRec = null;
  let recChunks = [];
  let recStartClock = 0;
  let recStartMs = 0;
  let hadVoiceInClip = false;
  let lastVoiceMs = 0;
  let flushingWhisperClip = false;

  const pickRecorderMime = () => {
    if (typeof window === 'undefined' || typeof window.MediaRecorder !== 'function' || typeof window.MediaRecorder.isTypeSupported !== 'function') {
      return '';
    }
    const cands = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];
    return cands.find(m => window.MediaRecorder.isTypeSupported(m)) || '';
  };

  const stopMeter = () => {
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    if (mediaRec && mediaRec.state !== 'inactive') {
      try { mediaRec.onstop = null; mediaRec.stop(); } catch (e) {}
    }
    mediaRec = null;
    if (mediaStream) {
      try { mediaStream.getTracks().forEach(t => t.stop()); } catch (e) {}
      mediaStream = null;
    }
    if (audioCtx) {
      try { audioCtx.close(); } catch (e) {}
      audioCtx = null;
    }
    onLevel(0);
  };

  const sendWhisperClip = async (blob, clipStartRel, clipDurSec) => {
    if (!blob || blob.size < 800) return;
    try {
      const b64 = await blobToBase64(blob);
      const resp = await fetch('/api/transcribe-voice-clip', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ audioBase64: b64, lang: opts.lang || 'auto' }),
      });
      if (!resp.ok) return;
      const data = await resp.json();
      if (data && data.success && !data.isInstrumental && Array.isArray(data.lines) && data.lines.length) {
        data.lines.forEach(ln => {
          const txt = String((ln && ln.text) || '').trim();
          if (!txt || /^\[?instrumental/i.test(txt)) return;
          const s = clipStartRel + Math.max(0, Number(ln.start) || 0);
          const e = clipStartRel + Math.max(0.35, Number(ln.end) || clipDurSec);
          onInterim({ text: '', startSec: s });
          onPhrase({
            text: txt,
            startSec: +s.toFixed(3),
            endSec: +Math.max(s + 0.35, e).toFixed(3),
            confidence: ln.recognitionConfidence || 0.9,
            words: Array.isArray(ln.words)
              ? ln.words.map(w => Object.assign({}, w, {
                  start: +(clipStartRel + (Number(w.start) || 0)).toFixed(3),
                  end: +(clipStartRel + (Number(w.end) || 0.1)).toFixed(3),
                }))
              : undefined,
          });
        });
      }
    } catch (e) {
      // Non-fatal clip upload error; listener stays active for next phrase
    }
  };

  const startWhisperSegment = () => {
    if (!active || !mediaStream || typeof window.MediaRecorder !== 'function') return;
    flushingWhisperClip = false;
    recChunks = [];
    hadVoiceInClip = false;
    recStartMs = performance.now();
    lastVoiceMs = recStartMs;
    recStartClock = Math.max(0, getClock() - startClockSec);
    const mime = pickRecorderMime();
    try {
      mediaRec = mime ? new window.MediaRecorder(mediaStream, { mimeType: mime }) : new window.MediaRecorder(mediaStream);
    } catch (e) {
      mediaRec = new window.MediaRecorder(mediaStream);
    }
    const localStart = recStartClock;
    const localMs = recStartMs;
    mediaRec.ondataavailable = (ev) => {
      if (ev && ev.data && ev.data.size > 0) recChunks.push(ev.data);
    };
    mediaRec.onstop = () => {
      const chunksCopy = recChunks.slice();
      const spoke = hadVoiceInClip;
      const dur = Math.max(0.2, (performance.now() - localMs) / 1000);
      recChunks = [];
      mediaRec = null;
      if (spoke && chunksCopy.length) {
        const blob = new Blob(chunksCopy, { type: (chunksCopy[0] && chunksCopy[0].type) || mime || 'audio/webm' });
        onInterim({ text: '✨ Whisper IA…', startSec: localStart });
        sendWhisperClip(blob, localStart, dur);
      }
      if (active && mode === 'whisper_mic') {
        startWhisperSegment();
      }
    };
    mediaRec.start(250);
  };

  const flushCurrentWhisperSegment = () => {
    if (flushingWhisperClip || !mediaRec || mediaRec.state !== 'recording') return;
    flushingWhisperClip = true;
    try { mediaRec.stop(); } catch (e) { flushingWhisperClip = false; }
  };

  const switchToWhisperMic = async () => {
    mode = 'whisper_mic';
    if (recognition) {
      try { recognition.onend = null; recognition.stop(); } catch (e) {}
      recognition = null;
    }
    await startMeter(true);
    if (active && mediaStream) {
      onStatus('listening', { lang: J.mapLangToSpeechLocale(opts.lang || 'auto'), mode: 'whisper_mic' });
      startWhisperSegment();
    } else if (active) {
      active = false;
      stopMeter();
      onStatus('denied', { error: 'microphone_unavailable' });
    }
  };

  const startMeter = async (startWhisperCapture = false) => {
    if (!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia)) return;
    if (mediaStream) return;
    try {
      mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx || !active) return;
      audioCtx = new Ctx();
      const src = audioCtx.createMediaStreamSource(mediaStream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      const data = new Uint8Array(analyser.fftSize);
      const tick = () => {
        if (!active) return;
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) {
          const v = (data[i] - 128) / 128;
          sum += v * v;
        }
        const rms = Math.sqrt(sum / data.length);
        onLevel(Math.min(1, rms * 3.8));
        if (mode === 'whisper_mic' && mediaRec && mediaRec.state === 'recording') {
          const nowMs = performance.now();
          const isZhLive = String(opts.lang || '').toLowerCase().startsWith('zh');
          const silThresh = isZhLive ? 520 : 680;
          const minClip = isZhLive ? 720 : 900;
          const maxClip = isZhLive ? 3500 : 4600;
          if (rms > 0.020) {
            hadVoiceInClip = true;
            lastVoiceMs = nowMs;
            onInterim({ text: isZhLive ? '🎙️ 正在识别中文语音…' : '🎙️ …', startSec: recStartClock });
          }
          const clipMs = nowMs - recStartMs;
          const silenceMs = nowMs - lastVoiceMs;
          if ((hadVoiceInClip && silenceMs > silThresh && clipMs > minClip) || clipMs > maxClip) {
            flushCurrentWhisperSegment();
          }
        }
        rafId = requestAnimationFrame(tick);
      };
      rafId = requestAnimationFrame(tick);
      if (startWhisperCapture && !mediaRec) startWhisperSegment();
    } catch (e) {
      if (mode === 'whisper_mic') {
        active = false;
        stopMeter();
        onStatus('denied', { error: 'not-allowed' });
      }
    }
  };

  const emitFinal = (txt, conf = 0.92) => {
    let clean = String(txt || '').trim();
    if (/[\u4e00-\u9fff]/.test(clean)) {
      clean = clean
        .replace(/([\u4e00-\u9fff\u3400-\u4dbf])\s+(?=[\u4e00-\u9fff\u3400-\u4dbf，。！？；：、])/g, '$1')
        .replace(/[。]+$/g, '');
    }
    if (!clean) return;
    const nowSec = Math.max(0, getClock() - startClockSec);
    const sSec = phraseStartSec != null ? Math.max(0, phraseStartSec) : Math.max(0, nowSec - 1.4);
    const eSec = Math.max(sSec + 0.35, nowSec);
    phraseStartSec = null;
    lastInterimText = '';
    onInterim({ text: '', startSec: sSec });
    onPhrase({ text: clean, startSec: +sSec.toFixed(3), endSec: +eSec.toFixed(3), confidence: conf });
  };

  const spawnRecognition = () => {
    if (!SpeechCtor || !active || mode !== 'speech') return;
    recognition = new SpeechCtor();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    recognition.lang = J.mapLangToSpeechLocale(opts.lang || 'auto');

    recognition.onstart = () => {
      if (active && mode === 'speech') onStatus('listening', { lang: recognition.lang, mode: 'speech' });
    };

    recognition.onresult = (event) => {
      if (!active || mode !== 'speech') return;
      clearTimeout(pauseFlushTimer);
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const transcript = (res[0] && res[0].transcript) ? String(res[0].transcript) : '';
        const conf = (res[0] && typeof res[0].confidence === 'number' && res[0].confidence > 0) ? res[0].confidence : 0.91;
        if (phraseStartSec == null) {
          phraseStartSec = Math.max(0, getClock() - startClockSec);
        }
        if (res.isFinal) {
          emitFinal(transcript, conf);
        } else {
          interim += transcript;
        }
      }
      const cleanInterim = interim.trim();
      lastInterimText = cleanInterim;
      if (cleanInterim) {
        onInterim({ text: cleanInterim, startSec: phraseStartSec ?? 0 });
        const flushDelayMs = String(opts.lang || '').toLowerCase().startsWith('zh') ? 880 : 1250;
        pauseFlushTimer = setTimeout(() => {
          if (active && mode === 'speech' && lastInterimText) {
            emitFinal(lastInterimText, 0.86);
            try { recognition && recognition.stop(); } catch (e) {}
          }
        }, flushDelayMs);
      }
    };

    recognition.onerror = (ev) => {
      const err = (ev && ev.error) || 'error';
      if (err === 'not-allowed') {
        active = false;
        stopMeter();
        onStatus('denied', { error: err });
      } else if (err === 'service-not-allowed' || err === 'network' || err === 'language-not-supported') {
        // Automatic fallback to Studio Whisper Mic Recording when browser cloud speech is blocked
        if (active && typeof window.MediaRecorder === 'function') {
          switchToWhisperMic();
        } else {
          active = false;
          stopMeter();
          onStatus('denied', { error: err });
        }
      } else if (err === 'no-speech' || err === 'aborted') {
        // Silent timeout — auto-restarted on onend
      } else {
        onStatus('error', { error: err });
      }
    };

    recognition.onend = () => {
      if (!active || mode !== 'speech') return;
      restartTimer = setTimeout(() => {
        if (active && mode === 'speech') spawnRecognition();
      }, 140);
    };

    try {
      recognition.start();
    } catch (e) {
      if (typeof window.MediaRecorder === 'function') {
        switchToWhisperMic();
      } else {
        active = false;
        stopMeter();
        onStatus('error', { error: (e && e.message) || 'start_failed' });
      }
    }
  };

  return {
    start(overrideLang) {
      if (!J.isVoiceRecognitionSupported()) {
        onStatus('unsupported', { error: 'Voice recognition unavailable' });
        return false;
      }
      if (overrideLang) opts.lang = overrideLang;
      active = true;
      startClockSec = getClock();
      phraseStartSec = null;
      lastInterimText = '';
      if (SpeechCtor) {
        mode = 'speech';
        spawnRecognition();
        startMeter(false);
      } else {
        switchToWhisperMic();
      }
      return true;
    },
    stop() {
      const wasWhisperMic = mode === 'whisper_mic';
      active = false;
      clearTimeout(pauseFlushTimer);
      clearTimeout(restartTimer);
      if (lastInterimText) emitFinal(lastInterimText, 0.85);
      if (recognition) {
        try { recognition.onend = null; recognition.stop(); } catch (e) {}
        recognition = null;
      }
      if (wasWhisperMic && mediaRec && mediaRec.state === 'recording') {
        const ref = mediaRec;
        const chunksCopy = recChunks;
        const spoke = hadVoiceInClip;
        const localStart = recStartClock;
        const dur = Math.max(0.2, (performance.now() - recStartMs) / 1000);
        ref.onstop = () => {
          if (spoke && chunksCopy.length) {
            const blob = new Blob(chunksCopy, { type: (chunksCopy[0] && chunksCopy[0].type) || 'audio/webm' });
            sendWhisperClip(blob, localStart, dur);
          }
          stopMeter();
          onStatus('stopped');
        };
        try { ref.stop(); } catch (e) { stopMeter(); onStatus('stopped'); }
        return;
      }
      stopMeter();
      onStatus('stopped');
    },
    isActive() { return active; },
  };
};

/* FUNCTION 09 — Optional synchronized translation layer helper (preserves original lines/timestamps) */
J.translateLyricsLines = async (lines, targetLang) => {
  const inputLines = Array.isArray(lines) ? lines : [];
  if (!inputLines.length) {
    return { success: true, targetLang, detectedSourceLanguages: [], translations: [] };
  }
  const resp = await fetch('/api/translate-lyrics', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      lines: inputLines.map((l, idx) => ({
        index: Number.isInteger(Number(l && l.index)) ? Number(l.index) : idx,
        text: String((l && l.text) || ''),
        language: String((l && (l.language || (l.meta && l.meta.language))) || ''),
        interlude: Boolean(l && (l.interlude || l.isInstrumentalSection)),
      })),
      targetLang: String(targetLang || 'en'),
    }),
  });
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status}`);
  }
  return resp.json();
};

/* 16-bit PCM WAV of an AudioBuffer, cut / padded to `duration` seconds (the soundtrack next to an MP4 whose
   audio track some players cannot play, or when the browser has no audio encoder) */
J.audioWav = (buffer, duration, offset = 0) => {
  const sr = buffer.sampleRate, chn = Math.min(2, buffer.numberOfChannels);
  const n = Math.max(1, Math.round((duration > 0 ? duration : buffer.duration) * sr));
  const bytes = n * chn * 2, ab = new ArrayBuffer(44 + bytes), v = new DataView(ab);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + bytes, true); str(8, 'WAVE'); str(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, chn, true); v.setUint32(24, sr, true);
  v.setUint32(28, sr * chn * 2, true); v.setUint16(32, chn * 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, bytes, true);
  const ch = []; for (let c = 0; c < chn; c++) ch.push(buffer.getChannelData(c));
  const L = buffer.length, i0 = Math.max(0, Math.round(offset * sr)); let o = 44;
  for (let i = 0; i < n; i++) for (let c = 0; c < chn; c++) {
    const j = i + i0, x = j < L ? Math.max(-1, Math.min(1, ch[c][j])) : 0;
    v.setInt16(o, x < 0 ? x * 0x8000 : x * 0x7fff, true); o += 2;
  }
  return new Blob([ab], { type: 'audio/wav' });
};

/* the last song, kept in this browser (IndexedDB) so a reload does not silently drop the audio from exports */
const IDB = { db: null };
IDB.open = () => IDB.db || (IDB.db = new Promise((res, rej) => {
  if (typeof indexedDB === 'undefined') return rej(new Error('no IndexedDB'));
  const r = indexedDB.open('jizura', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('files'); };
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
}));
J.saveSong = async (file) => {
  try {
    const db = await IDB.open(), data = await file.arrayBuffer();
    await new Promise((res, rej) => { const tx = db.transaction('files', 'readwrite'); tx.objectStore('files').put({ name: file.name, type: file.type, data }, 'song'); tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
    return true;
  } catch (e) { return false; }
};
J.loadSong = async () => {
  try {
    const db = await IDB.open();
    const rec = await new Promise((res, rej) => { const tx = db.transaction('files', 'readonly'); const q = tx.objectStore('files').get('song'); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
    if (!rec || !rec.data) return null;
    return new File([rec.data], rec.name || 'song', { type: rec.type || '' });
  } catch (e) { return null; }
};
J.saveFontData = async (key, data) => {
  try { const db = await IDB.open(); await new Promise((res, rej) => { const tx = db.transaction('files', 'readwrite'); tx.objectStore('files').put({ data }, 'font:' + key); tx.oncomplete = res; tx.onerror = () => rej(tx.error); }); return true; } catch (e) { return false; }
};
J.loadFontData = async (key) => {
  try { const db = await IDB.open(); const rec = await new Promise((res, rej) => { const tx = db.transaction('files', 'readonly'); const q = tx.objectStore('files').get('font:' + key); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }); return rec && rec.data ? rec.data : null; } catch (e) { return null; }
};
J.forgetSong = async () => {
  try { const db = await IDB.open(); await new Promise(res => { const tx = db.transaction('files', 'readwrite'); tx.objectStore('files').delete('song'); tx.oncomplete = res; tx.onerror = res; }); } catch (e) {}
};

/* rebuild a beat grid from a user BPM + first-beat offset */
J.beatGrid = (bpm, offset, duration) => {
  const out = []; if (!(bpm > 0)) return out;
  const p = 60 / bpm;
  for (let t = offset; t < duration + 0.01; t += p) if (t >= 0) out.push(+t.toFixed(4));
  return out;
};
})();
