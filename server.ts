import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { createPipelineRouter } from './server/routes/pipelineRoutes.ts';
import { createSyncEngineV1Router } from './server/routes/syncEngineRoutes.ts';
import { createSkillsRouter } from './server/routes/skillsRoutes.ts';
import {
  warmupWhisper,
  isWhisperWarm,
  transcribeWithWhisper,
  alignLyricsWithWhisperDTW,
  isolateVocalsPcm16k,
  snapWordBoundariesToPcm16k,
} from './server/services/whisperEngine.ts';
import { analyzeAndFixOrthography } from './server/services/lyricSpellReconciler.ts';
import { reconcileAndReformulateLyrics } from './server/services/aiLyricReformulator.ts';
import { postProcessTranscribedLines, type LearnedGlossaryHint } from './server/services/aiTranscriptionPostProcessor.ts';
import {
  remapAnalysisTimestampToOriginal,
  validateAnalysisSegmentMapping,
  type AnalysisSegmentMapping,
} from './frontend/src/types/lyrics.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();

// Parse CLI args (e.g. --port 3000) or APP_PORT, strictly defaulting to 3000 (port 8080 is reserved for Nginx)
const portArgIndex = process.argv.indexOf('--port');
const cliPort = portArgIndex !== -1 ? Number(process.argv[portArgIndex + 1]) : null;
const PORT = cliPort || Number(process.env.APP_PORT) || 3000;
const HOST = '0.0.0.0';

// Initialize Gemini client on server-side if key is present
const ai = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    })
  : null;

// Parse JSON payloads up to 30MB for audio alignment data
app.use(express.json({ limit: '35mb' }));

// Allow cross-origin calls on /api/*
app.use('/api', (req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-File-Name, X-Chunk-Index');
  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }
  next();
});

// Phase 1 AI Lyrics Sync Engine REST API (FastAPI v1 parity)
app.use('/api/v1', createSyncEngineV1Router());

// Modular Audio Pipeline v2 Router (Secure Uploads, Async Jobs/SSE, Provider Interfaces, SQLite Timestamp DB)
app.use('/api/v2', createPipelineRouter());

// AI Studio Master Skills Registry, Selection & Context Loader API
app.use('/api/skills', createSkillsRouter());

function validateHttpsTarget(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const u = new URL(trimmed);
    if (u.protocol !== 'https:') return null;
    const h = u.hostname.toLowerCase();
    if (
      h === 'localhost' ||
      h === '127.0.0.1' ||
      h === '0.0.0.0' ||
      h === '::1' ||
      h.endsWith('.local') ||
      /^10\./.test(h) ||
      /^192\.168\./.test(h) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(h) ||
      /^169\.254\./.test(h)
    ) {
      return null;
    }
    return u.toString();
  } catch {
    return null;
  }
}

const MAX_AUDIO_BASE64_CHARS = 28_000_000;
const MAX_ALIGN_LINES = 500;

function normalizeBase64Audio(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  let s = raw.trim();
  if (!s) return '';
  const dataPrefixMatch = s.match(/^data:[^;,]+;base64,(.+)$/i);
  if (dataPrefixMatch) s = dataPrefixMatch[1].trim();
  if (s.length > MAX_AUDIO_BASE64_CHARS) return '__TOO_LARGE__';
  if (!/^[A-Za-z0-9+/=\s]+$/.test(s)) return '';
  return s.replace(/\s+/g, '');
}

async function withApiTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const err: any = new Error(`${label} exceeded ${timeoutMs}ms`);
      err.code = 'ETIMEDOUT';
      reject(err);
    }, timeoutMs);
  });
  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function withTransientRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastErr: any;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err: any) {
      lastErr = err;
      const msg = String(err?.message || err || '').toLowerCase();
      const code = Number(err?.code || err?.statusCode || 0);
      const nonRetryable =
        code === 400 ||
        code === 401 ||
        code === 403 ||
        code === 404 ||
        msg.includes('billing') ||
        msg.includes('free tier') ||
        msg.includes('permission_denied') ||
        msg.includes('api_key_invalid');
      if (attempt >= maxRetries || nonRetryable) throw err;
      const delayMs = 450 * Math.pow(2, attempt) + Math.floor(Math.random() * 180);
      await new Promise(resolve => setTimeout(resolve, delayMs));
    }
  }
  throw lastErr;
}

// Service health & integration capabilities endpoint
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    app: 'Alexura',
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    whisperReady: isWhisperWarm(),
    neuralAsrAvailable: true,
    firebaseConfigured: true,
    vercelConnected: Boolean(process.env.VERCEL || process.env.VERCEL_URL || process.env.EXTERNAL_APP_URL || process.env.VERCEL_DEPLOY_HOOK_URL),
    vercelUrl: process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : process.env.EXTERNAL_APP_URL || '',
    bridgeConfigured: Boolean(process.env.EXTERNAL_APP_URL || process.env.VERCEL_DEPLOY_HOOK_URL),
    endpoints: [
      '/api/health',
      '/api/v2/capabilities',
      '/api/v2/uploads',
      '/api/v2/jobs',
      '/api/v2/songs',
      '/api/weather',
      '/api/weather/search',
      '/api/transcribe-lyrics',
      '/api/transcribe-lyrics/stream',
      '/api/transcribe-voice-clip',
      '/api/audit-lyrics',
      '/api/align-vocals',
      '/api/align-vocals/stream',
      '/api/reconcile-lyrics',
      '/api/reanalyze-segment',
      '/api/qc-auto-perform',
      '/api/translate-lyrics',
      '/api/bridge',
      '/api/skills',
      '/api/skills/select',
      '/api/skills/load-context',
    ],
  });
});

// Server-side bridge endpoint to sync project payloads, test Vercel URL, or trigger a Vercel Deploy Hook
app.post('/api/bridge', async (req, res) => {
  const { action, targetUrl, payload } = req.body || {};
  const explicitTarget = validateHttpsTarget(targetUrl);
  const envTarget =
    action === 'deploy'
      ? process.env.VERCEL_DEPLOY_HOOK_URL
      : process.env.EXTERNAL_APP_URL;

  const target = explicitTarget || (envTarget ? validateHttpsTarget(envTarget) : null);

  if (!target) {
    return res.status(200).json({
      success: false,
      reason:
        action === 'deploy'
          ? 'vercel_deploy_hook_not_configured'
          : action === 'ping'
            ? 'vercel_url_not_configured'
            : 'external_app_url_not_configured',
    });
  }

  try {
    if (action === 'ping') {
      const u = new URL(target);
      const pingUrl = u.pathname === '/' ? `${u.origin}/api/health` : u.toString();
      const upstream = await fetch(pingUrl, { method: 'GET' });
      const text = await upstream.text();
      return res.json({
        success: upstream.ok,
        status: upstream.status,
        url: pingUrl,
        response: text.slice(0, 500),
      });
    }

    const upstream = await fetch(target, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload ?? { source: 'Alexura', timestamp: new Date().toISOString() }),
    });
    const text = await upstream.text();
    return res.json({ success: upstream.ok, status: upstream.status, response: text.slice(0, 500) });
  } catch (err: any) {
    return res.status(502).json({
      success: false,
      reason: 'upstream_unreachable',
      message: err?.message || String(err),
    });
  }
});

function clampConf(val: any, fallback = 0.84) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  // Never falsely claim 100% automated accuracy: honest upper bound 0.98
  return +Math.max(0.05, Math.min(0.98, n)).toFixed(3);
}

function classifyWordTierServer(recConf: number, alignConf: number, clarity: number, overlap: number, flags: string[]) {
  const f = new Set(flags || []);
  const hasUnc = f.has('uncertain_word') || f.has('misrecognized_word') || f.has('missing_word');
  const hasBnd = f.has('uncertain_boundary');
  const overlapPenalty = overlap > 0.45 ? 0.14 : overlap > 0.25 ? 0.06 : 0;
  const clarityPenalty = clarity < 0.45 ? 0.16 : clarity < 0.65 ? 0.06 : 0;
  const overall = Math.max(0.05, Math.min(0.97, +(0.42 * recConf + 0.36 * alignConf + 0.22 * clarity - overlapPenalty - clarityPenalty).toFixed(3)));
  const uncertainty = +Math.max(0.02, Math.min(0.95, 1 - overall)).toFixed(3);
  let tier: 'HIGH' | 'MEDIUM' | 'LOW' = 'MEDIUM';
  if (!hasUnc && !hasBnd && overlap <= 0.35 && clarity >= 0.65 && recConf >= 0.78 && alignConf >= 0.78 && overall >= 0.78) {
    tier = 'HIGH';
  } else if (hasUnc || recConf < 0.65 || alignConf < 0.62 || clarity < 0.45 || overall < 0.58) {
    tier = 'LOW';
  }
  return { overall, uncertainty, tier };
}

