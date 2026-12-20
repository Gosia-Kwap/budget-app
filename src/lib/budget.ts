import type { BudgetData, CategoryBudget, Currency, Transaction } from '../types';
import { config } from '../config';
import { makeClassifier } from './allin';
import { dataSpan, fromDates, keyOfDate, monthsIn, type MonthRef } from './period';

/**
 * The Budget screen's arithmetic, kept out of the components so it can be
 * checked on its own.
 *
 * Two rules carried over from the rest of the app: transfers are never
 * spending, and a refund nets against the purchase it belongs to (already
 * done upstream by resolveExpenseReturns, so amounts arrive correct here).
 *
 * Everything is scoped to ONE currency. This app does not convert between
 * currencies, so a limit in CHF can only be judged against CHF spending.
 */

export interface SubcategorySpend {
  subcategory: string;
  spent: number;
  /** Share of its category's spend, 0-100, for the small bar. */
  percentOfCategory: number;
}

/** Why a category is tinted the way it is. Drives colour and the note. */
export type BudgetTone = 'over' | 'offPace' | 'fixed' | 'onPace' | 'noLimit';

export interface BudgetRow {
  category: string;
  /**
   * The limit for the whole period: the monthly limit × the number of months.
   * Null when the category has spending but no limit set.
   */
  limit: number | null;
  /** The limit as typed on the Budgets tab, for one month. */
  monthlyLimit: number | null;
  /** spent ÷ months: what an average month of the period cost. */
  perMonth: number;
  /** How many months of the period went over the monthly limit on their own. */
  monthsOver: number;
  group: CategoryBudget['group'] | null;
  spent: number;
  /** limit − spent. Negative means over. Null without a limit. */
  remaining: number | null;
  /** Spend capped at 100% of the limit, for the bar width. */
  percentUsed: number;
  tone: BudgetTone;
  /** Plain-language reason, shown only when there is something to say. */
  note: string;
  /** How much the pace projects going over by, for the note. */
  projectedOverBy: number;
  entries: number;
  /** True when a refund was netted into this category — worth saying once. */
  hasReturns: boolean;
  /** Part of `spent` that came from occasions, by name, biggest first. */
  occasions: { name: string; amount: number }[];
  /**
   * Spending in this category paid from committed savings (tuition). It is
   * NOT in `spent`: money set aside for it doesn't come out of the limit.
   */
  committedApart: { subcategory: string; amount: number } | null;
  subcategories: SubcategorySpend[];
}

export interface BudgetSummary {
  currency: Currency;
  /** How many months the period covers; limits are multiplied by it. */
  monthCount: number;
  rows: BudgetRow[];
  totalLimit: number;
  totalSpent: number;
  /** totalLimit − totalSpent. Meaningless without limits; see hasLimits. */
  left: number;
  entries: number;
  hasLimits: boolean;
  /** True when there is neither a limit nor any spending to show. */
  isEmpty: boolean;
  /** Days still to come in the month, including today. 0 for a past month. */
  daysRemaining: number;
  /** How far through the month we are, 1-31. The whole month if it has ended. */
  dayOfMonth: number;
  daysInMonth: number;
  /** False when looking at a month that has already finished. */
  isCurrentMonth: boolean;
  /** left ÷ daysRemaining. Null for a past month, where it means nothing. */
  perDay: number | null;
}

/** Categories that describe movement, not spending. Never budgeted. */
function isSpendCategory(t: Transaction): boolean {
  return t.type === 'Expense' || t.type === 'ExpenseReturn';
}

/**
 * Which months the Budget screen is judging: the header's period, or every
 * month with entries when the period is "all".
 */
export function resolveBudgetMonths(
  transactions: Transaction[],
  startDate: Date | null,
  endDate: Date | null
): MonthRef[] {
  const p = fromDates(startDate, endDate) ?? dataSpan(transactions);
  if (!p) {
    const now = keyOfDate(new Date());
    return monthsIn(now, now);
  }
  return monthsIn(p.from, p.to);
}

