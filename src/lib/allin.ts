import type { AccountBalance, BudgetData, Currency, Transaction, WorkbookSettings } from '../types';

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
 *   committed  spending in a subcategory that an account has money committed
 *              for (tuition). Kept out of what you lived on and out of
 *              averages, and shown on its own line instead.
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
  /** The subcategory a commitment is for, as written on Accounts, or null. */
  committedFor(t: Transaction): string | null;
  kindOf(t: Transaction): SpendKind;
}

export function makeClassifier(data: Pick<BudgetData, 'accounts' | 'settings'>): Classifier {
  const defaults = data.settings.defaultContexts;
  const defaultNames = new Set(Object.values(defaults).map(norm));

  const committed = new Map<string, string>();
  for (const a of data.accounts) {
    if (a.commitment) committed.set(norm(a.commitment.subcategory), a.commitment.subcategory);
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

  for (const t of transactions) {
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
  committed: number;
  paidSince: number;
  /** committed − paidSince, never below zero. */
  remaining: number;
  since: Date | null;
}

/**
 * How much of each account's committed money is still committed: the amount
 * typed on Accounts, less payments in its subcategory on or after
 * CommittedSince. Older payments, already made before the date, don't count.
 */
export function commitmentStatus(
  account: AccountBalance,
  transactions: Transaction[]
): CommitmentStatus | null {
  const c = account.commitment;
  if (!c) return null;
  const sub = norm(c.subcategory);
  let paid = 0;
  if (c.since) {
    for (const t of transactions) {
      if (!isSpend(t) || norm(t.subcategory) !== sub) continue;
      if (t.currency !== account.currency || t.date < c.since) continue;
      paid += spendAmount(t);
    }
  }
  return {
    account: account.account,
    currency: account.currency,
    subcategory: c.subcategory,
    committed: c.amount,
    paidSince: paid,
    remaining: Math.max(0, c.amount - paid),
    since: c.since,
  };
}