function buildCharTimingsServer(wordText: string, start: number, end: number, rawChars?: any[]) {
  const chars = Array.from(wordText);
  const n = chars.length;
  if (!n || end <= start) return chars.map(ch => ({ ch, start, end }));
  if (Array.isArray(rawChars) && rawChars.length === n) {
    let cPrev = start;
    const out: any[] = [];
    for (let i = 0; i < n; i++) {
      const rc = rawChars[i];
      let cs = Number(rc?.start);
      let ce = Number(rc?.end);
      cs = Number.isFinite(cs) ? Math.max(cPrev, Math.min(end - 0.004, cs)) : cPrev;
      ce = Number.isFinite(ce) ? Math.min(end, Math.max(cs + 0.004, ce)) : (i === n - 1 ? end : Math.min(end, cs + Math.max(0.01, (end - cs) / (n - i))));
      if (i === n - 1) ce = end;
      cs = +cs.toFixed(3);
      ce = +Math.max(cs + 0.004, ce).toFixed(3);
      cPrev = ce;
      out.push({ ch: chars[i], start: cs, end: ce });
    }
    return out;
  }
  const weights = chars.map(ch => {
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

const VALID_WORD_FLAGS = new Set([
  'uncertain_word',
  'missing_word',
  'misrecognized_word',
  'overlapping_vocals',
  'uncertain_boundary',
]);

function normalizeFlagsList(rawFlags: any, recConf: number, alignConf: number, vocalType: string, isUnclear: boolean) {
  const set = new Set<string>();
  if (Array.isArray(rawFlags)) {
    for (const f of rawFlags) {
      const s = String(f || '').trim().toLowerCase();
      if (VALID_WORD_FLAGS.has(s)) set.add(s);
    }
  }
  if (isUnclear || recConf < 0.72) set.add('uncertain_word');
  if (recConf < 0.52 && !isUnclear) set.add('misrecognized_word');
  if (alignConf < 0.70) set.add('uncertain_boundary');
  if (vocalType === 'overlapping' || vocalType === 'harmony' || vocalType === 'backing') set.add('overlapping_vocals');
  return Array.from(set);
}

function normalizeKaraokeLines(rawLines: any[], chunkOffsetSec = 0) {
  const out: any[] = [];
  const off = Math.max(0, Number(chunkOffsetSec) || 0);
  let prevEnd = off;
  for (const l of rawLines) {
    const vocalTypeRaw = String(l?.vocalType || 'singing').toLowerCase();
    const isInst = vocalTypeRaw === 'instrumental' || Boolean(l?.isInstrumentalSection);
    const isUnclear = Boolean(l?.unclear) || vocalTypeRaw === 'unclear';
    let text = String(l?.text || '').trim();
    if (!text && isInst) text = '[INSTRUMENTAL]';
    if (!text && isUnclear) text = '[Unclear vocal]';
    if (!text) continue;

    let start = Math.max(prevEnd, (Number(l?.start) || 0) + off);
    let end = Math.max(start + 0.12, (Number(l?.end) || (start - off) + 2.0) + off);
    start = +start.toFixed(3);
    end = +end.toFixed(3);
    prevEnd = end;

    const section = String(l?.section || (isInst ? 'instrumental' : 'verse')).toLowerCase();
    const backingText = l?.backingText ? String(l.backingText).trim() : '';
    const language = l?.language ? String(l.language).trim() : '';
    const isRepeatedChorus = Boolean(l?.isRepeatedChorus) || section === 'chorus';
    const lineSpeaker = String(l?.speaker || (vocalTypeRaw === 'backing' || vocalTypeRaw === 'harmony' ? 'Backing' : vocalTypeRaw === 'speech' ? 'Speaker' : 'Lead')).trim();
    const lineRecConf = clampConf(l?.recognitionConfidence, isUnclear ? 0.35 : 0.92);
    const lineAlignConf = clampConf(l?.alignmentConfidence, isUnclear ? 0.45 : 0.9);
    const lineFlags = normalizeFlagsList(l?.flags, lineRecConf, lineAlignConf, vocalTypeRaw, isUnclear);
    const validationNote = l?.validationNote ? String(l.validationNote).trim() : '';

    if (isInst) {
      out.push({
        text: '[INSTRUMENTAL]',
        start,
        end,
        section: section || 'instrumental',
        vocalType: 'instrumental',
        language,
        speaker: 'Instrumental',
        recognitionConfidence: 0.96,
        alignmentConfidence: 0.95,
        isRepeatedChorus: false,
        backingText: '',
        unclear: false,
        isInstrumentalSection: true,
        flags: [],
        validationNote: '',
        words: [],
      });
      continue;
    }

    const rawWords = Array.isArray(l?.words) ? l.words : [];
    const words: any[] = [];
    if (rawWords.length > 0) {
      let wPrev = start;
      for (let wi = 0; wi < rawWords.length; wi++) {
        const w = rawWords[wi];
        const wText = String(w?.text || '').trim();
        if (!wText) continue;
        let ws = Number(w?.start);
        let we = Number(w?.end);
        ws = Number.isFinite(ws) ? ws + off : wPrev;
        if (ws < wPrev) ws = wPrev;
        if (ws > end - 0.02) ws = Math.max(start, end - 0.02);
        we = Number.isFinite(we) ? we + off : NaN;
        if (!Number.isFinite(we) || we <= ws) we = ws + Math.max(0.04, (end - ws) / Math.max(1, rawWords.length - wi));
        if (we > end) we = end;
        ws = +ws.toFixed(3);
        we = +Math.max(ws + 0.015, we).toFixed(3);
        wPrev = we;
        const shiftedChars = Array.isArray(w?.chars)
          ? w.chars.map((ch: any) => ({
              ch: ch?.ch,
              start: Number.isFinite(Number(ch?.start)) ? Number(ch.start) + off : undefined,
              end: Number.isFinite(Number(ch?.end)) ? Number(ch.end) + off : undefined,
            }))
          : undefined;
        const shiftedPhonemes = Array.isArray(w?.phonemes)
          ? w.phonemes.map((ph: any) => ({
              unit: String(ph?.unit || '').trim(),
              start: +(Math.max(ws, Math.min(we, (Number(ph?.start) || 0) + off))).toFixed(3),
              end: +(Math.max(ws + 0.005, Math.min(we, (Number(ph?.end) || 0) + off))).toFixed(3),
            })).filter((ph: any) => ph.unit)
          : undefined;
        const wRec = clampConf(w?.recognitionConfidence, lineRecConf);
        const wAlign = clampConf(w?.alignmentConfidence, lineAlignConf);
        const wSpk = String(w?.speaker || lineSpeaker).trim();
        const wUnclear = isUnclear || /\[unclear/i.test(wText);
        const wClarity = clampConf(w?.audioClarity, wUnclear ? 0.32 : 0.78);
        const wOverlap = +Math.max(0, Math.min(1, Number(w?.vocalOverlap ?? (vocalTypeRaw === 'overlapping' || vocalTypeRaw === 'harmony' || vocalTypeRaw === 'backing' ? 0.68 : 0.08)))).toFixed(3);
        const wFlags = normalizeFlagsList(w?.flags, wRec, wAlign, vocalTypeRaw, wUnclear);
        const qMeta = classifyWordTierServer(wRec, wAlign, wClarity, wOverlap, wFlags);
        words.push({
          text: wText,
          start: ws,
          end: we,
          chars: buildCharTimingsServer(wText, ws, we, shiftedChars),
          phonemes: shiftedPhonemes && shiftedPhonemes.length ? shiftedPhonemes : undefined,
          recognitionConfidence: wRec,
          alignmentConfidence: wAlign,
          audioClarity: wClarity,
          vocalOverlap: wOverlap,
          recognitionUncertainty: qMeta.uncertainty,
          qualityTier: qMeta.tier,
          speaker: wSpk,
          flags: wFlags,
        });
      }
    }
    if (!words.length) {
      // Language-aware tokenization fallback (Chinese individual chars, Japanese kana/kanji, Korean syllables, Latin words)
      const tokens = text.match(/[A-Za-zÀ-ÿ\u1e00-\u1eff0-9'’\-]+[,.;:!?…]?|[\u4e00-\u9fff\u3400-\u4dbf]|[\u3040-\u309f\u30a0-\u30ff][\u3041\u3043\u3045\u3047\u3049\u3063\u3083\u3085\u3087\u308e\u30a1\u30a3\u30a5\u30a7\u30a9\u30c3\u30e3\u30e5\u30e7\u30ee\u30fc]?|[\uac00-\ud7af]|[^\s]/g) || [text];
      const weights = tokens.map(tk => Math.max(0.8, tk.replace(/[^A-Za-zÀ-ÿ\u1e00-\u1eff0-9\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g, '').length));
      const totalW = weights.reduce((a, b) => a + b, 0) || tokens.length;
      let cur = start;
      tokens.forEach((tk, wi) => {
        const dur = (weights[wi] / totalW) * (end - start);
        const ws = +cur.toFixed(3);
        cur += dur;
        const we = wi === tokens.length - 1 ? end : +Math.max(ws + 0.015, cur).toFixed(3);
        const wAlign = +(Math.max(0.45, Math.min(0.92, lineAlignConf * 0.78))).toFixed(3);
        const wClarity = isUnclear ? 0.35 : 0.74;
        const wOverlap = (vocalTypeRaw === 'overlapping' || vocalTypeRaw === 'harmony' || vocalTypeRaw === 'backing') ? 0.65 : 0.1;
        const wFlags = normalizeFlagsList(lineFlags, lineRecConf, wAlign, vocalTypeRaw, isUnclear);
        const qMeta = classifyWordTierServer(lineRecConf, wAlign, wClarity, wOverlap, wFlags);
        words.push({
          text: tk,
          start: ws,
          end: we,
          chars: buildCharTimingsServer(tk, ws, we),
          recognitionConfidence: lineRecConf,
          alignmentConfidence: wAlign,
          audioClarity: wClarity,
          vocalOverlap: wOverlap,
          recognitionUncertainty: qMeta.uncertainty,
          qualityTier: qMeta.tier,
          speaker: lineSpeaker,
          flags: wFlags,
        });
      });
    }
    out.push({
      text,
      start,
      end,
      section,
      vocalType: isUnclear ? 'unclear' : vocalTypeRaw,
      language,
      speaker: lineSpeaker,
      recognitionConfidence: lineRecConf,
      alignmentConfidence: lineAlignConf,
      isRepeatedChorus,
      backingText,
      unclear: isUnclear,
      isInstrumentalSection: false,
      flags: lineFlags,
      validationNote,
      words,
    });
  }
  return out;
}

function summarizeValidation(lines: any[], missingGaps: any[] = []) {
  let uncertainWords = 0;
  let misrecognizedWords = 0;
  let overlappingWords = 0;
  let uncertainBoundaries = 0;
  let highConfidenceWords = 0;
  let mediumConfidenceWords = 0;
  let lowConfidenceWords = 0;
  let totalWords = 0;
  for (const ln of lines) {
    for (const w of (ln.words || [])) {
      totalWords++;
      const f = new Set(w.flags || []);
      if (f.has('uncertain_word')) uncertainWords++;
      if (f.has('misrecognized_word')) misrecognizedWords++;
      if (f.has('overlapping_vocals')) overlappingWords++;
      if (f.has('uncertain_boundary')) uncertainBoundaries++;
      const tier = w.qualityTier || classifyWordTierServer(
        Number(w.recognitionConfidence ?? 0.8),
        Number(w.alignmentConfidence ?? 0.78),
        Number(w.audioClarity ?? 0.75),
        Number(w.vocalOverlap ?? 0.1),
        w.flags || [],
      ).tier;
      if (tier === 'HIGH') highConfidenceWords++;
      else if (tier === 'LOW') lowConfidenceWords++;
      else mediumConfidenceWords++;
    }
  }
  return {
    totalWords,
    highConfidenceWords,
    mediumConfidenceWords,
    lowConfidenceWords,
    uncertainWords,
    missingWords: Array.isArray(missingGaps) ? missingGaps.length : 0,
    misrecognizedWords,
    overlappingWords,
    uncertainBoundaries,
    missingVocalGaps: Array.isArray(missingGaps) ? missingGaps : [],
  };
}

// Standalone fast Stage-A Orthography & Diacritics Audit Endpoint
app.post('/api/audit-lyrics', (req, res) => {
  try {
    const { lyrics, lines, lang } = req.body || {};
    const entries: Array<{ lineIdx: number; rawText: string }> = Array.isArray(lines) && lines.length
      ? lines.map((l: any, k: number) => ({
          lineIdx: typeof l?.i === 'number' ? l.i : (typeof l?.index === 'number' ? l.index : k),
          rawText: typeof l === 'string' ? l : String(l?.text || ''),
        }))
      : String(lyrics || '').split(/\r?\n/).map((t, k) => ({ lineIdx: k, rawText: t }));

    const report = analyzeAndFixOrthography(entries.map(e => e.rawText), String(lang || 'auto'));
    const correctedLines: Record<number, string> = {};
    entries.forEach((e, k) => {
      const nextTxt = report.correctedLines[k];
      if (nextTxt && nextTxt.trim() !== e.rawText.trim()) {
        correctedLines[e.lineIdx] = nextTxt;
      }
    });
    const changes = report.changes.map(ch => ({
      ...ch,
      lineIdx: entries[ch.lineIdx]?.lineIdx ?? ch.lineIdx,
    }));

    return res.json({
      success: true,
      detectedLanguage: report.detectedLanguage,
      spellingFixCount: changes.length,
      changes,
      correctedLines,
      correctedText: report.correctedText,
    });
  } catch (err: any) {
    return res.status(200).json({
      success: false,
      reason: 'audit_error',
      message: (err?.message || String(err || '')).slice(0, 200),
    });
  }
});

// Dedicated AI Lyric Reformulation & Hard-Problem Diagnostic Endpoint
app.post('/api/reconcile-lyrics', async (req, res) => {
  try {
    const {
      lines,
      recognizedLines,
      vocalSegments,
      divergences,
      corrections,
      lang,
      durationSec,
      matchRatio,
      lineMatchRatios,
      stretchedLineIndices,
    } = req.body || {};

    if (!Array.isArray(lines) || !lines.length) {
      return res.status(200).json({ success: false, reason: 'missing_lines', reformulations: [], unresolvableProblems: [] });
    }

    const userLines = lines.map((l: any, idx: number) => ({
      lineIdx: typeof l?.lineIdx === 'number' ? l.lineIdx : (typeof l?.i === 'number' ? l.i : (typeof l?.index === 'number' ? l.index : idx)),
      text: String(l?.text || ''),
      start: Number(l?.start) || 0,
      end: Number(l?.end) || 0,
      confidence: typeof l?.confidence === 'number' ? l.confidence : undefined,
      matchRatio: typeof l?.matchRatio === 'number' ? l.matchRatio : undefined,
      flags: Array.isArray(l?.flags) ? l.flags : [],
      interlude: Boolean(l?.interlude),
    }));

    const result = await reconcileAndReformulateLyrics({
      ai,
      userLines,
      recognizedLines: Array.isArray(recognizedLines) ? recognizedLines : [],
      vocalSegments: Array.isArray(vocalSegments) ? vocalSegments : [],
      divergences: Array.isArray(divergences) ? divergences : [],
      corrections: Array.isArray(corrections) ? corrections : [],
      lang: String(lang || 'auto'),
      durationSec: Number(durationSec) || 0,
      matchRatio: typeof matchRatio === 'number' ? matchRatio : 1,
      lineMatchRatios: (lineMatchRatios && typeof lineMatchRatios === 'object') ? lineMatchRatios : {},
      stretchedLineIndices: Array.isArray(stretchedLineIndices) ? stretchedLineIndices : [],
    });

    return res.json(result);
  } catch (err: any) {
    return res.status(200).json({
      success: false,
      reason: 'reconcile_error',
      message: (err?.message || String(err || '')).slice(0, 300),
      reformulations: [],
      unresolvableProblems: [],
    });
  }
});

// Stage 4/5/6/7: Real-Time Streaming + Forced Alignment + Orthography Repair + Validation Pipeline
async function runVocalSyncPipeline(
  body: any,
  onProgress?: (evt: { event: string; payload: any }) => void,
) {
  const tPipeStart = Date.now();
  const { audioBase64: rawAudio, separatedVocalBase64: rawSep, lines: rawLinesInput, lang, vocalSegments, durationSec } = body || {};
  const audioBase64 = normalizeBase64Audio(rawAudio);
  if (audioBase64 === '__TOO_LARGE__') {
    return { success: false, statusCode: 413, reason: 'payload_too_large', message: 'Audio payload exceeds limit' };
  }
  if (!audioBase64) {
    return { success: false, statusCode: 400, reason: 'missing_audio', message: 'Missing or invalid audioBase64' };
  }
  const sepNorm = normalizeBase64Audio(rawSep);
  const separatedVocalBase64 = sepNorm === '__TOO_LARGE__' ? '' : sepNorm;
  const lines = Array.isArray(rawLinesInput)
    ? rawLinesInput.slice(0, MAX_ALIGN_LINES).map((l: any, idx: number) => ({
        i: typeof l?.i === 'number' ? l.i : (typeof l?.index === 'number' ? l.index : idx),
        text: String(l?.text || '').slice(0, 600),
        lockedStart: Number.isFinite(Number(l?.lockedStart)) ? Number(l.lockedStart) : undefined,
      }))
    : [];
  if (!lines.length) {
    return { success: false, statusCode: 400, reason: 'missing_lines', message: 'Missing lyric lines to align' };
  }

  const runWhisperAlignFallback = async (geminiErrReason?: string) => {
    try {
      const dtwRes = await alignLyricsWithWhisperDTW({
        audioBase64,
        separatedVocalBase64,
        lines,
        lang: lang || 'auto',
        vocalSegments: Array.isArray(vocalSegments) ? vocalSegments : [],
        onProgress: evt => {
          onProgress?.({ event: 'progress', payload: evt });
        },
      });
      const recLinesNorm = Array.isArray(dtwRes.recognizedLines) && dtwRes.recognizedLines.length
        ? normalizeKaraokeLines(dtwRes.recognizedLines, 0)
        : [];
      const userLinesForReconcile = lines.map((l: any, k: number) => {
        const li = typeof l?.i === 'number' ? l.i : (typeof l?.index === 'number' ? l.index : k);
        const wArr = dtwRes.wordTimes[li] || [];
        const ls = dtwRes.lineTimes[li] ?? (wArr[0]?.start ?? 0);
        const le = wArr.length ? wArr[wArr.length - 1].end : ls + 2;
        const meta = dtwRes.lineMeta[li] || {};
        return {
          lineIdx: li,
          text: dtwRes.correctedLines[li] || String(l?.text || ''),
          start: ls,
          end: le,
          confidence: meta.alignmentConfidence ?? 0.85,
          matchRatio: dtwRes.lineMatchRatios?.[li] ?? dtwRes.matchRatio,
          flags: Array.isArray(meta.flags) ? meta.flags : [],
          interlude: /^\[interlude/i.test(String(l?.text || '').trim()),
        };
      });
      onProgress?.({
        event: 'progress',
        payload: {
          stage: 6,
          step: 'reformulation',
          pct: 92,
          label: 'Diagnostic & validation finale voix-paroles…',
          matchedCount: dtwRes.matchedCount,
        },
      });
      const reconcile = await reconcileAndReformulateLyrics({
        ai,
        userLines: userLinesForReconcile,
        recognizedLines: recLinesNorm.map((rl: any) => ({
          text: rl.text,
          start: rl.start,
          end: rl.end,
          recognitionConfidence: rl.recognitionConfidence,
        })),
        vocalSegments: Array.isArray(vocalSegments) ? vocalSegments : [],
        divergences: dtwRes.divergences,
        corrections: dtwRes.corrections,
        lang: dtwRes.detectedLanguage !== 'auto' ? dtwRes.detectedLanguage : String(lang || 'auto'),
        durationSec: Number(durationSec) || 0,
        matchRatio: dtwRes.matchRatio,
        lineMatchRatios: dtwRes.lineMatchRatios,
        stretchedLineIndices: dtwRes.stretchedLineIndices,
      });

      if (dtwRes.success && Object.keys(dtwRes.lineTimes).length > 0) {
        const latencyMs = Date.now() - tPipeStart;
        return {
          success: true,
          source: 'neural_whisper_dtw',
          engine: dtwRes.engine,
          matchedCount: dtwRes.matchedCount,
          matchRatio: dtwRes.matchRatio,
          lineTimes: dtwRes.lineTimes,
          wordTimes: dtwRes.wordTimes,
          lineMeta: dtwRes.lineMeta,
          lineMatchRatios: dtwRes.lineMatchRatios,
          corrections: dtwRes.corrections,
          spellingFixCount: dtwRes.spellingFixCount,
          correctedLines: dtwRes.correctedLines,
          correctedText: dtwRes.correctedText,
          divergences: dtwRes.divergences,
          reformulations: reconcile.reformulations,
          unresolvableProblems: reconcile.unresolvableProblems,
          reconcileSummary: reconcile.summary,
          detectedLanguage: dtwRes.detectedLanguage,
          recognizedLines: recLinesNorm,
          recognizedTranscript: recLinesNorm.length ? dtwRes.recognizedTranscript : '',
          pipelineMetrics: {
            latencyMs,
            engine: dtwRes.engine,
            vocalMaskApplied: Boolean(separatedVocalBase64),
            pcmSnappedWords: Object.values(dtwRes.wordTimes).reduce((s, arr: any) => s + (Array.isArray(arr) ? arr.length : 0), 0),
          },
        };
      }
      return {
        success: false,
        reason: geminiErrReason || 'no_vocal_match',
        matchedCount: 0,
        matchRatio: 0,
        corrections: dtwRes.corrections,
        spellingFixCount: dtwRes.spellingFixCount,
        correctedLines: dtwRes.correctedLines,
        correctedText: dtwRes.correctedText,
        divergences: dtwRes.divergences,
        reformulations: reconcile.reformulations,
        unresolvableProblems: reconcile.unresolvableProblems,
        reconcileSummary: reconcile.summary,
        detectedLanguage: dtwRes.detectedLanguage,
        recognizedLines: recLinesNorm,
        recognizedTranscript: dtwRes.recognizedTranscript || '',
        requiresBilling: false,
      };
    } catch (wErr: any) {
      return {
        success: false,
        reason: 'alignment_error',
        requiresBilling: false,
        message: (wErr?.message || String(wErr || '')).slice(0, 300),
      };
    }
  };

  if (!ai) {
    return runWhisperAlignFallback();
  }

  try {
    onProgress?.({
      event: 'progress',
      payload: { stage: 1, step: 'orthography', pct: 12, label: 'Analyse orthographe & extraction vocale…' },
    });
    const cleanSegs = Array.isArray(vocalSegments)
      ? vocalSegments
          .slice(0, 48)
          .map((s: any) => `[${(Number(s?.start) || 0).toFixed(2)}..${(Number(s?.end) || 0).toFixed(2)}]`)
          .join(', ')
      : '';
    const segHint = cleanSegs ? `\nAcoustic vocal activity windows (seconds): ${cleanSegs}.` : '';

    const anchorHints = lines
      .filter((l: any) => typeof l.lockedStart === 'number')
      .map((l: any) => `#${l.i}@${l.lockedStart.toFixed(3)}s`)
      .join(', ');
    const anchorNote = anchorHints ? `\nPre-calibrated user anchor hints (preserve closely unless clearly off): ${anchorHints}.` : '';

    const prompt = `You are a singing-aware forced-alignment phonetician and lyric validator executing Stages 4-6.
Analyze BOTH the original mix reference${separatedVocalBase64 ? ' AND the center-isolated vocal stem provided' : ''}. Language hint: ${lang || 'auto'}.${segHint}${anchorNote}
Ordered list of lyric lines to align:
${JSON.stringify(lines.map((l: any) => ({ i: l.i, text: l.text })), null, 2)}

CRITICAL SINGING-AWARE ALIGNMENT & VALIDATION RULES:
- Distinguish actual SINGING performance (sustained vowels, vibrato, melisma, vocal onsets) from ordinary speech or musical beats.
- NEVER divide line duration equally among words, NEVER estimate blindly from character length, and NEVER snap onto accompaniment beats instead of vocal attacks.
- For Chinese, Japanese, and Korean, output individual Chinese character / kana mora / Hangul syllable boundaries accurately.
- Preserve silent pauses and breath gaps cleanly between lines and words.
- Stage 6 Validation: Compare provided lyrics honestly against singing audio and flag any of:
  "uncertain_word", "missing_word", "misrecognized_word", "overlapping_vocals", "uncertain_boundary".`;

    const contentParts: any[] = [
      {
        inlineData: {
          mimeType: 'audio/wav',
          data: audioBase64,
        },
      },
    ];
    if (separatedVocalBase64) {
      contentParts.push({
        inlineData: {
          mimeType: 'audio/wav',
          data: separatedVocalBase64,
        },
      });
    }
    contentParts.push({ text: prompt });

    const pcmTask = isolateVocalsPcm16k(audioBase64, separatedVocalBase64, true).catch(() => new Float32Array(0));

    const response = await withApiTimeout(
      ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: contentParts,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              alignments: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    index: { type: Type.INTEGER },
                    start: { type: Type.NUMBER },
                    end: { type: Type.NUMBER },
                    speaker: { type: Type.STRING },
                    recognitionConfidence: { type: Type.NUMBER },
                    alignmentConfidence: { type: Type.NUMBER },
                    flags: { type: Type.ARRAY, items: { type: Type.STRING } },
                    validationNote: { type: Type.STRING },
                    words: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          text: { type: Type.STRING },
                          start: { type: Type.NUMBER },
                          end: { type: Type.NUMBER },
                          recognitionConfidence: { type: Type.NUMBER },
                          alignmentConfidence: { type: Type.NUMBER },
                          speaker: { type: Type.STRING },
                          flags: { type: Type.ARRAY, items: { type: Type.STRING } },
                        },
                        required: ['text', 'start', 'end'],
                      },
                    },
                  },
                  required: ['index', 'start', 'end'],
                },
              },
            },
            required: ['alignments'],
          },
        },
      }),
      42000,
      'gemini_align_vocals',
    );

    const parsed = JSON.parse(response.text || '{}');
    const lineTimes: Record<number, number> = {};
    const wordTimes: Record<number, any[]> = {};
    const lineMeta: Record<number, any> = {};
    let pcmSnappedWords = 0;

    if (parsed.alignments && Array.isArray(parsed.alignments)) {
      const sorted = parsed.alignments.slice().sort((a: any, b: any) => (a.index ?? 0) - (b.index ?? 0));
      const normalized = normalizeKaraokeLines(
        sorted.map((item: any) => ({
          text: (lines.find((l: any) => l.i === item.index || l.index === item.index)?.text) || (item.words || []).map((w: any) => w.text).join(' '),
          start: item.start,
          end: item.end,
          speaker: item.speaker,
          recognitionConfidence: item.recognitionConfidence,
          alignmentConfidence: item.alignmentConfidence,
          flags: item.flags,
          validationNote: item.validationNote,
          words: item.words,
        })),
      );
      sorted.forEach((item: any, idx: number) => {
        if (typeof item.index === 'number' && typeof item.start === 'number' && normalized[idx]) {
          lineTimes[item.index] = normalized[idx].start;
          wordTimes[item.index] = normalized[idx].words;
          lineMeta[item.index] = {
            speaker: normalized[idx].speaker,
            recognitionConfidence: normalized[idx].recognitionConfidence,
            alignmentConfidence: normalized[idx].alignmentConfidence,
            flags: normalized[idx].flags,
            validationNote: normalized[idx].validationNote,
          };
        }
      });

      // Refine returned word & line boundaries directly against 16kHz isolated vocal PCM (10ms parabolic snap) while preserving lockedStart
      const pcm = await pcmTask;
      if (pcm.length > 1600) {
        const clipDur = Math.max(Number(durationSec) || 0, pcm.length / 16000);
        const flatWords: Array<{ text: string; start: number; end: number; conf: number; clarity: number; lineIdx: number; wordIdx: number; lockOffset?: number }> = [];
        const lineKeys = Object.keys(wordTimes).map(Number).filter(n => Number.isFinite(n)).sort((a, b) => a - b);
        for (const li of lineKeys) {
          const lnCfg = lines.find((l: any) => l.i === li);
          const lockedS = lnCfg && typeof lnCfg.lockedStart === 'number' ? lnCfg.lockedStart : undefined;
          const wArr = wordTimes[li] || [];
          const origFirstS = wArr.length ? Number(wArr[0].start) : lineTimes[li];
          const lockDelta = (lockedS != null && Number.isFinite(origFirstS)) ? (lockedS - origFirstS) : 0;
          wArr.forEach((w: any, wi: number) => {
            const ws = lockedS != null ? Math.max(0, Number(w.start) + lockDelta) : Number(w.start);
            const we = lockedS != null ? Math.max(ws + 0.03, Number(w.end) + lockDelta) : Number(w.end);
            flatWords.push({
              text: String(w.text || ''),
              start: ws,
              end: we,
              conf: Number(w.recognitionConfidence) || 0.88,
              clarity: Number(w.audioClarity) || 0.84,
              lineIdx: li,
              wordIdx: wi,
              lockOffset: (lockedS != null && wi === 0) ? lockedS : undefined,
            });
          });
        }
        if (flatWords.length) {
          const snapped = snapWordBoundariesToPcm16k(flatWords, pcm, clipDur, 16000);
          pcmSnappedWords = snapped.length;
          snapped.forEach((sw, si) => {
            const ref = flatWords[si];
            const arr = wordTimes[ref.lineIdx];
            if (!arr || !arr[ref.wordIdx]) return;
            const finalS = ref.lockOffset != null ? ref.lockOffset : sw.start;
            const finalE = Math.max(finalS + 0.03, sw.end);
            arr[ref.wordIdx].start = +finalS.toFixed(3);
            arr[ref.wordIdx].end = +finalE.toFixed(3);
            arr[ref.wordIdx].alignmentConfidence = Math.max(Number(arr[ref.wordIdx].alignmentConfidence) || 0.82, sw.alignConf);
            arr[ref.wordIdx].chars = buildCharTimingsServer(arr[ref.wordIdx].text, finalS, finalE);
          });
          for (const li of lineKeys) {
            const arr = wordTimes[li];
            if (arr && arr.length) {
              const lnCfg = lines.find((l: any) => l.i === li);
              lineTimes[li] = lnCfg && typeof lnCfg.lockedStart === 'number' ? +lnCfg.lockedStart.toFixed(3) : arr[0].start;
            }
          }
        }
      }
    }

    const nonInterludeLines = lines.filter((l: any) => !/^\[interlude/i.test(String(l.text || '').trim()));
    if (nonInterludeLines.length >= 2 && Object.keys(lineTimes).length < Math.max(1, Math.floor(nonInterludeLines.length * 0.4))) {
      return runWhisperAlignFallback('insufficient_gemini_coverage');
    }

    const preAudit = analyzeAndFixOrthography(lines.map((l: any) => String(l?.text || '')), String(lang || 'auto'));
    const correctedLines: Record<number, string> = {};
    lines.forEach((l: any, k: number) => {
      const li = typeof l?.i === 'number' ? l.i : (typeof l?.index === 'number' ? l.index : k);
      const nextTxt = preAudit.correctedLines[k];
      if (nextTxt && nextTxt.trim() !== String(l?.text || '').trim()) {
        correctedLines[li] = nextTxt;
      }
    });
    const corrections = preAudit.changes.map(ch => ({
      ...ch,
      lineIdx: (typeof lines[ch.lineIdx]?.i === 'number' ? lines[ch.lineIdx].i : ch.lineIdx),
    }));

    // Build diagnostic & reformulation pass comparing Gemini Cloud word alignment flags vs original lines
    const userLinesGem = lines.map((l: any, k: number) => {
      const li = typeof l?.i === 'number' ? l.i : (typeof l?.index === 'number' ? l.index : k);
      const wArr = wordTimes[li] || [];
      const ls = lineTimes[li] ?? (wArr[0]?.start ?? 0);
      const le = wArr.length ? wArr[wArr.length - 1].end : ls + 2;
      const meta = lineMeta[li] || {};
      return {
        lineIdx: li,
        text: correctedLines[li] || String(l?.text || ''),
        start: ls,
        end: le,
        confidence: meta.alignmentConfidence ?? 0.88,
        matchRatio: (meta.flags || []).includes('misrecognized_word') ? 0.3 : 1,
        flags: Array.isArray(meta.flags) ? meta.flags : [],
        interlude: /^\[interlude/i.test(String(l?.text || '').trim()),
      };
    });
    onProgress?.({
      event: 'progress',
      payload: {
        stage: 5,
        step: 'moment_refinement',
        pct: 76,
        label: 'Alignement vocal confirmé — coordination instant par instant…',
        partialLineTimes: lineTimes,
        partialWordTimes: wordTimes,
      },
    });

    const gemRecLines = (parsed.alignments || []).map((a: any) => ({
      text: (a.words || []).map((w: any) => w.text).join(' ').trim(),
      start: Number(a.start) || 0,
      end: Number(a.end) || 0,
      recognitionConfidence: Number(a.recognitionConfidence) || 0.88,
    })).filter((r: any) => r.text);
    onProgress?.({
      event: 'progress',
      payload: { stage: 6, step: 'reformulation', pct: 92, label: 'Diagnostic & validation finale voix-paroles…' },
    });
    const reconcile = await reconcileAndReformulateLyrics({
      ai,
      userLines: userLinesGem,
      recognizedLines: gemRecLines,
      vocalSegments: Array.isArray(vocalSegments) ? vocalSegments : [],
      divergences: [],
      corrections,
      lang: preAudit.detectedLanguage !== 'auto' ? preAudit.detectedLanguage : String(lang || 'auto'),
      durationSec: Number(durationSec) || 0,
      matchRatio: 1,
    });

    const latencyMs = Date.now() - tPipeStart;
    return {
      success: true,
      source: 'gemini_cloud',
      engine: pcmSnappedWords > 0 ? 'gemini-4-hydrogen+16k-vocal-mask' : 'gemini-4-hydrogen',
      lineTimes,
      wordTimes,
      lineMeta,
      corrections,
      spellingFixCount: corrections.length,
      correctedLines,
      correctedText: preAudit.correctedText,
      reformulations: reconcile.reformulations,
      unresolvableProblems: reconcile.unresolvableProblems,
      reconcileSummary: reconcile.summary,
      recognizedLines: gemRecLines,
      detectedLanguage: preAudit.detectedLanguage,
      pipelineMetrics: {
        latencyMs,
        engine: pcmSnappedWords > 0 ? 'gemini-4-hydrogen+16k-vocal-mask' : 'gemini-4-hydrogen',
        vocalMaskApplied: Boolean(separatedVocalBase64),
        pcmSnappedWords,
      },
    };
  } catch (err: any) {
    const msg = err?.message || String(err || '');
    const isBilling = msg.includes('billing') || msg.includes('free tier') || err?.status === 'PERMISSION_DENIED' || err?.code === 403;
    return runWhisperAlignFallback(isBilling ? 'billing_fallback_whisper' : 'alignment_fallback_whisper');
  }
}

