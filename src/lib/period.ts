import type { Transaction } from '../types';
import { formatDate } from './format';

/**
 * The period every screen looks at: a run of whole months, from `from` to
 * `to` (both 'YYYY-MM', inclusive), or null for the whole volume.
 *
 * It lives in FilterState as startDate/endDate (first day of the first month,
 * last moment of the last month), so anything that filters by date keeps
 * working; these helpers translate between the two.
 */
export interface Period {
  from: string;
  to: string;
}

export interface MonthRef {
  key: string;
  year: number;
  /** 0-11 */
  month: number;
}

export const keyOf = (year: number, month: number) =>
  `${year}-${String(month + 1).padStart(2, '0')}`;

export const keyOfDate = (d: Date) => keyOf(d.getFullYear(), d.getMonth());

export function parseKey(key: string): MonthRef {
  const [y, m] = key.split('-').map(Number);
  return { key, year: y, month: m - 1 };
}

/** The key `n` months after (or before, if negative) `key`. */
export function addMonths(key: string, n: number): string {
  const { year, month } = parseKey(key);
  const d = new Date(year, month + n, 1);
  return keyOfDate(d);
}

/** Every month from `from` to `to`, inclusive, oldest first. */
export function monthsIn(from: string, to: string): MonthRef[] {
  const out: MonthRef[] = [];
  for (let k = from; k <= to; k = addMonths(k, 1)) out.push(parseKey(k));
  return out;
}

export function periodLength(p: Period): number {
  const a = parseKey(p.from);
  const b = parseKey(p.to);
  return (b.year - a.year) * 12 + (b.month - a.month) + 1;
}

export function toDates(p: Period | null): { startDate: Date | null; endDate: Date | null } {
  if (!p) return { startDate: null, endDate: null };
  const a = parseKey(p.from);
  const b = parseKey(p.to);
  return {
    startDate: new Date(a.year, a.month, 1),
    endDate: new Date(b.year, b.month + 1, 0, 23, 59, 59, 999),
  };
}

export function fromDates(startDate: Date | null, endDate: Date | null): Period | null {
  if (!startDate) return null;
  return { from: keyOfDate(startDate), to: keyOfDate(endDate ?? startDate) };
}

/** The first and last month with any entry, or null for an empty workbook. */
export function dataSpan(transactions: Transaction[]): Period | null {
  let min: Date | null = null;
  let max: Date | null = null;
  for (const t of transactions) {
    if (!min || t.date < min) min = t.date;
    if (!max || t.date > max) max = t.date;
  }
  return min && max ? { from: keyOfDate(min), to: keyOfDate(max) } : null;
}

/** The months that have at least one entry. */
export function monthsWithData(transactions: Transaction[]): Set<string> {
  const s = new Set<string>();
  for (const t of transactions) s.add(keyOfDate(t.date));
  return s;
}

/**
 * The last `n` months, ending with the newest month that has entries (so a
 * workbook that stops in November doesn't open on an empty December).
 */
export function lastMonths(transactions: Transaction[], n: number): Period | null {
  const span = dataSpan(transactions);
  if (!span) return null;
  return { from: addMonths(span.to, -(n - 1)), to: span.to };
}

/** The same length of period, `dir` whole periods earlier or later. */
export function shiftPeriod(p: Period, dir: 1 | -1): Period {
  const n = periodLength(p) * dir;
  return { from: addMonths(p.from, n), to: addMonths(p.to, n) };
}

const monthName = (ref: MonthRef, opts: Intl.DateTimeFormatOptions) =>
  formatDate(new Date(ref.year, ref.month, 1), opts);

/**
 * "December 2025", "Oct – Dec 2025", "Nov 2024 – Feb 2025", "2025", or
 * "all months".
 */
export function describePeriod(p: Period | null): string {
  if (!p) return 'all months';
  const a = parseKey(p.from);
  const b = parseKey(p.to);
  if (p.from === p.to) return monthName(a, { month: 'long', year: 'numeric' });
  if (a.year === b.year && a.month === 0 && b.month === 11) return String(a.year);
  if (a.year === b.year) {
    return `${monthName(a, { month: 'short' })} – ${monthName(b, { month: 'short' })} ${a.year}`;
  }
  return `${monthName(a, { month: 'short', year: 'numeric' })} – ${monthName(b, { month: 'short', year: 'numeric' })}`;
}

export type Granularity = 'month' | 'quarter' | 'year';

/** Which column a month falls in at a given granularity. */
export function groupKey(key: string, g: Granularity): string {
  const { year, month } = parseKey(key);
  if (g === 'year') return String(year);
  if (g === 'quarter') return `${year}-Q${Math.floor(month / 3) + 1}`;
  return key;
}

/** How many months a whole group holds. */
export const groupSize = (g: Granularity) => (g === 'year' ? 12 : g === 'quarter' ? 3 : 1);
