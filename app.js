/* แอปฝึกพูดสอบกฎหมาย ม.หาดใหญ่ (Law Oral Trainer PWA)
 * รองรับโหมดตรวจ 2 แบบ:
 *   1) AI เสียงตรง (Gemini Audio-Direct API)
 *   2) ออฟไลน์เร็ว (SpeechRecognition + พจนานุกรมแก้ศัพท์กฎหมาย + ตรวจเช็คลิสต์ในเครื่อง)
 */
(function () {
  'use strict';

  const BANK = window.DEFAULT_LAW_BANK;
  if (!BANK) {
    alert('ไม่พบไฟล์คลังข้อสอบ midterm-bank.js');
    return;
  }

  // Unify all classic midterm content + 6 final-exam modules into one clean pool (v17)
  // Deduplicates statutes by (subjectId::section) while preserving urgent_* filter tags!
  BANK.cheatsheets = BANK.cheatsheets || {};
  const classicStatutes = (BANK.statutes || []).map((s) => Object.assign({}, s, { term: 'final' }));
  const DUPLICATE_CLASSIC_CASE_IDS = new Set(['301-222-unreg-main', '301-223-family-main']);
  const classicCases = (BANK.cases || [])
    .filter((c) => !DUPLICATE_CLASSIC_CASE_IDS.has(c.id))
    .map((c) => Object.assign({}, c, {
      term: 'final',
      badge: c.badge && !String(c.badge).includes('ต่อยอดปลายภาค') ? `${c.badge} • ต่อยอดปลายภาค` : c.badge
    }));
  const classicPalaces = (BANK.palaces || []).map((p) => Object.assign({}, p, { term: 'final' }));
  const classicRapids = (BANK.rapidTriggers || []).map((r) => Object.assign({}, r, { term: 'final' }));

  const statuteMap = new Map();
  const orderedStatutes = [];
  const registerStatute = (st, preferOverride) => {
    const key = `${st.subjectId}::${String(st.section || '').trim()}`;
    const existing = statuteMap.get(key);
    if (!existing) {
      const cloned = Object.assign({}, st, { term: 'final', tags: [...new Set(st.tags || [])] });
      statuteMap.set(key, cloned);
      orderedStatutes.push(cloned);
      return;
    }
    const mergedTags = [...new Set([...(existing.tags || []), ...(st.tags || [])])];
    if (preferOverride) {
      const idx = orderedStatutes.indexOf(existing);
      const updated = Object.assign({}, existing, st, { term: 'final', tags: mergedTags });
      statuteMap.set(key, updated);
      if (idx >= 0) orderedStatutes[idx] = updated;
    } else {
      existing.tags = mergedTags;
    }
  };

  // Seed with final-exam statutes first, then merge classic midterm statutes without duplicating sections
  const finalCases = [];
  const finalPalaces = [];
  const finalRapids = [];

  if (Array.isArray(window.FINAL_LAW_MODULES)) {
    window.FINAL_LAW_MODULES.forEach((mod) => {
      if (!mod || !mod.subject || !mod.subject.id) return;
      const sid = mod.subject.id;
      const existingIdx = (BANK.subjects || []).findIndex((sub) => sub.id === sid);
      if (existingIdx >= 0) {
        BANK.subjects[existingIdx] = Object.assign({}, BANK.subjects[existingIdx], mod.subject);
      } else {
        BANK.subjects.push(mod.subject);
      }
      if (mod.cheatsheet) {
        BANK.cheatsheets[sid] = mod.cheatsheet;
      }
      (mod.statutes || []).forEach((s) => {
        registerStatute(Object.assign({}, s, { term: 'final', subjectId: s.subjectId || sid }), true);
      });
      (mod.cases || []).forEach((c) => {
        const normMa = c.modelAnswer
          ? {
            law: c.modelAnswer.law || c.modelAnswer.step1_law || '',
            analysis: c.modelAnswer.analysis || c.modelAnswer.step2_analysis || '',
            conclusion: c.modelAnswer.conclusion || c.modelAnswer.step3_conclusion || ''
          }
          : { law: '', analysis: '', conclusion: '' };
        const normFacts = (c.factsAndTraps || []).map((f, idx) => {
          if (f.label) return f;
          const kwSrc = [f.legalIssue, f.trap, ...(f.statutes || [])].filter(Boolean).join(' ');
          const autoKws = [...new Set([
            ...(f.statutes || []).map((st) => String(st)),
            ...(kwSrc.match(/[\u0E00-\u0E7F]{4,14}/g) || []).slice(0, 6)
          ])];
          return {
            id: f.id || `${c.id}-ft-${idx}`,
            label: f.fact || f.legalIssue || `ประเด็น ${idx + 1}`,
            trapExplanation: f.trap || f.legalIssue || '',
            keywords: Array.isArray(f.keywords) && f.keywords.length ? f.keywords : autoKws
          };
        });
        const normWatch = (c.languageWatchlist || []).map((w) => {
          if (w && typeof w === 'object') return w;
          const parts = String(w || '').split(/\s*(?:→|->)\s*/);
          if (parts.length >= 2) return { spoken: parts[0], written: parts.slice(1).join(' → ') };
          return { spoken: 'ข้อควรระวัง', written: String(w || '') };
        });
        finalCases.push(Object.assign({}, c, {
          term: 'final',
          subjectId: c.subjectId || sid,
          modelAnswer: normMa,
          factsAndTraps: normFacts,
          languageWatchlist: normWatch
        }));
      });
      (mod.palaces || []).forEach((p) => {
        const normStations = (p.stations || []).map((st, idx) => Object.assign({ icon: '📍' }, st, { index: idx }));
        finalPalaces.push(Object.assign({}, p, { term: 'final', subjectId: p.subjectId || sid, stations: normStations }));
      });
      (mod.rapidTriggers || []).forEach((r) => {
        finalRapids.push(Object.assign({}, r, { term: 'final', subjectId: r.subjectId || sid }));
      });
    });
  }

  // Merge classic midterm statutes (unique ones appended; overlapping ones only merge urgent_* tags)
  classicStatutes.forEach((s) => registerStatute(s, false));

  BANK.statutes = orderedStatutes;
  BANK.cases = [...finalCases, ...classicCases];
  BANK.palaces = [...finalPalaces, ...classicPalaces];
  BANK.rapidTriggers = [...finalRapids, ...classicRapids];

  const IS_IOS = /iPad|iPhone|iPod/.test(navigator.userAgent || '') || (navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1);

  const STORAGE_KEYS = {
    apiKey: 'lawTrainer_apiKey',
    model: 'lawTrainer_model',
    resolvedModel: 'lawTrainer_resolvedModel',
    liveModelPool: 'lawTrainer_liveModelPool',
    gradingMode: 'lawTrainer_gradingMode',
    ttsMode: 'lawTrainer_ttsMode',
    customCases: 'lawTrainer_customCases',
    customStatutes: 'lawTrainer_customStatutes',
    customSpots: 'lawTrainer_customSpots',
    mastery: 'lawTrainer_statuteMastery',
    history: 'lawTrainer_history'
  };

  const DEPRECATED_MODELS = new Set(['gemini-2.0-flash']);
  const savedModelRaw = localStorage.getItem(STORAGE_KEYS.model) || 'auto';
  const initialModel = DEPRECATED_MODELS.has(savedModelRaw) ? 'auto' : savedModelRaw;
  if (DEPRECATED_MODELS.has(savedModelRaw)) {
    localStorage.setItem(STORAGE_KEYS.model, 'auto');
  }
  const savedResolvedRaw = localStorage.getItem(STORAGE_KEYS.resolvedModel) || '';
  const initialResolved = DEPRECATED_MODELS.has(savedResolvedRaw) ? '' : savedResolvedRaw;
  if (DEPRECATED_MODELS.has(savedResolvedRaw)) {
    localStorage.setItem(STORAGE_KEYS.resolvedModel, '');
  }

  const state = {
    termFilter: 'all',
    cheatsheetSubject: '301-222',
    subjectFilter: 'all',
    mode: 'palace', // 'palace' | 'recall' | 'radar' | 'exam' | 'manage'
    palaceSubMode: 'walk', // 'walk' | 'rapid'
    palaceBlindMode: false,
    palaceShowCue: true,
    selectedPalaceId: '',
    selectedRapidIndex: 0,
    customSpots: loadJSON(STORAGE_KEYS.customSpots, {}),
    palaceStationStatus: {},
    radarShowAllTags: false,
    radarRevealedTags: {},
    radarDecoyMode: false,
    radarChecked: false,
    radarSelectedCardId: null,
    radarHintMsg: '',
    radarCaseState: {},
    examCheckedStatutes: {},
    brainDumpSec: 60,
    brainDumpInterval: null,
    apiKey: localStorage.getItem(STORAGE_KEYS.apiKey) || '',
    model: initialModel,
    resolvedModel: initialModel !== 'auto' ? initialModel : initialResolved,
    gradingMode: localStorage.getItem(STORAGE_KEYS.gradingMode) || (localStorage.getItem(STORAGE_KEYS.apiKey) ? 'ai_fast' : 'offline'),
    liveModelPool: loadJSON(STORAGE_KEYS.liveModelPool, []),
    activeAbortCtrl: null,
    ttsVoices: [],
    ttsQueue: [],
    ttsActiveId: 0,
    ttsMode: localStorage.getItem(STORAGE_KEYS.ttsMode) || 'auto',
    ttsAudio: null,
    ttsTimer: null,
    ttsWatchdog: null,
    ttsEngineUsed: '',
    currentUtterance: null,
    customCases: loadJSON(STORAGE_KEYS.customCases, []),
    customStatutes: loadJSON(STORAGE_KEYS.customStatutes, []),
    mastery: loadJSON(STORAGE_KEYS.mastery, {}),
    history: loadJSON(STORAGE_KEYS.history, []),
    selectedStatuteId: null,
    selectedRadarCaseId: null,
    selectedExamCaseId: null,
    examScope: 'full', // 'full' | 'sub:ก' | ...
    retryFocusItems: null,
    lastResultByMode: {},
    explainCache: {},
    currentExplainStatute: null,
    deferredInstallPrompt: null,

    // Recording state
    isRecording: false,
    isPaused: false,
    mediaRecorder: null,
    mediaStream: null,
    audioChunks: [],
    recordedBlob: null,
    audioUrl: null,
    audioCtx: null,
    analyser: null,
    meterRaf: null,
    timerInterval: null,
    elapsedSec: 0,
    recognition: null,
    liveTranscript: '',
    liveInterim: '',
    activeDockMode: null,
    shouldStopRecog: false
  };

  // ==================== HELPERS ====================
  function loadJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function saveJSON(key, val) {
    localStorage.setItem(key, JSON.stringify(val));
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getAllStatutes() {
    return [...BANK.statutes, ...state.customStatutes];
  }

  function getAllCases() {
    return [...BANK.cases, ...state.customCases];
  }

  function matchesTerm() {
    return true; // v17 unified pool: all classic midterm + 6 final subjects available together
  }

  function formatSectionBadge(section, customBadge) {
    if (customBadge) return String(customBadge);
    const s = String(section || '').trim();
    if (!s) return '';
    return /^\d/.test(s) ? `ม.${s}` : s;
  }

  function formatSectionLong(section) {
    const s = String(section || '').trim();
    if (!s) return '';
    return /^\d/.test(s) ? `มาตรา ${s}` : s;
  }

  function getFilteredCases() {
    const all = getAllCases().filter(matchesTerm);
    if (state.subjectFilter === 'all') return all;
    return all.filter((c) => c.subjectId === state.subjectFilter);
  }

  function getFilteredStatutes() {
    const all = getAllStatutes().filter(matchesTerm);
    const tagSel = document.getElementById('recallTagFilter');
    const tagFilter = tagSel ? tagSel.value : 'all';
    let list = all;
    if (state.subjectFilter !== 'all') {
      list = list.filter((s) => s.subjectId === state.subjectFilter);
    }
    if (tagFilter === 'urgent') {
      list = list.filter((s) => (s.tags || []).some((t) => t.startsWith('urgent_')));
    } else if (['urgent_unreg', 'urgent_reg', 'urgent_family'].includes(tagFilter)) {
      list = list.filter((s) => (s.tags || []).includes(tagFilter));
    } else if (tagFilter === 'weak') {
      const weak = list.filter((s) => {
        const m = state.mastery[s.id];
        return !m || m.missCount > 0 || (m.lastScore != null && m.lastScore < 85);
      });
      if (weak.length > 0) list = weak;
    }
    return list;
  }

  function findCaseById(id) {
    return getAllCases().find((c) => c.id === id) || getFilteredCases()[0] || getAllCases()[0];
  }

  function findStatuteById(id) {
    return getAllStatutes().find((s) => s.id === id) || getFilteredStatutes()[0] || getAllStatutes()[0];
  }

  function formatTime(sec) {
    const m = String(Math.floor(sec / 60)).padStart(2, '0');
    const s = String(sec % 60).padStart(2, '0');
    return `${m}:${s}`;
  }

  function showLoading(title, sub) {
    document.getElementById('loadingText').textContent = title || 'กำลังประมวลผล...';
    document.getElementById('loadingSub').textContent = sub || 'โปรดรอสักครู่';
    document.getElementById('loadingOverlay').classList.remove('hidden');
  }

  function hideLoading() {
    document.getElementById('loadingOverlay').classList.add('hidden');
  }

  function showStatus(elId, msg, type) {
    const el = document.getElementById(elId);
    if (!el) return;
    el.textContent = msg;
    el.className = 'status-box' + (type ? ` ${type}` : '');
    el.classList.remove('hidden');
  }

  function getDockIdleHint() {
    if (state.gradingMode === 'ai_fast' && state.apiKey) {
      return `พร้อมพูด • ⚡ AI เร็วพิเศษ (${state.resolvedModel || 'อัตโนมัติ'} • 1–3 วิ)`;
    }
    if (state.gradingMode === 'ai' && state.apiKey) {
      return `พร้อมอัดเสียง • 🎙️ AI เสียงตรง (${state.resolvedModel || 'อัตโนมัติ'} • 3–6 วิ)`;
    }
    return 'พร้อมพูด • ออฟไลน์เร็ว (ตรวจคำสำคัญทันที < 1 วิ)';
  }

  function updateBanner() {
    const banner = document.getElementById('infoBanner');
    const isSecure = location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
    if (!isSecure) {
      banner.textContent = '⚠️ หน้านี้ไม่ได้เปิดผ่าน HTTPS — เบราว์เซอร์ Android จะบล็อกไมโครโฟน กรุณาเปิดผ่านลิงก์ HTTPS (เช่น Netlify Drop) หรือ http://localhost บนคอม';
      banner.classList.remove('hidden');
      return;
    }
    if ((state.gradingMode === 'ai' || state.gradingMode === 'ai_fast') && !state.apiKey) {
      banner.innerHTML = '💡 ตอนนี้เลือกโหมด <strong>AI</strong> แต่ยังไม่ได้ใส่คีย์ฟรี — กดปุ่ม <strong>⚙️ ตั้งค่า</strong> เพื่อวาง Gemini API Key หรือกดปุ่มสถานะด้านบนเพื่อสลับเป็น <strong>ออฟไลน์เร็ว</strong> ชั่วคราวได้ครับ';
      banner.classList.remove('hidden');
      return;
    }
    banner.classList.add('hidden');
  }

  function updateModeBadge() {
    const btn = document.getElementById('btnModeBadge');
    const txt = document.getElementById('modeBadgeText');
    if (state.gradingMode === 'ai_fast' && state.apiKey) {
      btn.classList.add('is-ai');
      txt.textContent = '⚡ AI เร็วพิเศษ';
    } else if (state.gradingMode === 'ai' && state.apiKey) {
      btn.classList.add('is-ai');
      txt.textContent = '🎙️ AI เสียงตรง';
    } else if ((state.gradingMode === 'ai' || state.gradingMode === 'ai_fast') && !state.apiKey) {
      btn.classList.remove('is-ai');
      txt.textContent = 'AI (ยังไม่ใส่คีย์)';
    } else {
      btn.classList.remove('is-ai');
      txt.textContent = 'ออฟไลน์เร็ว';
    }
    const dockHint = getDockIdleHint();
    document.querySelectorAll('.voice-dock [data-role="status"]').forEach((el) => {
      if (!state.isRecording) el.textContent = dockHint;
    });
    updateBanner();
  }

  // ==================== THAI LEGAL PHONETIC AUTO-CORRECTOR ====================
  function thaiSpokenDigitsToArabic(text) {
    const map = {
      'ศูนย์': '0', 'หนึ่ง': '1', 'เอ็ด': '1', 'สอง': '2', 'ยี่': '2',
      'สาม': '3', 'สี่': '4', 'ห้า': '5', 'หก': '6', 'เจ็ด': '7', 'แปด': '8', 'เก้า': '9'
    };
    let out = String(text || '');
    // Convert exact spoken Thai digit/number tokens after "มาตรา" (alternation, NOT a character class, so Thai words like "การหมั้น" are never eaten!)
    const digitTok = '(?:ศูนย์|หนึ่ง|เอ็ด|สอง|ยี่|สาม|สี่|ห้า|หก|เจ็ด|แปด|เก้า|พัน|ร้อย|สิบ|[0-9])';
    const re = new RegExp(`มาตรา\\s*(${digitTok}(?:[ \\t]*${digitTok})*)`, 'g');
    out = out.replace(re, (match, seq) => {
      let digits = seq;
      if (/พัน|ร้อย|สิบ/.test(digits)) {
        const clean = parseThaiInteger(digits);
        if (clean > 0) return `มาตรา ${clean}`;
      }
      let buf = '';
      const tokenRe = /ศูนย์|หนึ่ง|เอ็ด|สอง|ยี่|สาม|สี่|ห้า|หก|เจ็ด|แปด|เก้า|[0-9]/g;
      let m;
      while ((m = tokenRe.exec(digits)) !== null) {
        buf += map[m[0]] != null ? map[m[0]] : m[0];
      }
      if (buf.length >= 2 && buf.length <= 4) {
        return `มาตรา ${buf}`;
      }
      return match;
    });
    // Ensure a space separates the section number from immediately following Thai text
    out = out.replace(/มาตรา (\d{2,4})(?=[\u0E00-\u0E7F])/g, 'มาตรา $1 ');
    // Collapse spaced digits like "มาตรา 1 4 3 7"
    out = out.replace(/มาตรา\s*(\d)\s+(\d)\s+(\d)(?:\s+(\d))?/g, (_, a, b, c, d) => `มาตรา ${a}${b}${c}${d || ''}`);
    return out;
  }

  function parseThaiInteger(str) {
    const digitMap = { 'ศูนย์': 0, 'หนึ่ง': 1, 'เอ็ด': 1, 'สอง': 2, 'ยี่': 2, 'สาม': 3, 'สี่': 4, 'ห้า': 5, 'หก': 6, 'เจ็ด': 7, 'แปด': 8, 'เก้า': 9 };
    const unitMap = { 'พัน': 1000, 'ร้อย': 100, 'สิบ': 10 };
    const tokens = str.match(/ศูนย์|หนึ่ง|เอ็ด|สอง|ยี่|สาม|สี่|ห้า|หก|เจ็ด|แปด|เก้า|พัน|ร้อย|สิบ/g);
    if (!tokens) return 0;
    let total = 0;
    let cur = 0;
    for (const tk of tokens) {
      if (digitMap[tk] != null) {
        cur = digitMap[tk];
      } else if (unitMap[tk] != null) {
        total += (cur === 0 ? 1 : cur) * unitMap[tk];
        cur = 0;
      }
    }
    return total + cur;
  }

  function normalizeThaiLegalSpeech(rawText) {
    let text = String(rawText || '').trim();
    text = thaiSpokenDigitsToArabic(text);
    for (const fix of BANK.LEGAL_PHONETIC_FIXES) {
      text = text.replace(fix.pattern, fix.replacement);
    }
    return text.replace(/\s+/g, ' ').trim();
  }

  function mergeSpeechTail(finalStr, interimStr) {
    const f = String(finalStr || '').replace(/\s+/g, ' ').trim();
    const i = String(interimStr || '').replace(/\s+/g, ' ').trim();
    if (!i) return f;
    if (!f) return i;
    if (f.endsWith(i) || f.includes(i)) return f;
    const maxOverlap = Math.min(f.length, i.length, 80);
    for (let len = maxOverlap; len >= 2; len--) {
      if (f.endsWith(i.slice(0, len))) {
        return (f + i.slice(len)).replace(/\s+/g, ' ').trim();
      }
    }
    return `${f} ${i}`.replace(/\s+/g, ' ').trim();
  }

  // Expose helper for verification/debugging
  window.LawTrainerDebug = {
    normalizeThaiLegalSpeech,
    mergeSpeechTail,
    prepareTtsText,
    chunkThaiText,
    pickThaiVoice,
    buildOnlineTtsUrls,
    speakText,
    stopSpeaking,
    buildRadarSegments,
    getRadarCardsForCase,
    gradeRadarPlacements,
    hasSectionRef,
    containsTermPolaritySafe,
    evaluateElementSemantic,
    detectRecallContradictions,
    detectCaseContradictions,
    enforceStrictScoreConsistency,
    evaluateOfflineText: (mode, text) => {
      if (mode === 'palace') {
        return state.palaceSubMode === 'rapid'
          ? evaluateRapidOffline(text, getCurrentRapidItem())
          : evaluatePalaceOffline(text, findPalaceById(state.selectedPalaceId));
      }
      if (mode === 'recall') return evaluateRecallOffline(text, findStatuteById(state.selectedStatuteId));
      if (mode === 'radar') return evaluateRadarOffline(text, findCaseById(state.selectedRadarCaseId));
      return evaluateExamOffline(text, findCaseById(state.selectedExamCaseId));
    },
    renderResult: (mode, res) => renderResultCard(mode, res)
  };

  // ==================== TTS (Dual-Engine: Device Thai + Online Fallback) ====================
  const THAI_COMBINING_RE = /[\u0E31\u0E34-\u0E3A\u0E47-\u0E4E]/;

  function loadTtsVoices() {
    if (!('speechSynthesis' in window)) return [];
    const v = window.speechSynthesis.getVoices() || [];
    if (v.length) state.ttsVoices = v;
    return state.ttsVoices;
  }

  function getTtsRate() {
    const raw = parseFloat(document.getElementById('ttsRate')?.value || '1');
    if (!Number.isFinite(raw)) return 1;
    return Math.min(1.5, Math.max(0.75, raw));
  }

  function prepareTtsText(text) {
    let clean = String(text || '');
    // Strip decorative emojis, variation selectors, and arrow/bullet symbols
    clean = clean.replace(/[🔊🏠⚡💡★⚠️•→🎯🤔🧩🎬📖✨⏱🙈✏️📋🔄➕📚🎙🎤️]/g, ' ');
    clean = clean.replace(/\uFE0F/g, '');
    // Expand common Thai legal abbreviations for clearer pronunciation
    clean = clean
      .replace(/ป\.พ\.พ\./g, 'ประมวลกฎหมายแพ่งและพาณิชย์ ')
      .replace(/ป\.วิ\.พ\./g, 'ประมวลกฎหมายวิธีพิจารณาความแพ่ง ')
      .replace(/ป\.วิ\.อ\./g, 'ประมวลกฎหมายวิธีพิจารณาความอาญา ')
      .replace(/ม\.(\s*\d+)/g, 'มาตรา $1')
      .replace(/ว\.(\s*\d+)/g, 'วรรค $1');
    return clean.replace(/\s+/g, ' ').trim();
  }

  function sliceThaiSafe(str, maxLen) {
    const out = [];
    let start = 0;
    while (start < str.length) {
      let end = Math.min(start + maxLen, str.length);
      if (end < str.length) {
        // Back off if we would split a Thai combining vowel or tone mark from its base character
        while (end > start + 1 && THAI_COMBINING_RE.test(str[end])) {
          end -= 1;
        }
      }
      const slice = str.slice(start, end).trim();
      if (slice) out.push(slice);
      start = end;
      while (start < str.length && /\s/.test(str[start])) start += 1;
    }
    return out;
  }

  function chunkThaiText(text, maxLen = 140) {
    const clean = String(text || '').replace(/\s+/g, ' ').trim();
    if (!clean) return [];
    const parts = clean.split(/(?:\.\.\.|[\n。!?]+|(?<=\s))/).filter(Boolean);
    const chunks = [];
    let cur = '';
    for (const part of parts) {
      if ((cur + part).length <= maxLen) {
        cur += part;
      } else {
        if (cur.trim()) chunks.push(cur.trim());
        if (part.length > maxLen) {
          chunks.push(...sliceThaiSafe(part, maxLen));
          cur = '';
        } else {
          cur = part;
        }
      }
    }
    if (cur.trim()) chunks.push(cur.trim());
    // Final safety pass: ensure no chunk exceeds maxLen or begins with a combining mark
    const safe = [];
    for (const ch of chunks) {
      if (ch.length <= maxLen) {
        safe.push(ch);
      } else {
        safe.push(...sliceThaiSafe(ch, maxLen));
      }
    }
    return safe;
  }

  function pickThaiVoice() {
    const voices = loadTtsVoices();
    const thai = voices.filter((v) => {
      const lang = v?.lang || '';
      const name = v?.name || '';
      return /^th([-_]|$)/i.test(lang) || /thai|ไทย|premwadee|niwat|pattara|kanya/i.test(name);
    });
    if (!thai.length) return null;
    // Ranking: (1) Microsoft Natural / Premwadee / Niwat or Google Thai, (2) localService Thai, (3) any Thai voice
    const preferred = thai.find((v) => /(microsoft.*(natural|premwadee|niwat)|premwadee|niwat|google.*thai|google\s*ไทย|google\s*th)/i.test(v.name || ''));
    if (preferred) return preferred;
    return thai.find((v) => v.localService) || thai[0];
  }

  function buildOnlineTtsUrls(chunk) {
    const q = encodeURIComponent(String(chunk || ''));
    return [
      `https://translate.googleapis.com/translate_tts?client=gtx&ie=UTF-8&tl=th&q=${q}`,
      `https://translate.google.com/translate_tts?ie=UTF-8&tl=th&client=tw-ob&q=${q}`
    ];
  }

  function showTtsToast(msg) {
    const toast = document.getElementById('ttsToast');
    const txt = document.getElementById('ttsToastText');
    if (txt) txt.textContent = msg;
    if (toast) toast.classList.remove('hidden');
  }

  function hideTtsToast() {
    const toast = document.getElementById('ttsToast');
    if (toast) toast.classList.add('hidden');
  }

  function clearTtsTimers() {
    if (state.ttsTimer) {
      clearTimeout(state.ttsTimer);
      state.ttsTimer = null;
    }
    if (state.ttsWatchdog) {
      clearTimeout(state.ttsWatchdog);
      state.ttsWatchdog = null;
    }
  }

  function stopSpeaking() {
    state.ttsActiveId += 1;
    clearTtsTimers();
    state.ttsQueue = [];
    state.currentUtterance = null;
    state.ttsEngineUsed = '';
    if (state.ttsAudio) {
      try {
        state.ttsAudio.onended = null;
        state.ttsAudio.onerror = null;
        state.ttsAudio.onplaying = null;
        state.ttsAudio.pause();
        state.ttsAudio.removeAttribute('src');
        state.ttsAudio.load();
      } catch {}
    }
    if ('speechSynthesis' in window) {
      try {
        if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
          window.speechSynthesis.cancel();
        }
      } catch {}
    }
    hideTtsToast();
  }

  function speakOnlineThai(chunks, runId, startIndex = 0) {
    if (runId !== state.ttsActiveId || !chunks.length || startIndex >= chunks.length) {
      if (runId === state.ttsActiveId) hideTtsToast();
      return;
    }
    state.ttsEngineUsed = 'online';
    if (!state.ttsAudio) {
      state.ttsAudio = new Audio();
      state.ttsAudio.preload = 'auto';
    }
    const audio = state.ttsAudio;

    const playChunk = (idx, urlIdx) => {
      if (runId !== state.ttsActiveId) return;
      if (idx >= chunks.length) {
        state.ttsEngineUsed = '';
        hideTtsToast();
        return;
      }
      const urls = buildOnlineTtsUrls(chunks[idx]);
      if (urlIdx >= urls.length) {
        state.ttsEngineUsed = '';
        hideTtsToast();
        alert('ไม่สามารถเล่นเสียงไทยออนไลน์ได้ — กรุณาตรวจสอบอินเทอร์เน็ต หรือติดตั้งเสียงภาษาไทยในเครื่อง/แท็บเล็ต แล้วลองใหม่อีกครั้งครับ');
        return;
      }

      clearTtsTimers();
      let settled = false;
      const tryNextUrl = () => {
        if (settled || runId !== state.ttsActiveId) return;
        settled = true;
        clearTtsTimers();
        playChunk(idx, urlIdx + 1);
      };

      showTtsToast(`🔊 กำลังอ่านออกเสียง (เสียงไทยออนไลน์ • ${idx + 1}/${chunks.length})`);

      audio.onplaying = () => {
        if (runId !== state.ttsActiveId) return;
        settled = true;
        clearTtsTimers();
        try { audio.playbackRate = getTtsRate(); } catch {}
      };
      audio.onended = () => {
        if (runId !== state.ttsActiveId) return;
        settled = true;
        clearTtsTimers();
        playChunk(idx + 1, 0);
      };
      audio.onerror = () => {
        tryNextUrl();
      };

      audio.src = urls[urlIdx];
      try { audio.playbackRate = getTtsRate(); } catch {}

      state.ttsWatchdog = setTimeout(() => {
        if (!settled && runId === state.ttsActiveId && audio.paused) {
          tryNextUrl();
        }
      }, 7000);

      try {
        const playPromise = audio.play();
        if (playPromise && typeof playPromise.catch === 'function') {
          playPromise.catch((err) => {
            if (runId !== state.ttsActiveId || settled) return;
            if (err && err.name === 'NotAllowedError') {
              settled = true;
              clearTtsTimers();
              hideTtsToast();
              alert('เบราว์เซอร์บล็อกการเล่นเสียงอัตโนมัติ — กรุณาแตะปุ่มฟังเสียงอีกครั้งครับ');
              return;
            }
            if (err && err.name === 'AbortError') return;
            tryNextUrl();
          });
        }
      } catch {
        tryNextUrl();
      }
    };

    playChunk(startIndex, 0);
  }

  function speakDeviceThai(chunks, runId, allowOnlineFallback) {
    if (runId !== state.ttsActiveId || !chunks.length) return;
    if (!('speechSynthesis' in window)) {
      if (allowOnlineFallback && navigator.onLine !== false) {
        speakOnlineThai(chunks, runId, 0);
      } else {
        hideTtsToast();
        alert('เบราว์เซอร์นี้ไม่รองรับเสียงในเครื่อง — กรุณาเปลี่ยนโหมดเสียงอ่านใน ⚙️ ตั้งค่า เป็น "เสียงไทยออนไลน์" ครับ');
      }
      return;
    }

    const thVoice = pickThaiVoice();
    if (!thVoice) {
      if (allowOnlineFallback && navigator.onLine !== false) {
        speakOnlineThai(chunks, runId, 0);
      } else {
        hideTtsToast();
        alert('ไม่พบเสียงภาษาไทยในเครื่องนี้ — กรุณาเปลี่ยนโหมดใน ⚙️ ตั้งค่า เป็น "อัตโนมัติ" หรือ "เสียงไทยออนไลน์" หรือติดตั้งเสียงภาษาไทยในเครื่องครับ');
      }
      return;
    }

    const synth = window.speechSynthesis;
    state.ttsEngineUsed = 'device';
    state.ttsQueue = chunks.slice();

    const playIdx = (idx) => {
      if (runId !== state.ttsActiveId) return;
      if (idx >= chunks.length) {
        state.currentUtterance = null;
        state.ttsEngineUsed = '';
        hideTtsToast();
        return;
      }

      clearTtsTimers();
      let started = false;
      let finished = false;
      const utt = new SpeechSynthesisUtterance(chunks[idx]);
      utt.lang = 'th-TH';
      utt.volume = 1;
      utt.rate = getTtsRate();
      utt.voice = thVoice;

      showTtsToast(`🔊 กำลังอ่านออกเสียง (เสียงในเครื่อง • ${idx + 1}/${chunks.length})`);

      const fallbackToOnline = () => {
        if (finished || runId !== state.ttsActiveId) return;
        finished = true;
        clearTtsTimers();
        state.currentUtterance = null;
        try {
          if (synth.speaking || synth.pending) synth.cancel();
        } catch {}
        if (allowOnlineFallback && navigator.onLine !== false) {
          speakOnlineThai(chunks, runId, idx);
        } else {
          state.ttsEngineUsed = '';
          hideTtsToast();
          alert('ไม่สามารถเล่นเสียงอ่านในเครื่องได้ — กรุณาตรวจสอบระดับเสียงสื่อ (Media Volume) และเสียงภาษาไทยในเครื่อง หรือสลับเป็นโหมด "เสียงไทยออนไลน์" ใน ⚙️ ตั้งค่าครับ');
        }
      };

      utt.onstart = () => {
        if (runId !== state.ttsActiveId) return;
        started = true;
        clearTtsTimers();
      };

      utt.onend = () => {
        if (finished || runId !== state.ttsActiveId) return;
        finished = true;
        clearTtsTimers();
        state.ttsTimer = setTimeout(() => playIdx(idx + 1), 40);
      };

      utt.onerror = (ev) => {
        const code = ev?.error || '';
        if (code === 'canceled' || code === 'interrupted') return;
        fallbackToOnline();
      };

      // Keep strong reference to prevent Chrome Android GC mid-utterance
      state.currentUtterance = utt;

      state.ttsWatchdog = setTimeout(() => {
        if (!started && !finished && runId === state.ttsActiveId) {
          fallbackToOnline();
        }
      }, 2000);

      try {
        synth.speak(utt);
        if (synth.paused) synth.resume();
      } catch (e) {
        console.error('TTS speak error:', e);
        fallbackToOnline();
      }
    };

    playIdx(0);
  }

  function speakText(text) {
    const cleaned = prepareTtsText(text);
    const chunks = chunkThaiText(cleaned, 140);
    if (!chunks.length) return;

    const wasSynthActive = ('speechSynthesis' in window) && (window.speechSynthesis.speaking || window.speechSynthesis.pending);
    stopSpeaking();
    const runId = state.ttsActiveId;
    const mode = state.ttsMode || 'auto';

    if (mode === 'online') {
      speakOnlineThai(chunks, runId, 0);
      return;
    }

    if (mode === 'device') {
      if (wasSynthActive) {
        state.ttsTimer = setTimeout(() => speakDeviceThai(chunks, runId, false), 120);
      } else {
        speakDeviceThai(chunks, runId, false);
      }
      return;
    }

    // auto (default): use genuine Thai device voice if present, else online Thai immediately
    if (pickThaiVoice()) {
      if (wasSynthActive) {
        state.ttsTimer = setTimeout(() => speakDeviceThai(chunks, runId, true), 120);
      } else {
        speakDeviceThai(chunks, runId, true);
      }
    } else {
      speakOnlineThai(chunks, runId, 0);
    }
  }

  // ==================== VOICE DOCK MOUNTING & RECORDING ====================
  function mountVoiceDockForMode(mode) {
    if (!['palace', 'recall', 'radar', 'exam'].includes(mode)) return;
    const slot = document.querySelector(`.voice-dock-slot[data-dock-mode="${mode}"]`);
    if (!slot) return;
    if (slot.dataset.mounted === '1') return;

    const tpl = document.getElementById('voiceDockTemplate');
    const frag = tpl.content.cloneNode(true);
    slot.innerHTML = '';
    slot.appendChild(frag);
    slot.dataset.mounted = '1';

    const dock = slot.querySelector('.voice-dock');
    const stEl = dock.querySelector('[data-role="status"]');
    if (stEl) stEl.textContent = getDockIdleHint();
    dock.querySelector('[data-action="start"]').addEventListener('click', () => startRecording(mode, dock));
    dock.querySelector('[data-action="pause"]').addEventListener('click', () => togglePauseRecording(dock));
    dock.querySelector('[data-action="stop"]').addEventListener('click', () => stopAndGrade(mode, dock));
    dock.querySelector('[data-action="gradeText"]').addEventListener('click', () => {
      const text = dock.querySelector('[data-role="manualText"]').value.trim();
      if (!text) {
        alert('กรุณาวางหรือพิมพ์ข้อความคำตอบก่อนกดตรวจครับ');
        return;
      }
      const cleaned = normalizeThaiLegalSpeech(text);
      if ((state.gradingMode === 'ai_fast' || state.gradingMode === 'ai') && state.apiKey) {
        runGeminiTextGrading(mode, cleaned, dock);
      } else {
        runOfflineEvaluation(mode, cleaned);
      }
    });

    if (IS_IOS && (!state.apiKey || state.gradingMode === 'offline')) {
      const manualBox = dock.querySelector('.manual-fallback');
      if (manualBox) manualBox.open = true;
      const hint = document.createElement('div');
      hint.className = 'ios-mic-hint';
      hint.textContent = '💡 บน iPhone: ใส่ Gemini API Key ฟรีใน ⚙️ ตั้งค่า เพื่ออัดเสียงตรงให้ AI ตรวจ หรือแตะช่องข้อความด้านล่างแล้วกดไมค์ 🎤 บนคีย์บอร์ด iPhone พูดแทนพิมพ์ได้เลยครับ';
      dock.appendChild(hint);
    }
  }

  function getSupportedAudioMime() {
    if (typeof MediaRecorder === 'undefined') return '';
    const candidates = [
      'audio/webm;codecs=opus',
      'audio/webm',
      'audio/ogg;codecs=opus',
      'audio/mp4'
    ];
    for (const mime of candidates) {
      if (MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(mime)) return mime;
    }
    return '';
  }

  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const res = String(reader.result || '');
        const idx = res.indexOf(',');
        resolve(idx >= 0 ? res.slice(idx + 1) : res);
      };
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }

  function setDockRecordingUI(dock, phase, statusText) {
    const startBtn = dock.querySelector('[data-action="start"]');
    const pauseBtn = dock.querySelector('[data-action="pause"]');
    const stopBtn = dock.querySelector('[data-action="stop"]');
    const statusEl = dock.querySelector('[data-role="status"]');
    if (statusText) statusEl.textContent = statusText;

    if (phase === 'idle') {
      startBtn.classList.remove('hidden');
      pauseBtn.classList.add('hidden');
      stopBtn.classList.add('hidden');
      pauseBtn.querySelector('.rec-label').textContent = 'พักคิด';
      pauseBtn.querySelector('.rec-icon').textContent = '⏸';
    } else if (phase === 'recording') {
      startBtn.classList.add('hidden');
      pauseBtn.classList.remove('hidden');
      stopBtn.classList.remove('hidden');
      pauseBtn.querySelector('.rec-label').textContent = 'พักคิด';
      pauseBtn.querySelector('.rec-icon').textContent = '⏸';
    } else if (phase === 'paused') {
      startBtn.classList.add('hidden');
      pauseBtn.classList.remove('hidden');
      stopBtn.classList.remove('hidden');
      pauseBtn.querySelector('.rec-label').textContent = 'พูดต่อ';
      pauseBtn.querySelector('.rec-icon').textContent = '▶️';
    }
  }

  async function startRecording(mode, dock) {
    if (state.isRecording) return;
    stopSpeaking();

    const wantAudioDirect = state.gradingMode === 'ai' && !!state.apiKey;
    const wantFastAI = state.gradingMode === 'ai_fast' && !!state.apiKey;
    const hasSR = !!(window.SpeechRecognition || window.webkitSpeechRecognition);
    // On Android Chrome, avoid running getUserMedia + SpeechRecognition at the same time (prevents mic lock conflicts)
    const useSpeechOnly = !wantAudioDirect && hasSR;

    state.activeDockMode = mode;
    state.liveTranscript = '';
    state.liveInterim = '';
    state.audioChunks = [];
    state.elapsedSec = 0;
    const manualEl = dock.querySelector('[data-role="manualText"]');
    if (manualEl) manualEl.value = '';
    dock.querySelector('[data-role="timer"]').textContent = '00:00';
    const liveWrap = dock.querySelector('[data-role="liveWrap"]');
    const liveText = dock.querySelector('[data-role="liveText"]');

    if (useSpeechOnly) {
      const started = await startSpeechRecogReliable(dock);
      if (started) {
        state.isRecording = true;
        state.isPaused = false;
        liveWrap.classList.remove('hidden');
        liveText.textContent = 'กำลังฟังเสียง... พูดได้เลยครับ';
        startTimer(dock);
        setDockRecordingUI(
          dock,
          'recording',
          wantFastAI
            ? 'กำลังฟังเสียง (⚡ AI เร็วพิเศษ) — พูดจบกดหยุด จะส่งข้อความให้ AI ตรวจใน 1–3 วิ'
            : 'กำลังฟังเสียง (ออฟไลน์เร็ว) — พูดจบกดหยุดตรวจทันที'
        );
        return;
      }
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      alert('ไม่สามารถเข้าถึงไมโครโฟนได้ — บนแท็บเล็ต Android ต้องเปิดผ่านลิงก์ HTTPS และอนุญาตไมโครโฟนใน Chrome ครับ');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      state.mediaStream = stream;

      const mime = getSupportedAudioMime();
      const opts = mime ? { mimeType: mime, audioBitsPerSecond: 16000 } : { audioBitsPerSecond: 16000 };
      const recorder = new MediaRecorder(stream, opts);
      state.mediaRecorder = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) state.audioChunks.push(ev.data);
      };
      recorder.start(250);

      setupMeter(stream, dock);
      liveWrap.classList.add('hidden');

      state.isRecording = true;
      state.isPaused = false;
      startTimer(dock);
      setDockRecordingUI(
        dock,
        'recording',
        IS_IOS
          ? 'กำลังอัดเสียงบน iPhone (🎙️ AI ฟังเสียงตรง) — พูดจบกดหยุดเพื่อตรวจทันที'
          : 'กำลังอัดเสียง (🎙️ AI เสียงตรง 16kbps) — หยุดคิดได้ไม่ตัดคำ'
      );
    } catch (err) {
      console.error(err);
      alert('เปิดไมโครโฟนไม่สำเร็จ: ' + (err.message || err.name) + '\nกรุณากด "อนุญาต (Allow)" การใช้ไมโครโฟนในเบราว์เซอร์');
    }
  }

  function setupMeter(stream, dock) {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      state.audioCtx = new AudioCtx();
      const src = state.audioCtx.createMediaStreamSource(stream);
      const analyser = state.audioCtx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      state.analyser = analyser;

      const data = new Uint8Array(analyser.frequencyBinCount);
      const fill = dock.querySelector('[data-role="meter"]');

      const tick = () => {
        if (!state.isRecording || !state.analyser) {
          if (fill) fill.style.width = '0%';
          return;
        }
        if (state.isPaused) {
          if (fill) fill.style.width = '0%';
        } else {
          state.analyser.getByteFrequencyData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i++) sum += data[i];
          const avg = sum / data.length;
          const pct = Math.min(100, Math.round((avg / 90) * 100));
          if (fill) fill.style.width = pct + '%';
        }
        state.meterRaf = requestAnimationFrame(tick);
      };
      state.meterRaf = requestAnimationFrame(tick);
    } catch {
      // Ignore if AudioContext blocked
    }
  }

  function startTimer(dock) {
    clearInterval(state.timerInterval);
    const timerEl = dock.querySelector('[data-role="timer"]');
    state.timerInterval = setInterval(() => {
      if (!state.isPaused) {
        state.elapsedSec++;
        timerEl.textContent = formatTime(state.elapsedSec);
      }
    }, 1000);
  }

  function togglePauseRecording(dock) {
    if (!state.isRecording) return;
    if (!state.isPaused) {
      state.isPaused = true;
      if (state.mediaRecorder && state.mediaRecorder.state === 'recording') state.mediaRecorder.pause();
      if (state.recognition) {
        state.shouldStopRecog = true;
        try { state.recognition.stop(); } catch {}
      }
      setDockRecordingUI(dock, 'paused', 'พักอัดชั่วคราว — กด "พูดต่อ" เมื่อพร้อม หรือกด "หยุด & ตรวจคำตอบ"');
    } else {
      state.isPaused = false;
      if (state.mediaRecorder && state.mediaRecorder.state === 'paused') state.mediaRecorder.resume();
      if (state.gradingMode !== 'ai' || !state.apiKey) {
        startSpeechRecogIfAvailable(dock);
      }
      setDockRecordingUI(dock, 'recording', 'กำลังอัดเสียงต่อ...');
    }
  }

  function startSpeechRecogIfAvailable(dock) {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      const liveText = dock.querySelector('[data-role="liveText"]');
      if (liveText) liveText.textContent = 'เบราว์เซอร์นี้ไม่รองรับพิมพ์เสียงสด — ใช้โหมด AI เสียงตรง หรือวางข้อความด้านล่างแทนได้';
      return false;
    }
    state.shouldStopRecog = false;
    const recog = new SR();
    recog.lang = 'th-TH';
    recog.continuous = true;
    recog.interimResults = true;
    let baseFinal = state.liveTranscript ? state.liveTranscript + ' ' : '';

    recog.onresult = (event) => {
      let interim = '';
      let addedFinal = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const transcript = event.results[i][0].transcript;
        if (event.results[i].isFinal) {
          addedFinal += transcript + ' ';
        } else {
          interim += transcript;
        }
      }
      if (addedFinal) {
        baseFinal += addedFinal;
        state.liveTranscript = baseFinal.trim();
      }
      state.liveInterim = interim.trim();
      const liveText = dock.querySelector('[data-role="liveText"]');
      if (liveText) liveText.textContent = normalizeThaiLegalSpeech(mergeSpeechTail(state.liveTranscript, state.liveInterim)) || 'กำลังฟังเสียง...';
    };

    recog.onerror = () => {
      // ignore no-speech auto errors
    };

    recog.onend = () => {
      if (state.liveInterim) {
        const flushed = mergeSpeechTail(baseFinal, state.liveInterim);
        baseFinal = flushed ? flushed + ' ' : '';
        state.liveTranscript = flushed;
        state.liveInterim = '';
      }
      if (state.isRecording && !state.isPaused && !state.shouldStopRecog) {
        try { recog.start(); } catch {}
      }
    };

    try {
      recog.start();
      state.recognition = recog;
      return true;
    } catch {
      return false;
    }
  }

  async function startSpeechRecogReliable(dock) {
    // Clean any lingering previous recognition session first
    if (state.recognition) {
      try {
        state.recognition.onend = null;
        state.recognition.onerror = null;
        state.recognition.onresult = null;
        state.recognition.abort();
      } catch {}
      state.recognition = null;
      await new Promise((r) => setTimeout(r, 180));
    }
    if (startSpeechRecogIfAvailable(dock)) return true;
    // Retry once after short delay in case Android SpeechRecognizer was still releasing
    await new Promise((r) => setTimeout(r, 280));
    return startSpeechRecogIfAvailable(dock);
  }

  function cleanupAudioHardware() {
    clearInterval(state.timerInterval);
    if (state.meterRaf) cancelAnimationFrame(state.meterRaf);
    state.shouldStopRecog = true;
    if (state.recognition) {
      try {
        state.recognition.onend = null;
        state.recognition.onerror = null;
        state.recognition.onresult = null;
        state.recognition.abort();
      } catch {}
      state.recognition = null;
    }
    if (state.audioCtx) {
      try { state.audioCtx.close(); } catch {}
      state.audioCtx = null;
    }
    state.analyser = null;
    if (state.mediaStream) {
      state.mediaStream.getTracks().forEach((t) => t.stop());
      state.mediaStream = null;
    }
  }

  async function stopAndGrade(mode, dock) {
    if (!state.isRecording) return;
    state.isRecording = false;
    state.isPaused = false;
    setDockRecordingUI(dock, 'idle', 'กำลังเตรียมตรวจคำตอบ...');

    const rec = state.mediaRecorder;
    let blob = null;
    if (rec && rec.state !== 'inactive') {
      blob = await new Promise((resolve) => {
        rec.onstop = () => {
          const outMime = rec.mimeType || 'audio/webm';
          resolve(new Blob(state.audioChunks, { type: outMime }));
        };
        rec.stop();
      });
    }
    // Gracefully stop SpeechRecognition first so Android Chrome flushes the final sentence
    if (state.recognition) {
      state.shouldStopRecog = true;
      const activeRecog = state.recognition;
      await new Promise((resolve) => {
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          clearTimeout(waitTimer);
          resolve();
        };
        const prevOnEnd = activeRecog.onend;
        activeRecog.onend = () => {
          if (typeof prevOnEnd === 'function') {
            try { prevOnEnd(); } catch {}
          }
          finish();
        };
        const waitTimer = setTimeout(finish, 450);
        try { activeRecog.stop(); } catch { finish(); }
      });
    }

    const rawSpeech = mergeSpeechTail(state.liveTranscript, state.liveInterim);
    state.liveTranscript = rawSpeech;
    state.liveInterim = '';

    cleanupAudioHardware();
    state.mediaRecorder = null;

    if (blob && blob.size > 0) {
      state.recordedBlob = blob;
      if (state.audioUrl) URL.revokeObjectURL(state.audioUrl);
      state.audioUrl = URL.createObjectURL(blob);
      const wrap = dock.querySelector('[data-role="playbackWrap"]');
      const audioEl = dock.querySelector('[data-role="audioPlayer"]');
      audioEl.src = state.audioUrl;
      wrap.classList.remove('hidden');
    }

    const wantFastAI = state.gradingMode === 'ai_fast' && !!state.apiKey;
    const wantAudioDirect = state.gradingMode === 'ai' && !!state.apiKey;
    const cleaned = normalizeThaiLegalSpeech(rawSpeech || dock.querySelector('[data-role="manualText"]').value);

    if (wantFastAI) {
      if (cleaned) {
        dock.querySelector('[data-role="manualText"]').value = cleaned;
        await runGeminiTextGrading(mode, cleaned, dock);
      } else if (blob && blob.size > 0) {
        await runGeminiAudioGrading(mode, blob, dock);
      } else {
        dock.querySelector('[data-role="status"]').textContent = 'ยังจับข้อความเสียงไม่ได้ — กรุณาลองพูดใหม่อีกครั้ง หรือสลับเป็นโหมด AI เสียงตรงครับ';
      }
      return;
    }

    if (wantAudioDirect && blob && blob.size > 0) {
      await runGeminiAudioGrading(mode, blob, dock);
    } else {
      if (!cleaned) {
        dock.querySelector('[data-role="status"]').textContent = 'ยังจับข้อความเสียงไม่ได้ — กรุณาลองพูดอีกครั้ง หรือใส่คีย์ AI ฟรีครับ';
        return;
      }
      dock.querySelector('[data-role="manualText"]').value = cleaned;
      runOfflineEvaluation(mode, cleaned);
      dock.querySelector('[data-role="status"]').textContent = 'ตรวจแบบออฟไลน์เร็วเสร็จเรียบร้อย (< 1 วินาที)';
    }
  }

  // ==================== GEMINI AUDIO-DIRECT API & AUTO-DISCOVERY ====================
  const FALLBACK_MODELS = [
    'gemini-3.7-flash',
    'gemini-3.8-flash',
    'gemini-3.6-flash',
    'gemini-3.5-flash-lite',
    'gemini-3.1-flash-lite',
    'gemini-3.0-flash'
  ];

  function scoreModelCandidate(id) {
    const low = id.toLowerCase();
    let score = 0;
    if (low.includes('flash')) score += 100;
    if (low.includes('flash-lite')) score += 8; // prefer flash-lite for fast, reliable text grading
    if (low.includes('preview') || low.includes('exp')) score -= 18;
    if (low.includes('pro')) score -= 30;
    if (low.includes('thinking')) score -= 40;
    const ver = low.match(/gemini-(\d+)(?:\.(\d+))?/);
    if (ver) {
      score += parseInt(ver[1], 10) * 20 + (ver[2] ? parseInt(ver[2], 10) * 2 : 0);
    }
    return score;
  }

  async function fetchLiveGeminiModels(apiKey) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`;
      const res = await fetch(url);
      if (!res.ok) return [];
      const data = await res.json();
      const raw = Array.isArray(data.models) ? data.models : [];
      const blocked = /embedding|imagen|veo|tts|aqa|robotics|computer-use|live|gemma|learnlm|image-generation/i;
      const ids = raw
        .filter((m) => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
        .map((m) => String(m.name || '').replace(/^models\//, ''))
        .filter((id) => id.toLowerCase().startsWith('gemini') && !blocked.test(id));
      ids.sort((a, b) => scoreModelCandidate(b) - scoreModelCandidate(a));
      return [...new Set(ids)];
    } catch {
      return [];
    }
  }

  function populateModelDropdown(liveModels, selectedValue) {
    const sel = document.getElementById('modelSelect');
    if (!sel) return;
    const merged = [...new Set([...(liveModels || []), ...FALLBACK_MODELS])];
    const opts = ['<option value="auto">เลือกอัตโนมัติ (แนะนำ: ค้นหารุ่นล่าสุดที่ใช้ได้ฟรี)</option>'];
    for (const id of merged) {
      opts.push(`<option value="${escapeHtml(id)}">${escapeHtml(id)}</option>`);
    }
    sel.innerHTML = opts.join('');
    if (selectedValue && [...sel.options].some((o) => o.value === selectedValue)) {
      sel.value = selectedValue;
    } else {
      sel.value = 'auto';
    }
  }

  async function pingGeminiModel(apiKey, modelId) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelId)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contents: [{ parts: [{ text: 'ตอบคำเดียวว่า OK' }] }] })
    });
    if (res.ok) return { ok: true, status: res.status };
    const errText = await res.text().catch(() => '');
    let msg = `HTTP ${res.status}`;
    try {
      const parsed = JSON.parse(errText);
      if (parsed?.error?.message) msg = `HTTP ${res.status}: ${parsed.error.message}`;
    } catch {}
    return { ok: false, status: res.status, message: msg };
  }

  async function discoverWorkingModel(apiKey, preferredModel) {
    const liveModels = await fetchLiveGeminiModels(apiKey);
    const candidates = [];
    if (preferredModel && preferredModel !== 'auto') candidates.push(preferredModel);
    for (const m of liveModels) {
      if (!candidates.includes(m)) candidates.push(m);
    }
    for (const m of FALLBACK_MODELS) {
      if (!candidates.includes(m)) candidates.push(m);
    }

    let lastErr = { status: 404, message: 'ไม่พบรุ่น AI ที่ใช้งานได้' };
    const maxTries = Math.min(candidates.length, 8);
    for (let i = 0; i < maxTries; i++) {
      const m = candidates[i];
      const r = await pingGeminiModel(apiKey, m);
      if (r.ok) {
        state.resolvedModel = m;
        state.liveModelPool = liveModels;
        localStorage.setItem(STORAGE_KEYS.resolvedModel, m);
        saveJSON(STORAGE_KEYS.liveModelPool, liveModels);
        populateModelDropdown(liveModels, state.model === 'auto' ? 'auto' : m);
        return { ok: true, model: m, liveModels };
      }
      lastErr = r;
      // If auth/key error (400/401/403), no point retrying other models
      if (r.status === 400 || r.status === 401 || r.status === 403) break;
    }
    populateModelDropdown(liveModels, state.model);
    return { ok: false, ...lastErr, liveModels };
  }

  function buildThinkingConfigForModel(modelId) {
    const low = String(modelId || '').toLowerCase();
    // Gemini 3.x / 4.x use thinkingLevel: "minimal"; Gemini 2.5 uses thinkingBudget: 0
    if (/gemini-(?:3|4)/.test(low)) {
      return { thinkingLevel: 'minimal' };
    }
    if (/gemini-2\.5/.test(low)) {
      return { thinkingBudget: 0 };
    }
    return null;
  }

  function parseGeminiJsonSafe(rawText) {
    const stripped = String(rawText || '')
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/```\s*$/i, '')
      .trim();
    try {
      return JSON.parse(stripped);
    } catch {
      const first = stripped.indexOf('{');
      const last = stripped.lastIndexOf('}');
      if (first >= 0 && last > first) {
        return JSON.parse(stripped.slice(first, last + 1));
      }
      throw new Error('AI ตอบรูปแบบไม่สมบูรณ์ ลองกดส่งอีกครั้ง');
    }
  }

  async function postGenerateContent(modelId, parts, systemText, skipThinking, timeoutMs) {
    const effectiveTimeout = Math.max(5000, Number(timeoutMs) || 15000);
    const timeoutSec = Math.round(effectiveTimeout / 1000);
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelId)}:generateContent?key=${encodeURIComponent(state.apiKey)}`;
    const genCfg = {
      responseMimeType: 'application/json',
      temperature: 0,
      maxOutputTokens: 2048
    };
    if (!skipThinking) {
      const tc = buildThinkingConfigForModel(modelId);
      if (tc) genCfg.thinkingConfig = tc;
    }
    const body = {
      contents: [{ role: 'user', parts }],
      generationConfig: genCfg
    };
    if (systemText) {
      body.systemInstruction = { parts: [{ text: systemText }] };
    }

    const ctrl = new AbortController();
    state.activeAbortCtrl = ctrl;
    const timeoutId = setTimeout(() => ctrl.abort('timeout'), effectiveTimeout);
    let res;
    try {
      res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: ctrl.signal
      });
    } catch (fetchErr) {
      clearTimeout(timeoutId);
      state.activeAbortCtrl = null;
      const err = new Error(ctrl.signal.aborted && ctrl.signal.reason === 'user' ? 'ผู้ใช้ยกเลิก' : `หมดเวลาเชื่อมต่อ (${timeoutSec} วินาที)`);
      err.status = ctrl.signal.aborted && ctrl.signal.reason === 'user' ? 499 : 408;
      throw err;
    }
    clearTimeout(timeoutId);
    state.activeAbortCtrl = null;

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      // Auto-retry once without thinkingConfig if a model rejects thinkingConfig with HTTP 400
      if (res.status === 400 && !skipThinking && /thinking/i.test(errText)) {
        return postGenerateContent(modelId, parts, systemText, true, effectiveTimeout);
      }
      const err = new Error(`HTTP ${res.status}`);
      err.status = res.status;
      err.details = errText;
      throw err;
    }
    const data = await res.json();
    const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    return parseGeminiJsonSafe(raw);
  }

  async function callGemini(parts, systemText, opts) {
    const timeoutMs = Number(opts?.timeoutMs) || 15000;
    let targetModel = state.model === 'auto' ? state.resolvedModel : state.model;
    if (!targetModel) {
      const found = await discoverWorkingModel(state.apiKey, 'auto');
      if (!found.ok) {
        const err = new Error(found.message || `HTTP ${found.status}`);
        err.status = found.status;
        throw err;
      }
      targetModel = found.model;
    }

    // Build failover queue (prefer fast flash-lite / sibling flash models if primary hits 404/408/429/500/503)
    const tried = new Set();
    let refreshedLivePool = false;
    const queue = [targetModel];
    for (const m of [...(state.liveModelPool || []), ...FALLBACK_MODELS]) {
      if (!queue.includes(m)) queue.push(m);
    }

    let lastErr = null;
    const maxAttempts = Math.min(queue.length, 3);
    for (let i = 0; i < maxAttempts; i++) {
      const m = queue[i];
      if (tried.has(m)) continue;
      tried.add(m);
      try {
        const result = await postGenerateContent(m, parts, systemText, false, timeoutMs);
        state.resolvedModel = m;
        localStorage.setItem(STORAGE_KEYS.resolvedModel, m);
        return result;
      } catch (err) {
        lastErr = err;
        // Stop immediately if user cancelled or invalid API key
        if (err.status === 499 || err.status === 401 || err.status === 403) throw err;
        // Retryable statuses: 404, 408 (timeout), 429 (rate limit), 500, 502, 503, 504
        const retryable = [404, 408, 429, 500, 502, 503, 504].includes(err.status);
        if (!retryable) throw err;
        // Refresh live model pool once when empty and hitting retryable errors
        if (!refreshedLivePool && (!state.liveModelPool || !state.liveModelPool.length) && [404, 408, 429, 500, 503].includes(err.status)) {
          refreshedLivePool = true;
          const liveModels = await fetchLiveGeminiModels(state.apiKey);
          if (liveModels.length) {
            state.liveModelPool = liveModels;
            saveJSON(STORAGE_KEYS.liveModelPool, liveModels);
            for (const lm of liveModels) {
              if (!tried.has(lm) && !queue.includes(lm)) {
                queue.splice(i + 1, 0, lm);
              }
            }
          }
        }
        document.getElementById('loadingSub').textContent = `รุ่น ${m} ช้า/แน่น กำลังสลับรุ่นสำรองให้อัตโนมัติ...`;
      }
    }
    throw lastErr || new Error('เชื่อมต่อ AI ไม่สำเร็จ');
  }

  function buildGradingPrompt(mode) {
    const schema = `ตอบเป็น JSON เท่านั้น ตามโครงสร้างนี้เป๊ะๆ:
{
  "transcript": "ถอดความสิ่งที่ผู้พูดตอบเป็นภาษาไทยที่ชัดเจน ถูกต้องตามศัพท์กฎหมายและเลขมาตรา",
  "totalScore": 0-100,
  "gradeLabel": "สรุปสั้นๆ 1 บรรทัด",
  "axes": {
    "code": 0-25,
    "facts": 0-25,
    "application": 0-35,
    "flag": 0-15
  },
  "checklist": [
    { "label": "ชื่อประเด็น/องค์ประกอบ", "status": "ok|partial|miss", "note": "คำอธิบายสั้นๆ ว่าพูดครบหรือขาดตรงไหน" }
  ],
  "languageWarnings": [
    { "spoken": "คำที่เผลอพูด", "written": "คำที่ควรใช้เขียนจริงในห้องสอบ" }
  ],
  "feedback": "คำแนะนำสไตล์อาจารย์นิติศาสตร์ กระชับ ตรงจุด 2-4 ประโยค",
  "retryPrompts": ["จุดที่ตกหล่นที่ควรพูดแก้ 1", "จุดที่ตกหล่น 2"]
}`;

    if (mode === 'palace') {
      if (state.palaceSubMode === 'rapid') {
        const rt = getCurrentRapidItem();
        const reqList = rt.statutes || [];
        return `คุณคืออาจารย์นิติศาสตร์ ม.หาดใหญ่ กำลังตรวจโหมด "ยิงเร็วคำกระตุ้น → เลขมาตรา" (เกณฑ์เข้มระดับห้องสอบจริง)
