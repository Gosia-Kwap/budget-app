import type { BudgetData, Currency, Transaction, WorkbookSettings } from '../types';

/**
 * Everything that sorts spending into "what I live on" and the rest, and adds
 * currencies together.
 *
 * Three kinds of spending:
 *
 *   regular    everyday life. An empty Context, or one that names a default
 *              context from Settings (e.g. "Switzerland"), so rows filled in
 *              before Context meant occasions still count as regular.
 *   occasion   anything else typed in Context: a move, a visit, a trip.
 *              Counted in what you lived on, left out of averages.
 *   committed  spending in a subcategory that money has been committed for
 *              with a Committed row on Data (tuition, a loan). Kept out of
 *              what you lived on and out of averages, shown on its own line.
 *
 * Conversion uses only the rates typed into the Settings tab. Nothing is
 * looked up, so every number can be traced back to the workbook.
 */

export type SpendKind = 'regular' | 'occasion' | 'committed';

/** What a row of spending counts as. Positive = money spent. */
export function spendAmount(t: Transaction): number {
  if (t.type === 'Expense') return Math.abs(t.amount);
  if (t.type === 'ExpenseReturn') return -Math.abs(t.amount);
  return 0;
}

export function isSpend(t: Transaction): boolean {
  return t.type === 'Expense' || t.type === 'ExpenseReturn';
}

const norm = (s: string) => s.trim().toLowerCase();

export interface Classifier {
  /** The context a row belongs to, with the currency default filled in. */
  contextOf(t: Transaction): string;
  /** The occasion's name, or null for regular life. */
  occasionOf(t: Transaction): string | null;
  /** The subcategory a commitment is for, as written on its Committed rows, or null. */
  committedFor(t: Transaction): string | null;
  kindOf(t: Transaction): SpendKind;
  /** Every subcategory with money committed for it, as first written. */
  committedSubcategories: string[];
}

export function makeClassifier(data: Pick<BudgetData, 'transactions' | 'settings'>): Classifier {
  const defaults = data.settings.defaultContexts;
  const defaultNames = new Set(Object.values(defaults).map(norm));

  const committed = new Map<string, string>();
  for (const t of data.transactions) {
    if (t.type !== 'Committed' || !t.subcategory.trim()) continue;
    const k = norm(t.subcategory);
    if (!committed.has(k)) committed.set(k, t.subcategory.trim());
  }

  const occasionOf = (t: Transaction): string | null => {
    const c = t.context.trim();
    if (!c || defaultNames.has(norm(c))) return null;
    return c;
  };
  const committedFor = (t: Transaction): string | null =>
    committed.get(norm(t.subcategory)) ?? null;

  return {
    contextOf: (t) => t.context.trim() || defaults[t.currency] || '',
    occasionOf,
    committedFor,
    kindOf: (t) => (committedFor(t) ? 'committed' : occasionOf(t) ? 'occasion' : 'regular'),
    committedSubcategories: Array.from(committed.values()),
  };
}

/** Converts into the home currency with the workbook's own rates. */
export interface Converter {
  home: Currency;
  /** Null when this currency has no rate in Settings. */
  toHome(amount: number, currency: Currency): number | null;
  canConvert(currency: Currency): boolean;
}

/**
 * Null unless Settings names a home currency. Currencies without a rate stay
 * unconvertible; callers say so rather than guessing.
 */
export function makeConverter(settings: WorkbookSettings): Converter | null {
  const home = settings.homeCurrency;
  if (!home) return null;
  const rateOf = (c: Currency) => (c === home ? 1 : settings.rates[c]);
  return {
    home,
    toHome: (amount, c) => {
      const r = rateOf(c);
      return r === undefined ? null : amount * r;
    },
    canConvert: (c) => rateOf(c) !== undefined,
  };
}