app.post('/api/align-vocals', async (req, res) => {
  try {
    const result: any = await runVocalSyncPipeline(req.body);
    if (result && !result.success && result.statusCode) {
      return res.status(result.statusCode).json(result);
    }
    return res.status(200).json(result);
  } catch (err: any) {
    return res.status(200).json({
      success: false,
      reason: 'alignment_error',
      requiresBilling: false,
      message: (err?.message || String(err || '')).slice(0, 300),
    });
  }
});

// Real-Time SSE Streaming Forced Alignment for SYNCRO VOIX ET PAROLE
app.post('/api/align-vocals/stream', async (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  let closed = false;
  res.on('close', () => { if (!res.writableEnded) closed = true; });

  try {
    const result = await runVocalSyncPipeline(req.body, evt => {
      if (closed) return;
      sendSseEvent(res, evt.event, evt.payload || {});
    });
    if (!closed) {
      if (result && result.success) {
        sendSseEvent(res, 'result', result);
      } else {
        sendSseEvent(res, 'error', result || { success: false, reason: 'alignment_error' });
      }
      res.end();
    }
  } catch (err: any) {
    if (!closed) {
      sendSseEvent(res, 'error', {
        success: false,
        reason: 'alignment_error',
        requiresBilling: false,
        message: (err?.message || String(err || '')).slice(0, 300),
      });
      res.end();
    }
  }
});

function parseTranscriptLinesForRecovery(
  transcript: string,
  vocalSegments: Array<{ start: number; end: number }> = [],
  chunkDurationSec = 30,
  offsetSec = 0,
  hintLang = 'auto',
) {
  const rawLines = String(transcript || '')
    .split(/\r?\n/)
    .map(s => s.replace(/^\s*(?:\[\d{1,2}:\d{2}(?:\.\d+)?\]\s*)+/, '').trim())
    .filter(s => s && !/^\[?(?:INSTRUMENTAL|UNCLEAR)\]?$/i.test(s));
  if (!rawLines.length) return [];

  const segs = Array.isArray(vocalSegments) && vocalSegments.length
    ? vocalSegments.filter(s => Number.isFinite(Number(s?.start)) && Number.isFinite(Number(s?.end)) && Number(s.end) > Number(s.start))
    : [];
  const totalSpan = Math.max(2, Number(chunkDurationSec) || 30);
  const segSpanStart = segs.length ? Math.max(0, Number(segs[0].start) - offsetSec) : 0;
  const segSpanEnd = segs.length ? Math.max(segSpanStart + 1.5, Number(segs[segs.length - 1].end) - offsetSec) : totalSpan;
  const effectiveSpan = Math.max(2, segSpanEnd - segSpanStart);
  const out: any[] = [];
  let prevEnd = 0;

  rawLines.forEach((lineText, i) => {
    let speaker = 'Lead';
    let cleanText = lineText;
    const spMatch = cleanText.match(/^\[?(Lead|Singer\s*\d+|Backing|Harmony|Speaker)\s*:\s*\]?\s*(.+)$/i);
    if (spMatch) {
      speaker = spMatch[1].trim();
      cleanText = spMatch[2].trim();
    }
    const useDirectSeg = segs.length > 0 && rawLines.length <= segs.length;
    const seg = useDirectSeg ? segs[i] : null;
    const propStart = segSpanStart + (i / rawLines.length) * effectiveSpan;
    const propEnd = segSpanStart + ((i + 1) / rawLines.length) * effectiveSpan;
    const startRel = Math.max(
      prevEnd,
      seg ? Math.max(0, Number(seg.start) - offsetSec) : propStart,
    );
    const endRel = Math.max(
      startRel + 0.35,
      seg ? Math.max(startRel + 0.35, Number(seg.end) - offsetSec) : propEnd,
    );
    prevEnd = endRel;
    out.push({
      text: cleanText,
      start: +startRel.toFixed(3),
      end: +endRel.toFixed(3),
      section: 'verse',
      vocalType: 'singing',
      language: hintLang && hintLang !== 'auto' && hintLang !== 'multi' ? hintLang : '',
      speaker,
      recognitionConfidence: 0.88,
      alignmentConfidence: 0.72,
      flags: ['uncertain_boundary'],
      words: [],
    });
  });
  return out;
}

function sanitizeLearnedGlossary(raw: unknown): LearnedGlossaryHint | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const cleanBucket = (arr: unknown): string[] => {
    if (!Array.isArray(arr)) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of arr) {
      const s = String(item || '')
        .replace(/[\r\n\t<>]+/g, ' ')
        .trim()
        .slice(0, 48);
      if (s.length >= 2 && !seen.has(s)) {
        seen.add(s);
        out.push(s);
        if (out.length >= 28) break;
      }
    }
    return out;
  };
  const fr = cleanBucket(r.fr);
  const zh = cleanBucket(r.zh);
  const en = cleanBucket(r.en);
  const custom = cleanBucket(r.custom);
  if (!fr.length && !zh.length && !en.length && !custom.length) return undefined;
  return { fr, zh, en, custom };
}

function formatLearnedGlossaryPrompt(glossary?: LearnedGlossaryHint): string {
  if (!glossary) return '';
  const parts: string[] = [];
  if (glossary.fr?.length) parts.push(`French (${glossary.fr.join(', ')})`);
  if (glossary.zh?.length) parts.push(`Chinese (${glossary.zh.join(', ')})`);
  if (glossary.en?.length) parts.push(`English (${glossary.en.join(', ')})`);
  if (glossary.custom?.length) parts.push(`Custom (${glossary.custom.join(', ')})`);
  if (!parts.length) return '';
  return `\nUSER-LEARNED TRILINGUAL LEXICON (prefer these exact spellings/characters when acoustically matching): ${parts.join(' | ')}.`;
}

async function runWhisperFallbackPipeline(
  body: any,
  onProgress?: (evt: { stage: number; event: string; payload?: any }) => void,
) {
  const {
    audioBase64,
    separatedVocalBase64,
    lang,
    chunkStartSec,
    chunkDurationSec,
    duration,
    qualityConditions,
    learnedGlossary: rawGlossary,
  } = body || {};

  const offsetSec = Math.max(0, Number(chunkStartSec) || 0);
  const winDur = Math.max(1, Number(chunkDurationSec) || Number(duration) || 30);
  const learnedGlossary = sanitizeLearnedGlossary(rawGlossary);

  const wRes = await transcribeWithWhisper({
    audioBase64,
    separatedVocalBase64,
    lang: lang || 'auto',
    chunkStartSec: offsetSec,
    chunkDurationSec: winDur,
    qualityConditions: qualityConditions || {},
    learnedGlossary,
    onProgress,
  });

  onProgress?.({ stage: 4, event: 'stage', payload: { label: 'aligning' } });

  // wRes.lines already have offsetSec applied by buildKaraokeLinesFromWhisperChunks — pass 0 to avoid double shift
  const lines = normalizeKaraokeLines(wRes.lines, 0);
  const validationSummary = summarizeValidation(lines, []);

  return {
    success: true,
    engine: 'neural_whisper',
    needsClientAcousticAlign: false,
    audioType: wRes.audioType,
    language: wRes.language,
    detectedLanguages: wRes.detectedLanguages,
    detectedSpeakers: wRes.detectedSpeakers,
    hasBackingVocals: wRes.hasBackingVocals,
    hasUnclearSections: wRes.hasUnclearSections,
    hasInstrumentalSections: wRes.hasInstrumentalSections,
    hasRepeatedChorus: wRes.hasRepeatedChorus,
    title: '',
    artist: '',
    isInstrumental: wRes.isInstrumental,
    sections: [],
    validationSummary,
    pipelineModels: {
      separation: separatedVocalBase64 ? 'client_mid_side+ffmpeg_vocal_stem' : 'ffmpeg_vocal_bandpass_stem',
      transcription: 'whisper-base-q8',
      forcedAlignment: 'whisper_word_timestamps+10ms_viterbi',
    },
    lines,
  };
}