คำกระตุ้น: ${rt.trigger}
คำตอบเฉลย: ${rt.answer}
มาตราเป้าหมาย: ${reqList.join(', ') || 'ไม่มีมาตรา (ตัวละครหลอก)'}

บังคับโครงสร้าง checklist (เรียงลำดับเป๊ะ):
${reqList.length ? reqList.map((s) => `- { "label": "บอกหลัก/เลข ${formatSectionBadge(s)}", "status": "ok|miss", "note": "อ้างคำที่ผู้พูดเอ่ยถึงจริง หรือระบุว่าขาด" }`).join('\n') + '\n' : ''}- รายการสุดท้าย: { "label": "ธงคำตอบและเหตุผลหลัก", "status": "ok|partial|miss", "note": "ต้องถูกทั้งผลทางกฎหมาย (เช่น ได้/ไม่ได้/รอด/ไม่รอด/โมฆะ) และเหตุผลสำคัญ" }

เกณฑ์เพดานคะแนนเข้ม:
- หากไม่บอกเลขมาตราเป้าหมายแม้ข้อเดียว: คะแนนรวมห้ามเกิน 40
- หากผิดธง กลับด้าน หรือบอกแต่เลขมาตราไม่บอกธง/เหตุผล: flag ไม่เกิน 2/15 และคะแนนรวมห้ามเกิน 35
- เมื่อไม่แน่ใจว่าพูดครบหรือถูกต้องจริงหรือไม่ ให้ปัดลงเป็น "partial" หรือ "miss" เสมอ
${schema}`;
      }
      const p = findPalaceById(state.selectedPalaceId);
      const lines = p.stations.map((s) => `${s.index + 1}. จุด "${getSpotName(p.id, s)}" (ภาพจำ: ${s.cue}) -> ${formatSectionLong(s.section)}: ${s.shortRule}`).join('\n');
      return `คุณคืออาจารย์นิติศาสตร์ ม.หาดใหญ่ กำลังตรวจการเดิน "วังความจำ 1 เส้นทางในบ้าน (Method of Loci)" แบบปากเปล่า (เกณฑ์เข้มระดับห้องสอบจริง)
เส้นทาง: ${p.title}
จุดทั้งหมดเรียงตามลำดับ (${p.stations.length} จุด):
${lines}

บังคับ: คืนค่า checklist ครบทั้งหมด ${p.stations.length} รายการ โดยเรียงลำดับตรงตามจุดที่ 1 ถึง ${p.stations.length} เป๊ะๆ (1 รายการต่อ 1 จุด) ระบุ status เป็น:
- "ok" เฉพาะเมื่อผู้พูดบอกทั้งเลขมาตราและสาระสำคัญ/เงื่อนไขหลักของจุดนั้นถูกต้องครบถ้วนจริง (ต้องอ้างคำที่ผู้พูดพูดจริงใน note)
- "partial" เมื่อบอกได้แต่เลขมาตราแต่ขาดใจความสำคัญ หรือบอกใจความได้บางส่วน/คลุมเครือ
- "miss" เมื่อลืม ตอบผิด หรือสลับมาตรา/ข้ามประเภทห้าง
เกณฑ์คะแนน: code (0-25) ความแม่นเลขมาตรา, facts (0-25) เดินครบทุกจุด, application (0-35) เชื่อมภาพจำกับองค์ประกอบกฎหมายได้ครบจริง, flag (0-15) ลำดับและผลทางกฎหมายแม่น (ถ้าขาดแม้ 1 จุดต้องหักจริง ห้ามแถมคะแนน)
${schema}`;
    }

    if (mode === 'recall') {
      const st = findStatuteById(state.selectedStatuteId);
      const elementLines = (st.keyElements || []).map((el, i) => `  ${i + 1}. ${el}`).join('\n');
      return `คุณคืออาจารย์นิติศาสตร์ ม.หาดใหญ่ กำลังตรวจการท่องประมวลปากเปล่า (เกณฑ์เข้มระดับห้องสอบจริง — ไม่บังคับตรงคำต่อคำ แต่ห้ามหยวนองค์ประกอบ)
มาตราที่สอบ: ${st.displayTitle} (${st.shortTopic})
ตัวบทอ้างอิง: ${st.fullText}
องค์ประกอบสำคัญที่ต้องตรวจทีละข้อ (${(st.keyElements || []).length} ข้อ):
${elementLines}
สะพานเชื่อม: ${st.bridgeNote || '-'}
จุดหลอกที่ต้องระวัง: ${st.trapWarning || '-'}

บังคับโครงสร้าง checklist (เรียงลำดับตรงเป๊ะ รวม ${1 + (st.keyElements || []).length} รายการ):
- รายการที่ 1: { "label": "ระบุ ${formatSectionLong(st.section)}", "status": "ok|partial", "note": "หากไม่ขานเลขมาตรา/ชื่อหลักในโหมดท่องประมวลให้เป็น partial และแนะนำขานนำ ไม่ต้องหักโหด" }
- รายการที่ 2 ถึง ${1 + (st.keyElements || []).length}: ตรวจองค์ประกอบสำคัญข้อที่ 1 ถึง ${(st.keyElements || []).length} ตามลำดับข้างต้น 1 รายการต่อ 1 ข้อ

เกณฑ์การตัดสินแต่ละองค์ประกอบ (When in doubt, grade down):
- "ok": ผู้พูดเอ่ยถึงสาระ เงื่อนไข ข้อยกเว้น ตัวเลข และผลทางกฎหมายขององค์ประกอบนั้นได้ถูกต้องครบถ้วนจริง (ใช้สำนวนตนเองหรือถ้อยคำตัวบทตรงได้ เช่น "โดยมิได้รับความยินยอม" = ข้อยกเว้นความยินยอม, "ชอบที่จะเรียกเอา" = ผู้มีสิทธิฟ้อง และต้องอ้างคำที่ผู้พูดเอ่ยถึงจริงใน note)
- "partial": พูดถึงกว้างๆ คลุมเครือ หรือขาดเงื่อนไขย่อย/ข้อยกเว้น/ตัวเลข/ขอบเขตสำคัญแม้จุดเดียว
- "miss": ไม่ได้พูดถึงเลย ขาดสาระหลัก หรือพูดผิด/สลับความหมายทางกฎหมาย
- ทุกรายการที่เป็น "partial" หรือ "miss" ต้องระบุใน note ชัดเจนว่าขาดคำ/เงื่อนไขใดหรือพูดผิดตรงไหน