/** Adds up a per-currency map in home currency, skipping (and reporting) gaps. */
export function sumInHome(
  amounts: Map<Currency, number>,
  conv: Converter
): { total: number; missing: Currency[] } {
  let total = 0;
  const missing: Currency[] = [];
  for (const [c, v] of amounts) {
    const h = conv.toHome(v, c);
    if (h === null) {
      if (v !== 0) missing.push(c);
    } else total += h;
  }
  return { total, missing };
}

export interface AllInSummary {
  earned: number;
  /** Regular + occasions: what you lived on. Committed spending is not in it. */
  livedOn: number;
  regular: number;
  /** Regular spending by context (Switzerland, Austria …), biggest first. */
  regularByContext: { context: string; amount: number }[];
  occasions: { name: string; amount: number }[];
  occasionsTotal: number;
  /** Spending paid from committed money, by subcategory. */
  committed: { subcategory: string; amount: number }[];
  committedTotal: number;
  /** Committed rows in the period: money newly put aside, in its own currency. */
  setAside: { subcategory: string; currency: Currency; amount: number }[];
  kept: number;
  /** Currencies with money in the period but no rate in Settings. */
  missingRates: Currency[];
  /** True when nothing in the period was in a currency other than home. */
  allHome: boolean;
}

/**
 * Earned / lived on / kept for a set of transactions, in home currency.
 * Pass transactions already netted by resolveExpenseReturns.
 */
export function summarizeAllIn(
  transactions: Transaction[],
  cls: Classifier,
  conv: Converter
): AllInSummary {
  const byContext = new Map<string, number>();
  const occasions = new Map<string, number>();
  const committed = new Map<string, number>();
  const missing = new Set<Currency>();
  let earned = 0;
  let allHome = true;

  const setAside = new Map<string, { subcategory: string; currency: Currency; amount: number }>();

  for (const t of transactions) {
    if (t.type === 'Committed') {
      const sub = t.subcategory.trim() || 'unnamed';
      const k = `${norm(sub)}|${t.currency}`;
      const e = setAside.get(k) ?? { subcategory: sub, currency: t.currency, amount: 0 };
      e.amount += t.amount;
      setAside.set(k, e);
      continue;
    }
    if (t.type === 'Transfer') continue;
    const raw = t.type === 'Income' ? t.amount : spendAmount(t);
    if (raw === 0) continue;
    const v = conv.toHome(raw, t.currency);
    if (t.currency !== conv.home) allHome = false;
    if (v === null) {
      missing.add(t.currency);
      continue;
    }
    if (t.type === 'Income') {
      earned += v;
      continue;
    }
    const kind = cls.kindOf(t);
    if (kind === 'committed') {
      const k = cls.committedFor(t)!;
      committed.set(k, (committed.get(k) ?? 0) + v);
    } else if (kind === 'occasion') {
      const k = cls.occasionOf(t)!;
      occasions.set(k, (occasions.get(k) ?? 0) + v);
    } else {
      const k = cls.contextOf(t) || 'unplaced';
      byContext.set(k, (byContext.get(k) ?? 0) + v);
    }
  }

  const sorted = (m: Map<string, number>) =>
    Array.from(m.entries()).sort((a, b) => b[1] - a[1]);
  const sum = (m: Map<string, number>) => Array.from(m.values()).reduce((s, v) => s + v, 0);

  const regular = sum(byContext);
  const occasionsTotal = sum(occasions);
  const livedOn = regular + occasionsTotal;
  return {
    earned,
    livedOn,
    regular,
    regularByContext: sorted(byContext).map(([context, amount]) => ({ context, amount })),
    occasions: sorted(occasions).map(([name, amount]) => ({ name, amount })),
    occasionsTotal,
    committed: sorted(committed).map(([subcategory, amount]) => ({ subcategory, amount })),
    committedTotal: sum(committed),
    setAside: Array.from(setAside.values()).filter((e) => e.amount !== 0),
    kept: earned - livedOn,
    missingRates: Array.from(missing),
    allHome,
  };
}