async function runSingingTranscriptionPipeline(
  body: any,
  onProgress?: (evt: { stage: number; event: string; payload?: any }) => void,
) {
  const {
    audioBase64: rawAudio,
    separatedVocalBase64: rawSep,
    lang,
    audioFormat,
    duration,
    sampleRate,
    chunkStartSec,
    chunkDurationSec,
    preprocessingSummary,
    qualityConditions,
    vocalSegments,
    learnedGlossary: rawGlossary,
    previousLinesTail,
  } = body || {};

  const audioBase64 = normalizeBase64Audio(rawAudio);
  if (audioBase64 === '__TOO_LARGE__') {
    return { success: false, statusCode: 413, reason: 'payload_too_large', message: 'Audio payload exceeds limit' };
  }
  if (!audioBase64) {
    return { success: false, statusCode: 400, reason: 'missing_audio', message: 'Missing or invalid audioBase64' };
  }
  const sepNorm = normalizeBase64Audio(rawSep);
  const separatedVocalBase64 = sepNorm === '__TOO_LARGE__' ? '' : sepNorm;
  const qCond = qualityConditions || preprocessingSummary?.qualityConditions || {};
  const learnedGlossary = sanitizeLearnedGlossary(rawGlossary);
  const cleanBody = { ...body, audioBase64, separatedVocalBase64, qualityConditions: qCond, learnedGlossary };

  // If Cloud Gemini is unconfigured, run self-hosted Neural Whisper + FFmpeg Vocal Isolation directly
  if (!ai) {
    return runWhisperFallbackPipeline(cleanBody, onProgress);
  }

  const offsetSec = Math.max(0, Number(chunkStartSec) || 0);
  const winDur = Math.max(1, Number(chunkDurationSec) || Number(duration) || 30);
  const cleanSegments = Array.isArray(vocalSegments)
    ? vocalSegments
        .slice(0, 48)
        .map((s: any) => ({
          start: +(Math.max(0, (Number(s?.start) || 0) - offsetSec)).toFixed(2),
          end: +(Math.max(0.2, (Number(s?.end) || 0) - offsetSec)).toFixed(2),
        }))
        .filter((s: any) => s.end > s.start)
    : [];
  const prevTailLines = Array.isArray(previousLinesTail)
    ? previousLinesTail.slice(-3).map((s: any) => String(s || '').trim()).filter(Boolean)
    : [];
  const prevTailPrompt = prevTailLines.length
    ? `\nContinuation context (immediately preceding lines already captured — avoid duplicating unless genuinely repeated in the music): ${prevTailLines.join(' / ')}`
    : '';
  const glossaryPrompt = formatLearnedGlossaryPrompt(learnedGlossary);

  // Stage 3: Dedicated multilingual singing & clip speech recognition pass (gemini-3.5-transcribe)
  onProgress?.({ stage: 3, event: 'stage', payload: { label: 'transcribing' } });
  let vocalTranscript = '';
  try {
    const segHint = cleanSegments.length
      ? `\nDetected acoustic vocal windows in this clip (relative seconds): ${cleanSegments.slice(0, 18).map((s: any) => `${s.start}-${s.end}`).join(', ')}.`
      : '';
    const qNote =
      qCond?.isNoisy || qCond?.isReverberated || qCond?.hasOverlappingSingers || qCond?.isDistorted
        ? `\nAcoustic conditions: ${[
            qCond.isNoisy ? 'background_noise' : '',
            qCond.isReverberated ? 'heavy_reverb' : '',
            qCond.hasOverlappingSingers ? 'overlapping_harmonies' : '',
            qCond.isDistorted ? 'clipped_mix' : '',
          ]
            .filter(Boolean)
            .join(', ')}.`
        : '';
    const transcribeParts: any[] = [
      {
        inlineData: {
          mimeType: 'audio/wav',
          data: separatedVocalBase64 || audioBase64,
        },
      },
      {
        text: `Listen carefully to this audio recording as a specialized multilingual SINGING, RAP & CLIP-PERFORMANCE speech recognition model (format: ${audioFormat || 'audio'}, original sample rate: ${sampleRate || 'unknown'}Hz, window duration: ${winDur}s${separatedVocalBase64 ? ', vocal-enhanced stem provided' : ''}).${segHint}${qNote}${glossaryPrompt}${prevTailPrompt}
1. Process actual SINGING voices (sustained vowels, vibrato, melisma, high belting, rap) AND live clip dialogue / intros / outros seamlessly.
2. Output EVERY sung or spoken phrase verbatim on its own line in its EXACT original language & native script — with highest mastery in **French (fr)**, **Chinese Simplified / Traditional (zh-Hans / zh-Hant)**, and **English (en)**, plus multilingual code-switching (hint: ${lang && lang !== 'auto' && lang !== 'multi' ? lang : 'auto-detect multilingual & code-switching'}). NEVER translate lyrics.
3. FRENCH PRECISION (fr): Keep all elisions & apostrophes (j'ai, j'étais, j'aurais, t'aime, qu'on, c'est, l'ombre, d'un, jusqu'à, d'abord), mandatory accents & ligatures (é, è, ê, ë, à, â, ç, ù, û, î, ï, ô, œ), and resolve sung liaisons & homophones cleanly using sentence meaning (et/est, ces/ses/c'est/s'est, son/sont, on/ont, sans/s'en, où/ou).
4. CHINESE PRECISION (简体中文 / 繁體中文): Output pure continuous Hanzi with ZERO spaces between Chinese characters; resolve tonal & poetic homophones from lyric semantics (在/再, 的/得/地, 他/她/它, 做/作, 像/象, 心/星, 已/以, 那/哪, 象/像); stay consistent in Simplified or Traditional.${lang === 'zh-Hans' ? ' Strictly output Simplified Chinese (简体中文).' : lang === 'zh-Hant' ? ' Strictly output Traditional Chinese (繁體中文).' : ''}
5. ENGLISH PRECISION (en): Preserve natural singing contractions & reductions faithfully (I'm, don't, won't, 'cause, gonna, wanna, runnin') without inventing syllables during melismas.
6. CODE-SWITCHING: Preserve seamless transitions between Chinese, French, and English within the same song or same phrase accurately.
7. Mark pure non-vocal instrumental passages as [INSTRUMENTAL]. If a phrase is genuinely masked/inaudible, mark [UNCLEAR] instead of fabricating words.`,
      },
    ];
    const transcribeResp = await withTransientRetry(() =>
      withApiTimeout(
        ai!.models.generateContent({
          model: 'gemini-3.5-transcribe',
          contents: transcribeParts,
        }),
        38000,
        'gemini_transcribe_vocals',
      ),
      1,
    );
    vocalTranscript = String(transcribeResp.text || '').trim();
    if (vocalTranscript) {
      const previewLines = vocalTranscript
        .split(/\r?\n/)
        .map(s => s.trim())
        .filter(Boolean);
      onProgress?.({
        stage: 3,
        event: 'transcript_preview',
        payload: { transcript: vocalTranscript, previewLines, offsetSec },
      });
    }
  } catch (tErr: any) {
    const tMsg = tErr?.message || String(tErr || '');
    if (tMsg.includes('billing') || tMsg.includes('free tier') || errIsPermissionDenied(tErr)) {
      return runWhisperFallbackPipeline(cleanBody, onProgress);
    }
  }

  // Stage 4 & Stage 6: Singing & Lip-Sync Forced Alignment (gemini-4-hydrogen with ThinkingLevel.LOW for fast, tight sync)
  onProgress?.({ stage: 4, event: 'stage', payload: { label: 'aligning' } });
  const stage1Hint = preprocessingSummary
    ? `\nStage 1-2 acoustic map: sampleRate=${preprocessingSummary.sampleRate || sampleRate}Hz, silenceCount=${preprocessingSummary.silenceCount ?? 0}, vocalSegments=${preprocessingSummary.vocalPhraseCount ?? cleanSegments.length}, instrumentalGaps=${preprocessingSummary.instrumentalGapCount ?? 0}.`
    : '';
  const segAnchorText = cleanSegments.length
    ? `\nAcoustic vocal intervals (rel sec): ${cleanSegments.slice(0, 24).map((s: any) => `[${s.start}..${s.end}]`).join(', ')}.`
    : '';
  const alignPrompt = `You are a multilingual singing-and-lip-sync forced-alignment phonetician executing Stages 4-6 for sub-25ms subtitle lock.
Analyze the original mix${separatedVocalBase64 ? ' AND center-vocal stem' : ''}.${vocalTranscript ? `\n\nStage 3 verbatim singing/clip transcript (verify French/Chinese/English orthography, resolve homophones against audio, and align every token to exact vocal onset & mouth closure):\n${vocalTranscript}\n` : ''}${stage1Hint}${segAnchorText}${glossaryPrompt}${prevTailPrompt}
Preserve timeline starting at 0.000s of this audio window (${winDur}s total). CRITICAL SYNC RULES:
- Set "start" to the exact millisecond the singer/performer opens articulation (consonant plosive / vowel onset), NEVER early inside instrumental intro.
- Set "end" to the exact millisecond vocal phonation releases / mouth closes — NEVER stretch "end" through trailing silence or instrumental breaks!
Output strict structured JSON:
1. "audioType": "singing" | "speech" | "instrumental" | "combination".
2. "language": primary BCP-47 code ("fr","zh-Hans","zh-Hant","en","multi", or other BCP-47 / "instrumental"). Hint: ${lang || 'auto'}.
3. "detectedLanguages": array of ALL distinct BCP-47 languages sung/spoken in order of prevalence (e.g. ["fr","en"], ["zh-Hans","en"]).
4. "detectedSpeakers": array of active performers (e.g. ["Lead"], ["Lead","Backing"]).
5. "hasBackingVocals", "hasUnclearSections", "hasInstrumentalSections", "hasRepeatedChorus": booleans.
6. "sections": ordered sections { "type", "label", "start", "end", "isRepeat" }.
7. "missingVocalGaps": array of { "start", "end", "reason" } only when audible singing cannot be deciphered.
8. "lines": chronological array covering EVERY sung line, speech phrase, or instrumental break:
   - "text": Exact verbatim lyric in original script (accurate French elisions/accents, continuous Hanzi with ZERO spaces, natural English contractions), "[INSTRUMENTAL]", or "[Unclear vocal]".
   - "start" & "end": Exact vocal onset & mouth-closure release timestamps in seconds (3 decimals) aligned to real singing attacks & decay (never evenly guessed, never stretched across rests).
   - "section", "vocalType", "language", "speaker", "recognitionConfidence" (0..1), "alignmentConfidence" (0..1), "flags", "validationNote", "isRepeatedChorus", "backingText", "unclear".
   - "words": aligned tokens (for Chinese output EVERY individual Hanzi character as a token; for French/English preserve contractions like "j'ai" or "don't" cleanly): { "text", "start", "end", "recognitionConfidence", "alignmentConfidence", "speaker", "flags" }.
9. "title" & "artist": only if clearly identified, else "".`;

  const alignContents: any[] = [
    {
      inlineData: {
        mimeType: 'audio/wav',
        data: audioBase64,
      },
    },
  ];
  if (separatedVocalBase64) {
    alignContents.push({
      inlineData: {
        mimeType: 'audio/wav',
        data: separatedVocalBase64,
      },
    });
  }
  alignContents.push({ text: alignPrompt });

  let parsed: any = null;
  let usedStageARecovery = false;
  try {
    const response = await withTransientRetry(() =>
      withApiTimeout(
        ai!.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: alignContents,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                audioType: { type: Type.STRING },
                language: { type: Type.STRING },
                detectedLanguages: { type: Type.ARRAY, items: { type: Type.STRING } },
                detectedSpeakers: { type: Type.ARRAY, items: { type: Type.STRING } },
                hasBackingVocals: { type: Type.BOOLEAN },
                hasUnclearSections: { type: Type.BOOLEAN },
                hasInstrumentalSections: { type: Type.BOOLEAN },
                hasRepeatedChorus: { type: Type.BOOLEAN },
                title: { type: Type.STRING },
                artist: { type: Type.STRING },
                isInstrumental: { type: Type.BOOLEAN },
                missingVocalGaps: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      start: { type: Type.NUMBER },
                      end: { type: Type.NUMBER },
                      reason: { type: Type.STRING },
                    },
                    required: ['start', 'end'],
                  },
                },
                sections: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      type: { type: Type.STRING },
                      label: { type: Type.STRING },
                      start: { type: Type.NUMBER },
                      end: { type: Type.NUMBER },
                      isRepeat: { type: Type.BOOLEAN },
                    },
                    required: ['type', 'start', 'end'],
                  },
                },
                lines: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      text: { type: Type.STRING },
                      start: { type: Type.NUMBER },
                      end: { type: Type.NUMBER },
                      section: { type: Type.STRING },
                      vocalType: { type: Type.STRING },
                      language: { type: Type.STRING },
                      speaker: { type: Type.STRING },
                      recognitionConfidence: { type: Type.NUMBER },
                      alignmentConfidence: { type: Type.NUMBER },
                      flags: { type: Type.ARRAY, items: { type: Type.STRING } },
                      validationNote: { type: Type.STRING },
                      isRepeatedChorus: { type: Type.BOOLEAN },
                      backingText: { type: Type.STRING },
                      unclear: { type: Type.BOOLEAN },
                      words: {
                        type: Type.ARRAY,
                        items: {
                          type: Type.OBJECT,
                          properties: {
                            text: { type: Type.STRING },
                            start: { type: Type.NUMBER },
                            end: { type: Type.NUMBER },
                            recognitionConfidence: { type: Type.NUMBER },
                            alignmentConfidence: { type: Type.NUMBER },
                            speaker: { type: Type.STRING },
                            flags: { type: Type.ARRAY, items: { type: Type.STRING } },
                          },
                          required: ['text', 'start', 'end'],
                        },
                      },
                    },
                    required: ['text', 'start', 'end', 'words'],
                  },
                },
              },
              required: ['audioType', 'language', 'lines'],
            },
          },
        }),
        45000,
        'gemini_transcribe_align',
      ),
      1,
    );
    parsed = JSON.parse(response.text || '{}');
  } catch (alignErr: any) {
    const aMsg = alignErr?.message || String(alignErr || '');
    if (aMsg.includes('billing') || aMsg.includes('free tier') || errIsPermissionDenied(alignErr)) {
      return runWhisperFallbackPipeline(cleanBody, onProgress);
    }
    if (vocalTranscript) {
      const recovered = parseTranscriptLinesForRecovery(vocalTranscript, cleanSegments, winDur, offsetSec, lang);
      if (recovered.length) {
        usedStageARecovery = true;
        parsed = {
          audioType: 'singing',
          language: lang && lang !== 'auto' ? lang : 'auto',
          lines: recovered,
        };
      }
    }
    if (!parsed) {
      return runWhisperFallbackPipeline(cleanBody, onProgress);
    }
  }

  let rawLines = Array.isArray(parsed?.lines) ? parsed.lines : [];
  if (!rawLines.length && !parsed?.isInstrumental) {
    if (vocalTranscript) {
      const recovered = parseTranscriptLinesForRecovery(vocalTranscript, cleanSegments, winDur, offsetSec, lang);
      if (recovered.length) {
        usedStageARecovery = true;
        rawLines = recovered;
      }
    }
    if (!rawLines.length) {
      return runWhisperFallbackPipeline(cleanBody, onProgress);
    }
  }

  const normalizedLines = normalizeKaraokeLines(rawLines, offsetSec);
  const postRes = postProcessTranscribedLines({
    lines: normalizedLines,
    langHint: String(lang || 'auto'),
    declaredLanguage: String(parsed?.language || 'auto'),
    declaredLanguages: Array.isArray(parsed?.detectedLanguages) ? parsed.detectedLanguages : [],
    qualityConditions: qCond,
    learnedGlossary,
  });
  const lines = postRes.lines;

  const missingVocalGaps = Array.isArray(parsed?.missingVocalGaps)
    ? parsed.missingVocalGaps.map((g: any) => ({
        start: +(Math.max(0, (Number(g?.start) || 0) + offsetSec)).toFixed(3),
        end: +(Math.max(0.1, (Number(g?.end) || 0) + offsetSec)).toFixed(3),
        reason: String(g?.reason || 'unintelligible_or_missing_vocal').slice(0, 120),
      }))
    : [];
  const sections = Array.isArray(parsed?.sections)
    ? parsed.sections.map((sec: any) => ({
        type: String(sec?.type || 'other').toLowerCase(),
        label: String(sec?.label || sec?.type || ''),
        start: +(Math.max(0, (Number(sec?.start) || 0) + offsetSec)).toFixed(3),
        end: +(Math.max(0.1, (Number(sec?.end) || 0) + offsetSec)).toFixed(3),
        isRepeat: Boolean(sec?.isRepeat),
      }))
    : [];
  const detectedLanguages = postRes.detectedLanguages.length
    ? postRes.detectedLanguages
    : (parsed?.language && parsed.language !== 'auto' && parsed.language !== 'instrumental' ? [parsed.language] : []);
  const speakerSet = new Set<string>(Array.isArray(parsed?.detectedSpeakers) ? parsed.detectedSpeakers.filter(Boolean) : []);
  lines.forEach((ln: any) => {
    if (ln.speaker && ln.speaker !== 'Instrumental') speakerSet.add(ln.speaker);
    (ln.words || []).forEach((w: any) => { if (w.speaker) speakerSet.add(w.speaker); });
  });

  const validationSummary = summarizeValidation(lines, missingVocalGaps);
  const effectivePrimaryLang =
    parsed?.isInstrumental
      ? 'instrumental'
      : (postRes.primaryLanguage && postRes.primaryLanguage !== 'auto'
          ? postRes.primaryLanguage
          : (parsed?.language || 'auto'));

  return {
    success: true,
    needsClientAcousticAlign: usedStageARecovery,
    audioType: String(parsed?.audioType || (parsed?.isInstrumental ? 'instrumental' : 'singing')).toLowerCase(),
    language: effectivePrimaryLang,
    detectedLanguages,
    detectedSpeakers: Array.from(speakerSet),
    hasBackingVocals: Boolean(parsed?.hasBackingVocals || lines.some((l: any) => l.backingText || l.vocalType === 'backing' || l.vocalType === 'harmony' || l.vocalType === 'overlapping')),
    hasUnclearSections: Boolean(parsed?.hasUnclearSections || postRes.reviewRequiredCount > 0 || validationSummary.uncertainWords > 0 || lines.some((l: any) => l.unclear)),
    hasInstrumentalSections: Boolean(parsed?.hasInstrumentalSections || parsed?.isInstrumental || lines.some((l: any) => l.isInstrumentalSection)),
    hasRepeatedChorus: Boolean(parsed?.hasRepeatedChorus || lines.some((l: any) => l.isRepeatedChorus) || sections.some((s: any) => s.isRepeat)),
    title: parsed?.title || '',
    artist: parsed?.artist || '',
    isInstrumental: Boolean(parsed?.isInstrumental || parsed?.audioType === 'instrumental'),
    sections,
    validationSummary,
    postProcessing: {
      orthographyFixCount: postRes.orthographyFixCount,
      filteredHallucinationCount: postRes.filteredHallucinationCount,
      reviewRequiredCount: postRes.reviewRequiredCount,
    },
    pipelineModels: {
      separation: separatedVocalBase64 ? 'client_mid_side_formant_stem' : 'single_channel_formant_filter',
      transcription: vocalTranscript ? 'gemini-3.5-transcribe' : 'gemini-4-hydrogen',
      forcedAlignment: usedStageARecovery ? 'client_10ms_vocal_onset_aligner' : 'gemini-4-hydrogen+phoneme_10ms_viterbi',
    },
    lines,
  };
}

function errIsPermissionDenied(err: any): boolean {
  return err?.status === 'PERMISSION_DENIED' || err?.code === 403 || err?.status === 403;
}

