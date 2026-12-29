export type ScanUnitCode = 'BASE' | 'BOX' | 'CTN' | 'PLT';

export interface ParsedScan {
  raw: string;
  normalized: string;
  kind: 'MULTI' | 'DOC' | 'SINGLE';
  code: string;
  sku?: string;
  docNo?: string;
  jobNo?: string;
  lot?: string;
  ana?: string;
  mfgDate?: string;
  expDate?: string;
  qty?: number;
  unit?: ScanUnitCode;
}

const MAX_SCAN_LEN = 512;

// Thai Kedmanee layout -> ASCII QWERTY (handles PDA/PC stuck on Thai IME during barcode scan)
const THAI_TO_EN_MAP: Record<string, string> = {
  // Unshifted number row
  'ๅ': '1',
  '/': '2',
  '-': '3',
  'ภ': '4',
  'ถ': '5',
  'ุ': '6',
  'ึ': '7',
  'ค': '8',
  'ต': '9',
  'จ': '0',
  'ข': '-',
  'ช': '=',
  // Shifted number row
  '๑': '@',
  '๒': '#',
  '๓': '$',
  '๔': '%',
  'ู': '^',
  '฿': '&',
  '๕': '*',
  '๖': '(',
  '๗': ')',
  '๘': '_',
  '๙': '+',
  // Top letter row
  'ๆ': 'q',
  'ไ': 'w',
  'ำ': 'e',
  'พ': 'r',
  'ะ': 't',
  'ั': 'y',
  'ี': 'u',
  'ร': 'i',
  'น': 'o',
  'ย': 'p',
  'บ': '[',
  'ล': ']',
  'ฃ': '\\',
  // Shifted top letter row
  '๐': 'Q',
  '"': 'W',
  'ฎ': 'E',
  'ฑ': 'R',
  'ธ': 'T',
  'ํ': 'Y',
  '๊': 'U',
  'ณ': 'I',
  'ฯ': 'O',
  'ญ': 'P',
  'ฐ': '{',
  'ฅ': '|',
  // Home row
  'ฟ': 'a',
  'ห': 's',
  'ก': 'd',
  'ด': 'f',
  'เ': 'g',
  '้': 'h',
  '่': 'j',
  'า': 'k',
  'ส': 'l',
  'ว': ';',
  'ง': "'",
  // Shifted home row
  'ฤ': 'A',
  'ฆ': 'S',
  'ฏ': 'D',
  'โ': 'F',
  'ฌ': 'G',
  '็': 'H',
  '๋': 'J',
  'ษ': 'K',
  'ศ': 'L',
  'ซ': ':',
  // Bottom row
  'ผ': 'z',
  'ป': 'x',
  'แ': 'c',
  'อ': 'v',
  'ิ': 'b',
  'ื': 'n',
  'ท': 'm',
  'ม': ',',
  'ใ': '.',
  'ฝ': '/',
  // Shifted bottom row
  '(': 'Z',
  ')': 'X',
  'ฉ': 'C',
  'ฮ': 'V',
  'ฺ': 'B',
  '์': 'N',
  'ฒ': '<',
  'ฬ': '>',
  'ฦ': '?',
};

export function fixThaiKeyboardLayout(raw: string): string {
  if (!/[\u0E00-\u0E7F]/.test(raw)) return raw;
  let out = '';
  for (const ch of raw) {
    out += THAI_TO_EN_MAP[ch] ?? ch;
  }
  return out;
}

function normalizeIsoDate(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const s = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return undefined;
  const [y, m, d] = s.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return undefined;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  ) {
    return undefined;
  }
  return s;
}

function gs1DateToIso(yymmdd: string): string | undefined {
  if (!/^\d{6}$/.test(yymmdd)) return undefined;
  const yy = yymmdd.slice(0, 2);
  const mm = yymmdd.slice(2, 4);
  const dd = yymmdd.slice(4, 6);
  return normalizeIsoDate(`20${yy}-${mm}-${dd}`);
}

function normalizeScanQty(value: unknown): number | undefined {
  const num = typeof value === 'number' ? value : Number(String(value ?? '').trim());
  if (!Number.isFinite(num) || num <= 0 || num > 100_000_000) return undefined;
  return Math.round(num * 10000) / 10000;
}

function normalizeScanUnit(value: unknown): ScanUnitCode | undefined {
  if (typeof value !== 'string') return undefined;
  const u = value.trim().toUpperCase();
  if (!u) return undefined;
  if (['BASE', 'PCS', 'PC', 'EA', 'KG', 'G', 'L', 'ML', 'ชิ้น', 'ซอง', 'ขวด', 'หลอด'].includes(u)) {
    return 'BASE';
  }
  if (['BOX', 'BX', 'กล่อง'].includes(u)) return 'BOX';
  if (['CTN', 'CARTON', 'CASE', 'CS', 'ลัง'].includes(u)) return 'CTN';
  if (['PLT', 'PALLET', 'PAL', 'เลท', 'พาเลท'].includes(u)) return 'PLT';
  return undefined;
}

const KNOWN_KV_KEYS = new Set([
  'sku',
  'code',
  'barcode',
  'doc',
  'po',
  'mo',
  'rcv',
  'job',
  'job_no',
  'job_id',
  'order_no',
  'lot',
  'batch',
  'ana',
  'mfg',
  'mfg_date',
  'exp',
  'exp_date',
  'qty',
  'unit',
  'uom',
]);