export const monthKeyOf = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

/**
 * What a regular month keeps: average of (earned − regular spending) over
 * full months before `beforeKey`, up to `n` of them. Null with no history.
 */
export function regularMonthKept(
  transactions: Transaction[],
  cls: Classifier,
  conv: Converter,
  beforeKey: string,
  n = 6
): number | null {
  const byMonth = new Map<string, Transaction[]>();
  for (const t of transactions) {
    const k = monthKeyOf(t.date);
    if (k >= beforeKey) continue;
    if (!byMonth.has(k)) byMonth.set(k, []);
    byMonth.get(k)!.push(t);
  }
  const keys = Array.from(byMonth.keys()).sort().slice(-n);
  if (keys.length === 0) return null;
  const kept = keys.map((k) => {
    const s = summarizeAllIn(byMonth.get(k)!, cls, conv);
    return s.earned - s.regular;
  });
  return kept.reduce((a, b) => a + b, 0) / kept.length;
}

export interface CommitmentStatus {
  account: string;
  currency: Currency;
  subcategory: string;
  /** Every Committed row added up: what was put aside, less anything released. */
  committed: number;
  /** Spending in the subcategory, same currency, on or after `since`. */
  paidSince: number;
  /** committed − paidSince, never below zero. */
  remaining: number;
  /** The first Committed row: payments before it were made from other money. */
  since: Date;
  /** How many Committed rows there are, e.g. one per month of loan interest. */
  rows: number;
}

/**
 * What is still committed in each account, one entry per subcategory: the
 * Committed rows added up, less payments in that subcategory (same currency,
 * any account) from the first Committed row on. Older payments don't count.
 */
export function commitmentsOf(account: string, transactions: Transaction[]): CommitmentStatus[] {
  const byKey = new Map<string, CommitmentStatus>();
  for (const t of transactions) {
    if (t.type !== 'Committed' || norm(t.account) !== norm(account)) continue;
    const sub = t.subcategory.trim() || 'unnamed';
    const k = `${norm(sub)}|${t.currency}`;
    const c = byKey.get(k);
    if (c) {
      c.committed += t.amount;
      c.rows += 1;
      if (t.date < c.since) c.since = t.date;
    } else {
      byKey.set(k, {
        account, currency: t.currency, subcategory: sub,
        committed: t.amount, paidSince: 0, remaining: 0, since: t.date, rows: 1,
      });
    }
  }
  const out = Array.from(byKey.values());
  for (const c of out) {
    const sub = norm(c.subcategory);
    for (const t of transactions) {
      if (!isSpend(t) || norm(t.subcategory) !== sub) continue;
      if (t.currency !== c.currency || t.date < c.since) continue;
      c.paidSince += spendAmount(t);
    }
    c.remaining = Math.max(0, c.committed - c.paidSince);
  }
  return out.sort((a, b) => b.remaining - a.remaining);
}

/**
 * The transactions as if they had all been in the home currency, for the
 * "in chf" view. Rows in a currency with no rate are left out; the Overview
 * headline names those currencies.
 */
export function toHomeTransactions(transactions: Transaction[], conv: Converter): Transaction[] {
  const out: Transaction[] = [];
  for (const t of transactions) {
    const v = conv.toHome(t.amount, t.currency);
    if (v === null) continue;
    out.push(t.currency === conv.home ? t : { ...t, amount: v, currency: conv.home });
  }
  return out;
}

/** The currency everything is shown in right now, if there is just one. */
export function displayCurrency(
  filters: { currencyMode: 'all' | 'filtered'; filterCurrency: Currency; inHome: boolean },
  settings: WorkbookSettings | undefined
): Currency | undefined {
  if (filters.currencyMode === 'filtered') return filters.filterCurrency;
  if (filters.inHome && settings?.homeCurrency) return settings.homeCurrency;
  return undefined;
}