function sendSseEvent(res: express.Response, event: string, data: unknown) {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

// CORE FUNCTION 05 Multi-Stage Server Pipeline (Stages 2-7): Singing Transcription + Forced Alignment + Validation
app.post('/api/transcribe-lyrics', async (req, res) => {
  try {
    const result: any = await runSingingTranscriptionPipeline(req.body);
    if (result && !result.success && result.statusCode) {
      return res.status(result.statusCode).json(result);
    }
    return res.status(200).json(result);
  } catch (err: any) {
    const msg = err?.message || String(err || '');
    const isBilling = msg.includes('billing') || msg.includes('free tier') || errIsPermissionDenied(err);
    return res.status(200).json({
      success: false,
      reason: isBilling ? 'billing_required' : 'transcription_error',
      requiresBilling: isBilling,
      message: msg.slice(0, 300),
    });
  }
});

// CORE FUNCTION 05 SSE Streaming Endpoint: Emits live transcript preview immediately after Stage 3
app.post('/api/transcribe-lyrics/stream', async (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  let closed = false;
  res.on('close', () => { if (!res.writableEnded) closed = true; });

  try {
    const result = await runSingingTranscriptionPipeline(req.body, evt => {
      if (closed) return;
      sendSseEvent(res, evt.event, { stage: evt.stage, ...(evt.payload || {}) });
    });
    if (!closed) {
      if (result && result.success) {
        sendSseEvent(res, 'result', result);
      } else {
        sendSseEvent(res, 'error', result || { success: false, reason: 'transcription_error' });
      }
      res.end();
    }
  } catch (err: any) {
    if (!closed) {
      const msg = err?.message || String(err || '');
      const isBilling = msg.includes('billing') || msg.includes('free tier') || errIsPermissionDenied(err);
      sendSseEvent(res, 'error', {
        success: false,
        reason: isBilling ? 'billing_required' : 'transcription_error',
        requiresBilling: isBilling,
        message: msg.slice(0, 300),
      });
      res.end();
    }
  }
});

// Direct live voice clip transcription endpoint (mic WebM/Opus/Ogg/MP4/WAV -> Neural Whisper)
app.post('/api/transcribe-voice-clip', async (req, res) => {
  try {
    const { audioBase64: rawAudio, lang } = req.body || {};
    const audioBase64 = normalizeBase64Audio(rawAudio);
    if (audioBase64 === '__TOO_LARGE__') {
      return res.status(413).json({ success: false, reason: 'payload_too_large' });
    }
    if (!audioBase64) {
      return res.status(400).json({ success: false, reason: 'missing_audio' });
    }
    const wRes = await transcribeWithWhisper({
      audioBase64,
      lang: lang || 'auto',
      chunkStartSec: 0,
      chunkDurationSec: 45,
    });
    const lines = normalizeKaraokeLines(wRes.lines, 0);
    return res.json({
      success: true,
      engine: wRes.engine,
      language: wRes.language,
      isInstrumental: wRes.isInstrumental,
      transcript: wRes.rawTranscript,
      lines,
    });
  } catch (err: any) {
    return res.status(200).json({
      success: false,
      reason: 'voice_clip_error',
      message: (err?.message || String(err || '')).slice(0, 300),
    });
  }
});

// FUNCTION 08: Accuracy-First Automatic Re-Analysis of Low-Confidence Segments
app.post('/api/reanalyze-segment', async (req, res) => {
  const {
    audioBase64,
    separatedVocalBase64,
    startSec,
    endSec,
    existingWords,
    qualityConditions,
    lang,
    segmentMapping,
  } = req.body || {};
  if (!audioBase64) {
    return res.status(200).json({ success: false, reason: 'missing_audio' });
  }
  const hasSegMap = Boolean(
    segmentMapping &&
      typeof segmentMapping === 'object' &&
      validateAnalysisSegmentMapping(segmentMapping as AnalysisSegmentMapping).length === 0,
  );
  const validSegMap = hasSegMap ? (segmentMapping as AnalysisSegmentMapping) : null;
  const offsetSec = validSegMap
    ? validSegMap.original_start
    : Math.max(0, Number(startSec) || 0);
  const segDur = validSegMap
    ? Math.max(0.2, validSegMap.analysis_end - validSegMap.analysis_start)
    : Math.max(0.2, (Number(endSec) || offsetSec + 2) - offsetSec);

  const remapNormalizedLines = (rawLines: any[]) => {
    const base = normalizeKaraokeLines(rawLines, 0);
    if (!validSegMap) return normalizeKaraokeLines(rawLines, offsetSec);
    const mapT = (t: number) =>
      remapAnalysisTimestampToOriginal(validSegMap.analysis_start + Math.max(0, Number(t) || 0), validSegMap);
    return base.map((ln: any) => ({
      ...ln,
      start: mapT(ln.start),
      end: mapT(ln.end),
      words: (ln.words || []).map((w: any) => ({
        ...w,
        start: mapT(w.start),
        end: mapT(w.end),
        phonemes: Array.isArray(w.phonemes)
          ? w.phonemes.map((ph: any) => ({ ...ph, start: mapT(ph.start), end: mapT(ph.end) }))
          : undefined,
        chars: Array.isArray(w.chars)
          ? w.chars.map((ch: any) => ({ ...ch, start: mapT(ch.start), end: mapT(ch.end) }))
          : undefined,
      })),
    }));
  };

  const runWhisperReanalyzeFallback = async () => {
    try {
      const wRes = await transcribeWithWhisper({
        audioBase64,
        separatedVocalBase64,
        lang: lang || 'auto',
        chunkStartSec: validSegMap ? 0 : offsetSec,
        chunkDurationSec: segDur,
      });
      const lines = validSegMap
        ? remapNormalizedLines(wRes.lines)
        : normalizeKaraokeLines(wRes.lines, 0);
      return res.json({
        success: true,
        engine: wRes.engine,
        lines,
        focusTranscript: wRes.rawTranscript,
        ...(validSegMap ? { segmentMapping: validSegMap } : {}),
      });
    } catch (wErr: any) {
      return res.status(200).json({
        success: false,
        reason: 'reanalysis_error',
        requiresBilling: false,
        message: (wErr?.message || String(wErr || '')).slice(0, 300),
      });
    }
  };

  if (!ai) {
    return runWhisperReanalyzeFallback();
  }

  try {
    const condDesc = qualityConditions
      ? `noise=${qualityConditions.isNoisy ? 'YES' : 'no'}, distortion=${qualityConditions.isDistorted ? 'YES' : 'no'}, reverb=${qualityConditions.isReverberated ? 'YES' : 'no'}, overlappingVocals=${qualityConditions.hasOverlappingSingers ? 'YES' : 'no'}`
      : 'standard';

    // Focused high-accuracy pass 1: gemini-3.5-transcribe on separated vocal slice
    let focusTranscript = '';
    try {
      const tResp = await ai.models.generateContent({
        model: 'gemini-3.5-transcribe',
        contents: [
          {
            inlineData: {
              mimeType: 'audio/wav',
              data: separatedVocalBase64 || audioBase64,
            },
          },
          {
            text: `Re-listen with extreme care to this ${segDur.toFixed(2)}s singing excerpt flagged as low-confidence (${condDesc}). Language hint: ${lang || 'auto'}.
Previous candidate words (may contain errors or timing drift): ${JSON.stringify((existingWords || []).map((w: any) => w.text || '')).slice(0, 800)}.
Transcribe ONLY what is genuinely audible in the singing voice. Mark ambiguous syllables honestly as [UNCLEAR]—never invent words and never exaggerate certainty.`,
          },
        ],
      });
      focusTranscript = String(tResp.text || '').trim();
    } catch (tErr: any) {
      const tMsg = tErr?.message || String(tErr || '');
      if (tMsg.includes('billing') || tMsg.includes('free tier') || tErr?.status === 'PERMISSION_DENIED' || tErr?.code === 403) {
        throw tErr;
      }
    }

    // Pass 2: Focused phonetic forced alignment (gemini-4-hydrogen) with honest confidence calibration
    const alignResp = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: [
        { inlineData: { mimeType: 'audio/wav', data: audioBase64 } },
        ...(separatedVocalBase64 ? [{ inlineData: { mimeType: 'audio/wav', data: separatedVocalBase64 } }] : []),
        {
          text: `Perform accuracy-first phonetic re-alignment of this short ${segDur.toFixed(2)}s excerpt (timeline starts at 0.000s inside this clip).
Acoustic conditions: ${condDesc}.
${focusTranscript ? `Focused vocal transcript:\n${focusTranscript}\n` : ''}Existing low-confidence tokens with relative hints:
${JSON.stringify((existingWords || []).map((w: any) => ({ text: w.text, start: +Math.max(0, (Number(w.start) || 0) - offsetSec).toFixed(3), end: +Math.max(0, (Number(w.end) || 0) - offsetSec).toFixed(3) })), null, 2)}

Rules:
- Accuracy is strictly more important than speed.
- Re-anchor word & phoneme boundaries directly to true sung vocal energy & consonant attacks.
- Never claim 1.0 (100%) confidence automatically; cap honest scores <= 0.96, and reduce scores whenever noise, reverb, distortion, or overlapping vocals obscure the articulation.
- Output JSON with "lines": [{ "text", "start", "end", "vocalType", "speaker", "recognitionConfidence", "alignmentConfidence", "flags", "words": [{ "text", "start", "end", "recognitionConfidence", "alignmentConfidence", "audioClarity", "vocalOverlap", "flags", "phonemes": [{"unit","start","end"}], "chars": [{"ch","start","end"}] }] }].`,
        },
      ],
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            lines: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  text: { type: Type.STRING },
                  start: { type: Type.NUMBER },
                  end: { type: Type.NUMBER },
                  vocalType: { type: Type.STRING },
                  speaker: { type: Type.STRING },
                  recognitionConfidence: { type: Type.NUMBER },
                  alignmentConfidence: { type: Type.NUMBER },
                  flags: { type: Type.ARRAY, items: { type: Type.STRING } },
                  words: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        text: { type: Type.STRING },
                        start: { type: Type.NUMBER },
                        end: { type: Type.NUMBER },
                        recognitionConfidence: { type: Type.NUMBER },
                        alignmentConfidence: { type: Type.NUMBER },
                        audioClarity: { type: Type.NUMBER },
                        vocalOverlap: { type: Type.NUMBER },
                        flags: { type: Type.ARRAY, items: { type: Type.STRING } },
                      },
                      required: ['text', 'start', 'end'],
                    },
                  },
                },
                required: ['text', 'start', 'end', 'words'],
              },
            },
          },
          required: ['lines'],
        },
      },
    });

    const parsed = JSON.parse(alignResp.text || '{}');
    const lines = remapNormalizedLines(Array.isArray(parsed.lines) ? parsed.lines : []);
    return res.json({
      success: true,
      lines,
      focusTranscript,
      ...(validSegMap ? { segmentMapping: validSegMap } : {}),
    });
  } catch (err: any) {
    const msg = err?.message || String(err || '');
    const isBilling = msg.includes('billing') || msg.includes('free tier') || err?.status === 'PERMISSION_DENIED' || err?.code === 403;
    if (isBilling) {
      return runWhisperReanalyzeFallback();
    }
    return runWhisperReanalyzeFallback();
  }
});

// FUNCTION 08B: Automated AI Quality Control, Vocal-to-Video Coordination Audit & Multi-Pass Repair
app.post('/api/qc-auto-perform', async (req, res) => {
  const {
    lines = [],
    coordinationAudit = {},
    audioSlices = [],
    vocalSegments = [],
    qualityConditions = null,
    globalOffsetMs = 0,
    typesetLeadActive = false,
    lang = 'auto',
    uiLang = 'fr',
  } = req.body || {};

  const inputLines = Array.isArray(lines) ? lines : [];
  if (!inputLines.length) {
    return res.status(400).json({ success: false, reason: 'missing_lines', aiStatus: 'unavailable' });
  }

  const isFr = String(uiLang || 'fr').toLowerCase().startsWith('fr');
  const isJa = String(uiLang || '').toLowerCase().startsWith('ja');

  const classifyAiError = (err: any) => {
    const rawMsg = String(err?.message || err || '');
    const lower = rawMsg.toLowerCase();
    const statusCode = Number(err?.statusCode || err?.code || 0);
    const statusStr = String(err?.status || '');
    const requiresBilling = statusCode === 403 || statusCode === 429 || statusStr === 'PERMISSION_DENIED' || statusStr === 'RESOURCE_EXHAUSTED' || lower.includes('billing') || lower.includes('quota') || lower.includes('free tier');
    const requiresApiKey = statusCode === 400 || lower.includes('api_key_invalid') || lower.includes('api key not valid');
    return {
      statusCode,
      requiresBilling,
      requiresApiKey,
      message: rawMsg.slice(0, 220),
    };
  };

  try {
    // 1. Deterministic Orthography & Diacritics Check
    const orthoReport = analyzeAndFixOrthography(
      inputLines.map((l: any) => String(l?.text || '')),
      String(lang || 'auto'),
    );
    const orthographyFixes: Array<{ lineIdx: number; text: string; fixes: number }> = [];
    inputLines.forEach((ln: any, k: number) => {
      const li = Number.isInteger(Number(ln?.index)) ? Number(ln.index) : k;
      const fixedTxt = orthoReport.correctedLines[k];
      if (fixedTxt && fixedTxt.trim() && fixedTxt.trim() !== String(ln?.text || '').trim()) {
        orthographyFixes.push({
          lineIdx: li,
          text: fixedTxt.trim(),
          fixes: orthoReport.changes.filter((c: any) => c.lineIdx === k).length || 1,
        });
      }
    });

    // 2. Re-analyze targeted low-confidence / high-drift audio slices concurrently (max 3 in flight)
    const slices = Array.isArray(audioSlices) ? audioSlices.slice(0, 5) : [];
    const repairedSlices: Array<{ lineIdx: number; focusTranscript: string; lines: any[]; engine: string }> = [];
    const aiErrors: Array<{ statusCode: number; requiresBilling: boolean; requiresApiKey: boolean; message: string }> = [];
    const condDesc = qualityConditions
      ? `noise=${qualityConditions.isNoisy ? 'YES' : 'no'}, distortion=${qualityConditions.isDistorted ? 'YES' : 'no'}, reverb=${qualityConditions.isReverberated ? 'YES' : 'no'}, overlap=${qualityConditions.hasOverlappingSingers ? 'YES' : 'no'}`
      : 'standard';

    const processSlice = async (sl: any) => {
      const lineIdx = Number(sl?.lineIdx);
      const audioBase64 = String(sl?.audioBase64 || '');
      if (!Number.isFinite(lineIdx) || !audioBase64 || audioBase64.length > 6_500_000) return null;
      const sepRaw = String(sl?.separatedVocalBase64 || '');
      const separatedVocalBase64 = sepRaw.length <= 6_500_000 ? sepRaw : '';
      const offsetSec = Math.max(0, Number(sl?.startSec) || 0);
      const segDur = Math.max(0.25, Math.min(18, (Number(sl?.endSec) || offsetSec + 2) - offsetSec));
      const existingWords = Array.isArray(sl?.existingWords) ? sl.existingWords.slice(0, 48) : [];
      const needsTranscriptRefresh = Boolean(sl?.needsTranscriptRefresh);
      let handledByAi = false;

      if (ai) {
        try {
          let focusTranscript = '';
          if (needsTranscriptRefresh) {
            try {
              const tResp = await ai.models.generateContent({
                model: 'gemini-3.5-transcribe',
                contents: [
                  {
                    inlineData: {
                      mimeType: 'audio/wav',
                      data: separatedVocalBase64 || audioBase64,
                    },
                  },
                  {
                    text: `Listen closely to this ${segDur.toFixed(2)}s vocal excerpt (language hint: ${lang || 'auto'}).
Candidate lyric tokens: ${JSON.stringify(existingWords.map((w: any) => w.text || '')).slice(0, 600)}.
Transcribe strictly what the singer actually sings; preserve authentic spelling and mark genuinely unintelligible syllables [UNCLEAR].`,
                  },
                ],
              });
              focusTranscript = String(tResp.text || '').trim();
            } catch (tErr: any) {
              aiErrors.push(classifyAiError(tErr));
              focusTranscript = '';
            }
          }

          const alignResp = await ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: [
              { inlineData: { mimeType: 'audio/wav', data: audioBase64 } },
              ...(separatedVocalBase64 ? [{ inlineData: { mimeType: 'audio/wav', data: separatedVocalBase64 } }] : []),
              {
                text: `Re-anchor every sung word & phoneme precisely in this ${segDur.toFixed(2)}s excerpt (timeline starts at 0.000s relative to this clip).
Acoustic environment: ${condDesc}.
${focusTranscript ? `Clarified vocal transcript:\n${focusTranscript}\n` : ''}Target lyric words (relative seconds hints):
${JSON.stringify(existingWords.map((w: any) => ({
  text: w.text,
  start: +Math.max(0, (Number(w.start) || 0) - offsetSec).toFixed(3),
  end: +Math.max(0.05, (Number(w.end) || 0) - offsetSec).toFixed(3),
})), null, 2)}

Rules:
- Lock every word onset accurately onto the sung consonant/vowel attack in the audio.
- Keep smooth natural karaoke flow between connected syllables while preserving authentic breath pauses.
- Calibrate honest scores strictly <= 0.96.
- Return JSON { "lines": [{ "text", "start", "end", "recognitionConfidence", "alignmentConfidence", "flags", "words": [{ "text", "start", "end", "recognitionConfidence", "alignmentConfidence", "audioClarity", "vocalOverlap", "flags" }] }] }.`,
              },
            ],
            config: {
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  lines: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        text: { type: Type.STRING },
                        start: { type: Type.NUMBER },
                        end: { type: Type.NUMBER },
                        recognitionConfidence: { type: Type.NUMBER },
                        alignmentConfidence: { type: Type.NUMBER },
                        flags: { type: Type.ARRAY, items: { type: Type.STRING } },
                        words: {
                          type: Type.ARRAY,
                          items: {
                            type: Type.OBJECT,
                            properties: {
                              text: { type: Type.STRING },
                              start: { type: Type.NUMBER },
                              end: { type: Type.NUMBER },
                              recognitionConfidence: { type: Type.NUMBER },
                              alignmentConfidence: { type: Type.NUMBER },
                              audioClarity: { type: Type.NUMBER },
                              vocalOverlap: { type: Type.NUMBER },
                              flags: { type: Type.ARRAY, items: { type: Type.STRING } },
                            },
                            required: ['text', 'start', 'end'],
                          },
                        },
                      },
                      required: ['text', 'start', 'end', 'words'],
                    },
                  },
                },
                required: ['lines'],
              },
            },
          });

          const parsedSlice = JSON.parse(alignResp.text || '{}');
          const normLines = normalizeKaraokeLines(Array.isArray(parsedSlice.lines) ? parsedSlice.lines : [], offsetSec);
          if (normLines.length) {
            handledByAi = true;
            return {
              lineIdx,
              focusTranscript,
              lines: normLines,
              engine: 'gemini-4-hydrogen',
            };
          }
        } catch (aiErr: any) {
          aiErrors.push(classifyAiError(aiErr));
          handledByAi = false;
        }
      }

      if (!handledByAi) {
        try {
          const wRes = await transcribeWithWhisper({
            audioBase64,
            separatedVocalBase64,
            lang: lang || 'auto',
            chunkStartSec: offsetSec,
            chunkDurationSec: segDur,
          });
          const normLines = normalizeKaraokeLines(wRes.lines || [], 0);
          if (normLines.length) {
            return {
              lineIdx,
              focusTranscript: wRes.rawTranscript || '',
              lines: normLines,
              engine: wRes.engine || 'neural_whisper',
            };
          }
        } catch {}
      }
      return null;
    };

    const SLICE_CONCURRENCY = 3;
    for (let i = 0; i < slices.length; i += SLICE_CONCURRENCY) {
      const batch = slices.slice(i, i + SLICE_CONCURRENCY);
      const batchRes = await Promise.all(batch.map(processSlice));
      for (const item of batchRes) {
        if (item) repairedSlices.push(item);
      }
    }

    // 3. Holistic AI Karaoke Vocal-to-Video Coordination Audit & Offset Calibration
    const measuredMedianDriftMs = Math.round(Number(coordinationAudit?.medianVideoDriftMs) || 0);
    const measuredAbsErrMs = Math.round(Number(coordinationAudit?.avgAbsErrMs) || 0);
    const lowWordsCount = Math.round(Number(coordinationAudit?.lowConfCount) || 0);
    const overlapCount = Math.round(Number(coordinationAudit?.overlapCount) || 0);
    const microGapCount = Math.round(Number(coordinationAudit?.microGapCount) || 0);

    let recommendedOffsetAdjustMs = Math.abs(measuredMedianDriftMs) >= 20
      ? Math.max(-180, Math.min(180, -measuredMedianDriftMs))
      : 0;
    let coordinationDiagnosis = isFr
      ? (Math.abs(measuredMedianDriftMs) >= 20
          ? `Décalage systématique voix↔vidéo de ${measuredMedianDriftMs > 0 ? '+' : ''}${measuredMedianDriftMs} ms détecté (erreur moyenne ±${measuredAbsErrMs} ms).`
          : `Coordination globale voix↔vidéo stable (±${measuredAbsErrMs} ms), affinage des mots faibles et fluidité karaoké.`)
      : isJa
      ? `音声と動画字幕の座標誤差 ±${measuredAbsErrMs}ms を検出し、低信頼ワードと遷移を最適化しました。`
      : `Detected ${measuredMedianDriftMs >= 0 ? '+' : ''}${measuredMedianDriftMs} ms systematic voice-to-video drift (±${measuredAbsErrMs} ms mean error).`;
    let optimizationSummary = isFr
      ? `Recalibrage précis sur les attaques vocales, correction de ${lowWordsCount} mot(s) faible(s) et lissage des transitions vidéo.`
      : isJa
      ? `声のアタック基準で再アンカーし、${lowWordsCount}語の低信頼トークンと表示遷移を滑らかに補正。`
      : `Re-anchored onto vocal attacks, repaired ${lowWordsCount} weak token(s), and smoothed video sweep flow.`;

    let auditAiSucceeded = false;
    if (ai) {
      try {
        const lineDigest = inputLines.slice(0, 48).map((ln: any, idx: number) => ({
          index: Number.isInteger(Number(ln?.index)) ? Number(ln.index) : idx,
          text: String(ln?.text || '').slice(0, 90),
          start: +(Number(ln?.start) || 0).toFixed(3),
          end: +(Number(ln?.end) || 0).toFixed(3),
          avgDriftMs: Math.round(Number(ln?.avgDriftMs) || 0),
          lowWords: Math.round(Number(ln?.lowWords) || 0),
          flags: Array.isArray(ln?.flags) ? ln.flags.slice(0, 5) : [],
        }));

        const auditResp = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: [
            {
              text: `You are an expert Karaoke Motion & Vocal Synchronization Quality Engineer.
Evaluate the coordination between SUNG VOICE in audio vs LYRICS DISPLAYED ON VIDEO, and return an automated calibration & quality diagnosis.

Telemetry:
- uiLanguage: ${uiLang}
- lyricLanguage: ${lang || 'auto'}
- currentGlobalOffsetMs: ${Math.round(Number(globalOffsetMs) || 0)}
- typesetReadAhead200msEnabled: ${Boolean(typesetLeadActive)}
- measuredMedianVoiceToVideoDriftMs: ${measuredMedianDriftMs} (positive means video lyrics appear AFTER singer starts; negative means lyrics appear BEFORE singer starts, already compensating for any active read-ahead lead)
- measuredMeanAbsTimingErrorMs: ${measuredAbsErrMs}
- lowConfidenceWords: ${lowWordsCount}
- overlappingWordsOrBoundaries: ${overlapCount}
- choppyMicroGaps: ${microGapCount}
- acousticConditions: ${JSON.stringify(qualityConditions || {})}
- orthographyFixCount: ${orthographyFixes.length}
- reanalyzedVocalSlicesCount: ${repairedSlices.length}
- activeVocalSegmentsSample: ${JSON.stringify((Array.isArray(vocalSegments) ? vocalSegments : []).slice(0, 12))}

Per-line summary:
${JSON.stringify(lineDigest)}

Output strict JSON with:
- "recommendedOffsetAdjustMs": integer in [-180, 180] (set 0 if |measuredMedianVoiceToVideoDriftMs| < 18, or roughly -measuredMedianVoiceToVideoDriftMs to center video display onto true vocal attack)
- "coordinationDiagnosis": 1 concise natural sentence (${isFr ? 'in French' : isJa ? 'in Japanese' : 'in English'}) summarizing what was found between singing timing, video display, and low-confidence segments.
- "optimizationSummary": 1 concise natural sentence (${isFr ? 'in French' : isJa ? 'in Japanese' : 'in English'}) summarizing how precision and karaoke fluidity are restored.`,
            },
          ],
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                recommendedOffsetAdjustMs: { type: Type.INTEGER },
                coordinationDiagnosis: { type: Type.STRING },
                optimizationSummary: { type: Type.STRING },
              },
              required: ['recommendedOffsetAdjustMs', 'coordinationDiagnosis', 'optimizationSummary'],
            },
          },
        });

        const parsedAudit = JSON.parse(auditResp.text || '{}');
        if (Number.isFinite(Number(parsedAudit?.recommendedOffsetAdjustMs))) {
          const recOff = Math.round(Number(parsedAudit.recommendedOffsetAdjustMs));
          recommendedOffsetAdjustMs = Math.abs(recOff) >= 16 ? Math.max(-180, Math.min(180, recOff)) : 0;
        }
        if (typeof parsedAudit?.coordinationDiagnosis === 'string' && parsedAudit.coordinationDiagnosis.trim()) {
          coordinationDiagnosis = parsedAudit.coordinationDiagnosis.trim().slice(0, 260);
        }
        if (typeof parsedAudit?.optimizationSummary === 'string' && parsedAudit.optimizationSummary.trim()) {
          optimizationSummary = parsedAudit.optimizationSummary.trim().slice(0, 260);
        }
        auditAiSucceeded = true;
      } catch (auditErr: any) {
        aiErrors.push(classifyAiError(auditErr));
      }
    }

    const usedGemini = auditAiSucceeded || repairedSlices.some(s => s.engine.startsWith('gemini'));
    const hasBillingIssue = aiErrors.some(e => e.requiresBilling);
    const hasKeyIssue = aiErrors.some(e => e.requiresApiKey);
    const aiStatus = !ai
      ? 'unavailable'
      : usedGemini && !aiErrors.length
      ? 'ok'
      : usedGemini
      ? 'partial'
      : 'degraded';
    const engineUsed = usedGemini ? 'gemini-4-hydrogen' : 'whisper+acoustic';

    return res.json({
      success: true,
      engineUsed,
      aiStatus,
      requiresBilling: hasBillingIssue,
      requiresApiKey: hasKeyIssue,
      aiError: aiErrors.length ? aiErrors[0].message : (!ai ? 'GEMINI_API_KEY missing on server' : null),
      orthographyFixes,
      repairedSlices,
      recommendedOffsetAdjustMs,
      coordinationDiagnosis,
      optimizationSummary,
    });
  } catch (err: any) {
    const info = classifyAiError(err);
    return res.status(500).json({
      success: false,
      reason: 'qc_auto_error',
      aiStatus: 'degraded',
      requiresBilling: info.requiresBilling,
      requiresApiKey: info.requiresApiKey,
      message: info.message,
    });
  }
});