function mapRecordToParsed(
  raw: string,
  normalized: string,
  record: Record<string, unknown>
): ParsedScan | null {
  const lowerMap: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(record)) {
    lowerMap[k.trim().toLowerCase()] = v;
  }
  const hasKnownKey = Object.keys(lowerMap).some((k) => KNOWN_KV_KEYS.has(k));
  if (!hasKnownKey) return null;

  const str = (keys: string[]): string | undefined => {
    for (const k of keys) {
      const v = lowerMap[k];
      if (v !== undefined && v !== null && String(v).trim() !== '') {
        return String(v).trim().slice(0, 120);
      }
    }
    return undefined;
  };

  const sku = str(['sku', 'code', 'barcode']);
  const docNo = str(['doc', 'rcv', 'po', 'mo']);
  const jobNo = str(['job', 'job_no', 'job_id', 'order_no']);
  const lot = str(['lot', 'batch']);
  const ana = str(['ana']);
  const mfgDate = normalizeIsoDate(str(['mfg', 'mfg_date']));
  const expDate = normalizeIsoDate(str(['exp', 'exp_date']));
  const qty = normalizeScanQty(lowerMap['qty']);
  const unit = normalizeScanUnit(str(['unit', 'uom']));
  const primary = sku || docNo || jobNo || normalized;

  return {
    raw,
    normalized,
    kind: 'MULTI',
    code: primary,
    sku,
    docNo,
    jobNo,
    lot,
    ana,
    mfgDate,
    expDate,
    qty,
    unit,
  };
}

export function parseScanPayload(rawInput: string): ParsedScan {
  const raw = rawInput.trim().slice(0, MAX_SCAN_LEN);
  const normalized = fixThaiKeyboardLayout(raw).trim();

  if (!normalized) {
    return { raw, normalized: '', kind: 'SINGLE', code: '' };
  }

  // 1. JSON object payload
  if (normalized.startsWith('{') && normalized.endsWith('}')) {
    try {
      const parsed = JSON.parse(normalized);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const mapped = mapRecordToParsed(raw, normalized, parsed as Record<string, unknown>);
        if (mapped) return mapped;
      }
    } catch {
      // Fall through to other formats
    }
  }

  // 2. Key-Value delimited by | or ;
  if (normalized.includes('=') && (normalized.includes('|') || normalized.includes(';'))) {
    const sep = normalized.includes('|') ? '|' : ';';
    const rec: Record<string, unknown> = {};
    for (const part of normalized.split(sep)) {
      const eqIdx = part.indexOf('=');
      if (eqIdx <= 0) continue;
      const k = part.slice(0, eqIdx).trim();
      const v = part.slice(eqIdx + 1).trim();
      if (k) rec[k] = v;
    }
    const mapped = mapRecordToParsed(raw, normalized, rec);
    if (mapped) return mapped;
  }

  // 3. GS1-128 parenthesized Application Identifiers e.g. (01)...(10)...(11)...(17)...(30)...
  if (/\((?:01|10|11|17|30|37)\)/.test(normalized)) {
    const aiRe = /\((\d{2,4})\)([^()]+)/g;
    let m: RegExpExecArray | null;
    let sku: string | undefined;
    let lot: string | undefined;
    let mfgDate: string | undefined;
    let expDate: string | undefined;
    let qty: number | undefined;
    while ((m = aiRe.exec(normalized)) !== null) {
      const ai = m[1];
      const val = m[2].trim();
      if (ai === '01' && val) sku = val.slice(0, 80);
      else if (ai === '10' && val) lot = val.slice(0, 80);
      else if (ai === '11') mfgDate = gs1DateToIso(val);
      else if (ai === '17') expDate = gs1DateToIso(val);
      else if (ai === '30' || ai === '37') qty = normalizeScanQty(val);
    }
    if (sku || lot || mfgDate || expDate || qty) {
      return {
        raw,
        normalized,
        kind: 'MULTI',
        code: sku || normalized,
        sku,
        lot,
        mfgDate,
        expDate,
        qty,
      };
    }
  }

  // 4. Document / Job prefix (RCV- / PO- / MO- / ORD- / JOB-)
  if (/^(RCV|PO|MO|ORD|JOB)-/i.test(normalized)) {
    const docUpper = normalized.toUpperCase();
    const isJob = /^(ORD|JOB)-/.test(docUpper);
    return {
      raw,
      normalized: docUpper,
      kind: 'DOC',
      code: docUpper,
      docNo: docUpper,
      ...(isJob ? { jobNo: docUpper } : {}),
    };
  }

  // 5. Single barcode / SKU / Bin Code
  return {
    raw,
    normalized,
    kind: 'SINGLE',
    code: normalized,
  };
}

let sharedAudioCtx: AudioContext | null = null;

export function playScanFeedback(level: 'ok' | 'warn' | 'error'): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      if (level === 'ok') navigator.vibrate(40);
      else if (level === 'warn') navigator.vibrate([50, 60, 50]);
      else navigator.vibrate([180, 70, 120]);
    }
  } catch {
    // Ignore vibration errors
  }

  try {
    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    if (!sharedAudioCtx) {
      sharedAudioCtx = new AudioCtx();
    }
    const ctx = sharedAudioCtx;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    const tone = (freq: number, startOffset: number, durSec: number, gainVal: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = level === 'error' ? 'sawtooth' : 'sine';
      osc.frequency.setValueAtTime(freq, ctx.currentTime + startOffset);
      gain.gain.setValueAtTime(gainVal, ctx.currentTime + startOffset);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + startOffset + durSec);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + startOffset);
      osc.stop(ctx.currentTime + startOffset + durSec);
    };

    if (level === 'ok') {
      tone(880, 0, 0.08, 0.08);
    } else if (level === 'warn') {
      tone(660, 0, 0.08, 0.08);
      tone(660, 0.13, 0.08, 0.08);
    } else {
      tone(220, 0, 0.24, 0.12);
    }
  } catch {
    // Ignore Web Audio errors on locked browsers
  }
}
