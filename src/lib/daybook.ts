import type { Currency, Transaction } from '../types';
import { config } from '../config';
import { spendAmount, type Classifier, type Converter } from './allin';

/**
 * The day book: every entry in date order, as it was written in the sheet.
 * Rows are shown as entered (a refund is its own row), so a refund pair is
 * marked with what the group nets to rather than silently merged.
 */

export type EntryKind = 'all' | 'expenses' | 'income' | 'returns' | 'transfers' | 'committed';

export interface DayBookFilter {
  kind: EntryKind;
  /** Empty for every account. */
  account: string;
  /** Null for no occasion filter. */
  occasion: string | null;
}

export function matchesKind(t: Transaction, kind: EntryKind): boolean {
  switch (kind) {
    case 'all': return true;
    case 'expenses': return t.type === 'Expense';
    case 'income': return t.type === 'Income';
    case 'returns': return t.type === 'ExpenseReturn';
    case 'transfers': return t.type === 'Transfer';
    case 'committed': return t.type === 'Committed';
  }
}

/** What to call an entry: its Description, else its vendor, subcategory or category. */
export function entryName(t: Transaction): string {
  return (
    t.description.trim() ||
    t.vendor.trim() ||
    t.subcategory.trim() ||
    t.category.trim() ||
    config.fallbackLabels.category
  );
}

export interface DayGroup {
  key: string;
  date: Date;
  entries: Transaction[];
}

/** Newest day first; entries within a day keep the sheet's order. */
export function groupByDay(transactions: Transaction[]): DayGroup[] {
  const days = new Map<string, DayGroup>();
  for (const t of transactions) {
    const key = `${t.date.getFullYear()}-${t.date.getMonth()}-${t.date.getDate()}`;
    if (!days.has(key)) days.set(key, { key, date: t.date, entries: [] });
    days.get(key)!.entries.push(t);
  }
  return Array.from(days.values()).sort((a, b) => b.date.getTime() - a.date.getTime());
}

/** Net of each GroupID across the whole sheet, per currency of the group. */
export function groupNets(transactions: Transaction[]): Map<string, number> {
  const nets = new Map<string, number>();
  for (const t of transactions) {
    if (!t.groupId) continue;
    nets.set(t.groupId, (nets.get(t.groupId) ?? 0) + t.amount);
  }
  return nets;
}

export interface OccasionSummary {
  name: string;
  first: Date;
  last: Date;
  entries: number;
  /** Spending per currency, positive. */
  byCurrency: Map<Currency, number>;
  /** All of it in home currency; null without Settings or with a missing rate. */
  homeTotal: number | null;
  /** Where it went, by subcategory, in home currency when possible. */
  bySubcategory: { subcategory: string; amount: number }[];
  /** True when bySubcategory is in home currency rather than mixed. */
  subcategoriesInHome: boolean;
}

/**
 * Every occasion in the sheet, newest first. Pass transactions netted by
 * resolveExpenseReturns so a returned purchase doesn't inflate the total.
 */
export function summarizeOccasions(
  transactions: Transaction[],
  cls: Classifier,
  conv: Converter | null
): OccasionSummary[] {
  const byName = new Map<string, Transaction[]>();
  for (const t of transactions) {
    const name = cls.occasionOf(t);
    if (!name || t.type === 'Transfer' || t.type === 'Committed') continue;
    if (!byName.has(name)) byName.set(name, []);
    byName.get(name)!.push(t);
  }

  const out: OccasionSummary[] = [];
  for (const [name, rows] of byName) {
    const byCurrency = new Map<Currency, number>();
    let first = rows[0].date;
    let last = rows[0].date;
    for (const t of rows) {
      if (t.date < first) first = t.date;
      if (t.date > last) last = t.date;
      const v = spendAmount(t);
      if (v !== 0) byCurrency.set(t.currency, (byCurrency.get(t.currency) ?? 0) + v);
    }

    let homeTotal: number | null = null;
    if (conv && Array.from(byCurrency.keys()).every((c) => conv.canConvert(c))) {
      homeTotal = 0;
      for (const [c, v] of byCurrency) homeTotal += conv.toHome(v, c)!;
    }
    const inHome = homeTotal !== null;
    const subs = new Map<string, number>();
    for (const t of rows) {
      const v = spendAmount(t);
      if (v === 0) continue;
      const amount = inHome ? conv!.toHome(v, t.currency)! : v;
      const sub = t.subcategory || config.fallbackLabels.subcategory;
      subs.set(sub, (subs.get(sub) ?? 0) + amount);
    }

    out.push({
      name,
      first,
      last,
      entries: rows.length,
      byCurrency,
      homeTotal,
      bySubcategory: Array.from(subs.entries())
        .filter(([, v]) => v > 0)
        .sort((a, b) => b[1] - a[1])
        .map(([subcategory, amount]) => ({ subcategory, amount })),
      subcategoriesInHome: inHome || byCurrency.size <= 1,
    });
  }
  return out.sort((a, b) => b.last.getTime() - a.last.getTime());
}