// FUNCTION 09: Optional Multilingual Lyrics Translation Layer (preserves original detected lyrics & timeline indices)
app.post('/api/translate-lyrics', async (req, res) => {
  try {
    const { lines, targetLang } = req.body || {};
    const target = String(targetLang || 'en').trim();
    const inputLines = Array.isArray(lines) ? lines : [];
    if (!inputLines.length) {
      return res.json({ success: true, targetLang: target, detectedSourceLanguages: [], translations: [] });
    }
    if (!ai) {
      return res.status(200).json({ success: false, reason: 'ai_not_configured' });
    }

    const langNames: Record<string, string> = {
      en: 'English',
      fr: 'French (Français)',
      'zh-Hans': 'Simplified Chinese Mandarin (简体中文)',
      'zh-Hant': 'Traditional Chinese Mandarin (繁體中文)',
      es: 'Spanish (Español)',
      de: 'German (Deutsch)',
      ja: 'Japanese (日本語)',
      ko: 'Korean (한국어)',
      it: 'Italian (Italiano)',
      pt: 'Portuguese (Português)',
    };
    const targetLabel = langNames[target] || target;
    const payloadLines = inputLines.map((l: any, i: number) => ({
      index: Number.isInteger(Number(l?.index)) ? Number(l.index) : i,
      text: String(l?.text || ''),
      language: String(l?.language || ''),
      interlude: Boolean(l?.interlude),
    }));

    const resp = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: [
        {
          text: `Translate these synchronized song lyric lines accurately into ${targetLabel} (target code: "${target}").
Requirements:
- Keep the EXACT array indices provided; NEVER add, remove, merge, or split lines.
- Songs may mix multiple languages across lines or within a line (code-switching); detect each line's actual source language ("sourceLanguage") accurately.
- Preserve lyrical meaning, emotion, and natural singable subtitle conciseness so it fits cleanly on the shared timeline.
- If a line is marked "interlude": true or starts with "[interlude" / "[INSTRUMENTAL]" / "[Unclear", return an empty string "" for "translatedText".
- If a line is already in ${targetLabel}, refine or keep it naturally without adding notes or explanations.

Lines JSON:
${JSON.stringify(payloadLines)}`,
        },
      ],
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            detectedSourceLanguages: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            translations: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  index: { type: Type.INTEGER },
                  sourceLanguage: { type: Type.STRING },
                  translatedText: { type: Type.STRING },
                },
                required: ['index', 'sourceLanguage', 'translatedText'],
              },
            },
          },
          required: ['detectedSourceLanguages', 'translations'],
        },
      },
    });

    const parsed = JSON.parse(resp.text || '{}');
    const trList = Array.isArray(parsed.translations) ? parsed.translations : [];
    const byIdx = new Map<number, any>();
    for (const t of trList) {
      if (t && Number.isInteger(Number(t.index))) {
        byIdx.set(Number(t.index), t);
      }
    }
    const normalized = payloadLines.map(src => {
      if (src.interlude || !src.text.trim() || /^\[(?:interlude|instrumental|間奏|间奏|간주)/i.test(src.text.trim())) {
        return { index: src.index, sourceLanguage: src.language || '', translatedText: '' };
      }
      const hit = byIdx.get(src.index);
      return {
        index: src.index,
        sourceLanguage: String(hit?.sourceLanguage || src.language || '').trim(),
        translatedText: String(hit?.translatedText || '').trim(),
      };
    });

    return res.json({
      success: true,
      targetLang: target,
      detectedSourceLanguages: Array.isArray(parsed.detectedSourceLanguages) ? parsed.detectedSourceLanguages : [],
      translations: normalized,
    });
  } catch (err: any) {
    const msg = err?.message || String(err || '');
    const isBilling = msg.includes('billing') || msg.includes('free tier') || err?.status === 'PERMISSION_DENIED' || err?.code === 403;
    return res.status(200).json({
      success: false,
      reason: isBilling ? 'billing_required' : 'translation_error',
      requiresBilling: isBilling,
      message: msg.slice(0, 300),
    });
  }
});

// ---------------- Real-Time Weather, Air Quality, Pollen & Geocoding Proxy ----------------
const GMP_SOLUTION_ID = 'gmp_mcp_codeassist_v1_aistudio';
const weatherCache = new Map<string, { expiresAt: number; payload: any }>();
const WEATHER_CACHE_TTL_MS = 5 * 60 * 1000;

function normalizeMapsKeyCandidate(v: string | undefined): string {
  const cleaned = String(v || '').replace(/^["']|["']$/g, '').trim();
  if (!cleaned || cleaned.length < 20 || /^(MY_|YOUR_|PLACEHOLDER|REPLACE_ME|test|demo|0+$|8+$)/i.test(cleaned)) {
    return '';
  }
  return cleaned;
}

function getMapsApiKey(): string {
  const candidates = [
    process.env.VITE_GOOGLE_MAPS_API_KEY,
    process.env.GOOGLE_MAPS_API_KEY,
    process.env.MAPS_API_KEY,
  ]
    .map(normalizeMapsKeyCandidate)
    .filter(Boolean);
  const validGoogleKey = candidates.find(k => /^AIza[0-9A-Za-z_-]{20,}$/.test(k));
  return validGoogleKey || candidates[0] || '';
}

function isGmpQuotaError(status: number, body: any): boolean {
  if (status === 429) return true;
  const errStatus = body?.error?.status;
  if (errStatus === 'RESOURCE_EXHAUSTED') return true;
  return false;
}

async function fetchJsonWithGmp(url: string, init: RequestInit = {}) {
  const headers: Record<string, string> = {
    'X-Goog-Maps-Solution-ID': GMP_SOLUTION_ID,
    ...((init.headers as Record<string, string>) || {}),
  };
  const resp = await fetch(url, { ...init, headers });
  let data: any = null;
  try {
    data = await resp.json();
  } catch {
    data = null;
  }
  return {
    ok: resp.ok,
    status: resp.status,
    quotaExceeded: isGmpQuotaError(resp.status, data),
    data,
  };
}

function degreesToCardinal(deg: number): string {
  if (!Number.isFinite(deg)) return '';
  const dirs = [
    'NORTH', 'NORTH_NORTHEAST', 'NORTHEAST', 'EAST_NORTHEAST',
    'EAST', 'EAST_SOUTHEAST', 'SOUTHEAST', 'SOUTH_SOUTHEAST',
    'SOUTH', 'SOUTH_SOUTHWEST', 'SOUTHWEST', 'WEST_SOUTHWEST',
    'WEST', 'WEST_NORTHWEST', 'NORTHWEST', 'NORTH_NORTHWEST',
  ];
  const idx = Math.round((((deg % 360) + 360) % 360) / 22.5) % 16;
  return dirs[idx] || 'NORTH';
}

function wmoToConditionType(code: number, isDay = true): { type: string; descFr: string; descEn: string } {
  const c = Math.round(Number(code));
  if (c === 0) return { type: 'CLEAR', descFr: isDay ? 'Ensoleillé' : 'Ciel dégagé', descEn: isDay ? 'Sunny' : 'Clear night' };
  if (c === 1) return { type: 'MOSTLY_CLEAR', descFr: isDay ? 'Peu nuageux' : 'Ciel peu nuageux', descEn: isDay ? 'Mostly sunny' : 'Mostly clear' };
  if (c === 2) return { type: 'PARTLY_CLOUDY', descFr: 'Partiellement nuageux', descEn: 'Partly cloudy' };
  if (c === 3) return { type: 'OVERCAST', descFr: 'Couvert', descEn: 'Overcast' };
  if (c === 45 || c === 48) return { type: 'FOG', descFr: 'Brouillard', descEn: 'Fog' };
  if (c >= 51 && c <= 57) return { type: 'LIGHT_RAIN', descFr: 'Bruine légère', descEn: 'Light drizzle' };
  if (c === 61 || c === 80) return { type: 'LIGHT_RAIN', descFr: 'Pluie légère', descEn: 'Light rain' };
  if (c === 63 || c === 81) return { type: 'RAIN', descFr: 'Pluie modérée', descEn: 'Rain' };
  if (c === 65 || c === 82) return { type: 'HEAVY_RAIN', descFr: 'Forte pluie', descEn: 'Heavy rain' };
  if (c === 66 || c === 67) return { type: 'WIND_AND_RAIN', descFr: 'Pluie verglaçante', descEn: 'Freezing rain' };
  if (c === 71 || c === 77 || c === 85) return { type: 'LIGHT_SNOW', descFr: 'Neige légère', descEn: 'Light snow' };
  if (c === 73) return { type: 'SNOW', descFr: 'Neige', descEn: 'Snow' };
  if (c === 75 || c === 86) return { type: 'HEAVY_SNOW', descFr: 'Forte neige', descEn: 'Heavy snow' };
  if (c >= 95 && c <= 99) return { type: 'THUNDERSTORM', descFr: 'Orage', descEn: 'Thunderstorm' };
  return { type: 'PARTLY_CLOUDY', descFr: 'Temps variable', descEn: 'Partly cloudy' };
}

function extractLocationSummary(geoData: any, lat: number, lng: number) {
  const results = Array.isArray(geoData?.results) ? geoData.results : [];
  if (!results.length) {
    return {
      shortName: '',
      locality: '',
      neighborhood: '',
      region: '',
      country: '',
      placeId: '',
      plusCode: '',
      viewport: null as any,
      formattedAddress: `${lat.toFixed(4)}, ${lng.toFixed(4)}`,
    };
  }
  const comps: any[] = [];
  for (const r of results) {
    if (Array.isArray(r.addressComponents)) {
      for (const c of r.addressComponents) comps.push(c);
    }
  }
  const findComp = (...types: string[]) => {
    for (const t of types) {
      const hit = comps.find(c => Array.isArray(c.types) && c.types.includes(t));
      if (hit?.longText || hit?.shortText) return String(hit.longText || hit.shortText);
    }
    return '';
  };
  const neighborhood = findComp('sublocality_level_1', 'sublocality', 'neighborhood', 'route');
  const locality = findComp('locality', 'postal_town', 'administrative_area_level_2');
  const region = findComp('administrative_area_level_1');
  const country = findComp('country');
  const shortParts = [neighborhood && neighborhood !== locality ? neighborhood : '', locality || region || country].filter(Boolean);
  const shortName = shortParts.length ? shortParts.join(' · ') : (results[0]?.formattedAddress || `${lat.toFixed(3)}, ${lng.toFixed(3)}`);
  const formattedAddress = String(results[0]?.formattedAddress || shortName);
  const rawVp = results[0]?.viewport || null;
  const viewport =
    rawVp?.low && rawVp?.high
      ? {
          south: Number(rawVp.low.latitude),
          west: Number(rawVp.low.longitude),
          north: Number(rawVp.high.latitude),
          east: Number(rawVp.high.longitude),
        }
      : null;
  return {
    shortName,
    locality: locality || region || '',
    neighborhood,
    region,
    country,
    placeId: String(results[0]?.placeId || ''),
    plusCode: String(geoData?.plusCode?.globalCode || results[0]?.plusCode?.globalCode || ''),
    viewport,
    formattedAddress,
  };
}

async function reverseGeocodeFallback(lat: number, lng: number, lang: string) {
  const locLang = String(lang || 'fr').toLowerCase().startsWith('en') ? 'en' : 'fr';
  try {
    const url = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lng)}&localityLanguage=${encodeURIComponent(locLang)}`;
    const resp = await fetch(url, { signal: AbortSignal.timeout(4500) });
    if (resp.ok) {
      const d = await resp.json();
      const locality = String(d?.city || d?.locality || '').trim();
      const region = String(d?.principalSubdivision || '').trim();
      const country = String(d?.countryName || '').trim();
      const shortName = locality || region || country;
      if (shortName) {
        const formattedAddress = [locality, region && region !== locality ? region : '', country].filter(Boolean).join(', ');
        return {
          shortName,
          locality,
          neighborhood: '',
          region,
          country,
          formattedAddress: formattedAddress || shortName,
        };
      }
    }
  } catch {}
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}&accept-language=${encodeURIComponent(locLang)}`;
    const resp = await fetch(url, {
      headers: { 'User-Agent': 'AlexuraMotionStudio/1.0' },
      signal: AbortSignal.timeout(4500),
    });
    if (resp.ok) {
      const d = await resp.json();
      const a = d?.address || {};
      const locality = String(a.city || a.town || a.village || a.municipality || '').trim();
      const neighborhood = String(a.suburb || a.city_district || a.neighbourhood || '').trim();
      const region = String(a.state || a.region || '').trim();
      const country = String(a.country || '').trim();
      const shortParts = [neighborhood && neighborhood !== locality ? neighborhood : '', locality || region || country].filter(Boolean);
      const shortName = shortParts.join(' · ') || String(d?.display_name || '').split(',').slice(0, 2).join(',').trim();
      if (shortName) {
        return {
          shortName,
          locality: locality || region || '',
          neighborhood,
          region,
          country,
          formattedAddress: String(d?.display_name || shortName),
        };
      }
    }
  } catch {}
  return {
    shortName: `${lat.toFixed(3)}, ${lng.toFixed(3)}`,
    locality: '',
    neighborhood: '',
    region: '',
    country: '',
    formattedAddress: `${lat.toFixed(4)}, ${lng.toFixed(4)}`,
  };
}

function pollenGrainsToUpi(grains: number): { value: number; categoryFr: string; categoryEn: string } {
  if (!Number.isFinite(grains) || grains <= 1) return { value: 0, categoryFr: 'Très faible', categoryEn: 'Very Low' };
  if (grains <= 10) return { value: 1, categoryFr: 'Faible', categoryEn: 'Low' };
  if (grains <= 35) return { value: 2, categoryFr: 'Modéré', categoryEn: 'Moderate' };
  if (grains <= 80) return { value: 3, categoryFr: 'Élevé', categoryEn: 'High' };
  if (grains <= 160) return { value: 4, categoryFr: 'Très élevé', categoryEn: 'Very High' };
  return { value: 5, categoryFr: 'Extrême', categoryEn: 'Extreme' };
}