เกณฑ์การให้คะแนนโหมดท่องประมวล (เข้มระดับห้องสอบจริง v13):
- code (0-25): ไม่ขานเลขมาตราในโหมดท่องประมวล ให้เป็น partial (หัก code เหลือไม่เกิน 20/25 และคะแนนรวมห้ามเกิน 92); ยกมาตราผิด/ข้ามประเภทห้าง ให้ไม่เกิน 5/25
- facts (0-25): คิดตามสัดส่วนองค์ประกอบสำคัญที่ได้ "ok" จริง (partial นับ 0.35 ไม่มีคะแนนโบนัส)
- application (0-35): ความครบถ้วนของเงื่อนไข ขอบเขต ตัวเลข และข้อยกเว้น (ถ้ามี partial/miss ให้หักลงตามจริง)
- flag (0-15): ผลทางกฎหมายถูกต้องชัดเจน (โมฆะ vs โมฆียะ, เรียกคืนได้/ไม่ได้, ฟ้องได้/ไม่ได้, 1 ปี vs 2 ปี — หากพูดผลผิด/ตัวเลขผิด ให้ 0–2 คะแนนและคะแนนรวมห้ามเกิน 38)
- เพดานรวม: ขาด 1 ข้อ ("miss" = 1) ห้ามเกิน 60 / ขาดตั้งแต่ 2 ข้อขึ้นไป ห้ามเกิน 40 / ไม่มี miss แต่ partial >= 2 ห้ามเกิน 68 / partial = 1 ห้ามเกิน 80 / ผิดผลทางกฎหมายหรือตัวเลข ห้ามเกิน 38
${schema}`;
    }

    if (mode === 'radar') {
      const cs = findCaseById(state.selectedRadarCaseId);
      return `คุณคืออาจารย์นิติศาสตร์ ม.หาดใหญ่ กำลังตรวจ "การสแกนข้อเท็จจริงและจุดหลอก" จากโจทย์อุทาหรณ์ (เกณฑ์เข้มระดับห้องสอบจริง)
โจทย์: ${cs.title}
เนื้อหา: ${cs.prompt}
จุดหลอกและข้อเท็จจริงสำคัญที่ต้องจับให้ได้ (เรียงลำดับ):
${cs.factsAndTraps.map((f, i) => `${i + 1}. ${f.label} -> ${f.trapExplanation}`).join('\n')}
มาตราหลักที่ต้องดึงมาใช้: ${cs.requiredStatutes.join(', ')}

บังคับโครงสร้าง checklist (ครบทุกข้อเรียงตามลำดับ):
- ข้อเท็จจริง/จุดหลอกทั้ง ${cs.factsAndTraps.length} ข้อ (1 รายการต่อ 1 ข้อ): หากพูดแค่ชื่อตัวละคร/เหตุการณ์เฉยๆ โดยไม่ชี้ว่าจุดหลอก/ผลทางกฎหมายคืออะไร ให้เป็น "partial" เท่านั้น ห้ามให้ "ok"
- เลขมาตราบังคับทั้ง ${cs.requiredStatutes.length} มาตรา (${cs.requiredStatutes.join(', ')}) (1 รายการต่อ 1 มาตรา)

เกณฑ์: code (0-25) มาตราที่ดึงมาถูกต้องไม่ข้ามประเภท, facts (0-25) ข้อเท็จจริงสำคัญ, application (0-35) ชี้จุดหลอก/จุดตัดครบเหตุผล, flag (0-15) ทิศทางคำตอบถูกต้อง (ถ้าข้ามประเภทห้างหรือผิดธง flag <= 2 และรวม <= 38)
${schema}`;
    }

    // Mode 3: exam
    const cs = findCaseById(state.selectedExamCaseId);
    let scopeDesc = 'ตอบรวดเดียวทั้งข้อตามสูตร ม.หาดใหญ่ (1. วางหลักกฎหมาย -> 2. วินิจฉัยปรับบท -> 3. สรุปฟันธง)';
    let subFilter = cs.subQuestions;
    if (state.examScope.startsWith('sub:')) {
      const code = state.examScope.slice(4);
      const found = cs.subQuestions.find((q) => q.code === code);
      if (found) {
        subFilter = [found];
        scopeDesc = `ตอบเฉพาะข้อย่อย ${found.code}) ${found.question}`;
      }
    }
    const reqStatutes = [...new Set(subFilter.flatMap((q) => q.requiredStatutes || []))];
    const retryNote = state.retryFocusItems?.length
      ? `\nเน้นพิเศษ (โหมดพูดแก้เฉพาะจุดที่ตกหล่น): ${state.retryFocusItems.join(' | ')}`
      : '';

    const verbatimRef = cs.modelAnswer
      ? `\nเฉลยมาตรฐานอ้างอิงฉบับล่าสุด (ยึดธงคำตอบและเลขมาตราตามนี้เป็นหลัก):\n${cs.modelAnswer.law || ''}\n${cs.modelAnswer.analysis || ''}\n${cs.modelAnswer.conclusion || ''}`
      : '';

    return `คุณคืออาจารย์นิติศาสตร์ ม.หาดใหญ่ กำลังตรวจการพูดตอบข้อสอบอัตนัยปากเปล่า (เกณฑ์เข้มระดับห้องสอบจริง)
วิชา: ${cs.subjectId} | โจทย์: ${cs.title}
ขอบเขตที่ฝึกตอนนี้: ${scopeDesc}${retryNote}
เนื้อหาโจทย์: ${cs.prompt}
คำถามและธงที่ถูกต้อง:
${subFilter.map((q) => `- ข้อ ${q.code}) ${q.question}\n  ธง: ${q.flagSummary}\n  มาตราที่ต้องใช้: ${q.requiredStatutes.join(', ')}\n  ประเด็นสำคัญ: ${q.keyPoints.join(' | ')}`).join('\n')}
จุดหลอกทั้งหมด: ${cs.factsAndTraps.map((f) => f.label).join(' | ')}
คำเตือนภาษาพูดvsภาษากฎหมาย: ${(cs.languageWatchlist || []).map((w) => `${w.spoken} -> ${w.written}`).join(' | ')}${verbatimRef}

บังคับโครงสร้าง checklist (เรียงลำดับ):
1. โครงสร้าง 3 ขั้นตอน (วางหลักกฎหมาย → วินิจฉัยปรับบท → สรุปฟันธงชัดเจนไม่มีคำว่า "อาจจะ")
2. วางหลักกฎหมายแต่ละมาตราบังคับ (${reqStatutes.join(', ')}) — 1 รายการต่อ 1 มาตรา (หากเอ่ยแต่เลขมาตราไม่บอกหลักกฎหมาย ให้ "partial" เท่านั้น)
3. วินิจฉัยปรับบทและฟันธงครบทุกข้อย่อย (${subFilter.map((q) => q.code).join(', ')}) — 1 รายการต่อ 1 ข้อ (ฟันธงลอยๆ ไม่มีเหตุผลปรับบท ห้ามให้ "ok")
4. เก็บจุดหลอกและตัวละครหลอกสำคัญครบถ้วน (ต้องอ้างคำที่ผู้พูดเอ่ยถึงจริงใน note สำหรับทุกข้อที่ให้ "ok")

เกณฑ์การให้คะแนนเข้มงวดตามรูบริคนิติศาสตร์ ม.หาดใหญ่ / ก.อ.–ก.ต.:
- code (0-25): วางหลักกฎหมายและเลขมาตราครบถูกต้อง (ใช้สำนวนตนเองได้ แต่ห้ามยกมาตราข้ามประเภท เช่น ห้ามเอา ม.1038 ตอบห้างนิติบุคคล)
- facts (0-25): หยิบข้อเท็จจริง จุดหลอก และตัวละครหลอกในโจทย์ครบ
- application (0-35): ปรับข้อเท็จจริงเข้ากับองค์ประกอบกฎหมายทีละขั้นมีเหตุผล (น้ำหนักสูงสุด 40–60% — หากฟันธงลอยๆ ไม่ปรับบท ให้ application <= 10/35 และรวม <= 45)
- flag (0-15): ฟันธงคำตอบชัดเจน ตรงธงเฉลย ห้ามใช้คำไม่ฟันธง ("อาจจะ/น่าจะ") — หากผิดธง กลับด้าน หรือยกมาตราข้ามประเภท ให้ flag <= 2/15 และรวม <= 38
- จงจับคำพูดลำลอง/ภาษาพูดทุกคำที่ควรเปลี่ยนเป็นภาษากฎหมายในห้องสอบใส่ใน languageWarnings ด้วย (เช่น พ่อแม่ → บิดามารดา, คนนอก → บุคคลภายนอก, โกง/นอกใจ → ร่วมประเวณี/กระทำชั่วอย่างร้ายแรง)
${schema}`;
  }

  const AI_GRADER_SYSTEM_PROMPT = `คุณคืออาจารย์คณะนิติศาสตร์ มหาวิทยาลัยหาดใหญ่ ผู้ตรวจข้อสอบอัตนัยกฎหมายแพ่งและพาณิชย์อย่างเคร่งครัดตามมาตรฐานห้องสอบจริง (v13 เข้มข้น)
กฎเหล็กการตรวจให้คะแนน (บังคับปฏิบัติเคร่งครัด):
1. หลัก "ไม่บังคับตรงคำต่อคำ แต่ห้ามหยวนองค์ประกอบ — สงสัยให้ปัดลงเสมอ (When in doubt, grade down)":
   - ไม่ต้องท่องเหมือนตัวบทเป๊ะๆ ทุกคำ หากใช้สำนวนตนเองหรือคำพ้องกฎหมายที่มีความหมายตรงกันจริงๆ (เช่น "ขอคืนไม่ได้/เอาคืนไม่ได้" = "หาอาจจะเรียกร้องคืนทรัพย์ได้ไม่", "ไม่มีชื่อในสัญญา" = "ไม่ปรากฏชื่อของตน", "พ่อแม่" = "บิดามารดา", "จำกัดแค่สองปี" = "มีจำกัดเพียงสองปี") ให้ถือว่าผ่านในองค์ประกอบนั้นได้
   - แต่ห้ามหยวน ห้ามใจดีเกินจริง ห้ามเดาต่อความหมายที่ผู้เรียนไม่ได้พูดออกมา ตรวจจากสิ่งที่ผู้พูดพูดจริงเท่านั้น หากขาดองค์ประกอบหลัก เงื่อนไข ข้อยกเว้น ตัวเลข หรือระยะเวลาแม้ข้อเดียว ให้ปัดลงเป็น "partial" หรือ "miss"
   - **บังคับหลักฐานคำพูดจริง:** ทุกข้อที่ให้ "ok" ใน checklist ต้องอ้างคำหรือใจความที่ผู้เรียนพูดจริงไว้ในฟิลด์ note (ถ้าอ้างไม่ได้แสดงว่าผู้เรียนไม่ได้พูด ห้ามให้ "ok")
2. เกณฑ์เพดานคะแนนรวมตามรูบริคห้องสอบจริง / ก.อ.–ก.ต. (ห้ามให้เกินเพดานเด็ดขาด):
   - ครบทุกองค์ประกอบหลัก + เงื่อนไข + ข้อยกเว้น + ตัวเลข + ปรับบทคมชัด + ธงถูก: 85–100 คะแนน
   - ไม่มี "miss" แต่มี "partial" 1 ข้อ: คะแนนรวมห้ามเกิน 80 คะแนน
   - ไม่มี "miss" แต่มี "partial" >= 2 ข้อ: คะแนนรวมห้ามเกิน 68 คะแนน
   - ขาดองค์ประกอบหลัก 1 ข้อ ("miss" = 1): คะแนนรวมห้ามเกิน 60 คะแนน
   - ขาดองค์ประกอบหลักตั้งแต่ 2 ข้อขึ้นไป ("miss" >= 2): คะแนนรวมห้ามเกิน 40 คะแนน
   - ฟันธงลอยๆ ไม่ปรับบทข้อเท็จจริงเข้าองค์ประกอบ (ในโหมดสอบ): application ห้ามเกิน 10/35 และคะแนนรวมห้ามเกิน 45 คะแนน
   - ผิดธง ผลทางกฎหมายผิด ตัวเลขผิด หรือยกมาตราข้ามประเภท (เช่น โมฆะ↔โมฆียะ, 17↔18 ปี, 1↔2 ปี, เรียกคืนได้↔ไม่ได้, ห้างไม่จด↔นิติบุคคล, นำ ม.1038 ตอบห้างจดทะเบียน): flag ห้ามเกิน 2/15 และคะแนนรวมห้ามเกิน 38 คะแนน
   - คำตอบสั้นมากหรือไม่มีสาระกฎหมาย: 0–25 คะแนน