/**
 * Builds everything the Budget screen needs for one currency and a run of
 * months. One month is judged at pace, as before. Several months are judged
 * twice: the total against the limits × months, and each month on its own
 * ("over in 1 of 3 months"), so a bulk buy that evens out still shows.
 *
 * `today` is injectable so the pace arithmetic is testable rather than
 * depending on the clock.
 */
export function summarizeBudget(
  data: BudgetData | null,
  transactions: Transaction[],
  currency: Currency,
  months: MonthRef[],
  today: Date = new Date()
): BudgetSummary {
  const cls = data ? makeClassifier(data) : null;
  const monthKeys = new Set(months.map((m) => m.key));
  const monthCount = Math.max(1, months.length);
  const single = months.length === 1;
  const { year, month } = months[months.length - 1] ?? { year: today.getFullYear(), month: today.getMonth() };
  const spendInMonth = transactions.filter(
    (t) => monthKeys.has(keyOfDate(t.date)) && t.currency === currency && isSpendCategory(t)
  );

  // Spending paid from committed savings stays out of the limits, but the
  // row says it was there.
  const committedByCategory = new Map<string, { subcategory: string; amount: number }>();
  const inMonth = spendInMonth.filter((t) => {
    const sub = cls?.committedFor(t);
    if (!sub) return true;
    const category = t.category || config.fallbackLabels.category;
    const amount = t.type === 'ExpenseReturn' ? -Math.abs(t.amount) : Math.abs(t.amount);
    const prev = committedByCategory.get(category);
    committedByCategory.set(category, { subcategory: sub, amount: (prev?.amount ?? 0) + amount });
    return false;
  });

  // Spend per category, with its subcategory split.
  interface Acc { spent: number; entries: number; returns: number; subs: Map<string, number>; occasions: Map<string, number>; byMonth: Map<string, number> }
  const byCategory = new Map<string, Acc>();
  for (const t of inMonth) {
    const category = t.category || config.fallbackLabels.category;
    const subcategory = t.subcategory || config.fallbackLabels.subcategory;
    // A return subtracts, so a purchase and its refund cancel out.
    const amount = t.type === 'ExpenseReturn' ? -Math.abs(t.amount) : Math.abs(t.amount);

    if (!byCategory.has(category)) {
      byCategory.set(category, { spent: 0, entries: 0, returns: 0, subs: new Map(), occasions: new Map(), byMonth: new Map() });
    }
    const acc = byCategory.get(category)!;
    acc.spent += amount;
    const mk = keyOfDate(t.date);
    acc.byMonth.set(mk, (acc.byMonth.get(mk) ?? 0) + amount);
    const occasion = cls?.occasionOf(t);
    if (occasion) acc.occasions.set(occasion, (acc.occasions.get(occasion) ?? 0) + amount);
    acc.entries += 1;
    if (t.type === 'ExpenseReturn') acc.returns += 1;
    acc.subs.set(subcategory, (acc.subs.get(subcategory) ?? 0) + amount);
  }

  const limits = (data?.budgets ?? []).filter((b) => b.currency === currency);
  const limited = new Set(limits.map((b) => b.category));

  const daysInMonth = new Date(year, month + 1, 0).getDate();
  // With several months, "current" means the period runs up to today.
  const isCurrentMonth = single
    ? today.getFullYear() === year && today.getMonth() === month
    : monthKeys.has(keyOfDate(today));
  const isFutureMonth =
    year > today.getFullYear() ||
    (year === today.getFullYear() && month > today.getMonth());
  // A finished month is judged whole; the one in progress is judged at pace.
  const dayOfMonth = isCurrentMonth && single ? today.getDate() : isFutureMonth ? 0 : daysInMonth;
  const daysRemaining = isCurrentMonth && single ? daysInMonth - dayOfMonth + 1 : 0;

  const occasionsOf = (acc: Acc | undefined) =>
    Array.from(acc?.occasions ?? [])
      .filter(([, amount]) => amount > 0)
      .sort((a, b) => b[1] - a[1])
      .map(([name, amount]) => ({ name, amount }));

  const makeSubs = (acc: Acc | undefined, spent: number): SubcategorySpend[] =>
    Array.from(acc?.subs ?? [])
      .sort((a, b) => b[1] - a[1])
      .map(([subcategory, value]) => ({
        subcategory,
        spent: value,
        percentOfCategory: spent > 0 ? Math.max(0, (value / spent) * 100) : 0,
      }));

  const rows: BudgetRow[] = limits.map((b) => {
    const acc = byCategory.get(b.category);
    const spent = acc?.spent ?? 0;
    const limit = b.monthlyLimit * monthCount;
    const remaining = limit - spent;
    const monthsOver = Array.from(acc?.byMonth.values() ?? []).filter((v) => v > b.monthlyLimit).length;

    // Projection, for one month only: a fixed bill is already its whole
    // month, so it is judged as-is. A variable category is scaled up to what
    // this pace implies.
    const projected =
      !single || b.group === 'fixed' || dayOfMonth === 0
        ? spent
        : (spent / dayOfMonth) * daysInMonth;

    let tone: BudgetTone;
    let note = '';
    if (spent > limit) {
      tone = 'over';
      note = single ? 'over the limit' : `over the limit · ${monthsOver} of ${monthCount} months over`;
    } else if (b.group === 'fixed') {
      tone = 'fixed';
    } else if (!single && monthsOver > 0) {
      // Within the limits overall, but some month went over on its own.
      tone = 'offPace';
      note = `over in ${monthsOver} of ${monthCount} months`;
    } else if (single && isCurrentMonth && projected > limit) {
      tone = 'offPace';
    } else {
      tone = 'onPace';
    }

    return {
      category: b.category,
      limit,
      monthlyLimit: b.monthlyLimit,
      perMonth: spent / monthCount,
      monthsOver,
      group: b.group,
      spent,
      remaining,
      percentUsed: limit > 0 ? Math.min(100, (spent / limit) * 100) : 0,
      tone,
      note,
      projectedOverBy: tone === 'offPace' && single ? projected - limit : 0,
      entries: acc?.entries ?? 0,
      hasReturns: (acc?.returns ?? 0) > 0,
      occasions: occasionsOf(acc),
      committedApart: committedByCategory.get(b.category) ?? null,
      subcategories: makeSubs(acc, spent),
    };
  });

  // Categories you spent in but never set a limit for. They belong in the
  // same table — otherwise spending quietly disappears off the screen.
  const unlimited: BudgetRow[] = Array.from(byCategory.entries())
    .filter(([category]) => !limited.has(category))
    .map(([category, acc]) => ({
      category,
      limit: null,
      monthlyLimit: null,
      perMonth: acc.spent / monthCount,
      monthsOver: 0,
      group: null,
      spent: acc.spent,
      remaining: null,
      percentUsed: 0,
      tone: 'noLimit' as const,
      note: '',
      projectedOverBy: 0,
      entries: acc.entries,
      hasReturns: acc.returns > 0,
      occasions: occasionsOf(acc),
      committedApart: committedByCategory.get(category) ?? null,
      subcategories: makeSubs(acc, acc.spent),
    }))
    .sort((a, b) => b.spent - a.spent);

  const totalLimit = limits.reduce((s, b) => s + b.monthlyLimit, 0) * monthCount;
  const totalSpent = Array.from(byCategory.values()).reduce((s, a) => s + a.spent, 0);
  const entries = Array.from(byCategory.values()).reduce((s, a) => s + a.entries, 0);
  const left = totalLimit - totalSpent;

  return {
    currency,
    monthCount,
    rows: [...rows, ...unlimited],
    totalLimit,
    totalSpent,
    left,
    entries,
    hasLimits: limits.length > 0,
    isEmpty: limits.length === 0 && byCategory.size === 0,
    daysRemaining,
    dayOfMonth,
    daysInMonth,
    isCurrentMonth,
    perDay: single && isCurrentMonth && daysRemaining > 0 ? left / daysRemaining : null,
  };
}

/** Every currency in the workbook that has either limits or spending. */
export function budgetCurrencies(data: BudgetData | null): Currency[] {
  if (!data) return [];
  const seen: Currency[] = [];
  const add = (c: Currency) => {
    if (c && !seen.includes(c)) seen.push(c);
  };
  for (const b of data.budgets) add(b.currency);
  for (const t of data.transactions) add(t.currency);
  return seen;
}