function classifyEaqi(eaqi: number, usAqi: number, isFr: boolean) {
  const hasEaqi = Number.isFinite(eaqi);
  const hasUs = Number.isFinite(usAqi);
  const score = hasEaqi ? Math.round(eaqi) : (hasUs ? Math.round(usAqi) : NaN);
  if (hasEaqi) {
    if (eaqi <= 20) return { score, cat: isFr ? 'Excellente qualité de l’air' : 'Excellent air quality', advice: isFr ? 'Air pur, idéal pour toutes les activités extérieures.' : 'Clean air, ideal for all outdoor activities.' };
    if (eaqi <= 40) return { score, cat: isFr ? 'Bonne qualité de l’air' : 'Good air quality', advice: isFr ? 'Conditions atmosphériques favorables en extérieur.' : 'Good outdoor atmospheric conditions.' };
    if (eaqi <= 60) return { score, cat: isFr ? 'Qualité de l’air modérée' : 'Moderate air quality', advice: isFr ? 'Qualité correcte ; les personnes très sensibles peuvent limiter l’effort prolongé.' : 'Moderate quality; sensitive individuals should moderate prolonged exertion.' };
    if (eaqi <= 80) return { score, cat: isFr ? 'Qualité de l’air médiocre' : 'Poor air quality', advice: isFr ? 'Réduisez les efforts intenses en plein air si vous ressentez une gêne.' : 'Reduce intense outdoor activity if respiratory discomfort occurs.' };
    return { score, cat: isFr ? 'Mauvaise qualité de l’air' : 'Very poor air quality', advice: isFr ? 'Évitez les activités sportives extérieures prolongées.' : 'Avoid prolonged outdoor physical exertion.' };
  }
  if (hasUs) {
    if (usAqi <= 50) return { score, cat: isFr ? 'Bonne qualité de l’air' : 'Good air quality', advice: isFr ? 'Air pur, idéal pour les activités extérieures.' : 'Clean air, ideal for outdoor activities.' };
    if (usAqi <= 100) return { score, cat: isFr ? 'Qualité de l’air modérée' : 'Moderate air quality', advice: isFr ? 'Qualité acceptable pour la plupart des personnes.' : 'Acceptable air quality for most people.' };
    return { score, cat: isFr ? 'Qualité de l’air dégradée' : 'Unhealthy air quality', advice: isFr ? 'Limitez les efforts prolongés en extérieur.' : 'Limit prolonged outdoor exertion.' };
  }
  return { score: NaN, cat: isFr ? 'Qualité modérée' : 'Moderate air quality', advice: '' };
}

async function fetchOpenMeteoWeatherAndForecast(lat: number, lng: number, lang: string) {
  const isFr = !String(lang || 'fr').toLowerCase().startsWith('en');
  try {
    const url = new URL('https://api.open-meteo.com/v1/forecast');
    url.searchParams.set('latitude', String(lat));
    url.searchParams.set('longitude', String(lng));
    url.searchParams.set(
      'current',
      'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,weather_code,cloud_cover,wind_speed_10m,wind_direction_10m,wind_gusts_10m,uv_index,dew_point_2m,precipitation_probability,surface_pressure,visibility',
    );
    url.searchParams.set(
      'hourly',
      'temperature_2m,apparent_temperature,relative_humidity_2m,precipitation_probability,weather_code,wind_speed_10m,uv_index,is_day',
    );
    url.searchParams.set(
      'daily',
      'weather_code,temperature_2m_max,temperature_2m_min,apparent_temperature_max,apparent_temperature_min,uv_index_max,precipitation_probability_max,wind_speed_10m_max,wind_gusts_10m_max,wind_direction_10m_dominant,relative_humidity_2m_mean',
    );
    url.searchParams.set('wind_speed_unit', 'kmh');
    url.searchParams.set('timezone', 'auto');
    url.searchParams.set('forecast_days', '7');

    const resp = await fetch(url.toString(), { signal: AbortSignal.timeout(7000) });
    if (!resp.ok) return { current: null, forecastDays: [], forecastHours: [], elevationM: null, timeZone: null };
    const om = await resp.json();
    const curRaw = om?.current || null;
    const elevationM = Number.isFinite(Number(om?.elevation)) ? Math.round(Number(om.elevation)) : null;
    const timeZone = om?.timezone
      ? {
          id: String(om.timezone),
          utcOffsetSeconds: Number.isFinite(Number(om?.utc_offset_seconds)) ? Number(om.utc_offset_seconds) : 0,
        }
      : null;

    let current: any = null;
    if (curRaw && curRaw.temperature_2m != null) {
      const isDay = curRaw.is_day !== 0;
      const cond = wmoToConditionType(Number(curRaw.weather_code ?? 2), isDay);
      let uvVal = curRaw.uv_index != null ? Number(curRaw.uv_index) : NaN;
      if (!Number.isFinite(uvVal) && Array.isArray(om?.hourly?.time) && Array.isArray(om?.hourly?.uv_index)) {
        const hourPrefix = String(curRaw.time || '').slice(0, 13);
        const hIdx = om.hourly.time.findIndex((t: string) => String(t).startsWith(hourPrefix));
        if (hIdx >= 0 && om.hourly.uv_index[hIdx] != null) {
          uvVal = Number(om.hourly.uv_index[hIdx]);
        }
      }
      const windDeg = Number(curRaw.wind_direction_10m);
      const windSpd = Number(curRaw.wind_speed_10m);
      const windGust = Number(curRaw.wind_gusts_10m);
      const dewVal = Number(curRaw.dew_point_2m);
      const rainProb = Number(curRaw.precipitation_probability);
      const humVal = Number(curRaw.relative_humidity_2m);
      const feelsVal = Number(curRaw.apparent_temperature);
      const cloudVal = Number(curRaw.cloud_cover);
      const pressVal = Number(curRaw.surface_pressure);
      const visM = Number(curRaw.visibility);

      current = {
        currentTime: curRaw.time || new Date().toISOString(),
        source: 'open-meteo',
        timeZone: om?.timezone ? { id: String(om.timezone) } : undefined,
        isDaytime: isDay,
        weatherCondition: {
          type: cond.type,
          description: { text: isFr ? cond.descFr : cond.descEn, languageCode: lang },
        },
        temperature: { degrees: Number(curRaw.temperature_2m), unit: 'CELSIUS' },
        feelsLikeTemperature: Number.isFinite(feelsVal) ? { degrees: feelsVal, unit: 'CELSIUS' } : undefined,
        dewPoint: Number.isFinite(dewVal) ? { degrees: dewVal, unit: 'CELSIUS' } : undefined,
        relativeHumidity: Number.isFinite(humVal) ? humVal : undefined,
        uvIndex: Number.isFinite(uvVal) ? uvVal : undefined,
        airPressure: Number.isFinite(pressVal) ? { meanSeaLevelMillibars: +pressVal.toFixed(1) } : undefined,
        visibility: Number.isFinite(visM) ? { distance: +(visM / 1000).toFixed(1), unit: 'KILOMETERS' } : undefined,
        precipitation: Number.isFinite(rainProb)
          ? { probability: { percent: rainProb, type: 'RAIN' } }
          : undefined,
        wind: {
          direction: {
            degrees: Number.isFinite(windDeg) ? windDeg : 0,
            cardinal: degreesToCardinal(windDeg),
          },
          speed: { value: Number.isFinite(windSpd) ? windSpd : 0, unit: 'KILOMETERS_PER_HOUR' },
          gust: Number.isFinite(windGust)
            ? { value: windGust, unit: 'KILOMETERS_PER_HOUR' }
            : undefined,
        },
        cloudCover: Number.isFinite(cloudVal) ? cloudVal : undefined,
      };
    }

    const hourly = om?.hourly || {};
    const hTimes: string[] = Array.isArray(hourly.time) ? hourly.time : [];
    const curHourPrefix = String(curRaw?.time || '').slice(0, 13);
    let hStart = curHourPrefix ? hTimes.findIndex((t) => String(t).startsWith(curHourPrefix)) : 0;
    if (hStart < 0) hStart = 0;
    const forecastHours = hTimes.slice(hStart, hStart + 24).map((isoTime) => {
      const i = hTimes.indexOf(isoTime);
      const [datePart, timePart = '00:00'] = String(isoTime).split('T');
      const [year, month, day] = datePart.split('-').map(Number);
      const [hours] = timePart.split(':').map(Number);
      const isDay = hourly.is_day?.[i] !== 0;
      const hCond = wmoToConditionType(Number(hourly.weather_code?.[i] ?? 2), isDay);
      return {
        source: 'open-meteo',
        displayDateTime: { year, month, day, hours },
        isDaytime: isDay,
        weatherCondition: {
          type: hCond.type,
          description: { text: isFr ? hCond.descFr : hCond.descEn, languageCode: lang },
        },
        temperature: hourly.temperature_2m?.[i] != null ? { degrees: Number(hourly.temperature_2m[i]), unit: 'CELSIUS' } : undefined,
        feelsLikeTemperature: hourly.apparent_temperature?.[i] != null ? { degrees: Number(hourly.apparent_temperature[i]), unit: 'CELSIUS' } : undefined,
        relativeHumidity: hourly.relative_humidity_2m?.[i] != null ? Math.round(Number(hourly.relative_humidity_2m[i])) : undefined,
        uvIndex: hourly.uv_index?.[i] != null ? Math.round(Number(hourly.uv_index[i])) : undefined,
        precipitation: {
          probability: { percent: hourly.precipitation_probability?.[i] != null ? Math.round(Number(hourly.precipitation_probability[i])) : 0, type: 'RAIN' },
        },
        wind: {
          speed: { value: hourly.wind_speed_10m?.[i] != null ? Number(hourly.wind_speed_10m[i]) : 0, unit: 'KILOMETERS_PER_HOUR' },
        },
      };
    });

    const daily = om?.daily || {};
    const dDates: string[] = Array.isArray(daily.time) ? daily.time : [];
    const forecastDays = dDates.slice(0, 7).map((isoDate, i) => {
      const [year, month, day] = String(isoDate).split('-').map(Number);
      const dCond = wmoToConditionType(Number(daily.weather_code?.[i] ?? 2), true);
      const wDir = Number(daily.wind_direction_10m_dominant?.[i]);
      const wSpd = Number(daily.wind_speed_10m_max?.[i]);
      const wGust = Number(daily.wind_gusts_10m_max?.[i]);
      const humMean = Number(daily.relative_humidity_2m_mean?.[i]);
      const uvMax = Number(daily.uv_index_max?.[i]);
      const rainMax = Number(daily.precipitation_probability_max?.[i]);
      return {
        source: 'open-meteo',
        displayDate: { year, month, day },
        maxTemperature: daily.temperature_2m_max?.[i] != null
          ? { degrees: Number(daily.temperature_2m_max[i]), unit: 'CELSIUS' }
          : undefined,
        minTemperature: daily.temperature_2m_min?.[i] != null
          ? { degrees: Number(daily.temperature_2m_min[i]), unit: 'CELSIUS' }
          : undefined,
        daytimeForecast: {
          weatherCondition: {
            type: dCond.type,
            description: { text: isFr ? dCond.descFr : dCond.descEn, languageCode: lang },
          },
          relativeHumidity: Number.isFinite(humMean) ? Math.round(humMean) : undefined,
          uvIndex: Number.isFinite(uvMax) ? Math.round(uvMax) : undefined,
          precipitation: {
            probability: { percent: Number.isFinite(rainMax) ? Math.round(rainMax) : 0, type: 'RAIN' },
          },
          wind: {
            direction: {
              degrees: Number.isFinite(wDir) ? wDir : 0,
              cardinal: degreesToCardinal(wDir),
            },
            speed: { value: Number.isFinite(wSpd) ? wSpd : 0, unit: 'KILOMETERS_PER_HOUR' },
            gust: Number.isFinite(wGust)
              ? { value: wGust, unit: 'KILOMETERS_PER_HOUR' }
              : undefined,
          },
        },
      };
    });

    return { current, forecastDays, forecastHours, elevationM, timeZone };
  } catch {
    return { current: null, forecastDays: [], forecastHours: [], elevationM: null, timeZone: null };
  }
}

async function fetchOpenMeteoAtmosphericFallback(lat: number, lng: number, lang: string) {
  const isFr = !String(lang || 'fr').toLowerCase().startsWith('en');
  try {
    const url = new URL('https://air-quality-api.open-meteo.com/v1/air-quality');
    url.searchParams.set('latitude', String(lat));
    url.searchParams.set('longitude', String(lng));
    url.searchParams.set('current', 'us_aqi,european_aqi,pm2_5,pm10,nitrogen_dioxide,ozone,alder_pollen,birch_pollen,grass_pollen,mugwort_pollen,olive_pollen,ragweed_pollen');
    url.searchParams.set('hourly', 'alder_pollen,birch_pollen,grass_pollen,mugwort_pollen,olive_pollen,ragweed_pollen');
    url.searchParams.set('forecast_days', '5');
    url.searchParams.set('timezone', 'auto');
    const resp = await fetch(url.toString(), { signal: AbortSignal.timeout(7000) });
    if (!resp.ok) return { aqi: null, pollen: null };
    const om = await resp.json();
    const cur = om?.current || {};

    const pm25 = cur.pm2_5 != null ? Number(cur.pm2_5) : NaN;
    const pm10 = cur.pm10 != null ? Number(cur.pm10) : NaN;
    const no2 = cur.nitrogen_dioxide != null ? Number(cur.nitrogen_dioxide) : NaN;
    const o3 = cur.ozone != null ? Number(cur.ozone) : NaN;
    const eaqi = cur.european_aqi != null ? Number(cur.european_aqi) : NaN;
    const usAqi = cur.us_aqi != null ? Number(cur.us_aqi) : NaN;
    const pollutantsRaw = [
      { code: 'pm25', ratio: Number.isFinite(pm25) ? pm25 / 15 : 0, val: pm25 },
      { code: 'pm10', ratio: Number.isFinite(pm10) ? pm10 / 45 : 0, val: pm10 },
      { code: 'no2', ratio: Number.isFinite(no2) ? no2 / 25 : 0, val: no2 },
      { code: 'o3', ratio: Number.isFinite(o3) ? o3 / 100 : 0, val: o3 },
    ].sort((a, b) => b.ratio - a.ratio);
    const dominantPollutant = pollutantsRaw[0]?.code || 'pm25';
    const aqiMeta = classifyEaqi(eaqi, usAqi, isFr);
    const aqi = Number.isFinite(aqiMeta.score) ? {
      dateTime: cur.time || new Date().toISOString(),
      source: 'open-meteo',
      indexes: [
        {
          code: Number.isFinite(eaqi) ? 'eaqi' : 'usa_epa',
          displayName: Number.isFinite(eaqi) ? 'European AQI' : 'US AQI',
          aqi: aqiMeta.score,
          aqiDisplay: String(aqiMeta.score),
          category: aqiMeta.cat,
          dominantPollutant,
        },
      ],
      healthRecommendations: {
        generalPopulation: aqiMeta.advice,
      },
    } : null;

    const hTimes: string[] = Array.isArray(om?.hourly?.time) ? om.hourly.time : [];
    const byDay = new Map<string, { grass: number; tree: number; weed: number; plants: Record<string, number> }>();
    const addReading = (dateKey: string, field: string, v: number) => {
      if (!byDay.has(dateKey)) {
        byDay.set(dateKey, { grass: 0, tree: 0, weed: 0, plants: {} });
      }
      const b = byDay.get(dateKey)!;
      const val = Number.isFinite(v) ? v : 0;
      if (field === 'grass_pollen') b.grass = Math.max(b.grass, val);
      else if (field === 'birch_pollen' || field === 'alder_pollen' || field === 'olive_pollen') {
        b.tree = Math.max(b.tree, val);
        b.plants[field] = Math.max(b.plants[field] || 0, val);
      } else {
        b.weed = Math.max(b.weed, val);
        b.plants[field] = Math.max(b.plants[field] || 0, val);
      }
    };
    const pFields = ['grass_pollen', 'birch_pollen', 'alder_pollen', 'olive_pollen', 'mugwort_pollen', 'ragweed_pollen'];
    hTimes.forEach((iso, idx) => {
      const dateKey = String(iso).slice(0, 10);
      for (const f of pFields) {
        const arr = om?.hourly?.[f];
        if (Array.isArray(arr) && arr[idx] != null) addReading(dateKey, f, Number(arr[idx]));
      }
    });

    const dailyInfo = Array.from(byDay.entries()).slice(0, 5).map(([dateKey, agg]) => {
      const [yy, mm, dd] = dateKey.split('-').map(Number);
      const gU = pollenGrainsToUpi(agg.grass);
      const tU = pollenGrainsToUpi(agg.tree);
      const wU = pollenGrainsToUpi(agg.weed);
      const maxUpi = Math.max(gU.value, tU.value, wU.value);
      const advice = maxUpi === 0
        ? (isFr ? 'Niveau de pollen très faible aujourd’hui.' : 'Very low pollen levels today.')
        : maxUpi <= 2
          ? (isFr ? 'Allergènes faibles à modérés ; aérez plutôt le matin.' : 'Low to moderate pollen; ventilate indoors in early morning.')
          : (isFr ? 'Pic pollinique actif : rincez vos yeux/cheveux et limitez l’aération l’après-midi.' : 'Active pollen peak: rinse hair and keep windows closed in afternoon.');
      return {
        date: { year: yy, month: mm, day: dd },
        pollenTypeInfo: [
          {
            code: 'GRASS',
            displayName: isFr ? 'Graminées' : 'Grass',
            inSeason: agg.grass > 0,
            indexInfo: { value: gU.value, category: isFr ? gU.categoryFr : gU.categoryEn },
            healthRecommendations: [advice],
          },
          {
            code: 'TREE',
            displayName: isFr ? 'Arbres' : 'Tree',
            inSeason: agg.tree > 0,
            indexInfo: { value: tU.value, category: isFr ? tU.categoryFr : tU.categoryEn },
          },
          {
            code: 'WEED',
            displayName: isFr ? 'Herbacées' : 'Weed',
            inSeason: agg.weed > 0,
            indexInfo: { value: wU.value, category: isFr ? wU.categoryFr : wU.categoryEn },
          },
        ],
        plantInfo: Object.entries(agg.plants)
          .filter(([, gv]) => gv > 1)
          .map(([k, gv]) => ({
            code: k.toUpperCase(),
            displayName: k.replace('_pollen', '').replace('_', ' '),
            inSeason: true,
            indexInfo: { value: pollenGrainsToUpi(gv).value },
          })),
      };
    });

    const pollen = dailyInfo.length ? { source: 'open-meteo', dailyInfo } : null;
    return { aqi, pollen };
  } catch {
    return { aqi: null, pollen: null };
  }
}