3. ระบบแปลงเสียงอัตโนมัติ (STT): อนุโลมเฉพาะคำพ้องเสียงที่ชัดเจน (เช่น ลาบไม่ควรได้ → ลาภมิควรได้, โมคิยะ → โมฆียะ) เท่านั้น ห้ามเติมองค์ประกอบที่ผู้พูดไม่ได้พูดเข้ามาเอง
4. ผลรวมของ axes (code + facts + application + flag) ต้องเท่ากับ totalScore และสอดคล้องกับจำนวน "ok/partial/miss" ใน checklist เสมอ`;

  function enforceStrictScoreConsistency(mode, result, context) {
    if (!result || typeof result !== 'object') return result;
    const rawAxes = result.axes || {};
    const ctx = context || {};
    const axes = {
      code: Math.max(0, Math.min(25, Math.round(Number(rawAxes.code) || 0))),
      facts: Math.max(0, Math.min(25, Math.round(Number(rawAxes.facts) || 0))),
      application: Math.max(0, Math.min(35, Math.round(Number(rawAxes.application) || 0))),
      flag: Math.max(0, Math.min(15, Math.round(Number(rawAxes.flag) || 0)))
    };

    const list = Array.isArray(result.checklist) ? result.checklist : [];
    const warnings = Array.isArray(result.languageWarnings) ? [...result.languageWarnings] : [];
    const combinedText = normalizeThaiLegalSpeech(`${result.transcript || ''} ${ctx.rawText || ''}`);
    let maxAllowed = 100;

    // Deterministic guardrails directly on transcript + raw input (prevents AI leniency on fatal errors)
    if (mode === 'recall' && ctx.statute) {
      const st = ctx.statute;
      const hasSec = hasSectionRef(combinedText, st.section);
      if (!hasSec) {
        axes.code = Math.min(axes.code, 20);
        maxAllowed = Math.min(maxAllowed, 92);
        const secItem = list.find((c) => /เลขมาตรา|ระบุ.*มาตรา/.test(String(c?.label || '')));
        if (secItem) {
          secItem.status = 'partial';
          secItem.note = secItem.note || `ไม่ได้ขานเลขมาตรา ${st.section} ออกเสียง (แนะนำขานนำก่อนท่องเพื่อให้ติดปากในห้องสอบ)`;
        }
      }
      const detWarns = detectRecallContradictions(combinedText, st);
      if (detWarns.length > 0) {
        axes.flag = Math.min(axes.flag, 2);
        maxAllowed = Math.min(maxAllowed, 38);
        for (const w of detWarns) {
          if (!warnings.some((x) => x.spoken === w.spoken)) warnings.unshift(w);
        }
      }
    } else if ((mode === 'exam' || mode === 'radar') && ctx.caseItem) {
      const detWarns = detectCaseContradictions(combinedText, ctx.caseItem, mode === 'exam' ? state.examScope : 'full');
      if (detWarns.length > 0) {
        axes.flag = Math.min(axes.flag, 2);
        if (detWarns.some((w) => w.crossType)) axes.code = Math.min(axes.code, 10);
        maxAllowed = Math.min(maxAllowed, 38);
        for (const w of detWarns) {
          if (!warnings.some((x) => x.spoken === w.spoken)) warnings.unshift(w);
        }
      }
    } else if (mode === 'palace' && state.palaceSubMode === 'rapid' && ctx.rapid) {
      const reqSecs = ctx.rapid.statutes || [];
      if (reqSecs.length > 0 && reqSecs.some((sec) => !hasSectionRef(combinedText, sec))) {
        axes.code = Math.min(axes.code, 10);
        maxAllowed = Math.min(maxAllowed, 40);
      }
    }

    if (list.length >= 2) {
      if (mode === 'recall') {
        const isSectionItem = (c) => /เลขมาตรา|ระบุ.*มาตรา/.test(String(c?.label || ''));
        const elItems = list.filter((c) => !isSectionItem(c));
        const pool = elItems.length ? elItems : list;
        const elOk = pool.filter((c) => c.status === 'ok').length;
        const elPartial = pool.filter((c) => c.status === 'partial').length;
        const elMiss = pool.filter((c) => c.status === 'miss').length;
        const elRatio = (elOk + elPartial * 0.35) / pool.length;

        maxAllowed = Math.min(maxAllowed, Math.round(elRatio * 100));
        if (elMiss >= 2) maxAllowed = Math.min(maxAllowed, 40);
        else if (elMiss === 1) maxAllowed = Math.min(maxAllowed, 60);
        else if (elPartial >= 2) maxAllowed = Math.min(maxAllowed, 68);
        else if (elPartial === 1) maxAllowed = Math.min(maxAllowed, 80);
      } else if (mode === 'palace' && state.palaceSubMode === 'rapid') {
        const isSecItem = (c) => /เลขมาตรา|ระบุ.*มาตรา/.test(String(c?.label || ''));
        const secMiss = list.filter((c) => isSecItem(c) && c.status === 'miss').length;
        const flagMiss = list.filter((c) => !isSecItem(c) && c.status === 'miss').length;
        const partial = list.filter((c) => c.status === 'partial').length;
        if (secMiss >= 1) maxAllowed = Math.min(maxAllowed, 40);
        if (flagMiss >= 1) {
          axes.flag = Math.min(axes.flag, 2);
          maxAllowed = Math.min(maxAllowed, 35);
        } else if (partial >= 1) {
          maxAllowed = Math.min(maxAllowed, 75);
        }
      } else {
        const ok = list.filter((c) => c.status === 'ok').length;
        const partial = list.filter((c) => c.status === 'partial').length;
        const miss = list.filter((c) => c.status === 'miss').length;
        const cRatio = (ok + partial * 0.35) / list.length;

        maxAllowed = Math.min(maxAllowed, Math.round(cRatio * 100));
        if (miss >= 2) maxAllowed = Math.min(maxAllowed, list.length <= 6 ? 40 : 50);
        else if (miss === 1) maxAllowed = Math.min(maxAllowed, list.length <= 6 ? 60 : 72);
        else if (partial >= 2) maxAllowed = Math.min(maxAllowed, 74);
        else if (partial === 1) maxAllowed = Math.min(maxAllowed, 84);
      }
    }

    if (axes.flag <= 3) {
      maxAllowed = Math.min(maxAllowed, 38);
    } else if (axes.flag <= 5) {
      maxAllowed = Math.min(maxAllowed, 50);
    }
    if (mode === 'exam' && axes.application <= 10) {
      maxAllowed = Math.min(maxAllowed, 48);
    }

    const axisSum = axes.code + axes.facts + axes.application + axes.flag;
    const reportedTotal = Number(result.totalScore);
    const baseTotal = Number.isFinite(reportedTotal) ? Math.round(reportedTotal) : axisSum;
    const target = Math.max(0, Math.min(100, axisSum, baseTotal, maxAllowed));

    result.axes = scaleAxesToTarget(axes, target);
    result.totalScore = target;
    result.languageWarnings = warnings;

    if (target < 85 && /สมบูรณ์|เต็ม|ดีมาก|ครบถ้วน|ยอดเยี่ยม|แม่นมาก/.test(String(result.gradeLabel || ''))) {
      result.gradeLabel = target >= 65
        ? 'ใกล้ผ่านเกณฑ์เข้มแล้ว — เติมจุดสีเหลือง/แดงให้ครบทุกเงื่อนไข'
        : target >= 45
          ? 'ยังไม่ผ่านเกณฑ์ห้องสอบ — ขาดองค์ประกอบหลักหรือปรับบทไม่แน่น'
          : 'ตกเกณฑ์สำคัญ — พบจุดผิดผลทางกฎหมาย/ข้ามประเภท หรือขาดหลายข้อหลัก';
    }
    return result;
  }

  function buildEvalContext(mode, rawText) {
    const ctx = { rawText: rawText || '' };
    if (mode === 'recall') ctx.statute = findStatuteById(state.selectedStatuteId);
    else if (mode === 'radar') ctx.caseItem = findCaseById(state.selectedRadarCaseId);
    else if (mode === 'exam') ctx.caseItem = findCaseById(state.selectedExamCaseId);
    else if (mode === 'palace') {
      if (state.palaceSubMode === 'rapid') ctx.rapid = getCurrentRapidItem();
      else ctx.palace = findPalaceById(state.selectedPalaceId);
    }
    return ctx;
  }

  async function runGeminiTextGrading(mode, cleanedText, dock) {
    const displayModel = state.resolvedModel || (state.model === 'auto' ? 'อัตโนมัติ' : state.model);
    showLoading('⚡ AI กำลังตรวจคำตอบแบบเร็วพิเศษ (เกณฑ์เข้ม v13)...', `รุ่น ${displayModel} • ส่งเป็นข้อความ (ปกติ 1–3 วินาที)`);
    try {
      const promptText = buildGradingPrompt(mode) + `\n\n--- คำตอบที่ผู้เรียนพูด (ถอดเสียงอัตโนมัติ อนุโลมเฉพาะคำพ้องเสียงชัดเจน แต่ห้ามเดาเติมองค์ประกอบที่ไม่ได้พูด และสงสัยให้ปัดลงเสมอ) ---\n${cleanedText}`;
      const result = enforceStrictScoreConsistency(mode, await callGemini([{ text: promptText }], AI_GRADER_SYSTEM_PROMPT, { timeoutMs: 15000 }), buildEvalContext(mode, cleanedText));
      result.source = `⚡ AI เร็วพิเศษ (${state.resolvedModel || state.model} • เข้ม v13)`;
      hideLoading();
      dock.querySelector('[data-role="status"]').textContent = 'ตรวจด้วย AI เร็วพิเศษ (เกณฑ์เข้ม v13) เสร็จสมบูรณ์';
      savePracticeResult(mode, result);
      renderResultCard(mode, result);
    } catch (err) {
      hideLoading();
      if (err.status === 499) {
        dock.querySelector('[data-role="status"]').textContent = 'ยกเลิกการส่งแล้ว';
        return;
      }
      console.error('Gemini fast error:', err);
      dock.querySelector('[data-role="status"]').textContent = `AI ขัดข้อง (${err.message}) — สลับแสดงผลตรวจออฟไลน์ให้ทันทีครับ`;
      runOfflineEvaluation(mode, cleanedText);
    }
  }

  async function runGeminiAudioGrading(mode, blob, dock) {
    const displayModel = state.resolvedModel || (state.model === 'auto' ? 'อัตโนมัติ' : state.model);
    showLoading('🎙️ กำลังส่งเสียงให้ AI ฟังและตรวจคำตอบ (เกณฑ์เข้ม v13)...', `รุ่น ${displayModel} • โหมดลดเวลาคิด (ปกติ 3–6 วินาที)`);
    try {
      const base64Audio = await blobToBase64(blob);
      const mimeType = (blob.type || 'audio/webm').split(';')[0];
      const promptText = buildGradingPrompt(mode);
      const parts = [
        { text: promptText },
        { inline_data: { mime_type: mimeType, data: base64Audio } }
      ];
      const result = enforceStrictScoreConsistency(mode, await callGemini(parts, AI_GRADER_SYSTEM_PROMPT, { timeoutMs: 28000 }), buildEvalContext(mode, ''));
      result.source = `🎙️ AI เสียงตรง (${state.resolvedModel || state.model} • เข้ม v13)`;
      hideLoading();
      dock.querySelector('[data-role="status"]').textContent = 'ตรวจด้วย AI เสียงตรง (เกณฑ์เข้ม v13) เสร็จสมบูรณ์';
      savePracticeResult(mode, result);
      renderResultCard(mode, result);
    } catch (err) {
      hideLoading();
      if (err.status === 499) {
        dock.querySelector('[data-role="status"]').textContent = 'ยกเลิกการส่งแล้ว';
        return;
      }
      console.error('Gemini error:', err);
      let msg = `เชื่อมต่อ AI ไม่สำเร็จ (${err.message || ''})`;
      if (err.status === 429) {
        msg = 'โควต้าฟรีชั่วคราวแน่น (HTTP 429) — แนะนำสลับเป็นโหมด ⚡ AI เร็วพิเศษ (กินโควต้าน้อยกว่า 10 เท่า) หรือรอ 30 วินาทีครับ';
      } else if (err.status === 408) {
        msg = 'AI ตอบช้าเกิน 25 วินาที — แนะนำสลับเป็นโหมด ⚡ AI เร็วพิเศษ จะตรวจจบใน 1–3 วินาทีครับ';
      } else if (err.status === 400 || err.status === 401 || err.status === 403) {
        msg = 'รหัส API Key ไม่ถูกต้องหรือยังเปิดสิทธิ์ไม่สมบูรณ์ — ตรวจสอบคีย์ในหน้าตั้งค่าครับ';
      }
      dock.querySelector('[data-role="status"]').textContent = msg;
      alert(msg);
    }
  }

  // ==================== SEMANTIC LEGAL ELEMENT MATCHING (OFFLINE + AI) ====================
  const LEGAL_SYNONYM_GROUPS = [
    ['หาอาจจะเรียกร้องคืนทรัพย์ได้ไม่', 'เรียกร้องคืนทรัพย์ไม่ได้', 'เรียกคืนทรัพย์ไม่ได้', 'เรียกคืนไม่ได้', 'เอาคืนไม่ได้', 'ขอคืนไม่ได้', 'ทวงคืนไม่ได้', 'คืนทรัพย์ไม่ได้', 'ห้ามเรียกคืนทรัพย์', 'ห้ามเรียกร้องคืนทรัพย์'],
    ['ฝ่าฝืนข้อห้ามตามกฎหมาย', 'ฝ่าฝืนข้อห้าม', 'ฝ่าฝืนกฎหมาย', 'ผิดกฎหมาย', 'ขัดกฎหมาย', 'ขัดต่อกฎหมาย', 'ข้อห้ามตามกฎหมาย'],
    ['ศีลธรรมอันดี', 'ศีลธรรม'],
    ['ชำระหนี้', 'ส่งมอบทรัพย์', 'ให้ทรัพย์', 'มอบทรัพย์', 'จ่ายเงินชำระหนี้', 'ส่งมอบของหมั้น'],
    ['บุคคลทั้งสองฝ่าย', 'ทั้งสองฝ่าย', 'คู่หมั้นทั้งสอง', 'สองฝ่าย', 'ทั้งคู่'],
    ['18 ปีบริบูรณ์', '18 ปี', 'สิบแปดปีบริบูรณ์', 'สิบแปดปี', 'อายุ 18', 'อายุสิบแปด'],
    ['17 ปี', 'สิบเจ็ดปี'],
    ['2 ปี', 'สองปี', '2ปี', 'สอง ปี'],
    ['3 ปี', 'สามปี', '3ปี', 'สาม ปี'],
    ['1 ปี', 'หนึ่งปี', 'ปีหนึ่ง', '1ปี', 'ภายในหนึ่งปี', 'ภายใน 1 ปี'],
    ['50,000', '50000', 'ห้าหมื่น', '5 หมื่น'],
    ['200,000', '200000', 'สองแสน', '2 แสน'],
    ['300,000', '300000', 'สามแสน', '3 แสน'],
    ['400,000', '400000', 'สี่แสน', '4 แสน'],
    ['500,000', '500000', 'ห้าแสน', '5 แสน'],
    ['700,000', '700000', 'เจ็ดแสน', '7 แสน'],
    ['1,000,000', '1000000', 'หนึ่งล้าน', '1 ล้าน'],
    ['โมฆียะ', 'ตกเป็นโมฆียะ', 'บอกล้างได้'],
    ['โมฆะ', 'ตกเป็นโมฆะ', 'เสียเปล่า'],
    ['ผู้เยาว์', 'ยังไม่บรรลุนิติภาวะ'],
    ['บิดาและมารดา', 'บิดามารดา', 'พ่อและแม่', 'พ่อแม่', 'ผู้ปกครอง'],
    ['ความยินยอม', 'คำยินยอม', 'ยินยอม', 'อนุญาต', 'เห็นชอบ'],
    ['ปราศจากความยินยอม', 'ไม่ได้รับความยินยอม', 'โดยมิได้รับความยินยอม', 'มิได้รับความยินยอม', 'ไม่ยินยอม', 'ไม่ได้ยินยอม', 'ไม่อนุญาต', 'พ่อแม่ไม่ยอม', 'ไม่เห็นชอบ'],
    ['ผู้มีสิทธิฟ้อง', 'มีสิทธิฟ้อง', 'ชอบที่จะเรียกเอา', 'ชอบที่จะเรียก', 'สิทธิฟ้อง', 'ฟ้องเรียก'],
    ['หุ้นส่วนคนอื่นๆ', 'หุ้นส่วนคนอื่น', 'หุ้นส่วนอื่นทั้งหมด', 'หุ้นส่วนอื่น', 'หุ้นส่วนทั้งหลายนอกนั้น'],
    ['อื่นๆ', 'อื่น'],
    ['ส่งมอบ', 'โอนทรัพย์สิน', 'โอนกรรมสิทธิ์', 'มอบให้', 'ให้ของหมั้น', 'มอบของหมั้น'],
    ['ตกเป็นสิทธิ', 'เป็นสิทธิ', 'เป็นกรรมสิทธิ์', 'เป็นของ'],
    ['ลาภมิควรได้', 'คืนตามลาภมิควรได้'],
    ['บอกเลิกสัญญาหมั้น', 'บอกเลิกหมั้น', 'เลิกสัญญาหมั้น', 'เลิกหมั้น', 'บอกเลิก'],
    ['กระทำชั่วอย่างร้ายแรง', 'ทำชั่วอย่างร้ายแรง', 'ทำชั่วร้ายแรง', 'ชั่วอย่างร้ายแรง', 'ชั่วร้ายแรง'],
    ['ภายหลังการหมั้น', 'หลังการหมั้น', 'หลังหมั้น', 'หลังจากหมั้น'],
    ['ร่วมประเวณี', 'สนองความใคร่', 'มีชู้', 'นอกใจ', 'มีเพศสัมพันธ์'],
    ['รู้หรือควรจะรู้', 'รู้ดี', 'ทราบดี', 'รู้ว่าหมั้น', 'ทราบว่าหมั้น'],
    ['ไม่ปรากฏชื่อ', 'ไม่มีชื่อ', 'ชื่อไม่ปรากฏ', 'ชื่อไม่อยู่', 'ชื่อคนเดียว'],
    ['บุคคลภายนอก', 'คนนอก', 'บุคคลอื่น'],
    ['ถือเอาสิทธิ', 'ถือประโยชน์', 'ฟ้องร้อง', 'ฟ้องคนนอก', 'ฟ้องบุคคลภายนอก', 'ใช้สิทธิฟ้อง'],
    ['คู่สัญญาที่มีชื่อ', 'ที่มีชื่อในสัญญา', 'เฉพาะคนที่มีชื่อ', 'เฉพาะคู่สัญญา'],
    ['ธรรมดาการค้า', 'ธรรมดาการค้าขาย', 'กิจการของห้าง', 'ดำเนินกิจการของห้าง'],
    ['รับผิดร่วมกัน', 'ร่วมกันรับผิด', 'ร่วมรับผิด', 'รับผิดร่วม', 'ต้องรับผิดร่วมกัน'],
    ['ไม่จำกัดจำนวน', 'โดยไม่มีจำกัด', 'ไม่จำกัด', 'ไม่จำกัดความรับผิด'],
    ['หนี้ก่อนออก', 'หนี้ที่ห้างก่อให้เกิดขึ้นก่อน', 'หนี้เก่า', 'หนี้เดิม', 'ก่อก่อนออก', 'ก่อนที่ตนออก'],
    ['ออกจากหุ้นส่วน', 'ออกจากห้าง', 'ลาออก', 'ออกไปแล้ว', 'พ้นจากหุ้นส่วน', 'พ้นสภาพหุ้นส่วน'],
    ['เข้าเป็นหุ้นส่วน', 'เข้ามาเป็นหุ้นส่วน', 'เข้าใหม่', 'หุ้นส่วนใหม่'],
    ['พ้นความรับผิด', 'พ้นผิด', 'หลุดพ้น', 'รอดแล้ว', 'รอด', 'ไม่ต้องรับผิด'],
    ['เสมือนเป็นหุ้นส่วน', 'เสมือนหุ้นส่วน', 'เหมือนเป็นหุ้นส่วน'],
    ['รู้แล้วไม่คัดค้าน', 'ไม่คัดค้าน', 'ปล่อยให้ใช้ชื่อ', 'ยินยอมให้ใช้ชื่อ', 'ไม่ห้ามใช้ชื่อ', 'ไม่งดใช้ชื่อ'],
    ['สภาพดุจเดียวกัน', 'สภาพเป็นอย่างเดียวกัน', 'กิจการเดียวกัน', 'คลินิกเหมือนกัน'],
    ['แข่งขัน', 'ค้าแข่ง', 'แข่งกับห้าง'],
    ['ผลกำไร', 'กำไรทั้งหมด', 'กำไร'],
    ['ค่าสินไหมทดแทน', 'ค่าเสียหาย', 'ค่าสินไหม'],
    ['อย่างใดอย่างหนึ่ง', 'เลือกอย่างใดอย่างหนึ่ง', 'เลือกเอาอย่างเดียว'],
    ['เลิกห้างหุ้นส่วน', 'เลิกห้าง', 'ให้เลิกห้าง'],
    ['ไม่ลบล้างสิทธิ', 'ไม่ลบล้าง', 'ไม่ตัดสิทธิ', 'ยังคงมีสิทธิ', 'ไม่เสียสิทธิ'],
    ['ในนามห้าง', 'ตัวห้างฟ้องเอง', 'ตัวห้างฟ้องโดยตรง', 'ห้างหุ้นส่วนจดทะเบียนฟ้อง', 'ห้างฟ้องได้โดยตรง', 'ตัวห้างฟ้องในนามห้าง', 'ห้างฟ้องในนามห้าง', 'ห้างหุ้นส่วนซึ่งจดทะเบียนนั้นชอบที่จะเรียกเอา', 'ห้างหุ้นส่วนจดทะเบียนชอบที่จะเรียกเอา'],
    ['ห้างหุ้นส่วนจดทะเบียน', 'ห้างหุ้นส่วนซึ่งจดทะเบียน', 'ห้างหุ้นส่วนสามัญนิติบุคคล', 'ห้างจดทะเบียน', 'เป็นนิติบุคคล', 'นิติบุคคล'],
    ['ห้างหุ้นส่วนสามัญไม่จดทะเบียน', 'ไม่จดทะเบียน', 'ไม่เป็นนิติบุคคล', 'ไม่มีสภาพนิติบุคคล', 'ห้างไม่จด'],
    ['ผิดนัดชำระหนี้', 'ห้างผิดนัด', 'ผิดนัด', 'ฟ้องห้างก่อน', 'ฟ้องตัวห้างก่อน'],
    ['สิทธิเกี่ยง', 'เกี่ยงให้บังคับ', 'เกี่ยงได้', 'บังคับทรัพย์สินห้างก่อน'],
    ['จำกัดความรับผิดสองปี', 'จำกัดเพียงสองปี', 'จำกัดเพียง 2 ปี', 'จำกัดแค่สองปี', 'จำกัดแค่ 2 ปี', 'จำกัดเวลาสองปี', 'จำกัดเวลา 2 ปี', 'จำกัดสองปี', 'จำกัด 2 ปี', 'เพียงสองปี', 'แค่สองปี', 'เพียง 2 ปี', 'แค่ 2 ปี']
  ];

  const THAI_STOP_WORDS = new Set([
    'และ', 'หรือ', 'ของ', 'การ', 'เป็น', 'ได้', 'ใน', 'ที่', 'ต้อง', 'ตาม', 'ว่า', 'ให้', 'แก่', 'เพื่อ', 'อัน',
    'นั้น', 'นี้', 'ซึ่ง', 'โดย', 'กับ', 'แต่', 'ถ้า', 'เมื่อ', 'จะ', 'ความ', 'ผู้', 'คน', 'อย่าง', 'ใด', 'ๆ',
    'ไม่', 'มี', 'มา', 'ไป', 'แล้ว', 'ก็', 'จาก', 'ต่อ', 'ทำ', 'ใช้', 'อยู่', 'ทั้ง', 'ทุก', 'เช่น', 'เพียง',
    'กรณี', 'เฉพาะ', 'เท่านั้น', 'อีก', 'ยัง',
    'คือ', 'ด้วย', 'อาจ', 'ย่อม', 'แห่ง', 'ใดๆ', 'ลักษณะที่', 'ข้อยกเว้น', 'ใช้บังคับ', 'ใช้คำว่า', 'แบบเดิม', 'ทันที', 'ผู้เป็น'
  ]);

  const AXIS_MAX_MAP = { code: 25, facts: 25, application: 35, flag: 15 };

  function escapeRegExp(str) {
    return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function hasSectionRef(text, sec) {
    const s = String(sec || '').trim();
    if (!s) return false;
    const t = String(text || '');
    const exactRe = new RegExp(`(?:^|[^\\d])${escapeRegExp(s)}(?:[^\\d]|$)`);
    if (exactRe.test(t)) return true;

    const findMatchingStatute = () => {
      const pool = typeof getAllStatutes === 'function' ? getAllStatutes() : (BANK.statutes || []);
      return pool.find((st) => String(st.section || '').trim() === s) || null;
    };
    const matchesKeywords = (st) => {
      const kws = Array.isArray(st?.keywords)
        ? st.keywords.map((k) => String(k || '').trim()).filter((k) => k.length >= 2)
        : [];
      if (!kws.length) return false;
      const lower = t.toLowerCase();
      const hits = kws.filter((k) => lower.includes(k.toLowerCase())).length;
      return hits >= Math.min(2, kws.length);
    };

    // Handle doctrine/topic labels like "หัวข้อ 6" or "หลักเขตอำนาจรัฐ 5 หลัก" via statute keywords
    // Return directly so bare digits ("6", "5") never cause false-positive matches.
    if (/^(?:หัวข้อ|หลัก)/.test(s)) {
      return matchesKeywords(findMatchingStatute());
    }

    // Handle multi-section labels like "ม.4, 8 ละเมิด" or "ม.36, 67 ก.พ."
    const multiMatch = s.match(/(?:ม\.|มาตรา\s*)?(\d+)\s*,\s*(\d+)/);
    if (multiMatch) {
      const n1 = new RegExp(`(?:^|[^\\d])${escapeRegExp(multiMatch[1])}(?:[^\\d]|$)`);
      const n2 = new RegExp(`(?:^|[^\\d])${escapeRegExp(multiMatch[2])}(?:[^\\d]|$)`);
      if (n1.test(t) || n2.test(t)) return true;
    }
    // Handle Thai slash sections like "1476/1" ("1476 ทับ 1") and labeled sections like "ม.44 วิ.ปกครอง", "40(1)", "41 ว.2–3", "ม.1304 ป.พ.พ."
    const leadNum = s.match(/(?:ม\.|มาตรา\s*)?(\d+(?:\/\d+)?)/);
    if (leadNum) {
      const numToken = leadNum[1];
      if (numToken.includes('/')) {
        const [a, b] = numToken.split('/');
        const slashRe = new RegExp(`(?:^|[^\\d])${escapeRegExp(a)}\\s*(?:\\/|ทับ)\\s*${escapeRegExp(b)}(?:[^\\d]|$)`);
        if (slashRe.test(t)) return true;
      }
      const numRe = new RegExp(`(?:^|[^\\d])${escapeRegExp(numToken)}(?:[^\\d]|$)`);
      if (numRe.test(t)) return true;
    }
    return matchesKeywords(findMatchingStatute());
  }

  function scaleAxesToTarget(axesInput, targetInput) {
    const orig = {
      code: Math.max(0, Math.min(AXIS_MAX_MAP.code, Math.round(Number(axesInput?.code) || 0))),
      facts: Math.max(0, Math.min(AXIS_MAX_MAP.facts, Math.round(Number(axesInput?.facts) || 0))),
      application: Math.max(0, Math.min(AXIS_MAX_MAP.application, Math.round(Number(axesInput?.application) || 0))),
      flag: Math.max(0, Math.min(AXIS_MAX_MAP.flag, Math.round(Number(axesInput?.flag) || 0)))
    };
    const keys = ['code', 'facts', 'application', 'flag'];
    const sum = orig.code + orig.facts + orig.application + orig.flag;
    const target = Math.max(0, Math.min(100, Math.round(Number(targetInput) || 0)));
    if (sum === target) return orig;
    if (sum === 0) {
      if (target === 0) return orig;
      const weights = { code: 25, facts: 25, application: 35, flag: 15 };
      const base = {};
      let used = 0;
      for (const k of keys) {
        base[k] = Math.min(AXIS_MAX_MAP[k], Math.floor((weights[k] * target) / 100));
        used += base[k];
      }
      let rem = target - used;
      const order = ['application', 'code', 'facts', 'flag'];
      while (rem > 0) {
        let progressed = false;
        for (const k of order) {
          if (rem <= 0) break;
          if (base[k] < AXIS_MAX_MAP[k]) {
            base[k] += 1;
            rem -= 1;
            progressed = true;
          }
        }
        if (!progressed) break;
      }
      return base;
    }

    const scaled = {};
    let used = 0;
    for (const k of keys) {
      scaled[k] = Math.min(AXIS_MAX_MAP[k], Math.floor((orig[k] * target) / sum));
      used += scaled[k];
    }
    let rem = target - used;
    const order = target > sum
      ? [...keys].sort((a, b) => (AXIS_MAX_MAP[b] - scaled[b]) - (AXIS_MAX_MAP[a] - scaled[a]))
      : [...keys].sort((a, b) => orig[b] - orig[a]);
    let guard = 0;
    while (rem > 0 && guard < 120) {
      let progressed = false;
      for (const k of order) {
        if (rem <= 0) break;
        const canBump = target > sum ? scaled[k] < AXIS_MAX_MAP[k] : (orig[k] > 0 && scaled[k] < AXIS_MAX_MAP[k]);
        if (canBump) {
          scaled[k] += 1;
          rem -= 1;
          progressed = true;
        }
      }
      if (!progressed) break;
      guard++;
    }
    return scaled;
  }

  let thaiSegmenter = null;
  try {
    if (typeof Intl !== 'undefined' && Intl.Segmenter) {
      thaiSegmenter = new Intl.Segmenter('th', { granularity: 'word' });
    }
  } catch {}

  function segmentThaiKeywords(phrase) {
    const clean = String(phrase || '').replace(/[()\[\]"]/g, ' ');
    const out = [];
    if (thaiSegmenter) {
      for (const seg of thaiSegmenter.segment(clean)) {
        const w = seg.segment.trim();
        if (!w) continue;
        if (/^\d+$/.test(w)) {
          out.push(w);
        } else if (seg.isWordLike && w.length >= 2 && !THAI_STOP_WORDS.has(w)) {
          out.push(w);
        }
      }
    } else {
      const m = clean.match(/[\u0E00-\u0E7F]{2,6}|\d+/g) || [];
      for (const w of m) {
        if (!THAI_STOP_WORDS.has(w)) out.push(w);
      }
    }
    return [...new Set(out)];
  }

  function containsTermPolaritySafe(textLow, phrase) {
    const p = String(phrase || '').toLowerCase().trim();
    if (!p) return false;
    const isNegPhrase = /^(?:ไม่|มิ|ห้าม|ปราศจาก|หาได้ไม่|หาอาจจะ)/.test(p)
      || /(?:ไม่ได้|ได้ไม่|ไม่คัดค้าน|ไม่จำกัด|ไม่ปรากฏ|ไม่ลบล้าง|ไม่ตัดสิทธิ|ไม่เสียสิทธิ|มิได้รับ)/.test(p);

    const checkVariant = (variant) => {
      const startsDigit = /^\d/.test(variant);
      const endsDigit = /\d$/.test(variant);
      let idx = textLow.indexOf(variant);
      while (idx !== -1) {
        const end = idx + variant.length;
        const digitBoundOk = (!startsDigit || idx === 0 || !/\d/.test(textLow[idx - 1]))
          && (!endsDigit || end >= textLow.length || !/\d/.test(textLow[end]));
        if (!digitBoundOk) {
          idx = textLow.indexOf(variant, idx + 1);
          continue;
        }
        if (isNegPhrase) return true;

        const prefix = textLow.slice(Math.max(0, idx - 12), idx);
        const suffix = textLow.slice(end, end + 10);

        if (variant === 'ได้') {
          const negBeforeDai = /(?:ไม่|มิ|มิได้|หา|ห้าม|ไม่อาจ|ยัง|ปราศจาก)\s*$/.test(prefix);
          const negAfterDai = /^\s*(?:ไม่|มิ)/.test(suffix);
          if (!negBeforeDai && !negAfterDai) return true;
          idx = textLow.indexOf(variant, idx + variant.length);
          continue;
        }

        const negatedBefore = /(?:ยังไม่ได้|ห้ามมิให้|ไม่ได้รับ|มิได้รับ|ไม่ได้|ไม่ต้อง|ปราศจาก|ไม่เป็น|ไม่ใช่|มิใช่|ไม่มี|ไม่อาจ|มิได้|ไม่|มิ|ห้าม|ขาด)\s*$/.test(prefix)
          || /(?:ไม่|มิ|ห้าม|ปราศจาก|ขาด)(?:ได้|ต้อง|ได้รับ|เป็น|ใช่|มี|อาจ|เคย|ยอม|ควร)?[^ก-๙]{0,2}$/.test(prefix);
        const negatedAfter = /^(?:[^\s]{0,6})?(?:ไม่ได้|ได้ไม่|หาได้ไม่|มิได้|ไม่อาจ)/.test(suffix)
          || /^\s*(?:ไม่ได้|ได้ไม่|หาได้ไม่|มิได้|ไม่อาจ)/.test(suffix);
        if (!negatedBefore && !negatedAfter) return true;
        idx = textLow.indexOf(variant, idx + variant.length);
      }
      return false;
    };

    if (checkVariant(p)) return true;
    const pNoComma = p.replace(/,/g, '');
    if (pNoComma !== p && checkVariant(pNoComma)) return true;
    return false;
  }

  function textMatchesConcept(textLow, term) {
    const k = String(term || '').toLowerCase().trim();
    if (!k) return false;
    if (containsTermPolaritySafe(textLow, k)) return true;
    for (const grp of LEGAL_SYNONYM_GROUPS) {
      const grpLow = grp.map((g) => g.toLowerCase());
      if (grpLow.some((g) => g === k || (k.length >= 4 && g.length >= 4 && (k.includes(g) || g.includes(k))))) {
        if (grpLow.some((g) => containsTermPolaritySafe(textLow, g))) {
          return true;
        }
      }
    }
    return false;
  }

  function matchKeywordCount(text, keywords) {
    const low = String(text || '').toLowerCase();
    let hit = 0;
    for (const kw of keywords || []) {
      if (textMatchesConcept(low, kw)) hit++;
    }
    return hit;
  }

  function extractMandatoryNumbers(cleanedEl) {
    const stripped = String(cleanedEl || '')
      .replace(/ลักษณะที่\s*\d+\s*:?/g, ' ')
      .replace(/(?:^|\s)\d+\)/g, ' ');
    const nums = [];
    const re = /\d[\d,]*(?:\s*ปี)?/g;
    let m;
    while ((m = re.exec(stripped)) !== null) {
      const tok = m[0].replace(/\s+/g, ' ').trim();
      if (tok) nums.push(tok);
    }
    return [...new Set(nums)];
  }

  function numberTokenPresent(textLow, numTok) {
    const cleanNum = numTok.replace(/,/g, '');
    if (/\d+\s*ปี/.test(numTok)) {
      const yr = numTok.match(/\d+/)[0];
      if (new RegExp(`(?:^|[^\\d])${yr}\\s*ปี`).test(textLow)) return true;
      const synWords = {
        '1': ['หนึ่งปี', 'ปีหนึ่ง'],
        '2': ['สองปี'],
        '3': ['สามปี'],
        '17': ['สิบเจ็ดปี'],
        '18': ['สิบแปดปี']
      };
      if ((synWords[yr] || []).some((w) => textLow.includes(w))) return true;
      return false;
    }
    if (hasSectionRef(textLow, numTok) || hasSectionRef(textLow, cleanNum)) return true;
    const thaiAmountMap = {
      '50000': ['ห้าหมื่น', '5 หมื่น'],
      '200000': ['สองแสน', '2 แสน'],
      '300000': ['สามแสน', '3 แสน'],
      '400000': ['สี่แสน', '4 แสน'],
      '500000': ['ห้าแสน', '5 แสน'],
      '700000': ['เจ็ดแสน', '7 แสน'],
      '1000000': ['หนึ่งล้าน', '1 ล้าน'],
      '18': ['สิบแปด'],
      '17': ['สิบเจ็ด'],
      '1': ['หนึ่ง'],
      '2': ['สอง']
    };
    return (thaiAmountMap[cleanNum] || []).some((w) => textLow.includes(w));
  }

  function evaluateElementSemantic(text, elementText) {
    const low = String(text || '').toLowerCase();
    const cleanedEl = String(elementText || '').replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
    const elLow = cleanedEl.toLowerCase();

    // Check B: Mandatory negative/prohibition polarity
    const isExceptionConsentEl = /(?:เว้นแต่|ข้อยกเว้น).*(?:ความยินยอม|คำยินยอม|ยินยอม)/.test(elLow);
    const elHasNeg = !isExceptionConsentEl && /(?:ห้าม|ไม่ได้|หาได้ไม่|หาอาจจะ.{0,24}ได้ไม่|ไม่ปรากฏ|ไม่จำกัด|ไม่มีกำหนด|ไม่ลบล้าง|ปราศจาก|ไม่คัดค้าน|ไม่เป็น|ไม่ต้อง|มิได้รับ|ไม่ได้รับ)/.test(elLow);
    const textHasNeg = /(?:ห้าม|ไม่ได้|หาได้ไม่|หาอาจจะ.{0,24}ได้ไม่|ไม่ปรากฏ|ไม่จำกัด|ไม่มี|ไม่ลบล้าง|ไม่ตัด|ไม่เสีย|ปราศจาก|ไม่คัดค้าน|ไม่เป็น|ไม่ต้อง|มิได้|ไม่อาจ|มิใช่|ไม่ใช่|เว้นแต่|ไม่รับ|ไม่อนุญาต|ไม่ยินยอม|ไม่สมควร)/.test(low);
    if (elHasNeg && !textHasNeg) return 'miss';

    // Check A: Mandatory numbers (excluding list ordinals like 1), ลักษณะที่ 1)
    const mandatoryNums = extractMandatoryNumbers(cleanedEl);
    const missingNum = mandatoryNums.some((n) => !numberTokenPresent(low, n));

    const words = segmentThaiKeywords(cleanedEl).slice(0, 8);
    let wHits = 0;
    for (const w of words) {
      if (textMatchesConcept(low, w)) {
        wHits++;
      } else if ((elHasNeg && textHasNeg || (isExceptionConsentEl && /ยินยอม/.test(w))) && w.length >= 2 && low.includes(w)) {
        // Same-polarity match for negated elements or exception-consent phrasing
        wHits++;
      }
    }
    const wRatio = words.length ? wHits / words.length : 0;

    // Special semantic check for exception-consent phrasing ("เว้นแต่ได้รับความยินยอม" == "โดยมิได้รับความยินยอม")
    const matchesExceptionConsent = isExceptionConsentEl && /(?:(?:โดย)?(?:มิ|ไม่)ได้รับ|เว้นแต่(?:จะ)?ได้รับ|ได้รับ)(?:ความ|คำ)?ยินยอม/.test(low);
    // Special semantic check for alternative phrasing ("ผลกำไร ... หรือ ... ค่าเสียหาย/ค่าสินไหม" == "อย่างใดอย่างหนึ่ง")
    const hasEitherOrAlt = /อย่างใดอย่างหนึ่ง/.test(elLow)
      && /(?:ผลกำไร|กำไร).{0,40}หรือ.{0,30}(?:ค่าสินไหม|ค่าเสียหาย)/.test(low)
      && !/(?:ทั้งสองอย่าง|ทั้งกำไรและค่า)/.test(low);

    let conceptTotal = 0;
    let conceptHits = 0;
    for (const grp of LEGAL_SYNONYM_GROUPS) {
      const grpLow = grp.map((g) => g.toLowerCase());
      const inElStrict = grpLow.some((g) => containsTermPolaritySafe(elLow, g));
      const inElSamePol = elHasNeg && grpLow.some((g) => elLow.includes(g));
      if (inElStrict || inElSamePol) {
        // Skip duplicate negative-consent group if this element is framed as exception-consent
        if (isExceptionConsentEl && grpLow.includes('ปราศจากความยินยอม')) continue;
        conceptTotal++;
        const isConsentGrp = isExceptionConsentEl && grpLow.includes('ความยินยอม');
        const isEitherOrGrp = grpLow.includes('อย่างใดอย่างหนึ่ง');
        const matchedStrict = grpLow.some((g) => containsTermPolaritySafe(low, g));
        const matchedSamePol = elHasNeg && textHasNeg && grpLow.some((g) => low.includes(g));
        if (matchedStrict || matchedSamePol || (isConsentGrp && matchesExceptionConsent) || (isEitherOrGrp && hasEitherOrAlt)) {
          conceptHits++;
        }
      }
    }

    let result = 'miss';
    if (conceptTotal >= 2) {
      const cRatio = conceptHits / conceptTotal;
      const needC = conceptTotal <= 2 ? 1 : 0.75;
      if (cRatio >= needC && wRatio >= 0.40) result = 'ok';
      else if (cRatio >= 0.50) result = 'partial';
    } else if (conceptTotal === 1) {
      if (conceptHits === 1) {
        result = (words.length >= 4 && wRatio < 0.40) ? 'partial' : 'ok';
      } else if (words.length) {
        if (wRatio >= 0.60) result = 'ok';
        else if (wRatio >= 0.38) result = 'partial';
      }
    } else if (!words.length) {
      result = 'partial';
    } else if (wRatio >= 0.60) {
      result = 'ok';
    } else if (wRatio >= 0.38) {
      result = 'partial';
    }

    // Never allow 'ok' if a mandatory number/duration is missing
    if (missingNum && result === 'ok') {
      result = 'partial';
    } else if (missingNum && mandatoryNums.length >= 1 && wRatio < 0.45) {
      result = 'miss';
    }
    return result;
  }

  function hasDisclaimerBefore(textLow, targetRe) {
    const m = targetRe.exec(textLow);
    if (!m) return true;
    const prefix = textLow.slice(Math.max(0, m.index - 18), m.index);
    return /(?:ห้าม|ไม่ใช่|มิใช่|ไม่ได้ใช้|ไม่ต้องใช้|ไม่นำ|อย่าใช้|อย่าสับสน|ต่างจาก|ไม่เหมือน|แทนที่จะ|ไม่เอา)/.test(prefix);
  }

  function detectRecallContradictions(text, st) {
    const low = String(text || '').toLowerCase();
    const warnings = [];
    const sec = String(st?.section || '');

    if (sec === '1038') {
      if (/(?:ห้างฟ้องเอง|ตัวห้างฟ้องได้|ในนามห้าง)/.test(low) && !/(?:ห้าม|ไม่ได้|ไม่ใช่|มิใช่|ต่างจาก)/.test(low)) {
        warnings.push({ spoken: 'ระบุว่าตัวห้างฟ้องเองได้', written: 'มาตรา 1038 (ห้างไม่จดทะเบียน) ตัวห้างฟ้องเองไม่ได้ ผู้มีสิทธิฟ้องคือหุ้นส่วนคนอื่นๆ' });
      }
      if ((hasSectionRef(low, '1066') || hasSectionRef(low, '1067')) && !hasDisclaimerBefore(low, /(?:1066|1067)/)) {
        warnings.push({ spoken: 'อ้างมาตรา 1066/1067 ในห้างไม่จดทะเบียน', written: 'มาตรา 1038 ใช้เฉพาะห้างไม่จดทะเบียน ส่วน 1066–1067 ใช้กับห้างจดทะเบียน' });
      }
      const wrongYear = /(?:2\s*ปี|สองปี|3\s*ปี|สามปี)/.test(low);
      const has1Year = /(?:1\s*ปี|หนึ่งปี|ปีหนึ่ง)/.test(low);
      if (wrongYear && !has1Year) {
        warnings.push({ spoken: 'ระบุอายุความผิด (ไม่ใช่ 1 ปี)', written: 'มาตรา 1038 มีอายุความ 1 ปีนับแต่วันทำการฝ่าฝืน' });
      }
    } else if (sec === '1049') {
      const saysCanSue = /(?:ฟ้องได้|ถือเอาสิทธิได้)(?!ไม่)/.test(low) && !/(?:ไม่ได้|หาได้ไม่|ห้าม|ไม่อาจ|เฉพาะคู่สัญญา|ที่มีชื่อ.*ฟ้องได้)/.test(low);
      if (saysCanSue) {
        warnings.push({ spoken: 'ระบุว่า "ฟ้องได้"', written: 'ห้างไม่จดทะเบียน ไม่มีชื่อในสัญญาจะถือเอาสิทธิฟ้องไม่ได้ (ม.1049)' });
      }
    } else if (sec === '1050') {
      if (/จำกัดความรับผิด/.test(low) && !/(?:ไม่จำกัด|โดยไม่จำกัด)/.test(low)) {
        warnings.push({ spoken: 'ระบุว่า "จำกัดความรับผิด"', written: 'มาตรา 1050 หุ้นส่วนทุกคนต้องรับผิดร่วมกันโดย "ไม่จำกัดจำนวน"' });
      }
    } else if (sec === '1051') {
      const claimsLimit2 = /(?:จำกัด.{0,8}(?:2\s*ปี|สองปี)|พ้นผิด|พ้นความรับผิด|รอดแล้ว)/.test(low)
        && !/(?:ไม่จำกัด|ไม่มีจำกัด|ไม่มีกำหนด|ไม่พ้น|ไม่รอด|ต่างจาก|ไม่ใช่|ส่วน\s*1068|ห้างจดทะเบียน)/.test(low);
      if (claimsLimit2) {
        warnings.push({ spoken: 'ระบุว่าจำกัด 2 ปี / พ้นผิด', written: 'มาตรา 1051 (ห้างไม่จดทะเบียน) ไม่มีจำกัดเวลา 2 ปี หุ้นส่วนที่ออกยังคงต้องรับผิดหนี้ก่อนออก' });
      }
    } else if (sec === '1052') {
      if (/(?:ไม่ต้องรับผิด|ไม่รับผิด|ยกเว้น)/.test(low) && !/(?:ต้องรับผิด)/.test(low)) {
        warnings.push({ spoken: 'ระบุว่า "ไม่ต้องรับผิด"', written: 'มาตรา 1052 หุ้นส่วนเข้าใหม่ต้องรับผิดในหนี้ที่ห้างก่อก่อนตนเข้ามาด้วย' });
      }
    } else if (sec === '1054') {
      if (/(?:ไม่ต้องรับผิด|ไม่รับผิด)/.test(low) && !/(?:เว้นแต่|ราชกิจจา|เสมือน)/.test(low)) {
        warnings.push({ spoken: 'ระบุว่า "ไม่ต้องรับผิด"', written: 'มาตรา 1054 วรรคหนึ่ง ต้องรับผิดต่อบุคคลภายนอกเสมือนเป็นหุ้นส่วน' });
      }
      if (/(?:มีสิทธิในกำไร|ได้ส่วนแบ่งกำไร)/.test(low) && !/(?:ไม่มีสิทธิ|ไม่ได้)/.test(low)) {
        warnings.push({ spoken: 'ระบุว่ามีสิทธิในกำไร', written: 'ผู้รับผิดเสมือนหุ้นส่วนตาม ม.1054 รับผิดหนี้แต่ไม่มีสิทธิในกำไร' });
      }
    } else if (sec === '1065') {
      const onlyUnreg = /ไม่จดทะเบียน/.test(low) && !containsTermPolaritySafe(low, 'จดทะเบียน') && !containsTermPolaritySafe(low, 'นิติบุคคล');
      const saysCannotSue = /(?:ฟ้องไม่ได้|ถือประโยชน์ไม่ได้|ถือเอาประโยชน์ไม่ได้)/.test(low) && !/(?:1049|ไม่จดทะเบียน)/.test(low);
      if (onlyUnreg || saysCannotSue) {
        warnings.push({ spoken: 'สลับเป็นห้างไม่จดทะเบียน / ฟ้องไม่ได้', written: 'มาตรา 1065 ใช้เฉพาะห้างจดทะเบียน (นิติบุคคล) และถือประโยชน์ฟ้องได้' });
      }
    } else if (sec === '1066') {
      if (hasSectionRef(low, '1038') && !hasDisclaimerBefore(low, /1038/)) {
        warnings.push({ spoken: 'ยกมาตรา 1038 ในห้างจดทะเบียน', written: 'ห้ามใช้ ม.1038 กับห้างจดทะเบียน ต้องใช้ ม.1066 และ ม.1067' });
      }
      if (/ไม่จดทะเบียน/.test(low) && !containsTermPolaritySafe(low, 'จดทะเบียน') && !containsTermPolaritySafe(low, 'นิติบุคคล')) {
        warnings.push({ spoken: 'ระบุเป็นห้างไม่จดทะเบียน', written: 'มาตรา 1066 ใช้บังคับเฉพาะห้างหุ้นส่วนจดทะเบียน (นิติบุคคล)' });
      }
    } else if (sec === '1067') {
      if (/ลบล้างสิทธิ/.test(low) && !/ไม่ลบล้าง/.test(low)) {
        warnings.push({ spoken: 'ระบุว่าลบล้างสิทธิเลิกห้าง', written: 'มาตรา 1067 "ไม่ลบล้าง" สิทธิของหุ้นส่วนอื่นในการเรียกให้เลิกห้าง' });
      }
      const wrongYear = /(?:2\s*ปี|สองปี|3\s*ปี|สามปี)/.test(low);
      const has1Year = /(?:1\s*ปี|หนึ่งปี|ปีหนึ่ง)/.test(low);
      if (wrongYear && !has1Year) {
        warnings.push({ spoken: 'ระบุอายุความผิด (ไม่ใช่ 1 ปี)', written: 'มาตรา 1067 มีอายุความ 1 ปีนับแต่วันทำการฝ่าฝืน' });
      }
    } else if (sec === '1068') {
      const wrongYear = /(?:1\s*ปี|หนึ่งปี|ปีหนึ่ง|3\s*ปี|สามปี)/.test(low);
      const has2Year = /(?:2\s*ปี|สองปี)/.test(low);
      if (wrongYear && !has2Year) {
        warnings.push({ spoken: 'ระบุระยะเวลาผิด (ไม่ใช่ 2 ปี)', written: 'มาตรา 1068 จำกัดความรับผิดเพียง 2 ปีนับแต่เมื่อออกจากหุ้นส่วน' });
      }
    } else if (sec === '1070') {
      if (/(?:ฟ้องหุ้นส่วนโดยตรง|ฟ้องตรง|ไม่ต้องรอห้างผิดนัด|ไม่ต้องฟ้องห้างก่อน)/.test(low) && !/(?:ห้าม|ไม่ได้|ไม่ใช่|ต้องฟ้องห้างก่อน|รอ.*ผิดนัด)/.test(low)) {
        warnings.push({ spoken: 'ระบุว่าฟ้องหุ้นส่วนโดยตรงได้', written: 'มาตรา 1070 ต้องรอให้ห้างจดทะเบียนผิดนัดชำระหนี้ก่อน จึงเรียกเอาแก่หุ้นส่วนได้' });
      }
    } else if (sec === '411') {
      const mRet = /(?:เรียกคืนได้|เอาคืนได้|ขอคืนได้|เรียกร้องคืนได้|ทวงคืนได้|คืนทรัพย์ได้)(?!ไม่)/.exec(low);
      const negCtx = mRet ? /(?:ไม่|มิ|ห้าม|ไม่อาจ|หาอาจจะ).{0,6}$/.test(low.slice(Math.max(0, mRet.index - 12), mRet.index)) : true;
      const saysCanReturn = !!mRet && !negCtx && !/(?:เรียกคืนไม่ได้|เอาคืนไม่ได้|ขอคืนไม่ได้|เรียกร้องคืนทรัพย์ไม่ได้|หาอาจจะเรียกร้องคืนทรัพย์ได้ไม่|ห้ามเรียกคืน|ห้ามเรียกร้องคืน)/.test(low);
      if (saysCanReturn) {
        warnings.push({ spoken: 'ระบุว่า "เรียกคืนได้"', written: 'มาตรา 411 ห้ามเรียกร้องคืนทรัพย์ (เรียกคืนไม่ได้)' });
      }
    } else if (sec === '1435') {
      const has17 = /(?:17\s*ปี|สิบเจ็ดปี)/.test(low);
      const has18 = /(?:18\s*ปี|สิบแปดปี)/.test(low);
      if (has17 && !has18) {
        warnings.push({ spoken: 'ระบุอายุ 17 ปี (กฎหมายเก่า)', written: 'มาตรา 1435 ฉบับแก้ไข พ.ศ. 2567 ต้องมีอายุ 18 ปีบริบูรณ์' });
      }
      const hasMokiya = /โมฆียะ/.test(low);
      const hasMoka = containsTermPolaritySafe(low, 'โมฆะ');
      if (hasMokiya && !hasMoka) {
        warnings.push({ spoken: 'ระบุผลเป็น "โมฆียะ"', written: 'ฝ่าฝืนเงื่อนไขอายุการหมั้น (ม.1435) เป็น "โมฆะ" ไม่ใช่โมฆียะ' });
      }
    } else if (sec === '1436') {
      const hasBadMoka = containsTermPolaritySafe(low, 'โมฆะ');
      const hasMokiya = /โมฆียะ/.test(low);
      if (hasBadMoka && !hasMokiya) {
        warnings.push({ spoken: 'ระบุผลเป็น "โมฆะ"', written: 'ขาดความยินยอมผู้เยาว์ (ม.1436) เป็น "โมฆียะ" ไม่ใช่โมฆะ' });
      }
    } else if (sec === '1437') {
      if (/(?:ไม่ตกเป็นสิทธิ|ไม่ต้องส่งมอบ|แค่สัญญาปากเปล่าก็สมบูรณ์)/.test(low) && !/(?:ต้องส่งมอบ|ตกเป็นสิทธิ)/.test(low)) {
        warnings.push({ spoken: 'ระบุเงื่อนไขการส่งมอบ/กรรมสิทธิ์ผิด', written: 'มาตรา 1437 การหมั้นสมบูรณ์เมื่อส่งมอบหรือโอนของหมั้น และของหมั้นตกเป็นสิทธิผู้รับหมั้น' });
      }
    } else if (sec === '1442') {
      if (/(?:ไม่ต้องคืนของหมั้น|ไม่ต้องคืน|ริบของหมั้น)/.test(low) && !/(?:1443|คืนของหมั้น)/.test(low)) {
        warnings.push({ spoken: 'ระบุว่าไม่ต้องคืนของหมั้น', written: 'มาตรา 1442 เหตุสำคัญแก่ผู้รับหมั้น ต้องคืนของหมั้นแก่ผู้หมั้น (อย่าสลับกับ ม.1443)' });
      }
    } else if (sec === '1444') {
      if (/(?:ก่อนการหมั้น|ก่อนหมั้น)/.test(low) && !/(?:ภายหลัง|หลังการหมั้น|หลังหมั้น|ไม่ใช่ก่อน)/.test(low)) {
        warnings.push({ spoken: 'ระบุว่ากระทำ "ก่อนหมั้น"', written: 'มาตรา 1444 ต้องเป็นการกระทำชั่วอย่างร้ายแรง "ภายหลังการหมั้น"' });
      }
    } else if (sec === '1445') {
      if (/(?:ไม่ต้องบอกเลิก|ยังไม่ได้บอกเลิก.*ก็เรียกได้|ไม่ต้องเลิกหมั้น)/.test(low) && !/(?:ต้องบอกเลิก|เมื่อได้บอกเลิก|ยังเรียก.*ไม่ได้)/.test(low)) {
        warnings.push({ spoken: 'ระบุว่าไม่ต้องบอกเลิกหมั้นก่อน', written: 'มาตรา 1445 ต้องได้บอกเลิกสัญญาหมั้นตาม ม.1442 หรือ ม.1443 แล้วจึงเรียกค่าทดแทนได้' });
      }
    }
    return warnings;
  }

  function detectCaseContradictions(text, cs, scope) {
    const low = String(text || '').toLowerCase();
    const warnings = [];
    if (!cs) return warnings;
    const id = cs.id || '';
    const subCode = (scope && scope.startsWith('sub:')) ? scope.slice(4) : '';

    if (id === '301-222-reg-main') {
      if (hasSectionRef(low, '1038') && !hasDisclaimerBefore(low, /1038/)) {
        warnings.push({ crossType: true, spoken: 'เผลอใช้มาตรา 1038 ในห้างนิติบุคคล!', written: 'ห้ามใช้ ม.1038 เด็ดขาด ต้องใช้ ม.1066 และ ม.1067 เท่านั้น' });
      }
      if ((hasSectionRef(low, '1049') || hasSectionRef(low, '1051')) && !hasDisclaimerBefore(low, /(?:1049|1051)/)) {
        warnings.push({ crossType: true, spoken: 'เผลอใช้ ม.1049/1051 ในห้างนิติบุคคล!', written: 'ห้างนิติบุคคลต้องใช้ ม.1065 (ข้อ ก.) และ ม.1068 (ข้อ ข.)' });
      }
      if ((!subCode || subCode === 'ก') && /ฟ้องไม่ได้/.test(low) && !containsTermPolaritySafe(low, 'ฟ้องได้')) {
        warnings.push({ spoken: 'ตอบข้อ ก. ว่า "ฟ้องไม่ได้" (ผิดธง!)', written: 'ห้างนิติบุคคล นพ.มี ถือประโยชน์ฟ้อง น.ส.อร ได้ตาม ม.1065' });
      }
      if ((!subCode || subCode === 'ข') && /(?:ไม่รอด|ยังไม่พ้น|ไม่พ้นผิด|ไม่พ้นความรับผิด)/.test(low) && !/(?:พ้นผิด|พ้นความรับผิด|รอดแล้ว|หลุดพ้น)/.test(low)) {
        warnings.push({ spoken: 'ตอบข้อ ข. ว่า นพ.แม็ค ไม่รอด/ไม่พ้นผิด (ผิดธง!)', written: 'ห้างนิติบุคคลจำกัด 2 ปี ออก 3 ปีแล้ว นพ.แม็ค พ้นความรับผิดตาม ม.1068' });
      }
    } else if (id === '301-222-unreg-main') {
      if ((hasSectionRef(low, '1066') || hasSectionRef(low, '1067')) && !hasDisclaimerBefore(low, /(?:1066|1067)/)) {
        warnings.push({ crossType: true, spoken: 'เผลอใช้มาตรา 1066/1067 ในห้างไม่จดทะเบียน!', written: 'ห้ามใช้ ม.1066–1067 ต้องใช้ ม.1038 เท่านั้น' });
      }
      if ((hasSectionRef(low, '1065') || hasSectionRef(low, '1068') || hasSectionRef(low, '1070')) && !hasDisclaimerBefore(low, /(?:1065|1068|1070)/)) {
        warnings.push({ crossType: true, spoken: 'เผลอใช้ ม.1065/1068/1070 ในห้างไม่จดทะเบียน!', written: 'ห้างไม่จดทะเบียนต้องใช้ ม.1049 (ข้อ ก.), ม.1051 (ข้อ ข.) และฟ้องตรง' });
      }
      if ((!subCode || subCode === 'ก') && containsTermPolaritySafe(low, 'ฟ้องได้') && !/ฟ้องไม่ได้/.test(low)) {
        warnings.push({ spoken: 'ตอบข้อ ก. ว่า "ฟ้องได้" (ผิดธง!)', written: 'ห้างไม่จดทะเบียน ไม่ปรากฏชื่อในสัญญา นพ.มี ฟ้องไม่ได้ตาม ม.1049' });
      }
      if ((!subCode || subCode === 'ข') && /(?:พ้นผิด|พ้นความรับผิด|รอดแล้ว)/.test(low) && !/(?:ไม่พ้น|ไม่รอด|ไม่มีจำกัด|ไม่จำกัด)/.test(low)) {
        warnings.push({ spoken: 'ตอบข้อ ข. ว่า นพ.แม็ค พ้นผิด/รอดแล้ว (ผิดธง!)', written: 'ห้างไม่จดทะเบียนไม่มีกฎจำกัด 2 ปี นพ.แม็ค ยังไม่พ้นผิดตาม ม.1051' });
      }
    } else if (id === '301-223-family-main') {
      const has17 = /(?:17\s*ปี|สิบเจ็ดปี)/.test(low);
      const has18 = /(?:18\s*ปี|สิบแปดปี)/.test(low);
      if (has17 && !has18) {
        warnings.push({ spoken: 'ระบุอายุ 17 ปี (กฎหมายเก่า!)', written: 'ป.พ.พ. มาตรา 1435 ฉบับแก้ไข พ.ศ. 2567 บังคับอายุ 18 ปีบริบูรณ์' });
      }
      if ((!subCode || subCode === 'ก')) {
        const mRet = /(?:เรียกคืนได้|เอาคืนได้|ขอคืนได้|เรียกร้องคืนได้)(?!ไม่)/.exec(low);
        const negCtx = mRet ? /(?:ไม่|มิ|ห้าม|ไม่อาจ|หาอาจจะ).{0,6}$/.test(low.slice(Math.max(0, mRet.index - 12), mRet.index)) : true;
        if (mRet && !negCtx && !/(?:เรียกคืนไม่ได้|เอาคืนไม่ได้|ขอคืนไม่ได้|เรียกร้องคืนทรัพย์ไม่ได้|หาอาจจะเรียกร้องคืนทรัพย์ได้ไม่|ห้ามเรียกคืน)/.test(low)) {
          warnings.push({ spoken: 'ตอบข้อ ก. ว่า "เรียกคืนได้" (ผิดธง!)', written: 'นายน้อยรู้ดีว่าอายุ 16 ปี จึงเรียกทองและเงิน 300,000 บาท คืนไม่ได้ตาม ม.411' });
        }
        if (/โมฆียะ/.test(low) && !containsTermPolaritySafe(low, 'โมฆะ')) {
          warnings.push({ spoken: 'ตอบข้อ ก. ว่าเป็น "โมฆียะ" (ผิดธง!)', written: 'ฝ่าฝืนอายุการหมั้น ม.1435 ตกเป็น "โมฆะ" ไม่ใช่โมฆียะ' });
        }
      }
      if (subCode === 'ข' && /เป็นโมฆียะ/.test(low) && !/ไม่เป็นโมฆียะ/.test(low)) {
        warnings.push({ spoken: 'ตอบข้อ ข. ว่าหมั้นนิ่ม–น้ำ "เป็นโมฆียะ" (ผิดธง!)', written: 'บิดามารดานายน้ำไม่ได้จดทะเบียนสมรส มารดายินยอมคนเดียวพอ (ม.1546) จึงไม่เป็นโมฆียะ' });
      }
    }
    return warnings;
  }

  function evaluateRecallOffline(rawText, st) {
    const text = normalizeThaiLegalSpeech(rawText);
    const hasSectionNum = hasSectionRef(text, st.section);
    const checklist = [
      {
        label: `ระบุ ${formatSectionLong(st.section)}`,
        status: hasSectionNum ? 'ok' : 'partial',
        note: hasSectionNum
          ? `ตรวจพบ ${formatSectionLong(st.section)}`
          : `ไม่ได้ขาน ${formatSectionLong(st.section)} ออกเสียง (แนะนำขานนำก่อนท่องเพื่อให้ติดปากในห้องสอบ)`
      }
    ];

    let elHits = 0;
    let elMiss = 0;
    let elPartial = 0;
    for (const el of st.keyElements || []) {
      const status = evaluateElementSemantic(text, el);
      if (status === 'ok') elHits++;
      else if (status === 'partial') {
        elHits += 0.35;
        elPartial++;
      } else {
        elMiss++;
      }
      checklist.push({
        label: el,
        status,
        note: status === 'ok'
          ? 'องค์ประกอบนี้ครบถ้วน (เกณฑ์เข้ม v13)'
          : status === 'partial'
            ? 'ยังคลุมเครือ ขาดเงื่อนไขย่อยหรือตัวเลขสำคัญของข้อนี้'
            : 'ยังไม่พบองค์ประกอบหลักข้อนี้ หรือขั้วความหมายไม่ตรง'
      });
    }

    const contradictions = detectRecallContradictions(text, st);
    const kwHits = matchKeywordCount(text, st.keywords);
    const kwRatio = st.keywords?.length ? Math.min(1, kwHits / st.keywords.length) : 0;
    const elRatio = st.keyElements?.length ? elHits / st.keyElements.length : 0;

    let rawAxes = {
      code: Math.round((hasSectionNum ? 10 : 5) + elRatio * 15),
      facts: Math.round(elRatio * 25),
      application: Math.round((elRatio * 0.75 + kwRatio * 0.25) * 35),
      flag: Math.round((elRatio * 0.7 + kwRatio * 0.3) * 15)
    };

    let cap = 100;
    if (!hasSectionNum) {
      rawAxes.code = Math.min(rawAxes.code, 20);
      cap = Math.min(cap, 92);
    }
    if (contradictions.length > 0) {
      rawAxes.flag = Math.min(rawAxes.flag, 2);
      cap = Math.min(cap, 38);
    }
    if (elMiss >= 2) cap = Math.min(cap, 40);
    else if (elMiss === 1) cap = Math.min(cap, 60);
    else if (elPartial >= 2) cap = Math.min(cap, 68);
    else if (elPartial === 1) cap = Math.min(cap, 80);

    const axisSum = rawAxes.code + rawAxes.facts + rawAxes.application + rawAxes.flag;
    const totalScore = Math.max(0, Math.min(100, axisSum, cap));
    const finalAxes = scaleAxesToTarget(rawAxes, totalScore);
    const warnings = [...contradictions];
    if (st.trapWarning) warnings.push({ spoken: 'ข้อควรระวังของมาตรานี้', written: st.trapWarning });

    const gradeLabel = contradictions.length > 0
      ? 'ตกเกณฑ์สำคัญ — พบจุดผิดด้านผลทางกฎหมาย/ตัวเลข!'
      : totalScore >= 85
        ? 'ผ่านเกณฑ์เข้ม v13! องค์ประกอบหลักถูกและครบถ้วน'
        : totalScore >= 65
          ? 'ใกล้ผ่านเกณฑ์เข้ม — เติมจุดสีเหลือง/แดงให้ครบทุกเงื่อนไข'
          : totalScore >= 45
            ? 'ยังไม่ผ่าน — ขาดองค์ประกอบหลักบางข้อ ดูจุดสีแดงด้านล่างครับ'
            : 'ขาดองค์ประกอบหลักหลายข้อ ลองทวนตัวบทแล้วพูดซ้ำอีกครั้ง';

    return {
      source: 'ออฟไลน์เร็ว (เกณฑ์เข้ม v13 + ตรวจจุดขัดแย้ง 18 ม.)',
      transcript: text,
      totalScore,
      gradeLabel,
      axes: finalAxes,
      checklist,
      languageWarnings: warnings,
      feedback: 'ตรวจเข้มระดับห้องสอบจริง v13 (รองรับทั้งภาษาตัวบทตรงและภาษาสรุป แต่ไม่หยวนเมื่อขาดเงื่อนไข ตัวเลข หรือขั้วความหมาย) หากไมค์ฟังเพี้ยนแตะปุ่ม "ครบแล้ว" ขวามือได้ครับ',
      retryPrompts: checklist.filter((c) => c.status !== 'ok').map((c) => c.label)
    };
  }

  function evaluateRadarOffline(rawText, cs) {
    const text = normalizeThaiLegalSpeech(rawText);
    const checklist = [];
    let factHits = 0;
    let factMiss = 0;

    for (const f of cs.factsAndTraps || []) {
      const kws = f.keywords || [];
      const h = matchKeywordCount(text, kws);
      const okNeed = kws.length <= 2 ? kws.length : Math.max(2, Math.ceil(kws.length * 0.65));
      const status = (kws.length > 0 && h >= okNeed) ? 'ok' : h >= 1 ? 'partial' : 'miss';
      if (status === 'ok') factHits++;
      else if (status === 'partial') factHits += 0.35;
      else factMiss++;
      checklist.push({
        label: f.label,
        status,
        note: status === 'ok' ? 'จับจุดหลอกและเหตุผลได้ครบแล้ว' : f.trapExplanation
      });
    }

    let secHits = 0;
    let secMiss = 0;
    for (const sec of cs.requiredStatutes || []) {
      const ok = hasSectionRef(text, sec);
      if (ok) secHits++;
      else secMiss++;
      checklist.push({
        label: `ดึง ${formatSectionBadge(sec)}`,
        status: ok ? 'ok' : 'miss',
        note: ok ? `พบ ${formatSectionLong(sec)}` : `ยังไม่ได้เอ่ยถึง ${formatSectionLong(sec)}`
      });
    }

    const contradictions = detectCaseContradictions(text, cs, 'full');
    const fRatio = cs.factsAndTraps?.length ? factHits / cs.factsAndTraps.length : 0;
    const sRatio = cs.requiredStatutes?.length ? secHits / cs.requiredStatutes.length : 0;
    let rawAxes = {
      code: Math.round(sRatio * 25),
      facts: Math.round(fRatio * 25),
      application: Math.round(fRatio * 35),
      flag: Math.round(((fRatio + sRatio) / 2) * 15)
    };
    let cap = 100;
    if (contradictions.length > 0) {
      rawAxes.flag = Math.min(rawAxes.flag, 2);
      if (contradictions.some((w) => w.crossType)) rawAxes.code = Math.min(rawAxes.code, 10);
      cap = Math.min(cap, 38);
    }
    if (secMiss >= 2) cap = Math.min(cap, 55);
    else if (secMiss === 1) cap = Math.min(cap, 72);
    if (factMiss >= 2) cap = Math.min(cap, 55);
    else if (factMiss === 1) cap = Math.min(cap, 74);

    const totalScore = Math.max(0, Math.min(100, rawAxes.code + rawAxes.facts + rawAxes.application + rawAxes.flag, cap));
    const finalAxes = scaleAxesToTarget(rawAxes, totalScore);

    return {
      source: 'ออฟไลน์เร็ว (สแกนจุดหลอก • เกณฑ์เข้ม v13)',
      transcript: text,
      totalScore,
      gradeLabel: contradictions.length > 0
        ? 'ตกเกณฑ์สำคัญ — พบการยกมาตราข้ามประเภทหรือผิดธง!'
        : totalScore >= 85
          ? 'ผ่านเกณฑ์เข้ม v13! สแกนจุดหลอกและมาตราครบแม่น'
          : totalScore >= 65
            ? 'ใกล้ผ่านเกณฑ์ — ยังมีจุดหลอกหรือมาตราหลุดบางเม็ด'
            : 'ยังไม่ผ่านเกณฑ์ — ต้องเก็บจุดหลอกและมาตราให้แน่นกว่านี้',
      axes: finalAxes,
      checklist,
      languageWarnings: [...contradictions, ...(cs.languageWatchlist || [])],
      feedback: 'ลองไล่พูดแก้เฉพาะจุดสีแดง/เหลืองด้านล่าง เพื่อฝึกเก็บข้อเท็จจริงและจุดตัดให้ผ่าน ≥ 85%',
      retryPrompts: checklist.filter((c) => c.status !== 'ok').map((c) => c.label)
    };
  }

  function evaluateExamOffline(rawText, cs) {
    const text = normalizeThaiLegalSpeech(rawText);
    let subList = cs.subQuestions;
    if (state.examScope.startsWith('sub:')) {
      const code = state.examScope.slice(4);
      const found = cs.subQuestions.find((q) => q.code === code);
      if (found) subList = [found];
    }

    const checklist = [];
    const reqSecs = [...new Set(subList.flatMap((q) => q.requiredStatutes || []))];
    let secHits = 0;
    let secMiss = 0;
    for (const sec of reqSecs) {
      const ok = hasSectionRef(text, sec);
      if (ok) secHits++;
      else secMiss++;
      checklist.push({
        label: `อ้างอิง ${formatSectionBadge(sec)}`,
        status: ok ? 'ok' : 'miss',
        note: ok ? `พบ ${formatSectionLong(sec)}` : `ยังไม่พบ ${formatSectionLong(sec)}`
      });
    }

    let subScoreSum = 0;
    let subMiss = 0;
    let subPartial = 0;
    for (const q of subList) {
      const kws = q.keywords || [];
      const h = matchKeywordCount(text, kws);
      const kwRatio = kws.length ? h / kws.length : 0;

      const kps = q.keyPoints || [];
      let kpScore = 0;
      const missingKps = [];
      for (const kp of kps) {
        const stKp = evaluateElementSemantic(text, kp);
        if (stKp === 'ok') kpScore += 1;
        else if (stKp === 'partial') { kpScore += 0.35; missingKps.push(kp); }
        else missingKps.push(kp);
      }
      const kpRatio = kps.length ? kpScore / kps.length : kwRatio;
      const combined = kps.length ? (kwRatio * 0.45 + kpRatio * 0.55) : kwRatio;

      let status = 'miss';
      if (combined >= 0.72 && kwRatio >= 0.60) status = 'ok';
      else if (combined >= 0.40) { status = 'partial'; subPartial++; }
      else subMiss++;

      subScoreSum += combined;
      checklist.push({
        label: `ข้อ ${q.code}) ${q.flagSummary}`,
        status,
        note: status === 'ok'
          ? 'ปรับบทและธงครบถ้วน (เกณฑ์เข้ม v13)'
          : `ยังขาด/ไม่ชัด: ${(missingKps.length ? missingKps : kps).join(' • ')}`
      });
    }

    // Fact & trap coverage for facts axis
    const traps = cs.factsAndTraps || [];
    let trapScore = 0;
    if (!state.examScope.startsWith('sub:') && traps.length) {
      for (const f of traps) {
        const kws = f.keywords || [];
        const h = matchKeywordCount(text, kws);
        const okNeed = kws.length <= 2 ? kws.length : Math.max(2, Math.ceil(kws.length * 0.65));
        if (kws.length > 0 && h >= okNeed) trapScore += 1;
        else if (h >= 1) trapScore += 0.35;
      }
    }
    const qRatio = subList.length ? subScoreSum / subList.length : 0;
    const fRatio = (!state.examScope.startsWith('sub:') && traps.length)
      ? trapScore / traps.length
      : qRatio;
    const sRatio = reqSecs.length ? secHits / reqSecs.length : 0;

    // Application depth check (3-step reasoning connectors)
    const minLen = subList.length === 1 ? 75 : 220;
    const connectors = (text.match(/(?:เพราะ|เนื่องจาก|ดังนั้น|จึง|ตามมาตรา|หลักกฎหมาย|วินิจฉัย|สรุป|กรณีนี้|เห็นว่า|ย่อม|ประกอบมาตรา|แม้)/g) || []).length;
    const minConn = subList.length === 1 ? 2 : 5;
    const shallowAnswer = text.length < minLen || connectors < minConn;

    const contradictions = detectCaseContradictions(text, cs, state.examScope);
    const warnings = [...contradictions, ...(cs.languageWatchlist || [])];
    if (shallowAnswer) {
      warnings.unshift({ spoken: 'คำตอบสั้นหรือฟันธงลอยๆ ขาดเหตุผลปรับบท', written: 'ต้องไล่ 3 ขั้น: หลักกฎหมาย → ปรับข้อเท็จจริงเข้าองค์ประกอบ (เพราะ/เนื่องจาก/ดังนั้น/จึง) → สรุปฟันธง' });
    }

    let rawAxes = {
      code: Math.round(sRatio * 25),
      facts: Math.round(fRatio * 25),
      application: Math.round(qRatio * 35),
      flag: Math.round(qRatio * 15)
    };
    let cap = 100;
    if (shallowAnswer) {
      rawAxes.application = Math.min(rawAxes.application, 12);
      cap = Math.min(cap, 52);
    }
    if (contradictions.length > 0) {
      rawAxes.flag = Math.min(rawAxes.flag, 2);
      if (contradictions.some((w) => w.crossType)) rawAxes.code = Math.min(rawAxes.code, 10);
      cap = Math.min(cap, 38);
    }
    if (subMiss >= 2) cap = Math.min(cap, 42);
    else if (subMiss === 1) cap = Math.min(cap, subList.length === 1 ? 40 : 62);
    if (secMiss >= 2) cap = Math.min(cap, 55);
    else if (secMiss === 1) cap = Math.min(cap, 72);
    if (subMiss === 0 && subPartial >= 2) cap = Math.min(cap, 74);
    else if (subMiss === 0 && subPartial === 1) cap = Math.min(cap, 82);

    const totalScore = Math.max(0, Math.min(100, rawAxes.code + rawAxes.facts + rawAxes.application + rawAxes.flag, cap));
    const finalAxes = scaleAxesToTarget(rawAxes, totalScore);

    return {
      source: 'ออฟไลน์เร็ว (จำลองสอบ 3 ขั้น • เกณฑ์เข้ม v13)',
      transcript: text,
      totalScore,
      gradeLabel: contradictions.length > 0
        ? 'ตกเกณฑ์สำคัญ — ยกมาตราข้ามประเภทหรือผิดธง!'
        : shallowAnswer
          ? 'คำตอบสั้น/ฟันธงลอยๆ — ยังขาดเหตุผลปรับบท 3 ขั้นตอน'
          : totalScore >= 85
            ? 'ผ่านเกณฑ์เข้ม v13! ครบหลัก มาตรา ปรับบท และธง'
            : totalScore >= 65
              ? 'ใกล้ผ่านเกณฑ์ — เติมมาตราและประเด็นที่ขาดด้านล่าง'
              : 'ยังไม่ผ่านเกณฑ์ห้องสอบ — ทบทวนจุดสีเหลือง/แดงด้านล่างครับ',
      axes: finalAxes,
      checklist,
      languageWarnings: warnings,
      feedback: 'ตรวจเข้มระดับห้องสอบจริง v13 (บังคับเลขมาตรา ความลึกการปรับบท และกันผิดธงข้ามประเภท) หากต้องการตรวจสำนวนกฎหมายเชิงลึก ให้ใช้โหมด ⚡ AI เร็วพิเศษ ครับ',
      retryPrompts: checklist.filter((c) => c.status !== 'ok').map((c) => c.label)
    };
  }

  // ==================== PALACE & RAPID EVALUATORS ====================
  function getFilteredPalaces() {
    const all = (BANK.palaces || []).filter(matchesTerm);
    if (state.subjectFilter === 'all') return all;
    return all.filter((p) => p.subjectId === state.subjectFilter);
  }

  function findPalaceById(id) {
    const all = BANK.palaces || [];
    return all.find((p) => p.id === id) || getFilteredPalaces()[0] || all[0];
  }

  function getSpotName(palaceId, station) {
    return state.customSpots?.[palaceId]?.[station.index] || station.defaultSpot;
  }

  function getFilteredRapids() {
    const all = (BANK.rapidTriggers || []).filter(matchesTerm);
    if (state.subjectFilter === 'all') return all;
    return all.filter((r) => r.subjectId === state.subjectFilter);
  }

  function getCurrentRapidItem() {
    const list = getFilteredRapids();
    if (!list.length) return (BANK.rapidTriggers || [])[0];
    const idx = Math.max(0, Math.min(state.selectedRapidIndex, list.length - 1));
    return list[idx];
  }

  function evaluatePalaceOffline(rawText, palace) {
    const text = normalizeThaiLegalSpeech(rawText);
    const checklist = [];
    const statusMap = {};
    let secHits = 0;
    let partialHits = 0;
    let missCount = 0;

    for (const s of palace.stations) {
      const hasSec = hasSectionRef(text, s.section);
      const nonSecKws = (s.keywords || []).filter((k) => !/^\d{3,4}$/.test(String(k).trim()));
      const kwHits = matchKeywordCount(text, nonSecKws);
      const needOk = nonSecKws.length <= 2 ? nonSecKws.length : Math.max(2, Math.ceil(nonSecKws.length * 0.55));
      let status = 'miss';
      if (hasSec && nonSecKws.length > 0 && kwHits >= needOk) {
        status = 'ok';
        secHits++;
      } else if (hasSec || (nonSecKws.length > 0 && kwHits >= 2)) {
        status = 'partial';
        partialHits += 0.35;
      } else {
        missCount++;
      }
      statusMap[s.index] = status;
      const spot = getSpotName(palace.id, s);
      checklist.push({
        stationIndex: s.index,
        label: `${s.index + 1}. ${spot} → ${formatSectionBadge(s.section)}`,
        status,
        note: status === 'ok'
          ? 'จำครบทั้งจุด เลขมาตรา และสาระสำคัญ!'
          : status === 'partial'
            ? `ได้แค่บางส่วน (ขาดสาระสำคัญหรือเลขมาตรา) — ${s.shortRule}`
            : `${s.cue} — ${s.shortRule}`
      });
    }

    state.palaceStationStatus = statusMap;
    renderPalaceStations(palace);

    const totalStations = palace.stations.length || 1;
    const ratio = (secHits + partialHits) / totalStations;
    let rawAxes = {
      code: Math.round((secHits / totalStations) * 25),
      facts: Math.round(ratio * 25),
      application: Math.round(ratio * 35),
      flag: Math.round(ratio * 15)
    };
    let cap = 100;
    if (missCount >= 2) cap = Math.min(cap, 45);
    else if (missCount === 1) cap = Math.min(cap, 68);
    else if (partialHits > 0) cap = Math.min(cap, 82);

    const totalScore = Math.max(0, Math.min(100, rawAxes.code + rawAxes.facts + rawAxes.application + rawAxes.flag, cap));
    const finalAxes = scaleAxesToTarget(rawAxes, totalScore);

    return {
      source: 'ออฟไลน์เร็ว (วังความจำ • เกณฑ์เข้ม v13)',
      transcript: text,
      totalScore,
      gradeLabel: totalScore >= 85
        ? 'ผ่านเกณฑ์เข้ม v13! เดินบ้านครบทั้งเลขมาตราและสาระสำคัญ'
        : totalScore >= 65
          ? 'ใกล้ครบแล้ว — เติมสาระสำคัญของจุดสีเหลือง/แดงให้แน่น'
          : 'ยังไม่ผ่าน — ลองกด 🔊 ฟังทัวร์บ้านแล้วเดินซ้ำอีกสักรอบครับ',
      axes: finalAxes,
      checklist,
      languageWarnings: [],
      feedback: 'ต้องพูดทั้งเลขมาตราและใจความสำคัญของแต่ละจุดจึงได้สีเขียว (พูดแต่เลขมาตราอย่างเดียวได้แค่สีเหลืองครับ)',
      retryPrompts: checklist.filter((c) => c.status !== 'ok').map((c) => c.label)
    };
  }

  function evaluateRapidOffline(rawText, rt) {
    const text = normalizeThaiLegalSpeech(rawText);
    const checklist = [];
    let hits = 0;
    let secMiss = 0;
    const req = rt.statutes || [];
    for (const sec of req) {
      const ok = hasSectionRef(text, sec);
      if (ok) hits++;
      else secMiss++;
      checklist.push({
        label: `บอก ${formatSectionBadge(sec)}`,
        status: ok ? 'ok' : 'miss',
        note: ok ? `ตรวจพบ ${formatSectionBadge(sec)}` : `ยังไม่ได้พูดถึง ${formatSectionBadge(sec)}`
      });
    }

    const ruleKws = (rt.keywords || []).filter((k) => !/^\d{3,4}$/.test(String(k).trim()));
    const kwHits = matchKeywordCount(text, ruleKws);
    const ruleRatio = ruleKws.length ? kwHits / ruleKws.length : 0;

    // Check explicit polarity mismatch on short rapid answers (e.g. answering "ได้" to a "ไม่ได้/โมฆะ" question)
    const ansLow = String(rt.answer || '').toLowerCase();
    const low = text.toLowerCase();
    let rapidWrongPole = false;
    if (/^(?:ฟ้องไม่ได้|ไม่ได้|เรียกคืนไม่ได้)/.test(ansLow)) {
      if (containsTermPolaritySafe(low, 'ได้') && !/(?:ไม่ได้|ไม่รอด|ห้าม|โมฆะ)/.test(low)) rapidWrongPole = true;
    } else if (/^ไม่รอด/.test(ansLow)) {
      if (/(?:รอดแล้ว|พ้นผิด|พ้นความรับผิด)/.test(low) && !/(?:ไม่รอด|ไม่พ้น|ไม่จำกัด)/.test(low)) rapidWrongPole = true;
    } else if (/^รอดแล้ว/.test(ansLow)) {
      if (/(?:ไม่รอด|ไม่พ้น|ยังต้องรับผิด)/.test(low) && !/(?:รอดแล้ว|พ้นผิด|พ้นความรับผิด)/.test(low)) rapidWrongPole = true;
    }

    const flagStatus = rapidWrongPole
      ? 'miss'
      : ruleRatio >= 0.70
        ? 'ok'
        : ruleRatio >= 0.40
          ? 'partial'
          : 'miss';

    checklist.push({
      label: 'ธงคำตอบและเหตุผลหลัก',
      status: flagStatus,
      note: rapidWrongPole ? `ตอบกลับด้าน! เฉลย: ${rt.answer}` : rt.answer
    });

    const secRatio = req.length ? hits / req.length : (flagStatus === 'ok' ? 1 : 0);
    const flagRatio = flagStatus === 'ok' ? 1 : flagStatus === 'partial' ? 0.35 : 0;
    let rawAxes = {
      code: Math.round(secRatio * 25),
      facts: Math.round(ruleRatio * 25),
      application: Math.round(((secRatio + ruleRatio) / 2) * 35),
      flag: Math.round(flagRatio * 15)
    };
    let cap = 100;
    if (secMiss >= 1) cap = Math.min(cap, 40);
    if (flagStatus === 'miss' || rapidWrongPole) {
      rawAxes.flag = Math.min(rawAxes.flag, 2);
      cap = Math.min(cap, 35);
    } else if (flagStatus === 'partial') {
      cap = Math.min(cap, 75);
    }

    const totalScore = Math.max(0, Math.min(100, rawAxes.code + rawAxes.facts + rawAxes.application + rawAxes.flag, cap));
    const finalAxes = scaleAxesToTarget(rawAxes, totalScore);

    return {
      source: 'ออฟไลน์เร็ว (ยิงเร็ว • เกณฑ์เข้ม v13)',
      transcript: text,
      totalScore,
      gradeLabel: totalScore >= 85
        ? 'ไวและแม่นผ่านเกณฑ์เข้ม!'
        : rapidWrongPole
          ? 'ธงคำตอบกลับด้าน! ทวนเฉลยแล้วลองยิงใหม่'
          : 'ยังขาดเลขมาตราหรือธง/เหตุผลสำคัญ ลองยิงซ้ำครับ',
      axes: finalAxes,
      checklist,
      languageWarnings: rapidWrongPole ? [{ spoken: 'ธงคำตอบกลับด้าน', written: rt.answer }] : [],
      feedback: rt.answer,
      retryPrompts: checklist.filter((c) => c.status !== 'ok').map((c) => c.label)
    };
  }

  function runOfflineEvaluation(mode, rawText) {
    let result;
    if (mode === 'palace') {
      result = state.palaceSubMode === 'rapid'
        ? evaluateRapidOffline(rawText, getCurrentRapidItem())
        : evaluatePalaceOffline(rawText, findPalaceById(state.selectedPalaceId));
    } else if (mode === 'recall') {
      result = evaluateRecallOffline(rawText, findStatuteById(state.selectedStatuteId));
    } else if (mode === 'radar') {
      result = evaluateRadarOffline(rawText, findCaseById(state.selectedRadarCaseId));
    } else {
      result = evaluateExamOffline(rawText, findCaseById(state.selectedExamCaseId));
    }
    savePracticeResult(mode, result);
    renderResultCard(mode, result);
  }

  function savePracticeResult(mode, result) {
    state.lastResultByMode[mode] = result;
    if (mode === 'exam') {
      const cs = findCaseById(state.selectedExamCaseId);
      const text = normalizeThaiLegalSpeech(result.transcript || '');
      const okLabels = (result.checklist || []).filter((c) => c.status === 'ok').map((c) => c.label).join(' ');
      if (!state.examCheckedStatutes[cs.id]) state.examCheckedStatutes[cs.id] = {};
      for (const sec of cs.requiredStatutes || []) {
        if (text.includes(sec) || okLabels.includes(sec)) {
          state.examCheckedStatutes[cs.id][sec] = true;
        }
      }
      renderExamScratchChecklist(cs);
    }

    if (mode === 'recall') {
      const st = findStatuteById(state.selectedStatuteId);
      const prev = state.mastery[st.id] || { count: 0, missCount: 0, lastScore: 0 };
      prev.count += 1;
      prev.lastScore = result.totalScore;
      prev.lastPracticed = new Date().toISOString();
      if (result.totalScore < 85) prev.missCount += 1;
      else prev.missCount = Math.max(0, prev.missCount - 1);
      state.mastery[st.id] = prev;
      saveJSON(STORAGE_KEYS.mastery, state.mastery);
      renderRecallMeta();
    }

    if (mode === 'palace' && state.palaceSubMode === 'walk') {
      const p = findPalaceById(state.selectedPalaceId);
      if (Array.isArray(result.checklist) && result.checklist.length) {
        const statusMap = {};
        p.stations.forEach((s, idx) => {
          const item = result.checklist[idx];
          if (item) statusMap[s.index] = item.status === 'ok' ? 'ok' : item.status === 'partial' ? 'partial' : 'miss';
        });
        state.palaceStationStatus = statusMap;
        renderPalaceStations(p);
      }
    }

    const title = mode === 'palace'
      ? (state.palaceSubMode === 'rapid' ? 'ยิงเร็ว: ' + getCurrentRapidItem().trigger.slice(0, 32) : findPalaceById(state.selectedPalaceId).title)
      : mode === 'recall'
        ? findStatuteById(state.selectedStatuteId).displayTitle
        : findCaseById(mode === 'radar' ? state.selectedRadarCaseId : state.selectedExamCaseId).title;

    state.history.unshift({
      at: new Date().toISOString(),
      mode,
      title,
      score: result.totalScore,
      source: result.source
    });
    if (state.history.length > 50) state.history = state.history.slice(0, 50);
    saveJSON(STORAGE_KEYS.history, state.history);
    updateStatsChip();
  }

  // ==================== RENDER RESULT SCORECARD ====================
  function renderResultCard(mode, result) {
    const container = document.getElementById(`${mode}Result`);
    if (!container) return;

    const ringCls = result.totalScore >= 85 ? 'high' : result.totalScore >= 65 ? 'mid' : 'low';
    const axes = result.axes || { code: 0, facts: 0, application: 0, flag: 0 };
    const axisRows = [
      { name: 'แม่นประมวล', val: axes.code, max: 25 },
      { name: 'ข้อเท็จจริง/จุดหลอก', val: axes.facts, max: 25 },
      { name: 'ปรับบทเข้าองค์ประกอบ', val: axes.application, max: 35 },
      { name: 'ธงคำตอบ', val: axes.flag, max: 15 }
    ];

    const checklistHtml = (result.checklist || []).map((item, idx) => {
      const cls = item.status === 'ok' ? 'ok' : item.status === 'partial' ? 'partial' : 'miss';
      const icon = item.status === 'ok' ? '✅' : item.status === 'partial' ? '🟡' : '❌';
      return `
        <div class="check-item ${cls}">
          <div class="check-main">
            <strong>${icon} ${escapeHtml(item.label)}</strong>
            <small>${escapeHtml(item.note || '')}</small>
          </div>
          <button type="button" class="toggle-self-btn" data-toggle-mode="${mode}" data-toggle-idx="${idx}">
            ${item.status === 'ok' ? 'แก้เป็นขาด' : 'ครบแล้ว'}
          </button>
        </div>
      `;
    }).join('');

    const warnHtml = (result.languageWarnings && result.languageWarnings.length)
      ? `<div class="result-section">
          <div class="warn-box">
            <strong>⚠️ ภาษาพูด vs ภาษากฎหมาย / จุดที่ต้องระวังในห้องสอบ</strong>
            <ul>
              ${result.languageWarnings.map((w) => (w && typeof w === 'object' ? `<li><strong>${escapeHtml(w.spoken || 'ข้อควรระวัง')}</strong> → ${escapeHtml(w.written || '')}</li>` : `<li>${escapeHtml(w)}</li>`)).join('')}
            </ul>
          </div>
        </div>`
      : '';

    const missedItems = (result.retryPrompts && result.retryPrompts.length)
      ? result.retryPrompts
      : (result.checklist || []).filter((c) => c.status !== 'ok').map((c) => c.label);

    const canRetryWithAI = /ออฟไลน์/.test(String(result.source || '')) && !!state.apiKey && !!String(result.transcript || '').trim();
    const retryActionsHtml = `
      ${canRetryWithAI
        ? `<div style="margin-top:12px;">
            <button type="button" class="primary-btn" style="width:100%;" data-regrade-ai="${mode}">
              ⚡ ส่งข้อความนี้ให้ AI ตรวจใหม่
            </button>
          </div>`
        : ''}
      <div class="btn-row-2" style="margin-top:14px;">
        <button type="button" class="primary-btn" data-repeat-full="${mode}">
          🔄 พูดตอบข้อนี้อีกครั้ง (เริ่มใหม่)
        </button>
        ${missedItems.length
          ? `<button type="button" class="primary-btn retry-action-btn" style="margin-top:0;" data-retry-mode="${mode}">
              🎯 พูดแก้เฉพาะจุดที่ตกหล่น (${missedItems.length} จุด)
            </button>`
          : ''}
      </div>
    `;

    container.innerHTML = `
      <div class="scorecard">
        <div class="score-header">
          <div class="score-ring ${ringCls}">
            <strong>${escapeHtml(result.totalScore)}</strong>
            <small>/ 100</small>
          </div>
          <div>
            <h3 class="score-summary-title">${escapeHtml(result.gradeLabel || 'ผลการตรวจ')}</h3>
            <p class="score-summary-sub">ตรวจโดย: ${escapeHtml(result.source || '-')}</p>
          </div>
        </div>

        <div class="axes-grid">
          ${axisRows.map((a) => `
            <div class="axis-box">
              <div class="axis-top"><span>${a.name}</span><span>${a.val}/${a.max}</span></div>
              <div class="axis-bar"><div class="axis-bar-fill" style="width:${Math.min(100, Math.round((a.val / a.max) * 100))}%"></div></div>
            </div>
          `).join('')}
        </div>

        ${result.feedback ? `<div class="result-section"><h4>💬 คำแนะนำจากผู้ตรวจ</h4><div class="transcript-box">${escapeHtml(result.feedback)}</div></div>` : ''}

        <div class="result-section">
          <h4>📝 ข้อความที่ถอดจากเสียงของคุณ</h4>
          <div class="transcript-box">${escapeHtml(result.transcript || '-')}</div>
        </div>

        <div class="result-section">
          <h4>✅ เช็คลิสต์ประเด็นและองค์ประกอบ (แตะปุ่มขวาหากเครื่องฟังเพี้ยน)</h4>
          <div class="checklist">${checklistHtml}</div>
        </div>

        ${warnHtml}
        ${retryActionsHtml}
      </div>
    `;

    // Bind self-toggle buttons
    container.querySelectorAll('.toggle-self-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const m = btn.dataset.toggleMode;
        const i = parseInt(btn.dataset.toggleIdx, 10);
        const cur = state.lastResultByMode[m];
        if (!cur || !cur.checklist[i]) return;
        cur.checklist[i].status = cur.checklist[i].status === 'ok' ? 'miss' : 'ok';
        const okCount = cur.checklist.filter((c) => c.status === 'ok').length;
        const partialCount = cur.checklist.filter((c) => c.status === 'partial').length;
        const total = cur.checklist.length || 1;
        cur.totalScore = Math.round(((okCount + partialCount * 0.35) / total) * 100);
        cur.axes = scaleAxesToTarget(cur.axes, cur.totalScore);
        cur.gradeLabel = cur.totalScore >= 85
          ? 'ผ่านเกณฑ์เข้ม v13! (ปรับสถานะด้วยตนเองแล้ว)'
          : cur.totalScore >= 65
            ? 'ใกล้ผ่านเกณฑ์เข้ม — เติมจุดสีเหลือง/แดงให้ครบ'
            : 'ยังไม่ผ่านเกณฑ์ห้องสอบ — ทวนจุดที่ขาดแล้วพูดใหม่';
        cur.retryPrompts = cur.checklist.filter((c) => c.status !== 'ok').map((c) => c.label);
        if (m === 'palace' && state.palaceSubMode === 'walk') {
          const p = findPalaceById(state.selectedPalaceId);
          state.palaceStationStatus[i] = cur.checklist[i].status;
          renderPalaceStations(p);
        }
        renderResultCard(m, cur);
      });
    });

    // Bind retry-with-AI button when result fell back to offline
    const regradeAiBtn = container.querySelector('[data-regrade-ai]');
    if (regradeAiBtn) {
      regradeAiBtn.addEventListener('click', () => {
        const slot = document.querySelector(`.voice-dock-slot[data-dock-mode="${mode}"]`);
        const dock = slot?.querySelector('.voice-dock');
        const textToGrade = normalizeThaiLegalSpeech(result.transcript || dock?.querySelector('[data-role="manualText"]')?.value || '');
        if (!textToGrade || !dock) return;
        const manualEl = dock.querySelector('[data-role="manualText"]');
        if (manualEl) manualEl.value = textToGrade;
        runGeminiTextGrading(mode, textToGrade, dock);
      });
    }

    // Bind full-repeat button (clears old result & resets mic cleanly so user can re-answer immediately)
    const repeatBtn = container.querySelector('[data-repeat-full]');
    if (repeatBtn) {
      repeatBtn.addEventListener('click', () => {
        if (mode === 'exam') {
          state.retryFocusItems = null;
          renderRetryBanner();
        }
        if (mode === 'palace' && state.palaceSubMode === 'walk') {
          state.palaceStationStatus = {};
          renderPalaceStations(findPalaceById(state.selectedPalaceId));
        }
        container.innerHTML = '';
        const slot = document.querySelector(`.voice-dock-slot[data-dock-mode="${mode}"]`);
        const dock = slot?.querySelector('.voice-dock');
        if (dock) {
          state.isRecording = false;
          state.isPaused = false;
          state.liveTranscript = '';
          state.liveInterim = '';
          cleanupAudioHardware();
          const manualEl = dock.querySelector('[data-role="manualText"]');
          if (manualEl) manualEl.value = '';
          const liveText = dock.querySelector('[data-role="liveText"]');
          if (liveText) liveText.textContent = '...';
          dock.querySelector('[data-role="liveWrap"]')?.classList.add('hidden');
          dock.querySelector('[data-role="timer"]').textContent = '00:00';
          setDockRecordingUI(dock, 'idle', getDockIdleHint());
          dock.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      });
    }

    // Bind retry missed items button
    const retryBtn = container.querySelector('.retry-action-btn');
    if (retryBtn) {
      retryBtn.addEventListener('click', () => {
        if (mode === 'exam') {
          state.retryFocusItems = missedItems.slice(0, 6);
          renderRetryBanner();
          window.scrollTo({ top: 0, behavior: 'smooth' });
        } else {
          const slot = document.querySelector(`.voice-dock-slot[data-dock-mode="${mode}"]`);
          const dock = slot?.querySelector('.voice-dock');
          if (dock) {
            dock.querySelector('[data-role="status"]').textContent = `ลองพูดแก้เฉพาะจุด: ${missedItems.slice(0, 3).join(' • ')}`;
            dock.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
        }
      });
    }
  }

  function renderRetryBanner() {
    const banner = document.getElementById('retryFocusBanner');
    const ul = document.getElementById('retryFocusList');
    if (!state.retryFocusItems || !state.retryFocusItems.length) {
      banner.classList.add('hidden');
      return;
    }
    ul.innerHTML = state.retryFocusItems.map((t) => `<li>${escapeHtml(t)}</li>`).join('');
    banner.classList.remove('hidden');
  }

  // ==================== RENDER VIEWS ====================
  function renderRecallView() {
    const list = getFilteredStatutes();
    const sel = document.getElementById('recallSelect');
    if (!list.length) {
      sel.innerHTML = '<option value="">ไม่พบมาตราในตัวกรองนี้</option>';
      return;
    }
    if (!list.some((s) => s.id === state.selectedStatuteId)) {
      state.selectedStatuteId = list[0].id;
    }
    sel.innerHTML = list.map((s) => {
      const m = state.mastery[s.id];
      const mark = m ? (m.lastScore >= 85 ? '✅ ' : '⚠️ ') : '';
      return `<option value="${escapeHtml(s.id)}" ${s.id === state.selectedStatuteId ? 'selected' : ''}>${mark}${escapeHtml(s.displayTitle)} — ${escapeHtml(s.shortTopic)}</option>`;
    }).join('');

    const st = findStatuteById(state.selectedStatuteId);
    document.getElementById('recallTitle').textContent = st.displayTitle;
    document.getElementById('recallSectionBadge').textContent = formatSectionBadge(st.section, st.sectionBadge);
    document.getElementById('recallTopic').textContent = st.shortTopic;
    document.getElementById('recallQuestion').textContent = st.promptQuestion;
    document.getElementById('recallPeek').open = false;
    document.getElementById('recallPeekContent').innerHTML =
      `<strong>ตัวบท:</strong>\n${escapeHtml(st.fullText)}\n\n` +
      `<strong>องค์ประกอบสำคัญ:</strong>\n${st.keyElements.map((e, i) => `${i + 1}. ${escapeHtml(e)}`).join('\n')}\n\n` +
      (st.bridgeNote ? `<strong>สะพานเชื่อม:</strong> ${escapeHtml(st.bridgeNote)}\n` : '') +
      (st.trapWarning ? `<strong>⚠️ จุดหลอก:</strong> ${escapeHtml(st.trapWarning)}` : '');
    renderRecallMeta();
    mountVoiceDockForMode('recall');
  }

  function renderRecallMeta() {
    const st = findStatuteById(state.selectedStatuteId);
    const meta = document.getElementById('recallMeta');
    if (!st || !meta) return;
    const m = state.mastery[st.id];
    const tags = [`<span class="tag">${escapeHtml(st.subjectId)}</span>`];
    if (st.tags.includes('urgent_unreg')) tags.push('<span class="tag urgent">เร่งด่วน ไม่จด (6 ม.)</span>');
    if (st.tags.includes('urgent_reg')) tags.push('<span class="tag urgent">เร่งด่วน นิติบุคคล (8 ม.)</span>');
    if (st.tags.includes('urgent_family')) tags.push('<span class="tag urgent">เร่งด่วน การหมั้น (7 ม.)</span>');
    if (m) {
      tags.push(m.lastScore >= 85
        ? `<span class="tag mastered">ล่าสุด ${m.lastScore} คะแนน (ฝึก ${m.count} รอบ)</span>`
        : `<span class="tag weak">ล่าสุด ${m.lastScore} คะแนน • ควรทวนซ้ำ</span>`);
    }
    meta.innerHTML = tags.join('');
  }

  function renderRadarView() {
    const list = getFilteredCases();
    const sel = document.getElementById('radarCaseSelect');
    if (!list.some((c) => c.id === state.selectedRadarCaseId)) {
      state.selectedRadarCaseId = list[0]?.id || null;
    }
    sel.innerHTML = list.map((c) => `<option value="${escapeHtml(c.id)}" ${c.id === state.selectedRadarCaseId ? 'selected' : ''}>[${escapeHtml(c.subjectId)}] ${escapeHtml(c.title)}</option>`).join('');
    const cs = findCaseById(state.selectedRadarCaseId);
    if (!cs) return;
    document.getElementById('radarCaseTitle').textContent = cs.title;
    document.getElementById('radarBadge').textContent = cs.badge || cs.subjectId;
    renderRadarAnnotatedPrompt(cs);
    document.getElementById('radarSubQuestions').innerHTML = (cs.subQuestions || []).map((q) =>
      `<div class="subq-item"><strong>ข้อ ${escapeHtml(q.code)})</strong> ${escapeHtml(q.question)}</div>`
    ).join('');
    mountVoiceDockForMode('radar');
  }

  function deriveShortDescFromTag(tag) {
    const raw = String(tag || '');
    const nums = raw.match(/\d{3,4}/g) || [];
    const allSt = getAllStatutes();
    const parts = [];
    for (const num of nums) {
      const found = allSt.find((s) => String(s.section) === String(num));
      if (found && found.shortTopic && !parts.includes(found.shortTopic)) {
        parts.push(found.shortTopic);
      }
    }
    if (parts.length) return parts.join(' • ');
    return 'จุดสังเกตสำคัญในข้อเท็จจริง';
  }

  function shuffleArray(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    return copy;
  }

  function getRadarCardsForCase(cs) {
    if (!cs) return [];
    const cards = (cs.triggerAnnotations || []).map((a, idx) => ({
      id: `ann-${idx}`,
      annIdx: idx,
      isDecoy: false,
      cardLabel: a.cardLabel || a.tag,
      shortDesc: a.shortDesc || deriveShortDescFromTag(a.tag),
      tag: a.tag,
      note: a.note || ''
    }));
    if (state.radarDecoyMode && Array.isArray(cs.radarDecoys) && cs.radarDecoys.length) {
      cs.radarDecoys.forEach((d, i) => {
        cards.push({
          id: d.id || `decoy-${i}`,
          annIdx: -1,
          isDecoy: true,
          cardLabel: d.cardLabel,
          shortDesc: d.shortDesc,
          decoyReason: d.decoyReason || 'มาตราตัวลวง — ไม่ใช้กับโจทย์นี้'
        });
      });
    }
    return cards;
  }

  function splitGapTextIntoClauses(text, targetMin = 42, targetMax = 95) {
    if (!text) return [];
    const chunks = [];
    let pos = 0;
    const len = text.length;
    while (pos < len) {
      const rem = len - pos;
      if (rem <= targetMax) {
        chunks.push(text.slice(pos));
        break;
      }
      // Look for whitespace between targetMin and targetMax
      let cut = -1;
      for (let i = pos + targetMax; i >= pos + targetMin; i -= 1) {
        if (/\s/.test(text[i])) {
          cut = i + 1;
          break;
        }
      }
      if (cut === -1) {
        // Look ahead for next whitespace
        for (let i = pos + targetMax; i < len; i += 1) {
          if (/\s/.test(text[i])) {
            cut = i + 1;
            break;
          }
        }
      }
      if (cut === -1) {
        chunks.push(text.slice(pos));
        break;
      }
      chunks.push(text.slice(pos, cut));
      pos = cut;
    }
    return chunks.filter((c) => c.length > 0);
  }

  function buildRadarSegments(cs) {
    if (!cs || !cs.prompt) return [];
    const anns = cs.triggerAnnotations || [];
    const paragraphs = String(cs.prompt).split(/\n\n+/);
    const result = [];

    paragraphs.forEach((paraText, pIdx) => {
      const primaryMatches = [];
      const altMatches = [];
      anns.forEach((a, idx) => {
        if (a.phrase) {
          const pos = paraText.indexOf(a.phrase);
          if (pos >= 0) {
            primaryMatches.push({ start: pos, end: pos + a.phrase.length, matchAnnIdx: idx, isPrimary: true });
          }
        }
        if (Array.isArray(a.altPhrases)) {
          a.altPhrases.forEach((alt) => {
            if (!alt) return;
            const pos = paraText.indexOf(alt);
            if (pos >= 0) {
              altMatches.push({ start: pos, end: pos + alt.length, matchAnnIdx: idx, isPrimary: false });
            }
          });
        }
      });

      primaryMatches.sort((a, b) => a.start - b.start);
      const accepted = [];
      for (const m of primaryMatches) {
        if (accepted.some((ex) => m.start < ex.end && m.end > ex.start)) continue;
        accepted.push(m);
      }
      altMatches.sort((a, b) => a.start - b.start);
      for (const m of altMatches) {
        if (accepted.some((ex) => m.start < ex.end && m.end > ex.start)) continue;
        accepted.push(m);
      }
      accepted.sort((a, b) => a.start - b.start);

      // Expand boundaries to nearest whitespace without crossing neighbor matches
      for (let i = 0; i < accepted.length; i += 1) {
        const minStart = i === 0 ? 0 : accepted[i - 1].end;
        const maxEnd = i === accepted.length - 1 ? paraText.length : accepted[i + 1].start;
        while (accepted[i].start > minStart && !/\s/.test(paraText[accepted[i].start - 1])) {
          accepted[i].start -= 1;
        }
        while (accepted[i].end < maxEnd && !/\s/.test(paraText[accepted[i].end])) {
          accepted[i].end += 1;
        }
      }

      const segs = [];
      let cursor = 0;
      let sIdx = 0;
      const pushGap = (gapStr) => {
        const parts = splitGapTextIntoClauses(gapStr, 42, 95);
        for (const part of parts) {
          segs.push({
            id: `p${pIdx}-s${sIdx++}`,
            text: part,
            matchAnnIdx: -1,
            isPrimary: false
          });
        }
      };

      for (const m of accepted) {
        if (m.start > cursor) {
          pushGap(paraText.slice(cursor, m.start));
        }
        segs.push({
          id: `p${pIdx}-s${sIdx++}`,
          text: paraText.slice(m.start, m.end),
          matchAnnIdx: m.matchAnnIdx,
          isPrimary: m.isPrimary
        });
        cursor = m.end;
      }
      if (cursor < paraText.length) {
        pushGap(paraText.slice(cursor));
      }

      result.push({ pIdx, raw: paraText, segments: segs });
    });

    return result;
  }

  function ensureRadarCaseState(cs) {
    if (!cs) return null;
    const decoyKey = state.radarDecoyMode ? 'on' : 'off';
    const cards = getRadarCardsForCase(cs);
    const validIds = new Set(cards.map((c) => c.id));
    let csState = state.radarCaseState[cs.id];
    if (!csState) {
      csState = {
        order: shuffleArray(cards.map((c) => c.id)),
        placements: {},
        paragraphs: buildRadarSegments(cs),
        decoyKey
      };
      state.radarCaseState[cs.id] = csState;
    } else if (csState.decoyKey !== decoyKey || csState.order.length !== cards.length || csState.order.some((id) => !validIds.has(id))) {
      csState.decoyKey = decoyKey;
      csState.order = shuffleArray(cards.map((c) => c.id));
      // Remove any placed card IDs no longer in the active card pool
      const cleanedPlacements = {};
      for (const [segId, arr] of Object.entries(csState.placements || {})) {
        const filtered = (arr || []).filter((id) => validIds.has(id));
        if (filtered.length) cleanedPlacements[segId] = filtered;
      }
      csState.placements = cleanedPlacements;
      if (state.radarSelectedCardId && !validIds.has(state.radarSelectedCardId)) {
        state.radarSelectedCardId = null;
      }
    }
    return { csState, cards };
  }

  function getRadarPlacedMap(placements) {
    const map = {};
    for (const [segId, arr] of Object.entries(placements || {})) {
      for (const cardId of arr || []) {
        map[cardId] = segId;
      }
    }
    return map;
  }

  function getRadarSegmentById(paragraphs, segId) {
    for (const p of paragraphs || []) {
      const found = p.segments.find((s) => s.id === segId);
      if (found) return found;
    }
    return null;
  }

  function placeRadarCard(cs, cardId, segId) {
    const ensured = ensureRadarCaseState(cs);
    if (!ensured || !cardId || !segId) return;
    const { csState } = ensured;
    // Remove cardId from any previous segment
    for (const key of Object.keys(csState.placements)) {
      csState.placements[key] = (csState.placements[key] || []).filter((id) => id !== cardId);
      if (!csState.placements[key].length) delete csState.placements[key];
    }
    if (!csState.placements[segId]) csState.placements[segId] = [];
    csState.placements[segId].push(cardId);
    state.radarSelectedCardId = null;
    state.radarHintMsg = '';
    state.radarChecked = false;
    renderRadarAnnotatedPrompt(cs);
  }

  function removeRadarCard(cs, cardId) {
    const ensured = ensureRadarCaseState(cs);
    if (!ensured || !cardId) return;
    const { csState } = ensured;
    for (const key of Object.keys(csState.placements)) {
      csState.placements[key] = (csState.placements[key] || []).filter((id) => id !== cardId);
      if (!csState.placements[key].length) delete csState.placements[key];
    }
    state.radarChecked = false;
    renderRadarAnnotatedPrompt(cs);
  }

  function gradeRadarPlacements(cs) {
    const ensured = ensureRadarCaseState(cs);
    if (!ensured) {
      return { totalReal: 0, placedMap: {}, correct: [], wrongSpot: [], missing: [], wrongDecoys: [], avoidedDecoys: [], scorePct: 0 };
    }
    const { csState, cards } = ensured;
    const placedMap = getRadarPlacedMap(csState.placements);
    const realCards = cards.filter((c) => !c.isDecoy);
    const decoyCards = cards.filter((c) => c.isDecoy);
    const correct = [];
    const wrongSpot = [];
    const missing = [];
    const wrongDecoys = [];
    const avoidedDecoys = [];

    for (const card of realCards) {
      const segId = placedMap[card.id];
      if (!segId) {
        missing.push(card);
        continue;
      }
      const seg = getRadarSegmentById(csState.paragraphs, segId);
      if (seg && seg.matchAnnIdx === card.annIdx) {
        correct.push({ card, segId });
      } else {
        wrongSpot.push({ card, segId });
      }
    }
    for (const card of decoyCards) {
      const segId = placedMap[card.id];
      if (segId) {
        wrongDecoys.push({ card, segId });
      } else {
        avoidedDecoys.push(card);
      }
    }

    const totalReal = realCards.length;
    const scorePct = totalReal ? Math.round((correct.length / totalReal) * 100) : 0;
    return { totalReal, placedMap, correct, wrongSpot, missing, wrongDecoys, avoidedDecoys, scorePct };
  }

  function retryWrongRadarCards(cs) {
    const ensured = ensureRadarCaseState(cs);
    if (!ensured) return;
    const result = gradeRadarPlacements(cs);
    const keepIds = new Set(result.correct.map((x) => x.card.id));
    const nextPlacements = {};
    for (const [segId, arr] of Object.entries(ensured.csState.placements || {})) {
      const kept = (arr || []).filter((id) => keepIds.has(id));
      if (kept.length) nextPlacements[segId] = kept;
    }
    ensured.csState.placements = nextPlacements;
    state.radarChecked = false;
    state.radarSelectedCardId = null;
    state.radarHintMsg = 'เก็บข้อที่วางถูกไว้ให้แล้ว — เลือกแก้เฉพาะข้อที่ผิดหรือตกหล่นครับ';
    renderRadarAnnotatedPrompt(cs);
  }

  function resetRadarPlacements(cs) {
    if (!cs) return;
    const cards = getRadarCardsForCase(cs);
    state.radarCaseState[cs.id] = {
      order: shuffleArray(cards.map((c) => c.id)),
      placements: {},
      paragraphs: buildRadarSegments(cs),
      decoyKey: state.radarDecoyMode ? 'on' : 'off'
    };
    state.radarChecked = false;
    state.radarShowAllTags = false;
    state.radarSelectedCardId = null;
    state.radarHintMsg = '';
    renderRadarAnnotatedPrompt(cs);
  }

  function updateRadarHoldingBar(cs, cards) {
    const bar = document.getElementById('radarHoldingBar');
    const container = document.getElementById('radarPromptText');
    if (!bar) return;
    const activeCard = state.radarSelectedCardId
      ? (cards || []).find((c) => c.id === state.radarSelectedCardId)
      : null;
    if (container && !state.radarShowAllTags) {
      container.classList.toggle('has-active-card', !!activeCard);
    }
    if (activeCard) {
      bar.className = 'radar-holding-bar';
      bar.innerHTML = `<span>✋ กำลังถือ: <strong>${escapeHtml(activeCard.cardLabel)}</strong> — ${escapeHtml(activeCard.shortDesc)} → <em>แตะที่ข้อความบนโจทย์ด้านล่างเพื่อวาง</em></span><button type="button" class="soft-btn compact-btn" id="btnCancelHoldCard">ยกเลิก</button>`;
      bar.querySelector('#btnCancelHoldCard')?.addEventListener('click', () => {
        state.radarSelectedCardId = null;
        state.radarHintMsg = '';
        renderRadarAnnotatedPrompt(cs);
      });
    } else if (state.radarHintMsg) {
      bar.className = 'radar-holding-bar is-hint';
      bar.innerHTML = `<span>${escapeHtml(state.radarHintMsg)}</span>`;
    } else {
      bar.className = 'radar-holding-bar hidden';
      bar.innerHTML = '';
    }
  }

  function renderRadarAnnotatedPrompt(cs) {
    const container = document.getElementById('radarPromptText');
    const countChip = document.getElementById('radarTagCount');
    const toggleBtn = document.getElementById('btnToggleTriggerTags');
    const decoyBtn = document.getElementById('btnRadarDecoys');
    const checkBtn = document.getElementById('btnRadarCheck');
    const resetBtn = document.getElementById('btnRadarReset');
    const tray = document.getElementById('radarStatuteTray');
    const holdingBar = document.getElementById('radarHoldingBar');
    const fbBox = document.getElementById('radarMatchFeedback');
    const anns = cs.triggerAnnotations || [];

    if (decoyBtn) {
      const hasDecoys = Array.isArray(cs.radarDecoys) && cs.radarDecoys.length > 0;
      decoyBtn.textContent = state.radarDecoyMode ? '😈 เพิ่มตัวลวง: เปิด' : '😈 เพิ่มตัวลวง: ปิด';
      decoyBtn.classList.toggle('is-active', !!state.radarDecoyMode);
      decoyBtn.disabled = !hasDecoys;
    }

    if (!anns.length) {
      container.className = 'case-prompt-text';
      container.textContent = cs.prompt;
      if (countChip) countChip.textContent = '0 จุดวาง';
      if (tray) { tray.classList.add('hidden'); tray.innerHTML = ''; }
      if (holdingBar) { holdingBar.classList.add('hidden'); holdingBar.innerHTML = ''; }
      if (fbBox) { fbBox.classList.add('hidden'); fbBox.innerHTML = ''; }
      if (checkBtn) checkBtn.disabled = true;
      if (resetBtn) resetBtn.disabled = true;
      return;
    }

    if (checkBtn) checkBtn.disabled = state.radarShowAllTags;
    if (resetBtn) resetBtn.disabled = false;

    // Answer Key Review Mode (classic highlighted view)
    if (state.radarShowAllTags) {
      if (toggleBtn) toggleBtn.textContent = '🎯 กลับไปโหมดโจทย์โล่ง (ฝึกวางมาตรา)';
      if (countChip) countChip.textContent = `เฉลย ${anns.length} จุด`;
      if (tray) { tray.classList.add('hidden'); tray.innerHTML = ''; }
      if (holdingBar) { holdingBar.classList.add('hidden'); holdingBar.innerHTML = ''; }
      if (fbBox) { fbBox.classList.add('hidden'); fbBox.innerHTML = ''; }

      const matches = [];
      anns.forEach((a, idx) => {
        const pos = cs.prompt.indexOf(a.phrase);
        if (pos >= 0) matches.push({ start: pos, end: pos + a.phrase.length, ann: a, idx });
      });
      matches.sort((a, b) => a.start - b.start);

      let html = '';
      let cursor = 0;
      for (const m of matches) {
        if (m.start < cursor) continue;
        html += escapeHtml(cs.prompt.slice(cursor, m.start));
        const noteHtml = m.ann.note
          ? `<span class="trigger-note-inline">(${escapeHtml(m.ann.note)})</span>`
          : '';
        html += `<span class="trigger-span">${escapeHtml(m.ann.phrase)}</span>`;
        html += `<span class="trigger-badge">${escapeHtml(m.ann.tag)}</span>${noteHtml}`;
        cursor = m.end;
      }
      html += escapeHtml(cs.prompt.slice(cursor));
      container.className = 'case-prompt-text';
      container.innerHTML = html;
      return;
    }

    // DEFAULT: Blank-Prompt Placement Mode
    if (toggleBtn) toggleBtn.textContent = '👁️ เฉลยบนโจทย์';
    const ensured = ensureRadarCaseState(cs);
    const { csState, cards } = ensured;
    const cardById = new Map(cards.map((c) => [c.id, c]));
    const placedMap = getRadarPlacedMap(csState.placements);
    const placedCount = Object.keys(placedMap).length;
    const grade = state.radarChecked ? gradeRadarPlacements(cs) : null;
    const correctIds = new Set(grade ? grade.correct.map((x) => x.card.id) : []);
    const wrongSpotIds = new Set(grade ? grade.wrongSpot.map((x) => x.card.id) : []);
    const wrongDecoyIds = new Set(grade ? grade.wrongDecoys.map((x) => x.card.id) : []);

    if (countChip) {
      countChip.textContent = state.radarChecked && grade
        ? `ถูก ${grade.correct.length} / ${grade.totalReal} จุด (${grade.scorePct}%)`
        : `วางแล้ว ${placedCount} / ${anns.length}${state.radarDecoyMode ? ` (+ลวง ${cards.length - anns.length})` : ''}`;
    }

    // Render shuffled statute tray
    if (tray) {
      tray.classList.remove('hidden');
      const orderedCards = csState.order.map((id) => cardById.get(id)).filter(Boolean);
      const cardsHtml = orderedCards.map((card) => {
        const isSelected = state.radarSelectedCardId === card.id;
        const isPlaced = !!placedMap[card.id];
        const cls = ['radar-card'];
        if (isSelected) cls.push('is-selected');
        if (state.radarChecked) {
          if (correctIds.has(card.id)) cls.push('is-correct-card');
          else if (wrongSpotIds.has(card.id) || wrongDecoyIds.has(card.id)) cls.push('is-wrong-card');
          else if (isPlaced) cls.push('is-placed');
        } else if (isPlaced) {
          cls.push('is-placed');
        }
        let statusTag = '';
        if (state.radarChecked) {
          if (correctIds.has(card.id)) statusTag = '<span class="radar-card-status">✅ วางถูกแล้ว</span>';
          else if (wrongSpotIds.has(card.id)) statusTag = '<span class="radar-card-status">❌ ผิดจุด — แตะย้ายได้</span>';
          else if (wrongDecoyIds.has(card.id)) statusTag = '<span class="radar-card-status">❌ ตัวลวง — กดเอาออก</span>';
          else if (!card.isDecoy) statusTag = '<span class="radar-card-status">⚠️ ยังไม่ได้วาง</span>';
          else statusTag = '<span class="radar-card-status">✅ แยกตัวลวงออกถูก</span>';
        } else if (isPlaced) {
          statusTag = '<span class="radar-card-status">📌 วางแล้ว (แตะเพื่อย้าย/เอาออก)</span>';
        }
        return `<button type="button" class="${cls.join(' ')}" data-card-id="${escapeHtml(card.id)}" draggable="true">
          <span class="radar-card-code">${escapeHtml(card.cardLabel)}</span>
          <span class="radar-card-desc">${escapeHtml(card.shortDesc)}</span>
          ${statusTag}
        </button>`;
      }).join('');
      tray.innerHTML = `<div class="radar-tray-head"><strong>🗂️ ถาดการ์ดมาตรา (${orderedCards.length} ใบ • สลับลำดับให้แล้ว)</strong><span>แตะเลือกหรือลากไปวางบนโจทย์</span></div><div class="radar-tray-grid">${cardsHtml}</div>`;

      tray.querySelectorAll('.radar-card').forEach((btn) => {
        const cid = btn.dataset.cardId;
        btn.addEventListener('click', () => {
          if (state.radarSelectedCardId === cid) {
            state.radarSelectedCardId = null;
            state.radarHintMsg = '';
          } else {
            state.radarSelectedCardId = cid;
            state.radarHintMsg = '';
          }
          renderRadarAnnotatedPrompt(cs);
        });
        btn.addEventListener('dragstart', (ev) => {
          state.radarSelectedCardId = cid;
          try { ev.dataTransfer.setData('text/plain', cid); } catch {}
          if (container) container.classList.add('has-active-card');
        });
        btn.addEventListener('dragend', () => {
          container?.querySelectorAll('.is-drag-over').forEach((el) => el.classList.remove('is-drag-over'));
        });
      });
    }

    updateRadarHoldingBar(cs, cards);

    // Render 100% blank prompt with invisible clickable/droppable clauses
    container.className = `case-prompt-text radar-prompt-blank${state.radarSelectedCardId ? ' has-active-card' : ''}`;
    container.innerHTML = csState.paragraphs.map((p) => {
      const inner = p.segments.map((seg) => {
        const placedIds = csState.placements[seg.id] || [];
        const segCls = ['radar-seg'];
        let chipsHtml = '';
        if (placedIds.length) {
          let hasCorrect = false;
          let hasWrong = false;
          chipsHtml = placedIds.map((cid) => {
            const card = cardById.get(cid);
            if (!card) return '';
            if (state.radarChecked) {
              if (correctIds.has(cid)) {
                hasCorrect = true;
                const noteInline = card.note ? `<span class="trigger-note-inline">(${escapeHtml(card.note)})</span>` : '';
                return `<span class="radar-placed-chip is-correct">✅ ${escapeHtml(card.cardLabel)}</span>${noteInline}`;
              }
              hasWrong = true;
              const wrongLabel = wrongDecoyIds.has(cid) ? 'ตัวลวง' : 'ผิดจุด';
              return `<span class="radar-placed-chip is-wrong">❌ ${escapeHtml(card.cardLabel)} (${wrongLabel}) <button type="button" class="radar-chip-remove" data-remove-card="${escapeHtml(cid)}" title="เอาออก">✕</button></span>`;
            }
            return `<span class="radar-placed-chip">📌 ${escapeHtml(card.cardLabel)} <button type="button" class="radar-chip-remove" data-remove-card="${escapeHtml(cid)}" title="เอาออก">✕</button></span>`;
          }).join('');
          if (state.radarChecked) {
            segCls.push(hasWrong ? 'is-seg-wrong' : (hasCorrect ? 'is-seg-correct' : 'is-user-placed'));
          } else {
            segCls.push('is-user-placed');
          }
        }
        return `<span class="${segCls.join(' ')}" data-seg-id="${escapeHtml(seg.id)}">${escapeHtml(seg.text)}</span>${chipsHtml}`;
      }).join('');
      return `<p class="radar-para">${inner}</p>`;
    }).join('');

    container.querySelectorAll('.radar-seg').forEach((segEl) => {
      const segId = segEl.dataset.segId;
      segEl.addEventListener('click', () => {
        if (state.radarSelectedCardId) {
          placeRadarCard(cs, state.radarSelectedCardId, segId);
        } else {
          state.radarHintMsg = '👆 แตะเลือกการ์ดมาตราในถาดด้านบนก่อน แล้วค่อยแตะวางตรงข้อความบนโจทย์ครับ';
          updateRadarHoldingBar(cs, cards);
        }
      });
      segEl.addEventListener('dragover', (ev) => {
        ev.preventDefault();
        segEl.classList.add('is-drag-over');
      });
      segEl.addEventListener('dragleave', () => {
        segEl.classList.remove('is-drag-over');
      });
      segEl.addEventListener('drop', (ev) => {
        ev.preventDefault();
        segEl.classList.remove('is-drag-over');
        let cid = state.radarSelectedCardId;
        try {
          const dt = ev.dataTransfer.getData('text/plain');
          if (dt) cid = dt;
        } catch {}
        if (cid) placeRadarCard(cs, cid, segId);
      });
    });

    container.querySelectorAll('[data-remove-card]').forEach((rmBtn) => {
      rmBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        removeRadarCard(cs, rmBtn.dataset.removeCard);
      });
    });

    // Render feedback panel after checking
    if (fbBox) {
      if (!state.radarChecked || !grade) {
        fbBox.className = 'radar-feedback-box hidden';
        fbBox.innerHTML = '';
      } else {
        const isPerfect = grade.correct.length === grade.totalReal && grade.wrongDecoys.length === 0;
        const lines = [];
        if (grade.correct.length) {
          lines.push(`<li class="radar-fb-ok">วางถูกจุดแล้ว: ${grade.correct.map((x) => escapeHtml(x.card.cardLabel)).join(', ')}</li>`);
        }
        for (const w of grade.wrongSpot) {
          lines.push(`<li class="radar-fb-err">วางผิดจุด: <strong>${escapeHtml(w.card.cardLabel)}</strong> (${escapeHtml(w.card.shortDesc)}) — ลองย้ายไปวางตรงข้อเท็จจริงที่ตรงกัน</li>`);
        }
        for (const d of grade.wrongDecoys) {
          lines.push(`<li class="radar-fb-err">หลงตัวลวง: <strong>${escapeHtml(d.card.cardLabel)}</strong> — ${escapeHtml(d.card.decoyReason)}</li>`);
        }
        if (grade.missing.length) {
          lines.push(`<li class="radar-fb-miss">ยังไม่ได้วางอีก ${grade.missing.length} มาตรา: ${grade.missing.map((c) => escapeHtml(c.cardLabel)).join(', ')}</li>`);
        }
        const decoyStatus = state.radarDecoyMode && (grade.wrongDecoys.length + grade.avoidedDecoys.length > 0)
          ? ` • แยกตัวลวงถูก ${grade.avoidedDecoys.length}/${grade.wrongDecoys.length + grade.avoidedDecoys.length}`
          : '';
        fbBox.className = `radar-feedback-box${isPerfect ? ' is-perfect' : ''}`;
        fbBox.innerHTML = `
          <div class="radar-fb-head">🎯 วางถูก ${grade.correct.length} / ${grade.totalReal} จุด (${grade.scorePct}%)${escapeHtml(decoyStatus)}</div>
          <ul class="radar-fb-list">${lines.join('')}</ul>
          <div class="radar-fb-actions">
            ${!isPerfect ? '<button type="button" class="primary-btn compact-btn" id="btnRadarRetryWrong">🔁 แก้เฉพาะจุดที่ผิด/ตกหล่น</button>' : ''}
            <button type="button" class="soft-btn compact-btn" id="btnRadarRevealKey">👁️ เปิดเฉลยทั้งหมดบนโจทย์</button>
            <button type="button" class="soft-btn compact-btn" id="btnRadarResetFb">🔄 ล้างวางใหม่</button>
          </div>
        `;
        fbBox.querySelector('#btnRadarRetryWrong')?.addEventListener('click', () => retryWrongRadarCards(cs));
        fbBox.querySelector('#btnRadarRevealKey')?.addEventListener('click', () => {
          state.radarShowAllTags = true;
          renderRadarAnnotatedPrompt(cs);
        });
        fbBox.querySelector('#btnRadarResetFb')?.addEventListener('click', () => resetRadarPlacements(cs));
      }
    }
  }

  function getExamScopeStatutes(cs) {
    if (!cs) return [];
    let list = cs.requiredStatutes || [];
    if (state.examScope && state.examScope.startsWith('sub:')) {
      const code = state.examScope.slice(4);
      const sub = (cs.subQuestions || []).find((q) => q.code === code);
      if (sub && Array.isArray(sub.requiredStatutes) && sub.requiredStatutes.length) {
        list = sub.requiredStatutes;
      }
    }
    return [...new Set(list)].sort((a, b) => {
      const na = parseFloat(String(a).match(/\d+/)?.[0] || '');
      const nb = parseFloat(String(b).match(/\d+/)?.[0] || '');
      if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
      return String(a).localeCompare(String(b), 'th');
    });
  }

  function renderExamScratchChecklist(cs) {
    const row = document.getElementById('examScratchChips');
    const prog = document.getElementById('examScratchProgress');
    if (!row || !cs) return;
    const sorted = getExamScopeStatutes(cs);
    const checkedMap = state.examCheckedStatutes[cs.id] || {};
    const doneCount = sorted.filter((sec) => !!checkedMap[sec]).length;
    if (prog) {
      prog.textContent = sorted.length && doneCount === sorted.length
        ? `✅ ครบทุกมาตราแล้ว! ${doneCount}/${sorted.length}`
        : `ติ๊กแล้ว ${doneCount} / ${sorted.length}`;
    }
    const optList = (cs.optionalStatutes || []).filter((x) => !sorted.includes(x));
    const optHtml = optList.length
      ? `<div class="scratch-optional-note">📎 มาตราโยงเสริม (จำแค่หลัก 3 คำ ไม่ต้องท่องเต็ม): ${optList.map((sec) => escapeHtml(formatSectionBadge(sec))).join(', ')}</div>`
      : '';
    row.innerHTML = sorted.map((sec) => {
      const done = !!checkedMap[sec];
      return `<button type="button" class="scratch-chip ${done ? 'checked' : ''}" data-scratch-sec="${escapeHtml(sec)}">${done ? '✓ ' : ''}${escapeHtml(formatSectionBadge(sec))}</button>`;
    }).join('') + optHtml;
    row.querySelectorAll('.scratch-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sec = btn.dataset.scratchSec;
        if (!state.examCheckedStatutes[cs.id]) state.examCheckedStatutes[cs.id] = {};
        state.examCheckedStatutes[cs.id][sec] = !state.examCheckedStatutes[cs.id][sec];
        renderExamScratchChecklist(cs);
      });
    });
  }

  function renderExamView() {
    const list = getFilteredCases();
    const sel = document.getElementById('examCaseSelect');
    if (!list.some((c) => c.id === state.selectedExamCaseId)) {
      state.selectedExamCaseId = list[0]?.id || null;
    }
    sel.innerHTML = list.map((c) => `<option value="${escapeHtml(c.id)}" ${c.id === state.selectedExamCaseId ? 'selected' : ''}>[${escapeHtml(c.subjectId)}] ${escapeHtml(c.title)}</option>`).join('');
    const cs = findCaseById(state.selectedExamCaseId);
    if (!cs) return;
    document.getElementById('examCaseTitle').textContent = cs.title;
    document.getElementById('examBadge').textContent = cs.badge || cs.subjectId;
    document.getElementById('examPromptText').textContent = cs.prompt;

    const scopeSel = document.getElementById('examScopeSelect');
    const opts = ['<option value="full">ตอบรวดเดียวทั้งข้อ (ครบ 3 ขั้น: หลักกฎหมาย → วินิจฉัย → สรุป)</option>'];
    for (const q of cs.subQuestions || []) {
      opts.push(`<option value="sub:${escapeHtml(q.code)}">ฝึกเจาะเฉพาะ ข้อ ${escapeHtml(q.code)})</option>`);
    }
    scopeSel.innerHTML = opts.join('');
    if ([...scopeSel.options].some((o) => o.value === state.examScope)) scopeSel.value = state.examScope;
    else state.examScope = 'full';
    renderExamScratchChecklist(cs);

    document.getElementById('examSubQuestions').innerHTML = (cs.subQuestions || []).map((q) =>
      `<div class="subq-item"><strong>ข้อ ${escapeHtml(q.code)})</strong> ${escapeHtml(q.question)}</div>`
    ).join('');

    document.getElementById('examPeek').open = false;
    const ma = cs.modelAnswer || {};
    document.getElementById('examPeekContent').innerHTML =
      `<strong>1. หลักกฎหมาย</strong>\n${escapeHtml(ma.law || '-')}\n\n` +
      `<strong>2. วินิจฉัย</strong>\n${escapeHtml(ma.analysis || '-')}\n\n` +
      `<strong>3. สรุป</strong>\n${escapeHtml(ma.conclusion || '-')}`;
    renderRetryBanner();
    mountVoiceDockForMode('exam');
  }

  function renderManageView() {
    const twistSel = document.getElementById('twistBaseSelect');
    twistSel.innerHTML = getAllCases().map((c) => `<option value="${escapeHtml(c.id)}">[${escapeHtml(c.subjectId)}] ${escapeHtml(c.title)}</option>`).join('');

    const listEl = document.getElementById('customCasesList');
    if (!state.customCases.length) {
      listEl.innerHTML = '<div class="muted-text">ยังไม่มีโจทย์ที่สร้างเพิ่ม — ลองกด "สร้างโจทย์บิดข้อเท็จจริงด้วย AI" หรือ "เพิ่มโจทย์ใหม่" ด้านบนครับ</div>';
    } else {
      listEl.innerHTML = state.customCases.map((c) => `
        <div class="custom-item">
          <div>
            <strong>${escapeHtml(c.title)}</strong>
            <div class="muted-text" style="margin:2px 0 0;">${escapeHtml(c.subjectId)} • ${escapeHtml(c.badge || 'โจทย์เพิ่มเอง')}</div>
          </div>
          <div style="display:flex;gap:8px;">
            <button type="button" class="soft-btn" data-open-case="${escapeHtml(c.id)}">ฝึกข้อนี้</button>
            <button type="button" class="soft-btn" data-del-case="${escapeHtml(c.id)}">ลบ</button>
          </div>
        </div>
      `).join('');

      listEl.querySelectorAll('[data-open-case]').forEach((btn) => {
        btn.addEventListener('click', () => {
          state.subjectFilter = 'all';
          syncSubjectPills();
          state.selectedExamCaseId = btn.dataset.openCase;
          state.selectedRadarCaseId = btn.dataset.openCase;
          switchMode('exam');
        });
      });

      listEl.querySelectorAll('[data-del-case]').forEach((btn) => {
        btn.addEventListener('click', () => {
          if (!confirm('ลบโจทย์นี้จากคลังในเครื่อง?')) return;
          state.customCases = state.customCases.filter((c) => c.id !== btn.dataset.delCase);
          saveJSON(STORAGE_KEYS.customCases, state.customCases);
          renderManageView();
        });
      });
    }
    updateStatsChip();
  }

  function updateStatsChip() {
    const chip = document.getElementById('statsSummaryChip');
    if (chip) chip.textContent = `ฝึกแล้ว ${state.history.length} ครั้ง • โจทย์เพิ่มเอง ${state.customCases.length} ข้อ`;
  }

  function buildCheatsheetReadText(cs, sid) {
    const parts = [cs.title || '', cs.subtitle || ''];
    (cs.sections || []).forEach((sec) => {
      parts.push(sec.heading || '');
      (sec.bullets || []).forEach((b) => parts.push(b));
    });
    if (cs.quickTable && Array.isArray(cs.quickTable.rows)) {
      cs.quickTable.rows.forEach((row) => parts.push(row.join(' — ')));
    }
    (cs.examTips || []).forEach((t) => parts.push(t));
    if (sid === '301-222' && BANK.cutoffGuide301222) {
      parts.push(BANK.cutoffGuide301222.warning || '');
    }
    return parts.filter(Boolean).join(' ... ');
  }

  function renderCutoffModal() {
    const body = document.getElementById('cutoffModalBody');
    if (!body) return;
    const subjects = BANK.subjects || [];
    if (state.subjectFilter !== 'all' && BANK.cheatsheets[state.subjectFilter]) {
      state.cheatsheetSubject = state.subjectFilter;
    } else if (!BANK.cheatsheets[state.cheatsheetSubject]) {
      state.cheatsheetSubject = subjects.find((s) => BANK.cheatsheets[s.id])?.id || '301-222';
    }
    const sid = state.cheatsheetSubject;
    const cs = BANK.cheatsheets[sid];

    const tabsHtml = `<div class="cheatsheet-tabs">${subjects.map((sub) => {
      const active = sub.id === sid ? 'active' : '';
      return `<button type="button" class="cheatsheet-tab ${active}" data-cs-sub="${escapeHtml(sub.id)}">${escapeHtml(sub.shortName || sub.id)}</button>`;
    }).join('')}</div>`;

    let sheetHtml = '';
    if (cs) {
      const sectionsHtml = (cs.sections || []).map((sec) => `
        <div class="cheatsheet-card">
          <h4>${escapeHtml(sec.heading || '')}</h4>
          <ul>${(sec.bullets || []).map((b) => `<li>${escapeHtml(b)}</li>`).join('')}</ul>
        </div>
      `).join('');
      const tableHtml = cs.quickTable && Array.isArray(cs.quickTable.headers) && Array.isArray(cs.quickTable.rows) && cs.quickTable.rows.length
        ? `<div class="table-scroll"><table class="cutoff-table"><thead><tr>${cs.quickTable.headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead><tbody>${cs.quickTable.rows.map((r) => `<tr>${r.map((cell) => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
        : '';
      const tipsHtml = Array.isArray(cs.examTips) && cs.examTips.length
        ? `<div class="formula-box" style="margin-bottom:14px;"><strong>💡 ทริคห้องสอบ:</strong><ul>${cs.examTips.map((t) => `<li>${escapeHtml(t)}</li>`).join('')}</ul></div>`
        : '';
      sheetHtml = `
        <div class="cheatsheet-toolbar">
          <div>
            <strong>${escapeHtml(cs.title || '')}</strong>
            <div style="font-size:0.84rem;color:#475569;">${escapeHtml(cs.subtitle || '')}</div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" class="soft-btn compact-btn" id="btnCheatsheetTTS">🔊 ฟังใบสรุปวิชานี้</button>
            <button type="button" class="soft-btn compact-btn" id="btnCheatsheetTTSStop">⏹ หยุดอ่าน</button>
          </div>
        </div>
        ${sectionsHtml}
        ${tableHtml}
        ${tipsHtml}
      `;
    }

    let cutoffHtml = '';
    if (sid === '301-222' && BANK.cutoffGuide301222) {
      const g = BANK.cutoffGuide301222;
      cutoffHtml = `
        <hr class="divider">
        <h3 style="margin:0 0 8px;color:#1B365D;">⚡ ตารางจุดตัดคู่เทียบ (ห้างไม่จดทะเบียน vs นิติบุคคล)</h3>
        <div class="warn-box" style="margin-bottom:14px;"><strong>${escapeHtml(g.warning)}</strong></div>
        <div class="cutoff-grid-2">
          <div class="cutoff-box unreg">
            <h4>${escapeHtml(g.firstLineCheck[0].type)}</h4>
            <p><strong>คำสังเกต:</strong> ${escapeHtml(g.firstLineCheck[0].clue)}</p>
            <p><strong>สถานะ:</strong> ${escapeHtml(g.firstLineCheck[0].status)}</p>
            <p><strong>${escapeHtml(g.firstLineCheck[0].urgentSections)}</strong></p>
          </div>
          <div class="cutoff-box reg">
            <h4>${escapeHtml(g.firstLineCheck[1].type)}</h4>
            <p><strong>คำสังเกต:</strong> ${escapeHtml(g.firstLineCheck[1].clue)}</p>
            <p><strong>สถานะ:</strong> ${escapeHtml(g.firstLineCheck[1].status)}</p>
            <p><strong>${escapeHtml(g.firstLineCheck[1].urgentSections)}</strong></p>
          </div>
        </div>
        <div class="table-scroll">
          <table class="cutoff-table">
            <thead><tr><th>ข้อย่อย (จุดตัด)</th><th>ไม่จดทะเบียน</th><th>นิติบุคคล (จดทะเบียน)</th></tr></thead>
            <tbody>${g.rows.map((r) => `<tr><td><strong>${escapeHtml(r.sub)}</strong></td><td>${escapeHtml(r.unreg)}</td><td>${escapeHtml(r.reg)}</td></tr>`).join('')}</tbody>
          </table>
        </div>
        <div class="formula-box"><strong>สูตรท่องจำ 4 บรรทัดก่อนเข้าห้องสอบ:</strong><ul>${g.memoryFormula.map((line) => `<li>${escapeHtml(line)}</li>`).join('')}</ul></div>
      `;
    }

    body.innerHTML = tabsHtml + sheetHtml + cutoffHtml;
    body.querySelectorAll('.cheatsheet-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        state.cheatsheetSubject = tab.dataset.csSub;
        const prevFilter = state.subjectFilter;
        state.subjectFilter = 'all';
        renderCutoffModal();
        state.subjectFilter = prevFilter;
      });
    });
    if (cs) {
      body.querySelector('#btnCheatsheetTTS')?.addEventListener('click', () => speakText(buildCheatsheetReadText(cs, sid)));
      body.querySelector('#btnCheatsheetTTSStop')?.addEventListener('click', stopSpeaking);
    }
  }

  function syncTermAndSubjectPills() {
    document.querySelectorAll('.subject-pill').forEach((p) => {
      p.classList.remove('hidden');
      p.classList.toggle('active', p.dataset.subject === state.subjectFilter);
    });
  }

  function syncSubjectPills() {
    syncTermAndSubjectPills();
  }

  function renderPalaceView() {
    const isWalk = state.palaceSubMode === 'walk';
    document.querySelectorAll('.submode-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.palaceSub === state.palaceSubMode);
    });
    document.getElementById('palaceWalkPanel').classList.toggle('hidden', !isWalk);
    document.getElementById('palaceRapidPanel').classList.toggle('hidden', isWalk);

    if (isWalk) {
      const list = getFilteredPalaces();
      const sel = document.getElementById('palaceSelect');
      if (!list.some((p) => p.id === state.selectedPalaceId)) {
        state.selectedPalaceId = list[0]?.id || (BANK.palaces[0]?.id || '');
        state.palaceStationStatus = {};
      }
      sel.innerHTML = list.map((p) => `<option value="${escapeHtml(p.id)}" ${p.id === state.selectedPalaceId ? 'selected' : ''}>${escapeHtml(p.title)}</option>`).join('');
      const palace = findPalaceById(state.selectedPalaceId);
      document.getElementById('palaceMainTitle').textContent = 'วังความจำ 1 เส้นทางในบ้าน';
      const dumpDisplay = state.palaceBlindMode
        ? '🙈 โหมดสอบ — ลองเขียนรหัสย่อลงกระดาษทดใน 60 วินาที'
        : (palace.brainDumpShort || palace.brainDumpLine);
      document.getElementById('palaceDumpTip').innerHTML = `<strong>จังหวะ 1 — รหัสย่อกระดาษทด 60 วินาที:</strong> ${escapeHtml(dumpDisplay)}`;
      document.getElementById('btnToggleBlind').textContent = state.palaceBlindMode
        ? '👁️ โหมดทบทวน (เปิดเฉลยมาตรา)'
        : '🙈 โหมดสอบ (ปิดเลขมาตรา)';
      document.getElementById('chkShowCue').checked = state.palaceShowCue;
      renderPalaceStations(palace);
      renderPalaceSpotEditor(palace);
    } else {
      const list = getFilteredRapids();
      if (!list.length) return;
      if (state.selectedRapidIndex >= list.length) state.selectedRapidIndex = 0;
      const sel = document.getElementById('rapidSelect');
      sel.innerHTML = list.map((r, idx) => `<option value="${idx}" ${idx === state.selectedRapidIndex ? 'selected' : ''}>${idx + 1}. [${escapeHtml(r.subjectId)}] ${escapeHtml(r.trigger.slice(0, 44))}...</option>`).join('');
      const item = list[state.selectedRapidIndex];
      document.getElementById('palaceMainTitle').textContent = 'ยิงเร็วคำกระตุ้น → เลขมาตรา';
      document.getElementById('rapidCounter').textContent = `ข้อ ${state.selectedRapidIndex + 1} / ${list.length}`;
      document.getElementById('rapidSubjectTag').textContent = item.subjectId;
      document.getElementById('rapidTriggerText').textContent = item.trigger;
      document.getElementById('rapidPeek').open = false;
      document.getElementById('rapidPeekContent').innerHTML =
        `<strong>มาตรา/หลัก:</strong> ${item.statutes.length ? item.statutes.map((s) => escapeHtml(formatSectionBadge(s))).join(', ') : 'ไม่มีมาตรา (ตัวละครหลอก)'}\n\n` +
        `<strong>คำตอบ:</strong> ${escapeHtml(item.answer)}`;
    }
    mountVoiceDockForMode('palace');
  }

  function renderPalaceStations(palace) {
    const grid = document.getElementById('palaceStationsGrid');
    if (!grid || !palace) return;
    grid.innerHTML = palace.stations.map((s) => {
      const st = state.palaceStationStatus[s.index] || '';
      const cls = st === 'ok' ? 'station-ok' : st === 'partial' ? 'station-partial' : st === 'miss' ? 'station-miss' : '';
      const spot = getSpotName(palace.id, s);
      const secText = state.palaceBlindMode ? '???' : formatSectionBadge(s.section);
      const secCls = state.palaceBlindMode ? 'station-sec-pill blind' : 'station-sec-pill';
      const statusIcon = st === 'ok' ? ' ✅' : st === 'partial' ? ' 🟡' : st === 'miss' ? ' ❌' : '';
      const cueHtml = state.palaceShowCue
        ? `<div class="station-cue">🎬 ${escapeHtml(s.cue)}</div>`
        : '';
      const ruleHtml = state.palaceBlindMode
        ? ''
        : `<div class="station-rule">${escapeHtml(s.shortRule)}</div>
           <button type="button" class="station-explain-btn" data-explain-sec="${escapeHtml(s.section)}" data-station-idx="${s.index}">💡 อธิบายมาตรา</button>`;
      return `
        <div class="station-card ${cls}">
          <div class="station-num">${s.index + 1}</div>
          <div class="station-body">
            <div class="station-spot">
              <span>${s.icon} ${escapeHtml(spot)}${statusIcon}</span>
              <span class="${secCls}">${escapeHtml(secText)}</span>
            </div>
            ${cueHtml}
            ${ruleHtml}
          </div>
        </div>
      `;
    }).join('');
    grid.querySelectorAll('.station-explain-btn').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const sec = btn.dataset.explainSec;
        const idx = parseInt(btn.dataset.stationIdx, 10);
        const stObj = palace.stations.find((x) => x.index === idx) || null;
        openExplainModal(sec, stObj);
      });
    });
  }

  function renderPalaceSpotEditor(palace) {
    const body = document.getElementById('palaceEditBody');
    if (!body || !palace) return;
    body.innerHTML = palace.stations.map((s) => `
      <div class="edit-spot-row">
        <label for="spot-inp-${s.index}">จุดที่ ${s.index + 1}</label>
        <input id="spot-inp-${s.index}" type="text" class="text-input spot-edit-input" data-idx="${s.index}" value="${escapeHtml(getSpotName(palace.id, s))}">
      </div>
    `).join('') + `
      <div class="btn-row-2" style="margin-top:8px;">
        <button type="button" id="btnSaveSpots" class="primary-btn">💾 บันทึกชื่อบ้านของฉัน</button>
        <button type="button" id="btnResetSpots" class="soft-btn">รีเซ็ตชื่อเดิม</button>
      </div>
    `;
    document.getElementById('btnSaveSpots').addEventListener('click', () => {
      if (!state.customSpots[palace.id]) state.customSpots[palace.id] = {};
      body.querySelectorAll('.spot-edit-input').forEach((inp) => {
        const idx = parseInt(inp.dataset.idx, 10);
        const val = inp.value.trim();
        if (val) state.customSpots[palace.id][idx] = val;
      });
      saveJSON(STORAGE_KEYS.customSpots, state.customSpots);
      renderPalaceStations(palace);
      document.getElementById('palaceEditSpots').open = false;
    });
    document.getElementById('btnResetSpots').addEventListener('click', () => {
      delete state.customSpots[palace.id];
      saveJSON(STORAGE_KEYS.customSpots, state.customSpots);
      renderPalaceStations(palace);
      renderPalaceSpotEditor(palace);
    });
  }

  function toggleBrainDumpTimer() {
    const btn = document.getElementById('btnBrainDumpTimer');
    const clock = document.getElementById('brainDumpClock');
    if (state.brainDumpInterval) {
      clearInterval(state.brainDumpInterval);
      state.brainDumpInterval = null;
      state.brainDumpSec = 60;
      clock.textContent = '01:00';
      btn.classList.remove('running');
      return;
    }
    state.brainDumpSec = 60;
    btn.classList.add('running');
    clock.textContent = formatTime(state.brainDumpSec);
    state.brainDumpInterval = setInterval(() => {
      state.brainDumpSec--;
      if (state.brainDumpSec <= 0) {
        clearInterval(state.brainDumpInterval);
        state.brainDumpInterval = null;
        btn.classList.remove('running');
        clock.textContent = '00:00';
        alert('หมดเวลา 60 วินาทีแล้วครับ! ลองเทียบรหัสย่อบนกระดาษทดกับเฉลยดูเลย');
      } else {
        clock.textContent = formatTime(state.brainDumpSec);
      }
    }, 1000);
  }

  function switchMode(mode) {
    state.mode = mode;
    document.querySelectorAll('.mode-tab').forEach((t) => {
      const act = t.dataset.mode === mode;
      t.classList.toggle('active', act);
      t.setAttribute('aria-selected', act ? 'true' : 'false');
    });
    document.querySelectorAll('.mode-view').forEach((v) => {
      v.classList.toggle('active', v.id === `view-${mode}`);
    });
    if (mode === 'palace') renderPalaceView();
    if (mode === 'recall') renderRecallView();
    if (mode === 'radar') renderRadarView();
    if (mode === 'exam') renderExamView();
    if (mode === 'manage') renderManageView();
  }

  // ==================== SCRATCHPAD CANVAS ====================
  function setupScratchpad(canvasId) {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#1B365D';

    let drawing = false;
    const getPos = (e) => {
      const rect = canvas.getBoundingClientRect();
      return {
        x: (e.clientX - rect.left) * (canvas.width / rect.width),
        y: (e.clientY - rect.top) * (canvas.height / rect.height)
      };
    };

    canvas.addEventListener('pointerdown', (e) => {
      drawing = true;
      canvas.setPointerCapture(e.pointerId);
      const p = getPos(e);
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!drawing) return;
      const p = getPos(e);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
    });
    const end = () => { drawing = false; };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    canvas.dataset.ready = '1';
  }

  // ==================== DICTATION BUTTONS (Mode 4) ====================
  function bindDictationButtons() {
    document.querySelectorAll('.mic-mini-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!SR) {
          alert('เบราว์เซอร์นี้ไม่รองรับการพิมพ์ด้วยเสียงในช่องกรอก');
          return;
        }
        const target = document.getElementById(btn.dataset.dictateTarget);
        const recog = new SR();
        recog.lang = 'th-TH';
        recog.interimResults = false;
        btn.classList.add('listening');
        recog.onresult = (e) => {
          const text = e.results?.[0]?.[0]?.transcript || '';
          if (text) {
            target.value = (target.value ? target.value + ' ' : '') + normalizeThaiLegalSpeech(text);
          }
        };
        recog.onend = () => btn.classList.remove('listening');
        recog.onerror = () => btn.classList.remove('listening');
        recog.start();
      });
    });
  }

  // ==================== MODE 4: TWISTER & CUSTOM CASE ====================
  async function generateTwistCase() {
    if (!state.apiKey) {
      alert('กรุณาใส่ Google Gemini API Key ฟรีในหน้าตั้งค่าก่อนใช้ตัวบิดโจทย์ครับ');
      openModal('settingsModal');
      return;
    }
    const base = findCaseById(document.getElementById('twistBaseSelect').value);
    const instruction = document.getElementById('twistInstruction').value.trim();
    if (!instruction) {
      showStatus('twistStatus', 'กรุณาเลือกแบบการบิดหรือพิมพ์/พูดคำสั่งที่ต้องการก่อนครับ', 'err');
      return;
    }

    showLoading('AI กำลังสร้างโจทย์บิดข้อเท็จจริง...', 'กำลังสร้างเช็คลิสต์และเฉลย 3 ขั้นตอนให้ใหม่');
    try {
      const prompt = `สร้างโจทย์กฎหมายบิดข้อเท็จจริงจากโจทย์ฐานนี้ ตามคำสั่ง: "${instruction}"
โจทย์ฐาน (${base.subjectId}): ${base.title}
${base.prompt}

ส่งกลับเป็น JSON เท่านั้น โครงสร้างดังนี้:
{
  "subjectId": "${base.subjectId}",
  "badge": "โจทย์บิดโดย AI",
  "title": "ชื่อโจทย์สั้นๆ ที่บอกจุดบิดชัดเจน",
  "prompt": "เนื้อหาโจทย์ฉบับบิดสมบูรณ์",
  "requiredStatutes": ["1068", "1070"],
  "factsAndTraps": [
    { "id": "tf1", "label": "ข้อเท็จจริง/จุดหลอกสำคัญ", "trapExplanation": "อธิบายเหตุผล", "keywords": ["คำสำคัญ1", "คำสำคัญ2"] }
  ],
  "subQuestions": [
    { "code": "ก", "question": "คำถาม", "flagSummary": "ธงคำตอบที่ถูกต้อง", "requiredStatutes": ["1068"], "keyPoints": ["ประเด็น1"], "keywords": ["คำสำคัญ"] }
  ],
  "modelAnswer": { "law": "1. หลักกฎหมาย...", "analysis": "2. วินิจฉัย...", "conclusion": "3. สรุป..." },
  "languageWatchlist": [{ "spoken": "คำพลาดบ่อย", "written": "คำที่ถูก" }]
}`;
      const generated = await callGemini([{ text: prompt }], 'คุณคืออาจารย์คณะนิติศาสตร์ ม.หาดใหญ่ ออกข้อสอบอัตนัยที่แม่นยำตามประมวลกฎหมายแพ่งและพาณิชย์ฉบับปัจจุบัน (บรรพ 5 แก้ไขฉบับที่ 24 พ.ศ. 2567)', { timeoutMs: 28000 });
      generated.id = `custom-twist-${Date.now()}`;
      state.customCases.unshift(generated);
      saveJSON(STORAGE_KEYS.customCases, state.customCases);
      hideLoading();
      showStatus('twistStatus', `✅ สร้างและบันทึกโจทย์ "${generated.title}" เรียบร้อยแล้ว!`, 'ok');
      renderManageView();
      state.subjectFilter = 'all';
      syncSubjectPills();
      state.selectedExamCaseId = generated.id;
      state.selectedRadarCaseId = generated.id;
      if (confirm(`สร้างโจทย์ "${generated.title}" เสร็จแล้ว! ต้องการเปิดฝึกในโหมดจำลองสอบ 3 ขั้นตอนนี้เลยไหมครับ?`)) {
        switchMode('exam');
      }
    } catch (err) {
      hideLoading();
      showStatus('twistStatus', 'สร้างโจทย์ไม่สำเร็จ: ' + (err.status === 429 ? 'โควต้าฟรีชั่วคราวเต็ม ลองรอสักครู่' : err.message), 'err');
    }
  }

  function buildManualCaseFromForm() {
    const subjectId = document.getElementById('customSubject').value.trim() || 'วิชาเพิ่มเอง';
    const title = document.getElementById('customTitle').value.trim();
    const prompt = document.getElementById('customPrompt').value.trim();
    const statutes = document.getElementById('customStatutes').value.split(',').map((s) => s.replace(/[^\d]/g, '').trim()).filter(Boolean);
    const keyAnswer = document.getElementById('customKeyAnswer').value.trim();
    if (!title || !prompt) {
      showStatus('addCaseStatus', 'กรุณากรอกอย่างน้อย "ชื่อโจทย์" และ "เนื้อหาโจทย์" ครับ', 'err');
      return null;
    }
    return {
      id: `custom-${Date.now()}`,
      subjectId,
      badge: 'โจทย์เพิ่มเอง',
      title,
      prompt,
      requiredStatutes: statutes,
      factsAndTraps: keyAnswer ? [{ id: 'mf1', label: 'ธง/จุดสำคัญที่ระบุไว้', trapExplanation: keyAnswer, keywords: statutes }] : [],
      subQuestions: [{ code: 'ก', question: 'ตอบคำถามตามโจทย์ข้างต้น', flagSummary: keyAnswer || '(ยังไม่ระบุธง)', requiredStatutes: statutes, keyPoints: statutes.map((s) => `มาตรา ${s}`), keywords: statutes }],
      modelAnswer: { law: statutes.map((s) => `- มาตรา ${s}`).join('\n') || '-', analysis: keyAnswer || '-', conclusion: keyAnswer || '-' },
      languageWatchlist: []
    };
  }

  async function addCaseWithAI() {
    if (!state.apiKey) {
      alert('กรุณาใส่ Gemini API Key ในหน้าตั้งค่าก่อน หรือกดปุ่ม "บันทึกตรง" ด้านข้างครับ');
      openModal('settingsModal');
      return;
    }
    const base = buildManualCaseFromForm();
    if (!base) return;
    showLoading('AI กำลังสกัดจุดหลอกและสร้างเฉลย 3 ขั้นตอน...', 'รอประมาณ 3–6 วินาที');
    try {
      const prompt = `แปลงโจทย์กฎหมายนี้ให้เป็นโครงสร้างข้อมูลสำหรับฝึกสอบปากเปล่า:
วิชา: ${base.subjectId}
ชื่อเรื่อง: ${base.title}
โจทย์: ${base.prompt}
มาตราที่ผู้ใช้ระบุ: ${base.requiredStatutes.join(', ')}
ธงคำตอบเพิ่มเติม: ${document.getElementById('customKeyAnswer').value.trim()}

ส่งกลับเป็น JSON เท่านั้น:
{
  "subjectId": "${base.subjectId}",
  "badge": "โจทย์เพิ่มเอง (AI สกัดแล้ว)",
  "title": "${base.title}",
  "prompt": "${base.prompt.replace(/"/g, "'")}",
  "requiredStatutes": ["..."],
  "factsAndTraps": [{ "id": "f1", "label": "...", "trapExplanation": "...", "keywords": ["..."] }],
  "subQuestions": [{ "code": "ก", "question": "...", "flagSummary": "...", "requiredStatutes": ["..."], "keyPoints": ["..."], "keywords": ["..."] }],
  "modelAnswer": { "law": "...", "analysis": "...", "conclusion": "..." },
  "languageWatchlist": [{ "spoken": "...", "written": "..." }]
}`;
      const structured = await callGemini([{ text: prompt }], 'คุณคืออาจารย์นิติศาสตร์ ม.หาดใหญ่', { timeoutMs: 28000 });
      structured.id = `custom-${Date.now()}`;
      state.customCases.unshift(structured);
      saveJSON(STORAGE_KEYS.customCases, state.customCases);
      hideLoading();
      showStatus('addCaseStatus', `✅ บันทึกโจทย์ "${structured.title}" พร้อมจุดหลอกและเฉลยครบแล้ว!`, 'ok');
      renderManageView();
    } catch (err) {
      hideLoading();
      showStatus('addCaseStatus', 'สกัดด้วย AI ไม่สำเร็จ ลองกด "บันทึกตรง" แทนได้ครับ (' + err.message + ')', 'err');
    }
  }

  // ==================== MODALS & SETTINGS ====================
  function buildExplainReadAloudText(st) {
    if (!st) return '';
    const pe = st.plainExplain;
    if (!pe) {
      return `${formatSectionLong(st.section)} ${st.shortTopic || ''} ${st.shortRule || ''} ${st.fullText || ''}`.trim();
    }
    const parts = [
      `คำอธิบายแบบเข้าใจง่าย ${st.displayTitle || formatSectionLong(st.section)}`,
      `สรุปสั้นๆ: ${pe.tldr}`,
      pe.why ? `ทำไมกฎหมายจึงกำหนดแบบนี้: ${pe.why}` : '',
      Array.isArray(pe.steps) && pe.steps.length ? `แกะทีละขั้น: ${pe.steps.join(' ... ')}` : '',
      pe.example ? `ตัวอย่างให้เห็นภาพ: ${pe.example}` : '',
      pe.compare ? `เทียบจุดที่ชอบสลับ: ${pe.compare}` : ''
    ].filter(Boolean);
    return parts.join(' ... ');
  }

  function renderExplainAiResult(container, data) {
    if (!container) return;
    if (!data) {
      container.classList.add('hidden');
      container.innerHTML = '';
      return;
    }
    const readText = [data.plainAnswer, data.freshExample, data.memoryHook].filter(Boolean).join(' ... ');
    container.innerHTML = `
      <div class="ai-block"><strong>คำอธิบายเพิ่มเติม:</strong> ${escapeHtml(data.plainAnswer || '-')}</div>
      ${data.freshExample ? `<div class="ai-block"><strong>ตัวอย่างใหม่:</strong> ${escapeHtml(data.freshExample)}</div>` : ''}
      ${data.memoryHook ? `<div class="ai-block"><strong>คำจำสั้นๆ:</strong> ${escapeHtml(data.memoryHook)}</div>` : ''}
      <div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap;">
        <button type="button" class="soft-btn compact-btn" id="btnExplainAiTTS">🔊 ฟังคำตอบ AI</button>
        <button type="button" class="soft-btn compact-btn" id="btnExplainAiStop">⏹ หยุดอ่าน</button>
      </div>
    `;
    container.classList.remove('hidden');
    container.querySelector('#btnExplainAiTTS')?.addEventListener('click', () => speakText(readText));
    container.querySelector('#btnExplainAiStop')?.addEventListener('click', stopSpeaking);
  }

  async function askAiExplainStatute(st, customQuestion) {
    const out = document.getElementById('explainAiResult');
    if (!out || !st) return;
    const q = String(customQuestion || '').trim() || 'ช่วยอธิบายมาตรานี้ด้วยภาษาคนเข้าใจง่าย พร้อมยกตัวอย่างชีวิตจริงใหม่';
    if (!state.apiKey) {
      out.innerHTML = '💡 ตอนนี้ยังไม่ได้ใส่ Gemini API Key ฟรีครับ — คุณสามารถอ่านคำอธิบายภาษาคนด้านบนแบบออฟไลน์ได้ครบทุกหัวข้อทันที หรือใส่คีย์ฟรีในเมนู <strong>⚙️ ตั้งค่า</strong> หากต้องการถามคำถามเพิ่มเติมหรือขอยกตัวอย่างใหม่จาก AI';
      out.classList.remove('hidden');
      return;
    }
    const cacheKey = `${st.section}::${q}`;
    if (state.explainCache[cacheKey]) {
      renderExplainAiResult(out, state.explainCache[cacheKey]);
      return;
    }
    out.innerHTML = '⏳ กำลังให้ AI ช่วยอธิบายเพิ่มและยกตัวอย่างให้เข้าใจง่าย...';
    out.classList.remove('hidden');
    try {
      const prompt = `ผู้เรียนกำลังอ่านกฎหมายไทยแล้วต้องการให้ช่วยอธิบายให้เข้าใจง่ายแบบภาษาคน (ไม่ใช่ท่องตัวบทแข็งๆ)
มาตรา: ${st.displayTitle || 'ป.พ.พ. มาตรา ' + st.section} (${st.shortTopic || ''})
ตัวบท: ${st.fullText || st.shortRule || '-'}
คำถามของผู้เรียน: ${q}

ตอบเป็น JSON เท่านั้น:
{
  "plainAnswer": "คำอธิบายภาษาพูดที่เข้าใจง่าย ชัดเจน แม่นตามกฎหมายปัจจุบัน (3-5 ประโยค)",
  "freshExample": "ตัวอย่างเหตุการณ์ชีวิตจริงใหม่ที่เข้าใจได้ทันที (ไม่ซ้ำกับในโจทย์หลัก ถ้าไม่จำเป็นให้สั้นๆ 1-2 ประโยค)",
  "memoryHook": "คำจำ/สูตรย่อสั้นๆ 1 บรรทัด"
}`;
      const sys = 'คุณคืออาจารย์นิติศาสตร์ ม.หาดใหญ่ ที่อธิบายกฎหมายซับซ้อนให้เข้าใจง่ายเหมือนคุยกัน ยึด ป.พ.พ. ฉบับปัจจุบัน (บรรพ 5 แก้ไขฉบับที่ 24 พ.ศ. 2567)';
      const data = await callGemini([{ text: prompt }], sys, { timeoutMs: 18000 });
      state.explainCache[cacheKey] = data;
      renderExplainAiResult(out, data);
    } catch (err) {
      out.innerHTML = `ขออภัยครับ ถาม AI ไม่สำเร็จ (${escapeHtml(err.message || 'ขัดข้อง')}) — ลองกดถามใหม่อีกครั้ง หรืออ่านคำอธิบายออฟไลน์ด้านบนได้เลยครับ`;
    }
  }

  function openExplainModal(statuteOrSection, fallbackStation) {
    let st = null;
    if (statuteOrSection && typeof statuteOrSection === 'object') {
      st = statuteOrSection;
    } else if (statuteOrSection != null) {
      const secStr = String(statuteOrSection).trim();
      st = getAllStatutes().find((s) => String(s.section) === secStr || String(s.sectionBadge || '') === secStr || String(s.id || '') === secStr) || null;
      if (!st) {
        st = {
          section: secStr,
          displayTitle: formatSectionLong(secStr),
          shortTopic: fallbackStation?.shortRule || 'มาตราเสริม',
          fullText: fallbackStation?.shortRule || '',
          shortRule: fallbackStation?.shortRule || '',
          cue: fallbackStation?.cue || ''
        };
      }
    }
    if (!st) return;
    state.currentExplainStatute = st;

    const titleEl = document.getElementById('explainModalTitle');
    const bodyEl = document.getElementById('explainModalBody');
    if (titleEl) titleEl.textContent = `💡 เข้าใจง่าย: ${st.displayTitle || 'มาตรา ' + st.section}`;
    if (!bodyEl) return;

    const pe = st.plainExplain;
    const offlineHtml = pe
      ? `
        <div class="explain-card explain-tldr">
          <h4>🎯 สรุปภาษาคน (อ่าน 10 วินาทีรู้เรื่อง)</h4>
          <p>${escapeHtml(pe.tldr)}</p>
        </div>
        <div class="explain-card explain-why">
          <h4>🤔 ทำไมกฎหมายจึงกำหนดแบบนี้?</h4>
          <p>${escapeHtml(pe.why)}</p>
        </div>
        <div class="explain-card explain-steps">
          <h4>🧩 แกะทีละขั้น (เช็กให้ครบตอนตอบข้อสอบ)</h4>
          <ul>${(pe.steps || []).map((line) => `<li>${escapeHtml(line)}</li>`).join('')}</ul>
        </div>
        <div class="explain-card explain-example">
          <h4>🎬 ตัวอย่างจริงให้เห็นภาพ</h4>
          <p>${escapeHtml(pe.example)}</p>
        </div>
        <div class="explain-card explain-compare">
          <h4>⚡ เทียบจุดตัด / ระวังจำสลับ</h4>
          <p>${escapeHtml(pe.compare)}</p>
        </div>
      `
      : `
        <div class="explain-card explain-tldr">
          <h4>🎯 สรุปสั้นๆ ของมาตรานี้ (มาตราเสริม)</h4>
          <p>${escapeHtml(st.shortRule || st.shortTopic || '-')}</p>
        </div>
        ${st.cue ? `<div class="explain-card explain-example"><h4>🎬 ภาพจำวังความจำ</h4><p>${escapeHtml(st.cue)}</p></div>` : ''}
        <div class="explain-card explain-why"><p>มาตรานี้เป็นมาตราเสริมนอกชุด 18 มาตราหลัก — สามารถกดชิปด้านล่างเพื่อให้ AI อธิบายเพิ่มและยกตัวอย่างได้เลยครับ</p></div>
      `;

    bodyEl.innerHTML = `
      <div class="explain-toolbar">
        <div class="explain-subtopic">${escapeHtml(st.shortTopic || '')}</div>
        <div class="explain-toolbar-actions">
          <button type="button" class="soft-btn compact-btn" id="btnExplainTTS">🔊 ฟังคำอธิบาย</button>
          <button type="button" class="soft-btn compact-btn" id="btnExplainTTSStop">⏹ หยุดอ่าน</button>
        </div>
      </div>

      ${offlineHtml}

      ${st.fullText ? `
        <details class="peek-box" style="margin-top:10px;">
          <summary>📖 กดดูตัวบทเต็ม (เพื่อเทียบคำต่อคำ)</summary>
          <div class="peek-content">${escapeHtml(st.fullText)}</div>
        </details>
      ` : ''}

      <div class="explain-ai-box">
        <h4>✨ ยังงงอยู่? ถาม AI อธิบายเพิ่ม / ขอยกตัวอย่างใหม่</h4>
        <div class="explain-chip-row">
          <button type="button" class="explain-chip" data-explain-q="ช่วยยกตัวอย่างเหตุการณ์ชีวิตจริงใหม่ที่เข้าใจง่ายที่สุด (ไม่ต้องใช้ตัวละครคลินิกแมวมีแม็ค)">+ ยกตัวอย่างใหม่</button>
          <button type="button" class="explain-chip" data-explain-q="ช่วยสรุปมาตรานี้ให้สั้นที่สุดแบบจำได้ใน 10 วินาที พร้อมคำสำคัญที่ต้องพูดตอนสอบ">⏱ สรุปจำใน 10 วิ</button>
          <button type="button" class="explain-chip" data-explain-q="ช่วยเทียบจุดหลอกกับมาตราคู่กันที่นักศึกษามักสับสนที่สุด">⚠️ เทียบจุดหลอก</button>
        </div>
        <div class="explain-ai-input-row">
          <input id="explainAiQuestionInput" type="text" class="text-input" placeholder="พิมพ์หรือกดไมค์ถามจุดที่ยังไม่เข้าใจ...">
          <button type="button" class="mic-mini-btn" id="btnExplainMic" title="พูดคำถาม">🎤</button>
          <button type="button" class="primary-btn" style="padding:8px 14px;white-space:nowrap;" id="btnExplainAskAI">ถาม AI</button>
        </div>
        <div id="explainAiResult" class="explain-ai-result hidden"></div>
      </div>
    `;

    bodyEl.querySelector('#btnExplainTTS')?.addEventListener('click', () => speakText(buildExplainReadAloudText(st)));
    bodyEl.querySelector('#btnExplainTTSStop')?.addEventListener('click', stopSpeaking);
    bodyEl.querySelectorAll('.explain-chip').forEach((chip) => {
      chip.addEventListener('click', () => askAiExplainStatute(st, chip.dataset.explainQ));
    });
    const qInput = bodyEl.querySelector('#explainAiQuestionInput');
    bodyEl.querySelector('#btnExplainAskAI')?.addEventListener('click', () => askAiExplainStatute(st, qInput?.value));
    qInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') askAiExplainStatute(st, qInput.value);
    });
    const micBtn = bodyEl.querySelector('#btnExplainMic');
    micBtn?.addEventListener('click', () => {
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SR) {
        alert('เบราว์เซอร์นี้ไม่รองรับการพิมพ์ด้วยเสียงในช่องคำถาม');
        return;
      }
      const recog = new SR();
      recog.lang = 'th-TH';
      recog.interimResults = false;
      micBtn.classList.add('listening');
      recog.onresult = (e) => {
        const txt = e.results?.[0]?.[0]?.transcript || '';
        if (txt && qInput) qInput.value = normalizeThaiLegalSpeech(txt);
      };
      recog.onend = () => micBtn.classList.remove('listening');
      recog.onerror = () => micBtn.classList.remove('listening');
      recog.start();
    });

    openModal('explainModal');
  }

  function openModal(id) {
    document.getElementById(id).classList.remove('hidden');
    if (id === 'settingsModal') {
      document.getElementById('apiKeyInput').value = state.apiKey;
      document.getElementById('modelSelect').value = state.model;
      const ttsModeSel = document.getElementById('ttsModeSelect');
      if (ttsModeSel) ttsModeSel.value = state.ttsMode || 'auto';
      document.querySelectorAll('input[name="gradingMode"]').forEach((r) => {
        r.checked = r.value === state.gradingMode;
      });
    }
    if (id === 'cutoffModal') renderCutoffModal();
  }

  function closeModal(id) {
    document.getElementById(id).classList.add('hidden');
    if (id === 'explainModal') stopSpeaking();
  }

  async function testGeminiKey() {
    const key = document.getElementById('apiKeyInput').value.trim();
    const selectedModel = document.getElementById('modelSelect').value;
    if (!key) {
      showStatus('apiTestStatus', 'กรุณาวาง Gemini API Key ก่อนกดทดสอบครับ', 'err');
      return;
    }
    showStatus('apiTestStatus', 'กำลังค้นหารุ่น AI ล่าสุดที่ใช้ได้กับคีย์ของท่าน...', '');
    try {
      const res = await discoverWorkingModel(key, selectedModel);
      if (res.ok) {
        state.apiKey = key;
        state.resolvedModel = res.model;
        state.model = selectedModel === 'auto' ? 'auto' : res.model;
        const checkedRadio = document.querySelector('input[name="gradingMode"]:checked');
        const nextMode = checkedRadio && checkedRadio.value !== 'offline' ? checkedRadio.value : 'ai_fast';
        state.gradingMode = nextMode;
        localStorage.setItem(STORAGE_KEYS.apiKey, state.apiKey);
        localStorage.setItem(STORAGE_KEYS.model, state.model);
        localStorage.setItem(STORAGE_KEYS.gradingMode, nextMode);
        document.querySelectorAll('input[name="gradingMode"]').forEach((r) => {
          r.checked = r.value === nextMode;
        });
        updateModeBadge();
        showStatus('apiTestStatus', `✅ เชื่อมต่อสำเร็จ! บันทึกคีย์และเลือกรุ่น ${res.model} ให้อัตโนมัติแล้ว พร้อมตรวจคำตอบครับ`, 'ok');
      } else {
        showStatus('apiTestStatus', `❌ เชื่อมต่อไม่สำเร็จ (${res.message || 'HTTP ' + res.status}) — ตรวจสอบคีย์หรืออินเทอร์เน็ต`, 'err');
      }
    } catch (err) {
      showStatus('apiTestStatus', `❌ เชื่อมต่อไม่สำเร็จ (${err.message}) — ตรวจสอบอินเทอร์เน็ต`, 'err');
    }
  }

  // ==================== INIT EVENTS ====================
  function init() {
    // Service worker & install prompt
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      state.deferredInstallPrompt = e;
      document.getElementById('btnInstallApp').classList.remove('hidden');
    });
    document.getElementById('btnInstallApp').addEventListener('click', async () => {
      if (!state.deferredInstallPrompt) return;
      state.deferredInstallPrompt.prompt();
      await state.deferredInstallPrompt.userChoice;
      state.deferredInstallPrompt = null;
      document.getElementById('btnInstallApp').classList.add('hidden');
    });

    // Topbar actions
    document.getElementById('btnOpenCutoff').addEventListener('click', () => openModal('cutoffModal'));
    document.getElementById('btnOpenSettings').addEventListener('click', () => openModal('settingsModal'));
    document.getElementById('btnModeBadge').addEventListener('click', () => {
      const order = ['ai_fast', 'ai', 'offline'];
      const curIdx = order.indexOf(state.gradingMode);
      state.gradingMode = order[(curIdx + 1) % order.length];
      localStorage.setItem(STORAGE_KEYS.gradingMode, state.gradingMode);
      updateModeBadge();
      if ((state.gradingMode === 'ai' || state.gradingMode === 'ai_fast') && !state.apiKey) openModal('settingsModal');
    });
    const cancelLoadBtn = document.getElementById('btnCancelLoading');
    if (cancelLoadBtn) {
      cancelLoadBtn.addEventListener('click', () => {
        if (state.activeAbortCtrl) {
          try { state.activeAbortCtrl.abort('user'); } catch {}
          state.activeAbortCtrl = null;
        }
        hideLoading();
      });
    }

    // Modal close buttons & backdrop click
    document.querySelectorAll('.btn-close-modal').forEach((b) => {
      b.addEventListener('click', () => closeModal(b.dataset.close));
    });
    document.querySelectorAll('.modal-backdrop').forEach((bd) => {
      bd.addEventListener('click', (e) => {
        if (e.target === bd) {
          bd.classList.add('hidden');
          if (bd.id === 'explainModal') stopSpeaking();
        }
      });
    });

    // Settings
    document.getElementById('btnToggleKey').addEventListener('click', () => {
      const inp = document.getElementById('apiKeyInput');
      inp.type = inp.type === 'password' ? 'text' : 'password';
    });
    document.getElementById('btnSaveSettings').addEventListener('click', () => {
      state.apiKey = document.getElementById('apiKeyInput').value.trim();
      state.model = document.getElementById('modelSelect').value;
      const ttsModeSel = document.getElementById('ttsModeSelect');
      if (ttsModeSel) state.ttsMode = ttsModeSel.value || 'auto';
      const checked = document.querySelector('input[name="gradingMode"]:checked');
      state.gradingMode = checked ? checked.value : (state.apiKey ? 'ai' : 'offline');
      localStorage.setItem(STORAGE_KEYS.apiKey, state.apiKey);
      localStorage.setItem(STORAGE_KEYS.model, state.model);
      localStorage.setItem(STORAGE_KEYS.ttsMode, state.ttsMode);
      localStorage.setItem(STORAGE_KEYS.gradingMode, state.gradingMode);
      updateModeBadge();
      showStatus('apiTestStatus', '✅ บันทึกการตั้งค่าเรียบร้อยแล้ว', 'ok');
      setTimeout(() => closeModal('settingsModal'), 600);
    });
    document.getElementById('ttsModeSelect')?.addEventListener('change', (e) => {
      state.ttsMode = e.target.value || 'auto';
      localStorage.setItem(STORAGE_KEYS.ttsMode, state.ttsMode);
    });
    document.getElementById('btnTestTts')?.addEventListener('click', () => {
      const thaiVoices = loadTtsVoices().filter((v) => /^th([-_]|$)/i.test(v?.lang || '') || /thai|ไทย|premwadee|niwat|pattara|kanya/i.test(v?.name || ''));
      const modeLabel = state.ttsMode === 'online'
        ? 'เสียงไทยออนไลน์'
        : state.ttsMode === 'device'
          ? 'เสียงในเครื่องเท่านั้น'
          : (thaiVoices.length ? 'อัตโนมัติ (ใช้เสียงในเครื่องก่อน)' : 'อัตโนมัติ (สลับเป็นเสียงไทยออนไลน์ทันที)');
      showStatus('ttsTestStatus', `🔊 กำลังทดสอบ: ${modeLabel} • พบเสียงภาษาไทยในเครื่อง ${thaiVoices.length} เสียง`, 'ok');
      speakText('ทดสอบเสียงอ่านภาษาไทย ป.พ.พ. มาตรา 1435 การหมั้นจะทำได้ต่อเมื่อบุคคลทั้งสองฝ่ายมีอายุสิบเจ็ดปีบริบูรณ์แล้ว');
    });
    document.getElementById('btnTtsToastStop')?.addEventListener('click', stopSpeaking);
    document.getElementById('ttsRate')?.addEventListener('change', () => {
      if (state.ttsAudio && !state.ttsAudio.paused) {
        try { state.ttsAudio.playbackRate = getTtsRate(); } catch {}
      }
    });
    document.getElementById('btnTestApi').addEventListener('click', testGeminiKey);

    // Export / Import
    document.getElementById('btnExportData').addEventListener('click', () => {
      const payload = {
        exportedAt: new Date().toISOString(),
        customCases: state.customCases,
        customStatutes: state.customStatutes,
        mastery: state.mastery,
        history: state.history
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'law-oral-trainer-backup.json';
      a.click();
      URL.revokeObjectURL(url);
    });
    document.getElementById('importDataInput').addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const data = JSON.parse(String(reader.result || '{}'));
          if (Array.isArray(data.customCases)) state.customCases = data.customCases;
          if (Array.isArray(data.customStatutes)) state.customStatutes = data.customStatutes;
          if (data.mastery) state.mastery = data.mastery;
          if (Array.isArray(data.history)) state.history = data.history;
          saveJSON(STORAGE_KEYS.customCases, state.customCases);
          saveJSON(STORAGE_KEYS.customStatutes, state.customStatutes);
          saveJSON(STORAGE_KEYS.mastery, state.mastery);
          saveJSON(STORAGE_KEYS.history, state.history);
          alert('นำเข้าข้อมูลเรียบร้อยแล้วครับ');
          renderManageView();
        } catch {
          alert('ไฟล์ JSON ไม่ถูกต้องครับ');
        }
      };
      reader.readAsText(file);
    });

    // Subject filter pills
    document.querySelectorAll('.subject-pill').forEach((pill) => {
      pill.addEventListener('click', () => {
        state.subjectFilter = pill.dataset.subject;
        state.selectedRapidIndex = 0;
        const rtf = document.getElementById('recallTagFilter');
        if (rtf) rtf.value = 'all';
        syncTermAndSubjectPills();
        if (state.mode === 'palace') renderPalaceView();
        if (state.mode === 'recall') renderRecallView();
        if (state.mode === 'radar') renderRadarView();
        if (state.mode === 'exam') renderExamView();
      });
    });

    // Mode tabs
    document.querySelectorAll('.mode-tab').forEach((tab) => {
      tab.addEventListener('click', () => switchMode(tab.dataset.mode));
    });

    // Mode 0 (Memory Palace & Rapid Trigger) controls
    document.querySelectorAll('.submode-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.palaceSubMode = btn.dataset.palaceSub;
        document.getElementById('palaceResult').innerHTML = '';
        renderPalaceView();
      });
    });
    document.getElementById('palaceSelect').addEventListener('change', (e) => {
      state.selectedPalaceId = e.target.value;
      state.palaceStationStatus = {};
      document.getElementById('palaceResult').innerHTML = '';
      renderPalaceView();
    });
    document.getElementById('btnToggleBlind').addEventListener('click', () => {
      state.palaceBlindMode = !state.palaceBlindMode;
      renderPalaceView();
    });
    document.getElementById('chkShowCue').addEventListener('change', (e) => {
      state.palaceShowCue = e.target.checked;
      renderPalaceStations(findPalaceById(state.selectedPalaceId));
    });
    document.getElementById('btnTourTTS').addEventListener('click', () => {
      const p = findPalaceById(state.selectedPalaceId);
      const script = p.stations.map((s) =>
        `จุดที่ ${s.index + 1} ${getSpotName(p.id, s)} ภาพจำคือ ${s.cue} ตรงกับ ${formatSectionLong(s.section)} ${s.shortRule}`
      ).join(' ... ');
      speakText(script);
    });
    document.getElementById('btnBrainDumpTimer').addEventListener('click', toggleBrainDumpTimer);

    document.getElementById('rapidSelect').addEventListener('change', (e) => {
      state.selectedRapidIndex = parseInt(e.target.value, 10) || 0;
      renderPalaceView();
    });
    document.getElementById('btnRapidPrev').addEventListener('click', () => {
      const list = getFilteredRapids();
      if (list.length) {
        state.selectedRapidIndex = (state.selectedRapidIndex - 1 + list.length) % list.length;
        renderPalaceView();
      }
    });
    document.getElementById('btnRapidNext').addEventListener('click', () => {
      const list = getFilteredRapids();
      if (list.length) {
        state.selectedRapidIndex = (state.selectedRapidIndex + 1) % list.length;
        renderPalaceView();
      }
    });
    document.getElementById('btnRapidShuffle').addEventListener('click', () => {
      const list = getFilteredRapids();
      if (list.length > 1) {
        let next = Math.floor(Math.random() * list.length);
        if (next === state.selectedRapidIndex) next = (next + 1) % list.length;
        state.selectedRapidIndex = next;
        renderPalaceView();
      }
    });

    // Mode 1 controls
    document.getElementById('btnExplainStatute')?.addEventListener('click', () => {
      openExplainModal(findStatuteById(state.selectedStatuteId));
    });
    document.getElementById('recallTagFilter').addEventListener('change', renderRecallView);
    document.getElementById('recallSelect').addEventListener('change', (e) => {
      state.selectedStatuteId = e.target.value;
      renderRecallView();
    });
    document.getElementById('btnRecallPrev').addEventListener('click', () => {
      const list = getFilteredStatutes();
      const idx = list.findIndex((s) => s.id === state.selectedStatuteId);
      if (list.length) {
        state.selectedStatuteId = list[(idx - 1 + list.length) % list.length].id;
        renderRecallView();
      }
    });
    document.getElementById('btnRecallNext').addEventListener('click', () => {
      const list = getFilteredStatutes();
      const idx = list.findIndex((s) => s.id === state.selectedStatuteId);
      if (list.length) {
        state.selectedStatuteId = list[(idx + 1) % list.length].id;
        renderRecallView();
      }
    });
    document.getElementById('btnRecallShuffle').addEventListener('click', () => {
      const list = getFilteredStatutes();
      if (list.length > 1) {
        const others = list.filter((s) => s.id !== state.selectedStatuteId);
        state.selectedStatuteId = others[Math.floor(Math.random() * others.length)].id;
        renderRecallView();
      }
    });

    // Mode 2 & 3 selectors
    document.getElementById('radarCaseSelect').addEventListener('change', (e) => {
      state.selectedRadarCaseId = e.target.value;
      state.radarChecked = false;
      state.radarSelectedCardId = null;
      state.radarHintMsg = '';
      renderRadarView();
    });
    document.getElementById('btnRadarCheck')?.addEventListener('click', () => {
      const cs = findCaseById(state.selectedRadarCaseId);
      if (!cs) return;
      state.radarShowAllTags = false;
      state.radarChecked = true;
      state.radarSelectedCardId = null;
      state.radarHintMsg = '';
      renderRadarAnnotatedPrompt(cs);
      document.getElementById('radarMatchFeedback')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
    document.getElementById('btnRadarDecoys')?.addEventListener('click', () => {
      state.radarDecoyMode = !state.radarDecoyMode;
      state.radarChecked = false;
      state.radarSelectedCardId = null;
      state.radarHintMsg = '';
      renderRadarAnnotatedPrompt(findCaseById(state.selectedRadarCaseId));
    });
    document.getElementById('btnRadarReset')?.addEventListener('click', () => {
      resetRadarPlacements(findCaseById(state.selectedRadarCaseId));
    });
    document.getElementById('btnToggleTriggerTags').addEventListener('click', () => {
      state.radarShowAllTags = !state.radarShowAllTags;
      state.radarSelectedCardId = null;
      state.radarHintMsg = '';
      renderRadarAnnotatedPrompt(findCaseById(state.selectedRadarCaseId));
    });
    document.getElementById('btnResetScratchChecks').addEventListener('click', () => {
      const cs = findCaseById(state.selectedExamCaseId);
      if (cs) {
        state.examCheckedStatutes[cs.id] = {};
        renderExamScratchChecklist(cs);
      }
    });
    document.getElementById('examCaseSelect').addEventListener('change', (e) => {
      state.selectedExamCaseId = e.target.value;
      state.examScope = 'full';
      state.retryFocusItems = null;
      renderExamView();
    });
    document.getElementById('examScopeSelect').addEventListener('change', (e) => {
      state.examScope = e.target.value;
      renderExamScratchChecklist(findCaseById(state.selectedExamCaseId));
    });
    document.getElementById('btnCancelRetry').addEventListener('click', () => {
      state.retryFocusItems = null;
      renderRetryBanner();
    });

    // TTS buttons (clean prompt on radarPromptText so injected trigger badges are never read aloud)
    document.querySelectorAll('[data-tts-target]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.dataset.ttsTarget === 'radarPromptText') {
          const cs = findCaseById(state.selectedRadarCaseId);
          if (cs) speakText(cs.prompt);
          return;
        }
        const el = document.getElementById(btn.dataset.ttsTarget);
        if (el) speakText(el.textContent);
      });
    });
    document.querySelectorAll('.btn-tts-stop').forEach((btn) => {
      btn.addEventListener('click', stopSpeaking);
    });

    // Scratchpads
    setupScratchpad('radarPad');
    setupScratchpad('examPad');
    document.querySelectorAll('.btn-clear-pad').forEach((btn) => {
      btn.addEventListener('click', () => {
        const c = document.getElementById(btn.dataset.pad);
        if (c) c.getContext('2d').clearRect(0, 0, c.width, c.height);
      });
    });
    document.querySelectorAll('.btn-pen-color').forEach((btn) => {
      btn.addEventListener('click', () => {
        const body = btn.closest('.scratchpad-body');
        const c = body?.querySelector('canvas');
        if (c) c.getContext('2d').strokeStyle = btn.dataset.color;
        body?.querySelectorAll('.btn-pen-color').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
      });
    });

    // Mode 4 actions
    document.querySelectorAll('#twistPresets .preset-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        document.getElementById('twistInstruction').value = chip.dataset.twist;
      });
    });
    document.getElementById('btnGenerateTwist').addEventListener('click', generateTwistCase);
    document.getElementById('btnAddCaseAI').addEventListener('click', addCaseWithAI);
    document.getElementById('btnAddCaseManual').addEventListener('click', () => {
      const c = buildManualCaseFromForm();
      if (!c) return;
      state.customCases.unshift(c);
      saveJSON(STORAGE_KEYS.customCases, state.customCases);
      showStatus('addCaseStatus', `✅ บันทึกโจทย์ "${c.title}" ลงคลังเรียบร้อยแล้ว`, 'ok');
      renderManageView();
    });
    bindDictationButtons();

    // Preload TTS voices for Chrome Android
    if ('speechSynthesis' in window) {
      loadTtsVoices();
      window.speechSynthesis.onvoiceschanged = loadTtsVoices;
    }

    // Initial render
    syncTermAndSubjectPills();
    updateModeBadge();
    renderPalaceView();
    updateStatsChip();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
