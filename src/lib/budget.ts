import type { BudgetData, CategoryBudget, Currency, Transaction } from '../types';
import { config } from '../config';
import { makeClassifier, makeConverter } from './allin';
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
  /** Set when the limit is for one subcategory of the category. */
  subcategory: string | null;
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
  /** Spending that some limit covers. Uncovered spending is NOT in it. */
  totalSpent: number;
  /** Spending no limit covers, shown apart and never judged. */
  unlimitedSpent: number;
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

  const norm = (x: string) => x.trim().toLowerCase();
  const categoryOf = (t: Transaction) => t.category || config.fallbackLabels.category;
  const subcategoryOf = (t: Transaction) => t.subcategory || config.fallbackLabels.subcategory;
  // A return subtracts, so a purchase and its refund cancel out.
  const amountOf = (t: Transaction) => (t.type === 'ExpenseReturn' ? -Math.abs(t.amount) : Math.abs(t.amount));

  interface Acc { spent: number; entries: number; returns: number; subs: Map<string, number>; occasions: Map<string, number>; byMonth: Map<string, number> }
  const newAcc = (): Acc => ({ spent: 0, entries: 0, returns: 0, subs: new Map(), occasions: new Map(), byMonth: new Map() });
  const addTo = (acc: Acc, t: Transaction) => {
    const amount = amountOf(t);
    acc.spent += amount;
    const mk = keyOfDate(t.date);
    acc.byMonth.set(mk, (acc.byMonth.get(mk) ?? 0) + amount);
    const occasion = cls?.occasionOf(t);
    if (occasion) acc.occasions.set(occasion, (acc.occasions.get(occasion) ?? 0) + amount);
    acc.entries += 1;
    if (t.type === 'ExpenseReturn') acc.returns += 1;
    const sub = subcategoryOf(t);
    acc.subs.set(sub, (acc.subs.get(sub) ?? 0) + amount);
  };

  // A limit is for a whole category, or for one subcategory of it (eating
  // out). A row counts towards every limit it matches.
  const limits = (data?.budgets ?? []).filter((b) => b.currency === currency);
  const matches = (b: CategoryBudget, t: Transaction) =>
    norm(b.category) === norm(categoryOf(t)) &&
    (b.subcategory === null || norm(b.subcategory) === norm(subcategoryOf(t)));

  const perLimit = limits.map(() => newAcc());
  // What no limit covers, by category: listed, never judged.
  const unlimitedByCategory = new Map<string, Acc>();
  let limitedSpent = 0;
  let limitedEntries = 0;
  for (const t of inMonth) {
    let matched = false;
    limits.forEach((b, i) => {
      if (matches(b, t)) {
        addTo(perLimit[i], t);
        matched = true;
      }
    });
    if (matched) {
      limitedSpent += amountOf(t);
      limitedEntries += 1;
    } else {
      const c = categoryOf(t);
      if (!unlimitedByCategory.has(c)) unlimitedByCategory.set(c, newAcc());
      addTo(unlimitedByCategory.get(c)!, t);
    }
  }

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

  const committedFor = (category: string, subcategory: string | null) => {
    const c = committedByCategory.get(category);
    return c && (subcategory === null || norm(subcategory) === norm(c.subcategory)) ? c : null;
  };

  const rows: BudgetRow[] = limits.map((b, i) => {
    const acc = perLimit[i];
    const spent = acc.spent;
    const limit = b.monthlyLimit * monthCount;
    const remaining = limit - spent;
    const monthsOver = Array.from(acc.byMonth.values()).filter((v) => v > b.monthlyLimit).length;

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
      subcategory: b.subcategory,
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
      entries: acc.entries,
      hasReturns: acc.returns > 0,
      occasions: occasionsOf(acc),
      committedApart: committedFor(b.category, b.subcategory),
      // A subcategory limit is already one subcategory: nothing to split.
      subcategories: b.subcategory === null ? makeSubs(acc, spent) : [],
    };
  });

  // Spending no limit covers. Listed so it never disappears off the screen,
  // and counted in the monthly limit, but not judged here.
  const unlimited: BudgetRow[] = Array.from(unlimitedByCategory.entries())
    .map(([category, acc]) => ({
      category,
      subcategory: null,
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
      committedApart: committedFor(category, null),
      subcategories: makeSubs(acc, acc.spent),
    }))
    .sort((a, b) => b.spent - a.spent);

  // A subcategory limit inside a category that has its own limit is part of
  // it, so only count its limit once.
  const categoryLimited = new Set(limits.filter((b) => b.subcategory === null).map((b) => norm(b.category)));
  const totalLimit =
    limits
      .filter((b) => b.subcategory === null || !categoryLimited.has(norm(b.category)))
      .reduce((s, b) => s + b.monthlyLimit, 0) * monthCount;
  const unlimitedSpent = unlimited.reduce((s, r) => s + r.spent, 0);
  const left = totalLimit - limitedSpent;

  return {
    currency,
    monthCount,
    rows: [...rows, ...unlimited],
    totalLimit,
    totalSpent: limitedSpent,
    unlimitedSpent,
    left,
    entries: limitedEntries,
    hasLimits: limits.length > 0,
    isEmpty: limits.length === 0 && unlimitedByCategory.size === 0,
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

export interface MonthlyLimitSummary {
  home: Currency;
  /** As typed on Settings, for one month. */
  monthlyLimit: number;
  /** monthlyLimit × months. */
  limit: number;
  spent: number;
  left: number;
  monthCount: number;
  perMonth: number;
  /** Months of the period that went over the monthly limit on their own. */
  monthsOver: number;
  /** Part of `spent` that came from occasions, biggest first. */
  occasions: { name: string; amount: number }[];
  /** Categories left out, as written on Settings. */
  leavesOut: string[];
  /** Currencies with spending but no rate: not counted. */
  missingRates: Currency[];
  isCurrentMonth: boolean;
  daysRemaining: number;
  /** left ÷ days remaining, for the month still running. Null otherwise. */
  perDay: number | null;
}

/**
 * The one monthly limit from Settings: everything spent, in every currency,
 * counted in the home currency at the Settings rates. Leaves out the
 * categories named on Settings (fixed bills) and money paid from committed
 * savings. Occasions count, and are named.
 *
 * Null without a monthly limit or a home currency.
 */
export function summarizeMonthlyLimit(
  data: BudgetData | null,
  transactions: Transaction[],
  months: MonthRef[],
  today: Date = new Date()
): MonthlyLimitSummary | null {
  const monthlyLimit = data?.settings.monthlyLimit ?? null;
  const conv = data ? makeConverter(data.settings) : null;
  if (!data || monthlyLimit === null || !conv) return null;

  const cls = makeClassifier(data);
  const norm = (x: string) => x.trim().toLowerCase();
  const leavesOut = new Set(data.settings.monthlyLimitLeavesOut.map(norm));
  const monthKeys = new Set(months.map((m) => m.key));
  const monthCount = Math.max(1, months.length);

  let spent = 0;
  const byMonth = new Map<string, number>();
  const occasions = new Map<string, number>();
  const missing = new Set<Currency>();
  for (const t of transactions) {
    if (!isSpendCategory(t) || !monthKeys.has(keyOfDate(t.date))) continue;
    if (cls.kindOf(t) === 'committed') continue;
    if (leavesOut.has(norm(t.category || config.fallbackLabels.category))) continue;
    const raw = t.type === 'ExpenseReturn' ? -Math.abs(t.amount) : Math.abs(t.amount);
    const v = conv.toHome(raw, t.currency);
    if (v === null) {
      missing.add(t.currency);
      continue;
    }
    spent += v;
    const mk = keyOfDate(t.date);
    byMonth.set(mk, (byMonth.get(mk) ?? 0) + v);
    const occasion = cls.occasionOf(t);
    if (occasion) occasions.set(occasion, (occasions.get(occasion) ?? 0) + v);
  }

  const limit = monthlyLimit * monthCount;
  const left = limit - spent;
  const single = months.length === 1;
  const last = months[months.length - 1];
  const isCurrentMonth = monthKeys.has(keyOfDate(today));
  const daysInMonth = last ? new Date(last.year, last.month + 1, 0).getDate() : 30;
  const daysRemaining = single && isCurrentMonth ? daysInMonth - today.getDate() + 1 : 0;

  return {
    home: conv.home,
    monthlyLimit,
    limit,
    spent,
    left,
    monthCount,
    perMonth: spent / monthCount,
    monthsOver: Array.from(byMonth.values()).filter((v) => v > monthlyLimit).length,
    occasions: Array.from(occasions.entries())
      .filter(([, v]) => v > 0)
      .sort((a, b) => b[1] - a[1])
      .map(([name, amount]) => ({ name, amount })),
    leavesOut: data.settings.monthlyLimitLeavesOut,
    missingRates: Array.from(missing),
    isCurrentMonth,
    daysRemaining,
    perDay: daysRemaining > 0 ? left / daysRemaining : null,
  };
}