app.get('/api/weather/locate', async (req, res) => {
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  const rawIp = fwd || req.socket?.remoteAddress || '';
  const cleanIp = rawIp.replace(/^::ffff:/, '');
  const isPrivate =
    !cleanIp ||
    cleanIp === '127.0.0.1' ||
    cleanIp === '::1' ||
    /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.)/.test(cleanIp);

  if (!isPrivate) {
    try {
      const geoUrl = `https://get.geojs.io/v1/ip/geo/${encodeURIComponent(cleanIp)}.json`;
      const resp = await fetch(geoUrl, { signal: AbortSignal.timeout(3000) });
      if (resp.ok) {
        const d = await resp.json();
        const lat = Number(d?.latitude);
        const lng = Number(d?.longitude);
        if (Number.isFinite(lat) && Number.isFinite(lng)) {
          return res.json({
            success: true,
            source: 'ip',
            lat,
            lng,
            city: d?.city || d?.region || d?.country || '',
            country: d?.country || '',
          });
        }
      }
    } catch {}
  }

  return res.json({
    success: true,
    source: 'default',
    lat: 48.8566,
    lng: 2.3522,
    city: 'Paris',
    country: 'France',
  });
});

app.get('/api/maps/config', (_req, res) => {
  const apiKey = getMapsApiKey();
  return res.json({
    enabled: Boolean(apiKey),
    apiKey,
    attributionId: GMP_SOLUTION_ID,
    mapId: 'DEMO_MAP_ID',
  });
});

app.get('/api/weather', async (req, res) => {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  const lang = String(req.query.lang || 'fr').trim().slice(0, 10) || 'fr';

  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return res.status(400).json({ success: false, reason: 'invalid_coordinates' });
  }

  const cacheKey = `${lat.toFixed(3)},${lng.toFixed(3)},${lang}`;
  const cached = weatherCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return res.json({ ...cached.payload, cached: true });
  }

  const mapsKey = getMapsApiKey();
  let cur: any = null;
  let forecastDays: any[] = [];
  let forecastHours: any[] = [];
  let alerts: any[] = [];
  let aqi: any = null;
  let pollen: any = null;
  let elevationM: number | null = null;
  let timeZone: { id: string; name?: string; rawOffset?: number; dstOffset?: number; utcOffsetSeconds?: number } | null = null;
  let location: any = {
    shortName: '',
    locality: '',
    neighborhood: '',
    region: '',
    country: '',
    placeId: '',
    plusCode: '',
    viewport: null,
    formattedAddress: `${lat.toFixed(4)}, ${lng.toFixed(4)}`,
  };
  let quotaExceeded = false;

  try {
    if (mapsKey) {
      const curUrl = new URL('https://weather.googleapis.com/v1/currentConditions:lookup');
      curUrl.searchParams.set('key', mapsKey);
      curUrl.searchParams.set('location.latitude', String(lat));
      curUrl.searchParams.set('location.longitude', String(lng));
      curUrl.searchParams.set('unitsSystem', 'METRIC');

      const daysUrl = new URL('https://weather.googleapis.com/v1/forecast/days:lookup');
      daysUrl.searchParams.set('key', mapsKey);
      daysUrl.searchParams.set('location.latitude', String(lat));
      daysUrl.searchParams.set('location.longitude', String(lng));
      daysUrl.searchParams.set('days', '7');
      daysUrl.searchParams.set('pageSize', '7');
      daysUrl.searchParams.set('unitsSystem', 'METRIC');

      const hoursUrl = new URL('https://weather.googleapis.com/v1/forecast/hours:lookup');
      hoursUrl.searchParams.set('key', mapsKey);
      hoursUrl.searchParams.set('location.latitude', String(lat));
      hoursUrl.searchParams.set('location.longitude', String(lng));
      hoursUrl.searchParams.set('hours', '24');
      hoursUrl.searchParams.set('pageSize', '24');
      hoursUrl.searchParams.set('unitsSystem', 'METRIC');

      const alertsUrl = new URL('https://weather.googleapis.com/v1/publicAlerts:lookup');
      alertsUrl.searchParams.set('key', mapsKey);
      alertsUrl.searchParams.set('location.latitude', String(lat));
      alertsUrl.searchParams.set('location.longitude', String(lng));
      alertsUrl.searchParams.set('languageCode', lang);

      const aqiUrl = `https://airquality.googleapis.com/v1/currentConditions:lookup?key=${encodeURIComponent(mapsKey)}`;

      const pollenUrl = new URL('https://pollen.googleapis.com/v1/forecast:lookup');
      pollenUrl.searchParams.set('key', mapsKey);
      pollenUrl.searchParams.set('location.latitude', String(lat));
      pollenUrl.searchParams.set('location.longitude', String(lng));
      pollenUrl.searchParams.set('days', '5');
      pollenUrl.searchParams.set('plantsDescription', 'false');
      pollenUrl.searchParams.set('languageCode', lang);

      const geoUrl = new URL('https://geocode.googleapis.com/v4/geocode/location');
      geoUrl.searchParams.set('location.latitude', String(lat));
      geoUrl.searchParams.set('location.longitude', String(lng));
      geoUrl.searchParams.set('languageCode', lang);

      const tzUrl = new URL('https://maps.googleapis.com/maps/api/timezone/json');
      tzUrl.searchParams.set('location', `${lat},${lng}`);
      tzUrl.searchParams.set('timestamp', String(Math.floor(Date.now() / 1000)));
      tzUrl.searchParams.set('language', lang);
      tzUrl.searchParams.set('key', mapsKey);

      const elevUrl = new URL('https://maps.googleapis.com/maps/api/elevation/json');
      elevUrl.searchParams.set('locations', `${lat},${lng}`);
      elevUrl.searchParams.set('key', mapsKey);

      const [curRes, daysRes, hoursRes, alertsRes, aqiRes, pollenRes, geoRes, tzRes, elevRes] = await Promise.all([
        fetchJsonWithGmp(curUrl.toString()),
        fetchJsonWithGmp(daysUrl.toString()),
        fetchJsonWithGmp(hoursUrl.toString()),
        fetchJsonWithGmp(alertsUrl.toString()),
        fetchJsonWithGmp(aqiUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            universalAqi: true,
            location: { latitude: lat, longitude: lng },
            extraComputations: [
              'HEALTH_RECOMMENDATIONS',
              'DOMINANT_POLLUTANT_CONCENTRATION',
              'POLLUTANT_CONCENTRATION',
              'LOCAL_AQI',
            ],
            languageCode: lang,
          }),
        }),
        fetchJsonWithGmp(pollenUrl.toString()),
        fetchJsonWithGmp(geoUrl.toString(), {
          headers: {
            'Content-Type': 'application/json',
            'X-Goog-Api-Key': mapsKey,
            'X-Goog-FieldMask': 'results.placeId,results.formattedAddress,results.addressComponents,results.types,results.viewport,plusCode',
          },
        }),
        fetchJsonWithGmp(tzUrl.toString()),
        fetchJsonWithGmp(elevUrl.toString()),
      ]);

      quotaExceeded = Boolean(
        curRes.quotaExceeded ||
        daysRes.quotaExceeded ||
        hoursRes.quotaExceeded ||
        alertsRes.quotaExceeded ||
        aqiRes.quotaExceeded ||
        pollenRes.quotaExceeded ||
        geoRes.quotaExceeded ||
        tzRes.quotaExceeded ||
        elevRes.quotaExceeded,
      );

      if (curRes.ok && curRes.data) cur = curRes.data;

      if (daysRes.ok && Array.isArray(daysRes.data?.forecastDays)) {
        forecastDays = daysRes.data.forecastDays.slice();
        if (daysRes.data?.nextPageToken && forecastDays.length < 7) {
          const p2Url = new URL(daysUrl.toString());
          p2Url.searchParams.set('pageToken', String(daysRes.data.nextPageToken));
          const p2Res = await fetchJsonWithGmp(p2Url.toString());
          if (p2Res.ok && Array.isArray(p2Res.data?.forecastDays)) {
            forecastDays = forecastDays.concat(p2Res.data.forecastDays).slice(0, 7);
          }
        }
      }

      if (hoursRes.ok && Array.isArray(hoursRes.data?.forecastHours)) {
        forecastHours = hoursRes.data.forecastHours.slice(0, 24);
      }

      if (alertsRes.ok && Array.isArray(alertsRes.data?.weatherAlerts)) {
        alerts = alertsRes.data.weatherAlerts.map((al: any) => ({
          alertId: String(al.alertId || ''),
          title: String(al.alertTitle?.text || al.eventType || ''),
          eventType: String(al.eventType || ''),
          areaName: String(al.areaName || ''),
          severity: String(al.severity || 'UNKNOWN'),
          certainty: String(al.certainty || ''),
          urgency: String(al.urgency || ''),
          description: String(al.description || ''),
          instruction: Array.isArray(al.instruction) ? al.instruction : [],
          startTime: al.startTime || null,
          expirationTime: al.expirationTime || null,
          dataSource: al.dataSource
            ? {
                publisher: String(al.dataSource.publisher || ''),
                name: String(al.dataSource.name || al.dataSource.publisher || 'Official Weather Authority'),
                authorityUri: String(al.dataSource.authorityUri || ''),
              }
            : null,
        }));
      }

      if (tzRes.ok && tzRes.data?.status === 'OK' && tzRes.data?.timeZoneId) {
        const rawOff = Number(tzRes.data.rawOffset || 0);
        const dstOff = Number(tzRes.data.dstOffset || 0);
        timeZone = {
          id: String(tzRes.data.timeZoneId),
          name: String(tzRes.data.timeZoneName || ''),
          rawOffset: rawOff,
          dstOffset: dstOff,
          utcOffsetSeconds: rawOff + dstOff,
        };
      }

      if (elevRes.ok && elevRes.data?.status === 'OK' && Array.isArray(elevRes.data?.results) && elevRes.data.results[0]?.elevation != null) {
        elevationM = Math.round(Number(elevRes.data.results[0].elevation));
      }

      let finalAqiRes = aqiRes;
      if (!finalAqiRes.ok && !finalAqiRes.quotaExceeded && finalAqiRes.status === 400 && curRes.ok) {
        finalAqiRes = await fetchJsonWithGmp(aqiUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            universalAqi: true,
            location: { latitude: lat, longitude: lng },
          }),
        });
      }
      if (finalAqiRes.ok && finalAqiRes.data) aqi = finalAqiRes.data;
      if (pollenRes.ok && pollenRes.data) pollen = pollenRes.data;
      if (geoRes.ok && geoRes.data) {
        location = extractLocationSummary(geoRes.data, lat, lng);
      }
    }

    // Complete live fallback whenever any atmospheric, elevation, or geocoding service is unavailable
    const needsWx = !cur || !forecastDays.length || !forecastHours.length || elevationM == null || !timeZone;
    const needsAtmo = !aqi || !pollen;
    const needsGeo = !location.shortName;

    const [omWx, omAtmo, fbGeo] = await Promise.all([
      needsWx ? fetchOpenMeteoWeatherAndForecast(lat, lng, lang) : Promise.resolve({ current: null, forecastDays: [], forecastHours: [], elevationM: null, timeZone: null }),
      needsAtmo ? fetchOpenMeteoAtmosphericFallback(lat, lng, lang) : Promise.resolve({ aqi: null, pollen: null }),
      needsGeo ? reverseGeocodeFallback(lat, lng, lang) : Promise.resolve(null),
    ]);

    if (!cur && omWx.current) cur = omWx.current;
    if (!forecastDays.length && omWx.forecastDays.length) forecastDays = omWx.forecastDays;
    if (!forecastHours.length && omWx.forecastHours.length) forecastHours = omWx.forecastHours;
    if (elevationM == null && omWx.elevationM != null) elevationM = omWx.elevationM;
    if (!timeZone && omWx.timeZone) timeZone = omWx.timeZone;
    if (!timeZone && cur?.timeZone?.id) {
      timeZone = { id: String(cur.timeZone.id) };
    }
    if (!aqi && omAtmo.aqi) aqi = omAtmo.aqi;
    if (!pollen && omAtmo.pollen) pollen = omAtmo.pollen;
    if (!location.shortName && fbGeo) location = { ...location, ...fbGeo };

    if (!cur && !forecastDays.length && !aqi) {
      return res.status(quotaExceeded ? 429 : 200).json({
        success: false,
        quotaExceeded,
        reason: quotaExceeded ? 'quota_exceeded' : 'weather_unavailable',
      });
    }

    const absLat = Math.abs(lat);
    const isFr = !String(lang).toLowerCase().startsWith('en');
    let climateZone = isFr ? 'Climat tempéré' : 'Temperate climate';
    if (absLat < 23.5) climateZone = isFr ? 'Zone tropicale' : 'Tropical climate';
    else if (absLat < 35) climateZone = isFr ? 'Zone subtropicale' : 'Subtropical climate';
    else if (absLat >= 60) climateZone = isFr ? 'Zone subarctique / polaire' : 'Subarctic climate';
    if (elevationM != null && elevationM >= 1500) {
      climateZone = isFr ? `Climat de montagne (${elevationM} m)` : `Alpine / Mountain (${elevationM} m)`;
    } else if (elevationM != null && elevationM >= 600) {
      climateZone = `${climateZone} · ${elevationM} m`;
    }

    const pressureMb = cur?.airPressure?.meanSeaLevelMillibars != null ? Number(cur.airPressure.meanSeaLevelMillibars) : null;
    const visibilityKm = cur?.visibility?.distance != null ? Number(cur.visibility.distance) : null;
    const dewPointC = cur?.dewPoint?.degrees != null ? Number(cur.dewPoint.degrees) : null;

    const payload = {
      success: true,
      quotaExceeded,
      fetchedAt: new Date().toISOString(),
      coordinates: { lat: +lat.toFixed(5), lng: +lng.toFixed(5) },
      elevationM,
      timeZone,
      climateInsights: {
        climateZone,
        pressureMb,
        visibilityKm,
        dewPointC,
      },
      location,
      current: cur,
      forecastHours,
      forecastDays,
      alerts,
      airQuality: aqi,
      pollen,
    };

    if (weatherCache.size > 100) {
      const firstKey = weatherCache.keys().next().value;
      if (firstKey) weatherCache.delete(firstKey);
    }
    weatherCache.set(cacheKey, {
      expiresAt: Date.now() + WEATHER_CACHE_TTL_MS,
      payload,
    });

    return res.json(payload);
  } catch (err: any) {
    return res.status(502).json({
      success: false,
      reason: 'weather_proxy_error',
      message: err?.message || String(err),
    });
  }
});

app.get('/api/weather/search', async (req, res) => {
  const q = String(req.query.q || '').trim();
  const lang = String(req.query.lang || 'fr').trim().slice(0, 10) || 'fr';
  if (!q) {
    return res.status(400).json({ success: false, reason: 'missing_query' });
  }
  const mapsKey = getMapsApiKey();
  let quotaExceeded = false;

  try {
    if (mapsKey) {
      const geoUrl = new URL(`https://geocode.googleapis.com/v4/geocode/address/${encodeURIComponent(q)}`);
      geoUrl.searchParams.set('languageCode', lang);
      const geoRes = await fetchJsonWithGmp(geoUrl.toString(), {
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': mapsKey,
          'X-Goog-FieldMask': 'results.placeId,results.location,results.formattedAddress,results.addressComponents,results.viewport',
        },
      });
      if (geoRes.quotaExceeded) quotaExceeded = true;
      const first = Array.isArray(geoRes.data?.results) ? geoRes.data.results[0] : null;
      if (first?.location && Number.isFinite(first.location.latitude) && Number.isFinite(first.location.longitude)) {
        const summary = extractLocationSummary(geoRes.data, first.location.latitude, first.location.longitude);
        return res.json({
          success: true,
          quotaExceeded,
          lat: first.location.latitude,
          lng: first.location.longitude,
          viewport: summary.viewport,
          location: summary,
        });
      }
    }

    // Open-Meteo Geocoding fallback
    const omGeo = new URL('https://geocoding-api.open-meteo.com/v1/search');
    omGeo.searchParams.set('name', q);
    omGeo.searchParams.set('count', '1');
    omGeo.searchParams.set('language', String(lang).startsWith('en') ? 'en' : 'fr');
    omGeo.searchParams.set('format', 'json');
    const omResp = await fetch(omGeo.toString(), { signal: AbortSignal.timeout(5000) });
    if (omResp.ok) {
      const omData = await omResp.json();
      const hit = Array.isArray(omData?.results) ? omData.results[0] : null;
      if (hit && Number.isFinite(Number(hit.latitude)) && Number.isFinite(Number(hit.longitude))) {
        const name = String(hit.name || q);
        const region = String(hit.admin1 || '');
        const country = String(hit.country || '');
        return res.json({
          success: true,
          quotaExceeded,
          lat: Number(hit.latitude),
          lng: Number(hit.longitude),
          location: {
            shortName: name,
            locality: name,
            neighborhood: '',
            region,
            country,
            formattedAddress: [name, region, country].filter(Boolean).join(', '),
          },
        });
      }
    }

    return res.status(200).json({ success: false, quotaExceeded, reason: 'location_not_found' });
  } catch (err: any) {
    return res.status(502).json({
      success: false,
      reason: 'geocode_search_error',
      message: err?.message || String(err),
    });
  }
});

// Explicit route handlers for language edition directories
const editions = ['fr', 'en', 'ja', 'zh-hant', 'zh-hans', 'ko', 'id', 'vi'];

// Route handler for root: serve French edition by default unless explicit ?lang= override is requested
app.get('/', (req, res) => {
  const lang = String(req.query.lang || '').toLowerCase();
  if (lang && editions.includes(lang)) {
    return res.redirect(`/${lang}/`);
  }
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.get(['/studio', '/studio/'], (req, res) => {
  if (!req.path.endsWith('/')) {
    return res.redirect(301, '/studio/');
  }
  res.sendFile(path.join(__dirname, 'studio', 'index.html'));
});

for (const ed of editions) {
  app.get([`/${ed}`, `/${ed}/`], (req, res) => {
    if (!req.path.endsWith('/')) {
      return res.redirect(301, `/${ed}/`);
    }
    res.sendFile(path.join(__dirname, ed, 'index.html'));
  });
}

// Return structured JSON 404 for unknown /api/* routes instead of HTML fallback
app.use('/api', (_req, res) => {
  res.status(404).json({ success: false, detail: 'api_endpoint_not_found' });
});

// Serve static assets from the project root without auto-serving index.html on root
app.use(express.static(__dirname, {
  extensions: ['html'],
  index: false
}));

// Fallback to fr/index.html for unknown HTML navigations
app.use((req, res) => {
  res.sendFile(path.join(__dirname, 'fr', 'index.html'));
});

app.listen(PORT, HOST, () => {
  console.log(`Alexura server running at http://${HOST}:${PORT}`);
  // Background-warm Xenova/whisper-base ONNX model in memory so transcription & Synchro Voix respond fast
  setTimeout(() => warmupWhisper(), 1200);
});
