import {
  analyzeAndFixOrthography,
  looksEnglishLine,
  looksFrenchLine,
} from './lyricSpellReconciler.ts';
import { containsHanzi, detectMandarinScript } from './mandarinTools.ts';

export interface PostProcessQualityConditions {
  isNoisy?: boolean;
  isDistorted?: boolean;
  isReverberated?: boolean;
  hasOverlappingSingers?: boolean;
  avgClarity?: number;
}

const TRANSCRIPT_HALLUCINATION_PATTERNS: RegExp[] = [
  /sous-titres?\s+(?:r[ée]alis[ée]s?|par|d['’])/i,
  /sous-titrage\s+(?:st|par)/i,
  /amara\.org/i,
  /merci\s+d['’]avoir\s+regard[ée]/i,
  /n['’]oubliez\s+pas\s+de\s+vous\s+abonner/i,
  /thank\s+you\s+for\s+watching/i,
  /thanks?\s+for\s+watching/i,
  /please\s+subscribe/i,
  /like\s+and\s+subscribe/i,
  /all\s+rights\s+reserved/i,
  /请不吝点赞|订阅.*频道|转发.*打赏|明镜与点点|优优独播剧场|感谢收看|谢谢观看|中文字幕|字幕提供|字幕制作|更多精彩|点赞关注/,
  /^[\[(]?\s*(?:music|applause|laughter|silence|noise|musique|applaudissements)\s*[\])]?$/i,
  /^[.\s,!?…\-♪♫*。，！？、；：]+$/,
];

export function isAsrHallucinationLine(text: string): boolean {
  const clean = String(text || '').trim();
  if (!clean) return true;
  if (/^\[(?:INSTRUMENTAL|UNCLEAR|interlude[^\]]*)\]$/i.test(clean)) return false;
  return TRANSCRIPT_HALLUCINATION_PATTERNS.some((rx) => rx.test(clean));
}

export function tokenizeMultilingualLine(text: string): string[] {
  const clean = String(text || '').trim();
  if (!clean) return [];
  return (
    clean.match(
      /[¿¡"«'(\[]?[A-Za-zÀ-ÿ\u0100-\u024f\u1e00-\u1eff0-9]+(?:['’\-][A-Za-zÀ-ÿ\u0100-\u024f\u1e00-\u1eff0-9]+)*[,.;:!?…»"')\]♪♫]*|[\u4e00-\u9fff\u3400-\u4dbf][、。，．！？…]?|[\u3040-\u309f\u30a0-\u30ff][\u3041\u3043\u3045\u3047\u3049\u3063\u3083\u3085\u3087\u308e\u30a1\u30a3\u30a5\u30a7\u30a9\u30c3\u30e3\u30e5\u30e7\u30ee\u30fc]*|[\uac00-\ud7af]+|[^\s]/g,
    ) || [clean]
  );
}

export function estimateMultilingualTokenWeight(token: string): number {
  const core = String(token || '').replace(
    /[^A-Za-zÀ-ÿ\u0100-\u024f\u1e00-\u1eff0-9\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g,
    '',
  );
  if (!core) return 0.35;
  if (/[\u4e00-\u9fff\u3400-\u4dbf\u3040-\u30ff\uac00-\ud7af]/.test(core)) {
    return Math.max(0.95, Array.from(core).length * 1.25);
  }
  const vowels = core.match(/[aeiouyàâäéèêëîïôöùûüÿæœ]+/gi);
  const syllables = vowels ? vowels.length : 1;
  return Math.max(0.65, syllables * 0.92 + core.length * 0.14);
}

export function classifyLineLanguage(text: string, hintLang = 'auto'): string {
  const clean = String(text || '').trim();
  if (!clean || /^\[(?:INSTRUMENTAL|UNCLEAR|interlude)/i.test(clean)) return '';

  const hasHanzi = containsHanzi(clean);
  const hasKana = /[\u3040-\u30ff]/.test(clean);
  const hasHangul = /[\uac00-\ud7af]/.test(clean);

  const latinWords = clean.match(/[A-Za-zÀ-ÿ\u0100-\u024f'’\-]{2,}/g) || [];
  const hasSignificantLatin = latinWords.length >= 2;

  if (hasHanzi) {
    const zhCode =
      hintLang === 'zh-Hans' || hintLang === 'zh'
        ? 'zh-Hans'
        : hintLang === 'zh-Hant'
          ? 'zh-Hant'
          : detectMandarinScript(clean);
    if (hasSignificantLatin && (looksEnglishLine(clean, 'auto') || looksFrenchLine(clean, 'auto'))) {
      return 'multi';
    }
    return zhCode;
  }
  if (hasKana) return hasSignificantLatin ? 'multi' : 'ja';
  if (hasHangul) return hasSignificantLatin ? 'multi' : 'ko';

  const isFr = looksFrenchLine(clean, 'auto');
  const isEn = looksEnglishLine(clean, 'auto');
  if (isFr && !isEn) return 'fr';
  if (isEn && !isFr) return 'en';
  if (isFr && isEn) {
    if (/[éèêëàâçùûüîïôœ]/i.test(clean) || /(?:^|\s)[cdjlmnst]['’][a-zà-ÿ]/i.test(clean)) {
      return 'fr';
    }
    return hintLang === 'fr' || hintLang === 'en' ? hintLang : 'multi';
  }
  if (/[ñáéíóú¿¡]/i.test(clean)) return 'es';
  if (/[äöüß]/i.test(clean)) return 'de';
  if (hintLang && hintLang !== 'auto' && hintLang !== 'multi') return hintLang;
  return 'en';
}

function buildCharTimingsSimple(wordText: string, start: number, end: number) {
  const chars = Array.from(wordText);
  const n = chars.length;
  if (!n || end <= start) return chars.map((ch) => ({ ch, start, end }));
  const weights = chars.map((ch) => {
    if (/[aeiouyàâäéèêëîïôöùûüÿæœ]/i.test(ch)) return 1.35;
    if (/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/.test(ch)) return 1.4;
    if (/[a-zA-Z0-9À-ÿ]/.test(ch)) return 0.9;
    return 0.3;
  });
  const total = weights.reduce((a, b) => a + b, 0) || n;
  const dur = end - start;
  let cur = start;
  return chars.map((ch, idx) => {
    const step = (weights[idx] / total) * dur;
    const cs = +cur.toFixed(3);
    cur += step;
    const ce = idx === n - 1 ? +end.toFixed(3) : +Math.max(cs + 0.008, cur).toFixed(3);
    return { ch, start: cs, end: ce };
  });
}

function redistributeWordsForPolishedLine(
  polishedText: string,
  line: any,
): any[] {
  const oldWords = Array.isArray(line?.words) ? line.words : [];
  const nextTokens = tokenizeMultilingualLine(polishedText);
  if (!nextTokens.length) return oldWords;

  // Exact token-count match: preserve individual acoustic word start/end timings verbatim
  if (oldWords.length === nextTokens.length) {
    return oldWords.map((w: any, wi: number) => {
      const nextText = nextTokens[wi];
      if (nextText === w.text) return w;
      const ws = Number(w.start) || 0;
      const we = Math.max(ws + 0.015, Number(w.end) || ws + 0.15);
      return {
        ...w,
        text: nextText,
        chars: buildCharTimingsSimple(nextText, ws, we),
      };
    });
  }

  // Token count changed (e.g. merged CJK spaces or split French contraction): preserve line envelope
  const ls = Number(line?.start) || (oldWords[0] ? Number(oldWords[0].start) : 0) || 0;
  const le = Math.max(
    ls + 0.12,
    Number(line?.end) || (oldWords.length ? Number(oldWords[oldWords.length - 1].end) : ls + 2.0),
  );
  const weights = nextTokens.map(estimateMultilingualTokenWeight);
  const totalWeight = weights.reduce((a, b) => a + b, 0) || nextTokens.length;
  const avgRec = oldWords.length
    ? +(oldWords.reduce((s: number, w: any) => s + (Number(w.recognitionConfidence) || 0.85), 0) / oldWords.length).toFixed(3)
    : (Number(line?.recognitionConfidence) || 0.85);
  const avgAlign = oldWords.length
    ? +(oldWords.reduce((s: number, w: any) => s + (Number(w.alignmentConfidence) || 0.82), 0) / oldWords.length).toFixed(3)
    : (Number(line?.alignmentConfidence) || 0.82);

  let cur = ls;
  return nextTokens.map((tk, wi) => {
    const dur = (weights[wi] / totalWeight) * (le - ls);
    const ws = +cur.toFixed(3);
    cur += dur;
    const we = wi === nextTokens.length - 1 ? +le.toFixed(3) : +Math.max(ws + 0.015, cur).toFixed(3);
    return {
      text: tk,
      start: ws,
      end: we,
      chars: buildCharTimingsSimple(tk, ws, we),
      recognitionConfidence: avgRec,
      alignmentConfidence: avgAlign,
      audioClarity: Number(oldWords[0]?.audioClarity) || 0.78,
      vocalOverlap: Number(oldWords[0]?.vocalOverlap) || 0.1,
      recognitionUncertainty: +(1 - Math.min(0.95, 0.5 * avgRec + 0.5 * avgAlign)).toFixed(3),
      qualityTier: avgRec >= 0.78 && avgAlign >= 0.78 ? 'HIGH' : avgRec >= 0.60 ? 'MEDIUM' : 'LOW',
      speaker: line?.speaker || 'Lead',
      flags: Array.isArray(line?.flags) ? line.flags.slice() : [],
    };
  });
}

export function postProcessTranscribedLines(params: {
  lines: any[];
  langHint?: string;
  declaredLanguage?: string;
  declaredLanguages?: string[];
  qualityConditions?: PostProcessQualityConditions;
}): {
  lines: any[];
  primaryLanguage: string;
  detectedLanguages: string[];
  orthographyFixCount: number;
  filteredHallucinationCount: number;
  reviewRequiredCount: number;
} {
  const {
    lines: rawLines = [],
    langHint = 'auto',
    declaredLanguage = 'auto',
    declaredLanguages = [],
    qualityConditions = {},
  } = params;

  let filteredHallucinationCount = 0;
  const nonHallucinated: any[] = [];
  for (const ln of rawLines) {
    const txt = String(ln?.text || '').trim();
    if (!ln?.isInstrumentalSection && isAsrHallucinationLine(txt)) {
      filteredHallucinationCount++;
      continue;
    }
    // Deduplicate immediate synthetic repeated noise fragments within <0.25s
    const prev = nonHallucinated[nonHallucinated.length - 1];
    if (
      prev &&
      !ln?.isInstrumentalSection &&
      !prev.isInstrumentalSection &&
      txt.length <= 24 &&
      txt.toLowerCase() === String(prev.text || '').trim().toLowerCase() &&
      Math.abs((Number(ln.start) || 0) - (Number(prev.end) || 0)) < 0.18 &&
      (Number(ln.end) || 0) - (Number(ln.start) || 0) < 0.55
    ) {
      filteredHallucinationCount++;
      continue;
    }
    nonHallucinated.push(ln);
  }

  // Determine dominant Chinese script if track mixes Hans/Hant accidentally while auto-detecting
  let effectiveOrthHint = langHint && langHint !== 'auto' && langHint !== 'multi' ? langHint : 'auto';
  if (effectiveOrthHint === 'auto') {
    const allText = nonHallucinated.filter((l) => !l.isInstrumentalSection).map((l) => l.text).join('\n');
    if (containsHanzi(allText) && !looksFrenchLine(allText, 'auto') && !looksEnglishLine(allText, 'auto')) {
      effectiveOrthHint = detectMandarinScript(allText);
    }
  }

  const lineTextsOnly = nonHallucinated.map((l) => (l.isInstrumentalSection ? '' : String(l.text || '')));
  const orthoAudit = analyzeAndFixOrthography(lineTextsOnly, effectiveOrthHint);

  const langCounts = new Map<string, number>();
  let reviewRequiredCount = 0;

  // Acoustic difficulty multiplier so confidence stays honest under noisy/reverberated/clipped vocals
  let clarityPenalty = 0;
  if (qualityConditions.isNoisy) clarityPenalty += 0.05;
  if (qualityConditions.isReverberated) clarityPenalty += 0.04;
  if (qualityConditions.isDistorted) clarityPenalty += 0.06;
  if (qualityConditions.hasOverlappingSingers) clarityPenalty += 0.04;

  const processedLines = nonHallucinated.map((ln, idx) => {
    if (ln.isInstrumentalSection) return ln;

    const polished = orthoAudit.correctedLines[idx];
    let updatedWords = Array.isArray(ln.words) ? ln.words : [];
    let updatedText = ln.text;

    if (polished && polished !== ln.text) {
      updatedText = polished;
      updatedWords = redistributeWordsForPolishedLine(polished, ln);
    }

    const perLineHint =
      effectiveOrthHint !== 'auto' ? effectiveOrthHint : (ln.language || declaredLanguage || 'auto');
    const inferredLang = classifyLineLanguage(updatedText, perLineHint);
    const resolvedLineLang =
      ln.language && ln.language !== 'auto' && ln.language !== 'multi' && ln.language !== 'instrumental'
        ? (inferredLang === 'zh-Hans' || inferredLang === 'zh-Hant' ? inferredLang : ln.language)
        : inferredLang;

    if (resolvedLineLang && resolvedLineLang !== 'auto' && resolvedLineLang !== 'multi' && resolvedLineLang !== 'instrumental') {
      langCounts.set(resolvedLineLang, (langCounts.get(resolvedLineLang) || 0) + 1);
    } else if (resolvedLineLang === 'multi') {
      if (containsHanzi(updatedText)) {
        const zhCode = detectMandarinScript(updatedText);
        langCounts.set(zhCode, (langCounts.get(zhCode) || 0) + 1);
      }
      if (looksFrenchLine(updatedText, 'auto')) {
        langCounts.set('fr', (langCounts.get('fr') || 0) + 1);
      }
      if (looksEnglishLine(updatedText, 'auto')) {
        langCounts.set('en', (langCounts.get('en') || 0) + 1);
      }
    }

    const isUnclearMarker = Boolean(ln.unclear) || /\[unclear/i.test(updatedText);
    const calibratedWords = updatedWords.map((w: any) => {
      const baseRec = Number(w.recognitionConfidence) || 0.85;
      const baseAlign = Number(w.alignmentConfidence) || 0.85;
      const adjRec = +Math.max(0.08, Math.min(0.98, baseRec - clarityPenalty * 0.5)).toFixed(3);
      const adjAlign = +Math.max(0.08, Math.min(0.98, baseAlign - clarityPenalty * 0.4)).toFixed(3);
      const wFlags: string[] = Array.isArray(w.flags) ? w.flags.slice() : [];
      const wReview =
        isUnclearMarker ||
        w.qualityTier === 'LOW' ||
        adjRec < 0.66 ||
        adjAlign < 0.62 ||
        wFlags.includes('uncertain_word') ||
        wFlags.includes('misrecognized_word');
      return {
        ...w,
        recognitionConfidence: adjRec,
        alignmentConfidence: adjAlign,
        reviewRequired: wReview,
      };
    });

    const lineRec = calibratedWords.length
      ? +(calibratedWords.reduce((s: number, w: any) => s + w.recognitionConfidence, 0) / calibratedWords.length).toFixed(3)
      : +(Math.max(0.08, Math.min(0.98, (Number(ln.recognitionConfidence) || 0.85) - clarityPenalty * 0.5))).toFixed(3);
    const lineReview = isUnclearMarker || lineRec < 0.68 || calibratedWords.some((w: any) => w.reviewRequired);
    if (lineReview) reviewRequiredCount++;

    return {
      ...ln,
      text: updatedText,
      language: resolvedLineLang || ln.language || '',
      recognitionConfidence: lineRec,
      reviewRequired: lineReview,
      words: calibratedWords,
    };
  });

  // Sort detected languages by prevalence, merging declared languages that make sense
  const orderedFromLines = Array.from(langCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([code]) => code);

  const mergedLangSet = new Set<string>(orderedFromLines);
  for (const dl of declaredLanguages) {
    const cleanDl = String(dl || '').trim();
    if (cleanDl && cleanDl !== 'auto' && cleanDl !== 'multi' && cleanDl !== 'instrumental') {
      // Avoid listing generic 'zh' alongside 'zh-Hans'/'zh-Hant'
      if (cleanDl === 'zh' && (mergedLangSet.has('zh-Hans') || mergedLangSet.has('zh-Hant'))) continue;
      mergedLangSet.add(cleanDl);
    }
  }

  const detectedLanguages = Array.from(mergedLangSet);
  let primaryLanguage =
    declaredLanguage && declaredLanguage !== 'auto' && declaredLanguage !== 'instrumental'
      ? declaredLanguage
      : orderedFromLines[0] || (detectedLanguages[0] || 'auto');

  if (detectedLanguages.length > 1) {
    primaryLanguage = 'multi';
  }

  return {
    lines: processedLines,
    primaryLanguage,
    detectedLanguages,
    orthographyFixCount: orthoAudit.changes.length,
    filteredHallucinationCount,
    reviewRequiredCount,
  };
}
