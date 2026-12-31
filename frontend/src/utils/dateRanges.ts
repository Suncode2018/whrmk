export const MAX_HISTORY_RANGE_DAYS = 93;
const MAX_INCLUSIVE_SPAN_DAYS = 92; // ~3 calendar months (inclusive)

export interface DateRange {
  from: string;
  to: string;
}

export function formatIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function todayIsoLocal(): string {
  return formatIsoDate(new Date());
}

export function parseIsoDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map((n) => Number(n));
  return new Date(y || 2026, (m || 1) - 1, d || 1);
}

export function addDays(d: Date, days: number): Date {
  const next = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  next.setDate(next.getDate() + days);
  return next;
}

export function addMonthsClamped(d: Date, deltaMonths: number): Date {
  const targetYear = d.getFullYear();
  const targetMonth = d.getMonth() + deltaMonths;
  const first = new Date(targetYear, targetMonth, 1);
  const lastDay = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  return new Date(first.getFullYear(), first.getMonth(), Math.min(d.getDate(), lastDay));
}

export function getDefaultThreeMonthRange(anchorIso?: string): DateRange {
  const end = anchorIso ? parseIsoDate(anchorIso) : new Date();
  const start = addDays(addMonthsClamped(end, -3), 1);
  return { from: formatIsoDate(start), to: formatIsoDate(end) };
}

export function shiftThreeMonthRange(
  fromIso: string,
  _toIso: string,
  dir: -1 | 1,
  maxIso: string = todayIsoLocal()
): DateRange {
  if (dir === -1) {
    const newEnd = addDays(parseIsoDate(fromIso), -1);
    const newStart = addDays(addMonthsClamped(newEnd, -3), 1);
    return { from: formatIsoDate(newStart), to: formatIsoDate(newEnd) };
  }
  const curEnd = parseIsoDate(_toIso);
  const newStart = addDays(curEnd, 1);
  const rawEnd = addDays(addMonthsClamped(newStart, 3), -1);
  const maxDate = parseIsoDate(maxIso);
  const newEnd = rawEnd > maxDate ? maxDate : rawEnd;
  const clampedStart = newStart > newEnd ? addDays(addMonthsClamped(newEnd, -3), 1) : newStart;
  return { from: formatIsoDate(clampedStart), to: formatIsoDate(newEnd) };
}

export function clampThreeMonthRange(
  fromIso: string,
  toIso: string,
  changed: 'from' | 'to'
): { from: string; to: string; clamped: boolean } {
  let f = parseIsoDate(fromIso);
  let t = parseIsoDate(toIso);
  let clamped = false;

  if (f > t) {
    if (changed === 'from') t = f;
    else f = t;
    clamped = true;
  }

  const diffDays = Math.round((t.getTime() - f.getTime()) / 86_400_000);
  if (diffDays > MAX_INCLUSIVE_SPAN_DAYS) {
    if (changed === 'from') {
      t = addDays(f, MAX_INCLUSIVE_SPAN_DAYS);
    } else {
      f = addDays(t, -MAX_INCLUSIVE_SPAN_DAYS);
    }
    clamped = true;
  }

  return { from: formatIsoDate(f), to: formatIsoDate(t), clamped };
}

export function formatThaiShortRange(fromIso: string, toIso: string): string {
  const fmt = new Intl.DateTimeFormat('th-TH', {
    day: 'numeric',
    month: 'short',
    year: '2-digit',
  });
  return `${fmt.format(parseIsoDate(fromIso))} – ${fmt.format(parseIsoDate(toIso))}`;
}
