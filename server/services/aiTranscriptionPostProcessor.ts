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

export interface LearnedGlossaryHint {
  fr?: string[];
  zh?: string[];
  en?: string[];
  custom?: string[];
}

function normTokenKey(s: string): string {
  return String(s || '')
    .toLowerCase()
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'ae')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\u4e00-\u9fff\u3400-\u4dbf\u3040-\u30ff\uac00-\ud7af]/g, '');
}

function redistributeWordsForPolishedLine(
  polishedText: string,
  line: any,
): any[] {
  const oldWords = Array.isArray(line?.words) ? line.words : [];
  const nextTokens = tokenizeMultilingualLine(polishedText);
  if (!nextTokens.length) return oldWords;

  // 1) Exact token-count match: preserve individual acoustic word start/end timings verbatim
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

  const ls = Number(line?.start) || (oldWords[0] ? Number(oldWords[0].start) : 0) || 0;
  const le = Math.max(
    ls + 0.12,
    Number(line?.end) || (oldWords.length ? Number(oldWords[oldWords.length - 1].end) : ls + 2.0),
  );
  const avgRec = oldWords.length
    ? +(oldWords.reduce((s: number, w: any) => s + (Number(w.recognitionConfidence) || 0.85), 0) / oldWords.length).toFixed(3)
    : (Number(line?.recognitionConfidence) || 0.85);
  const avgAlign = oldWords.length
    ? +(oldWords.reduce((s: number, w: any) => s + (Number(w.alignmentConfidence) || 0.82), 0) / oldWords.length).toFixed(3)
    : (Number(line?.alignmentConfidence) || 0.82);

  // 2) Differential span alignment: preserve untouched acoustic word timestamps when contractions merge (e.g. ["j", "ai"] -> ["j'ai"]) or words split (["parceque"] -> ["parce", "que"])
  if (oldWords.length > 0) {
    const out: any[] = [];
    let oi = 0;
    let ni = 0;
    let failedDiff = false;

    while (ni < nextTokens.length && oi < oldWords.length) {
      const nKey = normTokenKey(nextTokens[ni]);
      const oKey = normTokenKey(oldWords[oi]?.text || '');

      if (nKey && nKey === oKey) {
        const w = oldWords[oi];
        const ws = Number(w.start) || ls;
        const we = Math.max(ws + 0.015, Number(w.end) || ws + 0.12);
        out.push({
          ...w,
          text: nextTokens[ni],
          chars: nextTokens[ni] === w.text && Array.isArray(w.chars) ? w.chars : buildCharTimingsSimple(nextTokens[ni], ws, we),
        });
        oi++;
        ni++;
        continue;
      }

      // Check 2-to-1 or 3-to-1 merge in oldWords -> nextTokens[ni] (e.g. "j" + "ai" -> "j'ai", "我" + "们" -> "我们")
      let mergedCount = 0;
      let accOld = '';
      for (let k = oi; k < Math.min(oldWords.length, oi + 4); k++) {
        accOld += normTokenKey(oldWords[k]?.text || '');
        if (k > oi && nKey && accOld === nKey) {
          mergedCount = k - oi + 1;
          break;
        }
      }
      if (mergedCount >= 2) {
        const firstW = oldWords[oi];
        const lastW = oldWords[oi + mergedCount - 1];
        const ws = +(Number(firstW.start) || ls).toFixed(3);
        const we = +Math.max(ws + 0.02, Number(lastW.end) || ws + 0.14).toFixed(3);
        const slice = oldWords.slice(oi, oi + mergedCount);
        const rec = +(slice.reduce((s: number, x: any) => s + (Number(x.recognitionConfidence) || avgRec), 0) / mergedCount).toFixed(3);
        const alg = +(slice.reduce((s: number, x: any) => s + (Number(x.alignmentConfidence) || avgAlign), 0) / mergedCount).toFixed(3);
        out.push({
          ...firstW,
          text: nextTokens[ni],
          start: ws,
          end: we,
          chars: buildCharTimingsSimple(nextTokens[ni], ws, we),
          recognitionConfidence: rec,
          alignmentConfidence: alg,
        });
        oi += mergedCount;
        ni++;
        continue;
      }

      // Check 1-to-N split from oldWords[oi] -> nextTokens[ni..ni+m] (e.g. "parceque" -> "parce" + "que", or multi-char Hanzi word)
      let splitCount = 0;
      let accNew = '';
      for (let m = ni; m < Math.min(nextTokens.length, ni + 6); m++) {
        accNew += normTokenKey(nextTokens[m]);
        if (m > ni && oKey && accNew === oKey) {
          splitCount = m - ni + 1;
          break;
        }
      }
      if (splitCount >= 2) {
        const w = oldWords[oi];
        const ws = Number(w.start) || ls;
        const we = Math.max(ws + 0.03, Number(w.end) || ws + 0.25);
        const subToks = nextTokens.slice(ni, ni + splitCount);
        const subWeights = subToks.map(estimateMultilingualTokenWeight);
        const sumW = subWeights.reduce((a, b) => a + b, 0) || splitCount;
        let curT = ws;
        subToks.forEach((tk, si) => {
          const dur = (subWeights[si] / sumW) * (we - ws);
          const sws = +curT.toFixed(3);
          curT += dur;
          const swe = si === subToks.length - 1 ? +we.toFixed(3) : +Math.max(sws + 0.015, curT).toFixed(3);
          out.push({
            ...w,
            text: tk,
            start: sws,
            end: swe,
            chars: buildCharTimingsSimple(tk, sws, swe),
          });
        });
        oi++;
        ni += splitCount;
        continue;
      }

      // If oldWords only covered a prefix of nextTokens (e.g. ASR emitted partial Hanzi words), exit loop to span remaining tokens cleanly
      failedDiff = true;
      break;
    }

    if (!failedDiff && oi === oldWords.length && ni === nextTokens.length && out.length === nextTokens.length) {
      return out;
    }

    // Preserve any matched prefix tokens (e.g. first character "我" in test fixture) and distribute residual tokens in [tailStart..le]
    if (out.length > 0 && ni < nextTokens.length && oi === oldWords.length) {
      const lastAlignedEnd = Number(out[out.length - 1].end) || ls;
      const tailTokens = nextTokens.slice(ni);
      const tailStart = Math.max(ls, Math.min(le - 0.04 * tailTokens.length, lastAlignedEnd));
      const tWeights = tailTokens.map(estimateMultilingualTokenWeight);
      const tSum = tWeights.reduce((a, b) => a + b, 0) || tailTokens.length;
      let curT = tailStart;
      tailTokens.forEach((tk, wi) => {
        const dur = (tWeights[wi] / tSum) * Math.max(0.05 * tailTokens.length, le - tailStart);
        const ws = +curT.toFixed(3);
        curT += dur;
        const we = wi === tailTokens.length - 1 ? +le.toFixed(3) : +Math.max(ws + 0.015, curT).toFixed(3);
        out.push({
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
        });
      });
      return out;
    }
  }

  // 3) Fallback phonetic distribution preserving line envelope
  const weights = nextTokens.map(estimateMultilingualTokenWeight);
  const totalWeight = weights.reduce((a, b) => a + b, 0) || nextTokens.length;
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

function buildGlossaryLookup(learnedGlossary?: LearnedGlossaryHint) {
  const latinMap = new Map<string, string>();
  const zhPhrases: string[] = [];
  if (!learnedGlossary) return { latinMap, zhPhrases };

  const addLatinList = (arr?: string[]) => {
    if (!Array.isArray(arr)) return;
    for (const raw of arr) {
      const clean = String(raw || '').trim();
      if (!clean || containsHanzi(clean)) continue;
      const key = normTokenKey(clean);
      if (key.length >= 3 && !latinMap.has(key)) {
        latinMap.set(key, clean);
      }
    }
  };
  addLatinList(learnedGlossary.custom);
  addLatinList(learnedGlossary.fr);
  addLatinList(learnedGlossary.en);

  for (const raw of [...(learnedGlossary.zh || []), ...(learnedGlossary.custom || [])]) {
    const clean = String(raw || '').trim();
    if (clean && containsHanzi(clean) && Array.from(clean).length >= 2) {
      zhPhrases.push(clean);
    }
  }
  return { latinMap, zhPhrases };
}

function applyLearnedGlossaryToText(
  text: string,
  lookup: { latinMap: Map<string, string>; zhPhrases: string[] },
): string {
  if (!text || (!lookup.latinMap.size && !lookup.zhPhrases.length)) return text;
  let out = text;

  if (lookup.latinMap.size) {
    // 1) Multi-word glossary span lookup (e.g., "l étoile d or" -> "l'Étoile d'Or")
    const wsParts = out.split(/(\s+)/);
    const wordPositions: number[] = [];
    for (let i = 0; i < wsParts.length; i++) {
      if (wsParts[i] && !/^\s+$/.test(wsParts[i])) wordPositions.push(i);
    }
    if (wordPositions.length >= 2) {
      let wp = 0;
      while (wp < wordPositions.length) {
        let matchedSpan = 0;
        let matchedVal = '';
        for (let span = Math.min(5, wordPositions.length - wp); span >= 2; span--) {
          const sliceWords = wordPositions.slice(wp, wp + span).map(idx => wsParts[idx]);
          const combinedKey = sliceWords.map(w => normTokenKey(w)).join('');
          if (combinedKey.length >= 4 && lookup.latinMap.has(combinedKey)) {
            matchedSpan = span;
            matchedVal = lookup.latinMap.get(combinedKey)!;
            break;
          }
        }
        if (matchedSpan >= 2 && matchedVal) {
          const firstIdx = wordPositions[wp];
          const lastIdx = wordPositions[wp + matchedSpan - 1];
          const firstTok = wsParts[firstIdx];
          const cased =
            /^[A-ZÀ-ÖØ-Þ]/.test(firstTok) && /^[a-zà-öø-ÿ]/.test(matchedVal)
              ? matchedVal.charAt(0).toUpperCase() + matchedVal.slice(1)
              : matchedVal;
          wsParts[firstIdx] = cased;
          for (let j = firstIdx + 1; j <= lastIdx; j++) wsParts[j] = '';
          wp += matchedSpan;
        } else {
          wp++;
        }
      }
      out = wsParts.join('').replace(/[ \t]{2,}/g, ' ').trim();
    }

    // 2) Single-token glossary canonical lookup
    out = out.replace(
      /\b([A-Za-zÀ-ÿ\u0100-\u024f]+(?:['’\-][A-Za-zÀ-ÿ\u0100-\u024f]+)*)\b/g,
      (full) => {
        const k = normTokenKey(full);
        const learned = lookup.latinMap.get(k);
        if (!learned || learned === full) return full;
        if (/^[A-ZÀ-ÖØ-Þ]/.test(full) && /^[a-zà-öø-ÿ]/.test(learned)) {
          return learned.charAt(0).toUpperCase() + learned.slice(1);
        }
        return learned;
      },
    );
  }
  return out;
}

export function postProcessTranscribedLines(params: {
  lines: any[];
  langHint?: string;
  declaredLanguage?: string;
  declaredLanguages?: string[];
  qualityConditions?: PostProcessQualityConditions;
  learnedGlossary?: LearnedGlossaryHint;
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
    learnedGlossary,
  } = params;

  const glossaryLookup = buildGlossaryLookup(learnedGlossary);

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
  let glossaryAppliedCount = 0;

  // Acoustic difficulty multiplier so confidence stays honest under noisy/reverberated/clipped vocals
  let clarityPenalty = 0;
  if (qualityConditions.isNoisy) clarityPenalty += 0.05;
  if (qualityConditions.isReverberated) clarityPenalty += 0.04;
  if (qualityConditions.isDistorted) clarityPenalty += 0.06;
  if (qualityConditions.hasOverlappingSingers) clarityPenalty += 0.04;

  const preProcessedLines = nonHallucinated.map((ln, idx) => {
    if (ln.isInstrumentalSection) return ln;

    let polished = orthoAudit.correctedLines[idx] || ln.text;
    const withGlossary = applyLearnedGlossaryToText(polished, glossaryLookup);
    if (withGlossary !== polished) {
      polished = withGlossary;
      glossaryAppliedCount++;
    }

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

  // Intra-track repeated chorus harmonization: if exact normalized phrase repeats at higher quality/confidence,
  // adopt cleaner accents/orthography on noisy chorus repeats while preserving every acoustic timestamp.
  const chorusQualityScore = (t: string, c: number) =>
    c + (/[àâäéèêëîïôöùûüÿçœæ]/i.test(t) ? 0.025 : 0) + (/['’]/.test(t) ? 0.015 : 0);

  const bestByNormKey = new Map<string, { text: string; conf: number; score: number; idx: number }>();
  preProcessedLines.forEach((ln, idx) => {
    if (!ln || ln.isInstrumentalSection || /\[unclear/i.test(ln.text)) return;
    const key = normTokenKey(ln.text);
    if (key.length < 6) return;
    const conf = Number(ln.recognitionConfidence) || 0.8;
    const score = chorusQualityScore(ln.text, conf);
    const existing = bestByNormKey.get(key);
    if (!existing || score > existing.score + 0.015) {
      bestByNormKey.set(key, { text: ln.text, conf, score, idx });
    }
  });
  const chorusCountByKey = new Map<string, number>();
  preProcessedLines.forEach((ln) => {
    if (!ln || ln.isInstrumentalSection) return;
    const k = normTokenKey(ln.text);
    if (k.length >= 6) chorusCountByKey.set(k, (chorusCountByKey.get(k) || 0) + 1);
  });

  const processedLines = preProcessedLines.map((ln, idx) => {
    if (!ln || ln.isInstrumentalSection) return ln;
    const key = normTokenKey(ln.text);
    const isRepeat = (chorusCountByKey.get(key) || 0) >= 2;
    const best = bestByNormKey.get(key);
    const curScore = chorusQualityScore(ln.text, Number(ln.recognitionConfidence) || 0.8);
    if (best && best.idx !== idx && best.text !== ln.text && best.score >= curScore + 0.025) {
      const nextWords = redistributeWordsForPolishedLine(best.text, ln);
      return {
        ...ln,
        text: best.text,
        isRepeatedChorus: ln.isRepeatedChorus || isRepeat,
        words: nextWords,
      };
    }
    if (isRepeat && !ln.isRepeatedChorus) {
      return { ...ln, isRepeatedChorus: true };
    }
    return ln;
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
    orthographyFixCount: orthoAudit.changes.length + glossaryAppliedCount,
    filteredHallucinationCount,
    reviewRequiredCount,
  };
}
