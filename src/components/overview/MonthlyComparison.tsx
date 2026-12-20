import { Fragment, useCallback, useMemo, useState } from 'react';
import type { Transaction, Currency } from '../../types';
import { useBudget } from '../../context/BudgetContext';
import { currencySymbol } from '../../lib/currency';
import { SectionHeading } from './SummaryCards';
import { InkArrow } from '../shared/Ornaments';
import { formatDate, formatMonthLabel, formatNumber } from '../../lib/format';
import { config } from '../../config';
import { makeClassifier, makeConverter, monthKeyOf, sumInHome } from '../../lib/allin';
import { fromDates, groupKey, groupSize, periodLength, type Granularity, type Period } from '../../lib/period';

interface Props {
  transactions: Transaction[];
}

type CurrencyAmounts = Map<Currency, number>;

interface MonthCategoryData {
  month: string;
  label: string;
  categories: Map<string, CurrencyAmounts>;
  subcategories: Map<string, Map<string, CurrencyAmounts>>;
  /** Regular spending only: occasions and committed money are kept apart. */
  totalExpenses: CurrencyAmounts;
  totalIncome: CurrencyAmounts;
  occasions: Map<string, CurrencyAmounts>;
  totalOccasions: CurrencyAmounts;
  committed: Map<string, CurrencyAmounts>;
  totalCommitted: CurrencyAmounts;
}

/** A column of the table: one month, or several merged into a quarter or year. */
interface Column extends MonthCategoryData {
  /** False when the period covers only part of a quarter or year. */
  complete: boolean;
  /** True when the column includes the month still running. */
  current: boolean;
}

/** One expense, kept so a subcategory can be opened down to its entries. */
interface Entry {
  t: Transaction;
  /** YYYY-MM */
  month: string;
  /** Spending positive, returns negative, as in the table. */
  amount: number;
}

const subKey = (cat: string, sub: string) => `${cat}\u0000${sub}`;

const emptyMonth = (month: string, label: string): MonthCategoryData => ({
  month, label,
  categories: new Map(), subcategories: new Map(),
  totalExpenses: new Map(), totalIncome: new Map(),
  occasions: new Map(), totalOccasions: new Map(),
  committed: new Map(), totalCommitted: new Map(),
});

function addTo(map: Map<string, CurrencyAmounts>, key: string, currency: Currency, amount: number) {
  if (!map.has(key)) map.set(key, new Map());
  addAmount(map.get(key)!, currency, amount);
}

function addAmount(map: CurrencyAmounts, currency: Currency, amount: number) {
  map.set(currency, (map.get(currency) ?? 0) + amount);
}

function sumAmounts(map: CurrencyAmounts): number {
  let s = 0;
  for (const v of map.values()) s += v;
  return s;
}

export function MonthlyComparison({ transactions }: Props) {
  const { filters, data } = useBudget();
  const isAllCurrencies = filters.currencyMode === 'all';
  const conv = useMemo(() => (data ? makeConverter(data.settings) : null), [data]);
  const cls = useMemo(() => (data ? makeClassifier(data) : null), [data]);
  // The currency comes from the header, like the period. On "all" each
  // currency is shown apart, and total rows add a line in home currency.
  const canConvert = isAllCurrencies && conv !== null;
  // Comparisons (trend arrows, the 20% mark, sorting) always use converted
  // figures when they can, so mixed currencies are never added raw.
  const total = useCallback(
    (map: CurrencyAmounts): number =>
      canConvert && conv ? sumInHome(map, conv).total : sumAmounts(map),
    [canConvert, conv]
  );
  const thisMonth = monthKeyOf(new Date());

  const currencies = useMemo(() => {
    const set = new Set<Currency>();
    for (const t of transactions) set.add(t.currency);
    return Array.from(set).sort() as Currency[];
  }, [transactions]);

  const allMonthData = useMemo(() => {
    const monthMap = new Map<string, MonthCategoryData>();
    const categorySet = new Set<string>();
    const entries = new Map<string, Entry[]>();

    const expenses = transactions.filter((t) => t.type === 'Expense' || t.type === 'ExpenseReturn');
    const incomes = transactions.filter((t) => t.type === 'Income');

    for (const t of expenses) {
      const key = `${t.date.getFullYear()}-${String(t.date.getMonth() + 1).padStart(2, '0')}`;
      if (!monthMap.has(key)) {
        const label = formatMonthLabel(t.date);
        monthMap.set(key, emptyMonth(key, label));
      }
      const m = monthMap.get(key)!;
      const sign0 = t.type === 'ExpenseReturn' ? -1 : 1;
      const kind = cls ? cls.kindOf(t) : 'regular';
      if (kind === 'committed') {
        const amt = sign0 * Math.abs(t.amount);
        addTo(m.committed, cls!.committedFor(t)!, t.currency, amt);
        addAmount(m.totalCommitted, t.currency, amt);
        continue;
      }
      if (kind === 'occasion') {
        const amt = sign0 * Math.abs(t.amount);
        addTo(m.occasions, cls!.occasionOf(t)!, t.currency, amt);
        addAmount(m.totalOccasions, t.currency, amt);
        continue;
      }
      const cat = t.category || config.fallbackLabels.category;
      const sub = t.subcategory || config.fallbackLabels.subcategory;
      categorySet.add(cat);
      const sign = t.type === 'ExpenseReturn' ? -1 : 1;
      const amount = sign * Math.abs(t.amount);

      if (!m.categories.has(cat)) m.categories.set(cat, new Map());
      addAmount(m.categories.get(cat)!, t.currency, amount);

      if (!m.subcategories.has(cat)) m.subcategories.set(cat, new Map());
      const subMap = m.subcategories.get(cat)!;
      if (!subMap.has(sub)) subMap.set(sub, new Map());
      addAmount(subMap.get(sub)!, t.currency, amount);
      const ek = subKey(cat, sub);
      if (!entries.has(ek)) entries.set(ek, []);
      entries.get(ek)!.push({ t, month: key, amount });

      addAmount(m.totalExpenses, t.currency, amount);
    }

    for (const t of incomes) {
      const key = `${t.date.getFullYear()}-${String(t.date.getMonth() + 1).padStart(2, '0')}`;
      if (!monthMap.has(key)) {
        const label = formatMonthLabel(t.date);
        monthMap.set(key, emptyMonth(key, label));
      }
      addAmount(monthMap.get(key)!.totalIncome, t.currency, t.amount);
    }

    const allMonths = Array.from(monthMap.values()).sort((a, b) => a.month.localeCompare(b.month));

    const categoryOrder: string[] = [];
    const seen = new Set<string>();
    if (data?.categories) {
      for (const cm of data.categories) {
        if (!seen.has(cm.category) && categorySet.has(cm.category)) {
          seen.add(cm.category);
          categoryOrder.push(cm.category);
        }
      }
    }
    for (const cat of categorySet) {
      if (!seen.has(cat)) categoryOrder.push(cat);
    }

    return { allMonths, categories: categoryOrder, entries };
  }, [transactions, data?.categories, cls]);

  // The months come from the header's period, so the table can never show a
  // different stretch of time than the rest of the page.
  const span = useMemo(() => {
    const keys = allMonthData.allMonths.map((m) => m.month);
    return keys.length ? { from: keys[0], to: keys[keys.length - 1] } : null;
  }, [allMonthData]);
  const { startDate, endDate } = filters;
  const period = useMemo(() => fromDates(startDate, endDate) ?? span, [startDate, endDate, span]);
  const periodMonths = useMemo(
    () => allMonthData.allMonths.filter((m) => !!period && m.month >= period.from && m.month <= period.to),
    [allMonthData, period]
  );
  const monthCount = period ? periodLength(period) : 0;
  const [chosenGranularity, setGranularity] = useState<Granularity | null>(null);
  // Long periods start out grouped, so the table stays readable.
  const granularity: Granularity =
    chosenGranularity ?? (monthCount > 24 ? 'year' : monthCount > 12 ? 'quarter' : 'month');

  const [expandedCategories, setExpandedCategories] = useState<Set<string>>(new Set());

  const toggleCategory = (cat: string) => {
    setExpandedCategories((prev) => {
      const next = new Set(prev);
      if (next.has(cat)) next.delete(cat);
      else next.add(cat);
      return next;
    });
  };

  const categories = allMonthData.categories;
  const months = useMemo(
    () => groupColumns(periodMonths, granularity, period, thisMonth),
    [periodMonths, granularity, period, thisMonth]
  );

  // Averages use whole columns only: the month still running, or a quarter
  // the period only partly covers, would drag them down. With nothing else
  // to go on, they use what there is.
  const avgMonths = useMemo(() => {
    const full = months.filter((m) => m.complete && !m.current);
    return full.length > 0 ? full : months;
  }, [months]);

  const allExpanded = categories.length > 0 && expandedCategories.size === categories.length;

  // A subcategory opens further, to its entries, when at least one of them
  // in the columns shown has a Description.
  const [expandedSubs, setExpandedSubs] = useState<Set<string>>(new Set());
  const toggleSub = (key: string) =>
    setExpandedSubs((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const columnOf = useCallback(
    (month: string) => (granularity === 'month' ? month : groupKey(month, granularity)),
    [granularity]
  );
  const shownEntries = useMemo(() => {
    const cols = new Set(months.map((m) => m.month));
    const out = new Map<string, Entry[]>();
    for (const [k, list] of allMonthData.entries) {
      const shown = list.filter((e) => cols.has(columnOf(e.month)));
      if (shown.some((e) => e.t.description.trim())) out.set(k, shown);
    }
    return out;
  }, [allMonthData, months, columnOf]);

  const subcategoriesFor = useMemo(() => {
    const result = new Map<string, string[]>();
    for (const cat of expandedCategories) {
      const subSet = new Set<string>();
      for (const m of months) {
        const subMap = m.subcategories.get(cat);
        if (subMap) for (const sub of subMap.keys()) subSet.add(sub);
      }
      const sorted = Array.from(subSet).sort((a, b) => {
        const totalA = months.reduce((s, m) => s + total(m.subcategories.get(cat)?.get(a) ?? new Map()), 0);
        const totalB = months.reduce((s, m) => s + total(m.subcategories.get(cat)?.get(b) ?? new Map()), 0);
        return totalB - totalA;
      });
      result.set(cat, sorted);
    }
    return result;
  }, [expandedCategories, months, total]);

  const avgByCategory = useMemo(() => {
    const avg = new Map<string, number>();
    for (const cat of categories) {
      const sum = avgMonths.reduce((acc, m) => acc + total(m.categories.get(cat) ?? new Map()), 0);
      avg.set(cat, avgMonths.length > 0 ? sum / avgMonths.length : 0);
    }
    return avg;
  }, [avgMonths, categories, total]);

  if (allMonthData.allMonths.length === 0) return null;

  const stacked = isAllCurrencies && currencies.length > 1;

  /** The "≈ chf 1,234" line under a stack of currencies, on total rows. */
  function homeLine(amounts: CurrencyAmounts, signed = false) {
    if (!stacked || !conv) return null;
    const v = sumInHome(amounts, conv).total;
    if (v === 0 && !signed) return null;
    return (
      <span className="text-[13px] italic text-quill whitespace-nowrap">
        ≈ {conv.home.toLowerCase()} {signed ? (v >= 0 ? '+ ' : '− ') : ''}{formatNumber(Math.abs(Math.round(v)))}
      </span>
    );
  }

  function renderAmounts(amounts: CurrencyAmounts, className?: string, withHome = false) {
    if (!stacked) {
      const val = total(amounts);
      return <span className={className}>{val === 0 ? <span className="text-rule">—</span> : formatNumber(Math.round(val))}</span>;
    }
    return (
      <div className="flex flex-col items-end gap-0.5">
        {currencies.map((c) => {
          const val = amounts.get(c) ?? 0;
          if (val === 0) return null;
          return (
            <span key={c} className={className}>
              <span className="text-[10px] text-quill mr-1.5">{currencySymbol(c)}</span>
              {formatNumber(Math.round(val))}
            </span>
          );
        })}
        {Array.from(amounts.values()).every((v) => v === 0) && <span className="text-rule">—</span>}
        {withHome && homeLine(amounts)}
      </div>
    );
  }

  const avgTotalExpenses = (() => {
    const avg: CurrencyAmounts = new Map();
    for (const c of currencies) {
      const sum = avgMonths.reduce((s, m) => s + (m.totalExpenses.get(c) ?? 0), 0);
      if (avgMonths.length > 0) avg.set(c, sum / avgMonths.length);
    }
    return avg;
  })();

  const avgTotalIncome = (() => {
    const avg: CurrencyAmounts = new Map();
    for (const c of currencies) {
      const sum = avgMonths.reduce((s, m) => s + (m.totalIncome.get(c) ?? 0), 0);
      if (avgMonths.length > 0) avg.set(c, sum / avgMonths.length);
    }
    return avg;
  })();

  const hasOccasions = months.some((m) => m.totalOccasions.size > 0);
  const hasCommitted = months.some((m) => m.totalCommitted.size > 0);
  const committedNames = Array.from(new Set(months.flatMap((m) => Array.from(m.committed.keys()))));

  function combine(a: CurrencyAmounts, b: CurrencyAmounts, sign: 1 | -1): CurrencyAmounts {
    const out: CurrencyAmounts = new Map(a);
    for (const [c, v] of b) out.set(c, (out.get(c) ?? 0) + sign * v);
    return out;
  }
  const add = (a: CurrencyAmounts, b: CurrencyAmounts) => combine(a, b, 1);
  const subtract = (a: CurrencyAmounts, b: CurrencyAmounts) => combine(a, b, -1);
  const livedOn = (m: MonthCategoryData) => add(m.totalExpenses, m.totalOccasions);

  function renderNet(amounts: CurrencyAmounts, m?: MonthCategoryData, withHome = true) {
    const signed = (net: number, key?: string) => (
      <span key={key} className={`font-display text-xl ${net >= 0 ? 'text-moss' : 'text-vermillion'}`}>
        {key && <span className="text-[10px] text-quill mr-1.5">{currencySymbol(key)}</span>}
        {net >= 0 ? '+ ' : '− '}{formatNumber(Math.abs(Math.round(net)))}
      </span>
    );
    if (!stacked) return signed(total(amounts));
    return (
      <div className="flex flex-col items-end gap-0.5">
        {currencies.map((c) => {
          const net = amounts.get(c) ?? 0;
          if (m && net === 0 && !(m.totalIncome.has(c) || m.totalExpenses.has(c))) return null;
          return signed(net, c);
        })}
        {withHome && homeLine(amounts, true)}
      </div>
    );
  }

  return (
    <section className="mb-12">
      <SectionHeading
        kicker={
          filters.inHome && isAllCurrencies && conv
            ? `Comparison of months · all in ${conv.home.toLowerCase()} ≈`
            : stacked && conv
              ? `Comparison of months · by currency, totals ≈ ${conv.home.toLowerCase()}`
              : 'Comparison of months'
        }
        title="Entries by category"
        right={
          <div className="flex items-center gap-4 font-smallcaps tracking-[0.2em] text-[15px]">
            <span className="text-quill">by</span>
            {(['month', 'quarter', 'year'] as const).map((g) => (
              <QuickButton key={g} label={g} active={granularity === g} onClick={() => setGranularity(g)} />
            ))}
            <span className="text-rule">·</span>
            <QuickButton
              label={allExpanded ? 'collapse' : 'expand all'}
              active={allExpanded}
              onClick={() => setExpandedCategories(allExpanded ? new Set() : new Set(categories))}
            />
          </div>
        }
      />

      <div className="overflow-x-auto -mx-2">
        <table className="w-full text-base">
          <thead>
            <tr>
              <th className="text-left py-2.5 pl-2 pr-4 font-smallcaps tracking-[0.2em] text-[16px] text-quill font-normal border-b border-ink sticky left-0 bg-paper">
                Category
              </th>
              {months.map((m) => (
                <th key={m.month} className="text-right py-2.5 px-3 font-smallcaps tracking-[0.2em] text-[16px] text-quill font-normal border-b border-ink min-w-[110px]">
                  {m.label.toLowerCase()}{m.current && '*'}
                </th>
              ))}
              <th className="text-right py-2.5 px-3 pr-2 font-smallcaps tracking-[0.2em] text-[16px] text-brass font-normal border-b border-ink min-w-[110px] border-l border-rule-soft">
                {granularity === 'month' ? 'Average' : `Avg ${granularity}`}
              </th>
            </tr>
          </thead>
          <tbody>
            {/* Income */}
            <tr className="border-b border-rule-soft">
              <td className="py-2.5 pl-2 pr-4 font-smallcaps tracking-[0.2em] text-[15.5px] text-moss-deep sticky left-0 bg-paper">
                Income
              </td>
              {months.map((m) => (
                <td key={m.month} className="text-right py-2.5 px-3 font-display text-xl text-moss">
                  {renderAmounts(m.totalIncome, 'text-moss', true)}
                </td>
              ))}
              <td className="text-right py-2.5 px-3 pr-2 font-display text-xl text-moss border-l border-rule-soft">
                {renderAmounts(avgTotalIncome, 'text-moss', true)}
              </td>
            </tr>

            {/* Category rows */}
            {categories.map((cat) => {
              const avg = avgByCategory.get(cat) ?? 0;
              const isExpanded = expandedCategories.has(cat);
              return (
                <Fragment key={cat}>
                  <tr
                    className="border-b border-rule-soft hover:bg-surface/50 cursor-pointer transition-colors duration-150"
                    onClick={() => toggleCategory(cat)}
                  >
                    <td className="py-2 pl-2 pr-4 text-ink sticky left-0 bg-paper hover:bg-surface/50">
                      <span className="inline-flex items-center gap-2">
                        <span className="text-faded text-xs w-2 inline-block">{isExpanded ? '▾' : '▸'}</span>
                        <span className="italic">{cat}</span>
                      </span>
                    </td>
                    {months.map((m, idx) => {
                      const amounts = m.categories.get(cat) ?? new Map();
                      const val = total(amounts);
                      const prevVal = idx > 0 ? total(months[idx - 1].categories.get(cat) ?? new Map()) : null;
                      const diff = prevVal !== null ? val - prevVal : null;

                      const isHigh = val > avg * 1.2 && avg > 0;
                      return (
                        <td key={m.month} className="text-right py-2 px-3">
                          <div className="flex items-center justify-end gap-1.5">
                            {renderAmounts(
                              amounts,
                              val === 0
                                ? 'text-rule'
                                : isHigh
                                  ? 'text-vermillion font-medium'
                                  : 'text-ink'
                            )}
                            {diff !== null && diff !== 0 && val > 0 && (
                              <TrendIndicator diff={diff} />
                            )}
                          </div>
                        </td>
                      );
                    })}
                    <td className="text-right py-2 px-3 pr-2 text-faded border-l border-rule-soft">
                      {(() => {
                        const avgAmounts: CurrencyAmounts = new Map();
                        for (const c of currencies) {
                          const sum = avgMonths.reduce((s, m) => s + (m.categories.get(cat)?.get(c) ?? 0), 0);
                          if (avgMonths.length > 0 && sum !== 0) avgAmounts.set(c, sum / avgMonths.length);
                        }
                        return renderAmounts(avgAmounts, 'text-faded italic');
                      })()}
                    </td>
                  </tr>
                  {isExpanded && (subcategoriesFor.get(cat) ?? []).map((sub) => {
                    const sk = subKey(cat, sub);
                    const entries = shownEntries.get(sk);
                    const subOpen = !!entries && expandedSubs.has(sk);
                    return (
                    <Fragment key={`${cat}-${sub}`}>
                    <tr
                      className={`border-b border-rule-soft/60 bg-surface/30 ${entries ? 'cursor-pointer hover:bg-surface/60' : ''}`}
                      onClick={entries ? () => toggleSub(sk) : undefined}
                      title={entries ? (subOpen ? 'hide the entries' : 'show the entries') : undefined}
                    >
                      <td className="py-2 pl-7 pr-4 text-base text-quill italic sticky left-0 bg-surface/30">
                        <span className="inline-flex items-center gap-2">
                          <span className="text-faded text-[10px] w-2 inline-block not-italic">{entries ? (subOpen ? '▾' : '▸') : ''}</span>
                          {sub}
                        </span>
                      </td>
                      {months.map((m) => {
                        const amounts = m.subcategories.get(cat)?.get(sub) ?? new Map();
                        return (
                          <td key={m.month} className="text-right py-2 px-3 text-base">
                            {renderAmounts(amounts, 'text-quill')}
                          </td>
                        );
                      })}
                      <td className="text-right py-2 px-3 pr-2 text-base border-l border-rule-soft">
                        {(() => {
                          const avgAmounts: CurrencyAmounts = new Map();
                          for (const c of currencies) {
                            const sum = avgMonths.reduce((s, m) => s + (m.subcategories.get(cat)?.get(sub)?.get(c) ?? 0), 0);
                            if (avgMonths.length > 0 && sum !== 0) avgAmounts.set(c, sum / avgMonths.length);
                          }
                          return renderAmounts(avgAmounts, 'text-quill italic');
                        })()}
                      </td>
                    </tr>
                    {subOpen && entries && <EntryRows entries={entries} months={months} columnOf={columnOf} render={renderAmounts} />}
                    </Fragment>
                    );
                  })}
                </Fragment>
              );
            })}

            {/* Mandatory vs Adjustable subtotals */}
            {categories.some((c) => c.toLowerCase() === 'obowiązkowe') && (() => {
              const mandatoryKey = categories.find((c) => c.toLowerCase() === 'obowiązkowe')!;
              return (
                <Fragment>
                  <tr className="border-t border-ink bg-surface/40">
                    <td className="py-2 pl-2 pr-4 font-smallcaps tracking-[0.2em] text-[15.5px] text-faded sticky left-0 bg-surface/40">
                      Compulsory
                    </td>
                    {months.map((m) => {
                      const amounts = m.categories.get(mandatoryKey) ?? new Map();
                      return (
                        <td key={m.month} className="text-right py-2 px-3 text-faded">
                          {renderAmounts(amounts, 'text-faded font-medium')}
                        </td>
                      );
                    })}
                    <td className="text-right py-2 px-3 pr-2 text-faded border-l border-rule-soft">
                      {(() => {
                        const avg: CurrencyAmounts = new Map();
                        for (const c of currencies) {
                          const sum = avgMonths.reduce((s, m) => s + (m.categories.get(mandatoryKey)?.get(c) ?? 0), 0);
                          if (avgMonths.length > 0 && sum !== 0) avg.set(c, sum / avgMonths.length);
                        }
                        return renderAmounts(avg, 'text-faded font-medium');
                      })()}
                    </td>
                  </tr>
                  <tr className="bg-surface/40 border-b border-rule">
                    <td className="py-2 pl-2 pr-4 font-smallcaps tracking-[0.2em] text-[15.5px] text-faded sticky left-0 bg-surface/40">
                      Discretionary
                    </td>
                    {months.map((m, idx) => {
                      const adjustable: CurrencyAmounts = new Map();
                      for (const c of currencies) {
                        adjustable.set(c, (m.totalExpenses.get(c) ?? 0) - (m.categories.get(mandatoryKey)?.get(c) ?? 0));
                      }
                      const val = total(adjustable);
                      const prevAdjustable = idx > 0 ? (() => {
                        const prev = months[idx - 1];
                        let s = 0;
                        for (const c of currencies) s += (prev.totalExpenses.get(c) ?? 0) - (prev.categories.get(mandatoryKey)?.get(c) ?? 0);
                        return s;
                      })() : null;
                      const diff = prevAdjustable !== null ? val - prevAdjustable : null;
                      return (
                        <td key={m.month} className="text-right py-2 px-3 text-faded">
                          <div className="flex items-center justify-end gap-1.5">
                            {renderAmounts(adjustable, 'text-faded font-medium')}
                            {diff !== null && diff !== 0 && val > 0 && <TrendIndicator diff={diff} />}
                          </div>
                        </td>
                      );
                    })}
                    <td className="text-right py-2 px-3 pr-2 text-faded border-l border-rule-soft">
                      {(() => {
                        const avg: CurrencyAmounts = new Map();
                        for (const c of currencies) {
                          const sum = avgMonths.reduce((s, m) => s + (m.totalExpenses.get(c) ?? 0) - (m.categories.get(mandatoryKey)?.get(c) ?? 0), 0);
                          if (avgMonths.length > 0 && sum !== 0) avg.set(c, sum / avgMonths.length);
                        }
                        return renderAmounts(avg, 'text-faded font-medium');
                      })()}
                    </td>
                  </tr>
                </Fragment>
              );
            })()}

            {/* Regular spending, then occasions, then what was lived on */}
            <tr className="border-t border-ink">
              <td className="py-3 pl-2 pr-4 font-smallcaps tracking-[0.22em] text-[16px] text-vermillion sticky left-0 bg-paper">
                {hasOccasions ? 'A regular month' : 'Total expenses'}
              </td>
              {months.map((m, idx) => {
                const val = total(m.totalExpenses);
                const prevTotal = idx > 0 ? total(months[idx - 1].totalExpenses) : null;
                const diff = prevTotal !== null ? val - prevTotal : null;
                return (
                  <td key={m.month} className="text-right py-3 px-3">
                    <div className="flex items-center justify-end gap-1.5">
                      {renderAmounts(m.totalExpenses, `font-display text-xl ${hasOccasions ? 'text-faded' : 'text-vermillion'}`, true)}
                      {diff !== null && diff !== 0 && <TrendIndicator diff={diff} />}
                    </div>
                  </td>
                );
              })}
              <td className="text-right py-3 px-3 pr-2 border-l border-rule-soft">
                {renderAmounts(avgTotalExpenses, `font-display text-xl ${hasOccasions ? 'text-faded' : 'text-vermillion'}`, true)}
              </td>
            </tr>

            {hasOccasions && (
              <>
                <tr className="border-t border-rule-soft">
                  <td className="py-2.5 pl-2 pr-4 font-smallcaps tracking-[0.2em] text-[15.5px] text-brass sticky left-0 bg-paper">
                    Occasions
                  </td>
                  {months.map((m) => (
                    <td key={m.month} className="text-right py-2.5 px-3 align-top">
                      {renderAmounts(m.totalOccasions, 'text-ink')}
                      {m.occasions.size > 0 && (
                        <div className="text-[13px] italic text-quill leading-tight mt-0.5">
                          {Array.from(m.occasions.keys()).join(', ')}
                        </div>
                      )}
                    </td>
                  ))}
                  <td className="text-right py-2.5 px-3 pr-2 border-l border-rule-soft italic text-quill text-[14px]">
                    not averaged
                  </td>
                </tr>
                <tr className="border-t border-rule-soft">
                  <td className="py-3 pl-2 pr-4 font-smallcaps tracking-[0.22em] text-[16px] text-vermillion sticky left-0 bg-paper">
                    Lived on
                  </td>
                  {months.map((m) => (
                    <td key={m.month} className="text-right py-3 px-3">
                      {renderAmounts(livedOn(m), 'font-display text-xl text-vermillion', true)}
                    </td>
                  ))}
                  <td className="border-l border-rule-soft" />
                </tr>
              </>
            )}

            {/* Kept: income less what was lived on */}
            <tr className="border-t border-rule-soft border-b border-ink">
              <td className="py-3 pl-2 pr-4 font-smallcaps tracking-[0.22em] text-[16px] text-brass sticky left-0 bg-paper">
                {hasOccasions || hasCommitted ? 'Kept' : 'Net to keep'}
              </td>
              {months.map((m) => (
                <td key={m.month} className="text-right py-3 px-3">
                  {renderNet(subtract(m.totalIncome, livedOn(m)), m)}
                </td>
              ))}
              <td className="text-right py-3 px-3 pr-2 border-l border-rule-soft">
                {renderNet(subtract(avgTotalIncome, avgTotalExpenses))}
              </td>
            </tr>

            {/* Spending paid from committed savings, e.g. tuition */}
            {hasCommitted && (
              <>
                {committedNames.map((name) => (
                  <tr key={name} className="border-b border-rule-soft">
                    <td className="py-2.5 pl-2 pr-4 italic text-faded sticky left-0 bg-paper">
                      {name} <span className="text-[14px] text-quill">from committed savings</span>
                    </td>
                    {months.map((m) => (
                      <td key={m.month} className="text-right py-2.5 px-3">
                        {renderAmounts(m.committed.get(name) ?? new Map(), 'text-faded')}
                      </td>
                    ))}
                    <td className="text-right py-2.5 px-3 pr-2 border-l border-rule-soft italic text-quill text-[14px]">
                      not averaged
                    </td>
                  </tr>
                ))}
                <tr className="border-b border-rule">
                  <td className="py-2.5 pl-2 pr-4 font-smallcaps tracking-[0.2em] text-[15px] text-faded sticky left-0 bg-paper">
                    Total with {committedNames.join(', ')}
                  </td>
                  {months.map((m) => (
                    <td key={m.month} className="text-right py-2.5 px-3">
                      {renderAmounts(add(livedOn(m), m.totalCommitted), 'text-faded font-medium', true)}
                    </td>
                  ))}
                  <td className="border-l border-rule-soft" />
                </tr>
              </>
            )}
          </tbody>
        </table>
      </div>
      <p className="mt-3 italic text-faded text-[15px]">
        {months.some((m) => m.current) && '* runs to today. '}
        A figure in vermilion is 20% or more above its average. Averages use whole {granularity}s only
        {hasOccasions || hasCommitted ? `, and leave out occasions and committed spending: they show what a normal ${granularity} costs.` : '.'}
      </p>
    </section>
  );
}

function QuickButton({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className={`pb-[2px] border-b transition-colors duration-150 ${
        active
          ? 'text-vermillion border-vermillion'
          : 'text-faded border-transparent hover:text-ink hover:border-rule'
      }`}
    >
      {label}
    </button>
  );
}

function TrendIndicator({ diff }: { diff: number }) {
  if (Math.abs(diff) < 1) return null;
  const isUp = diff > 0;
  return (
    <InkArrow
      direction={isUp ? 'up' : 'down'}
      className={`w-2 h-2.5 shrink-0 ${isUp ? 'text-vermillion' : 'text-moss'}`}
    />
  );
}

function mergeAmounts(into: CurrencyAmounts, from: CurrencyAmounts) {
  for (const [c, v] of from) into.set(c, (into.get(c) ?? 0) + v);
}

function mergeNested(into: Map<string, CurrencyAmounts>, from: Map<string, CurrencyAmounts>) {
  for (const [k, v] of from) {
    if (!into.has(k)) into.set(k, new Map());
    mergeAmounts(into.get(k)!, v);
  }
}

/**
 * Months as columns, or merged into quarters or years. A group the period
 * only partly covers is labelled with its months ("nov – dec 2025").
 */
function groupColumns(
  months: MonthCategoryData[],
  g: Granularity,
  period: Period | null,
  thisMonth: string
): Column[] {
  if (g === 'month') {
    return months.map((m) => ({ ...m, complete: true, current: m.month === thisMonth }));
  }
  const groups = new Map<string, MonthCategoryData[]>();
  for (const m of months) {
    const k = groupKey(m.month, g);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(m);
  }
  const out: Column[] = [];
  for (const [k, list] of groups) {
    const merged = emptyMonth(k, '');
    for (const m of list) {
      mergeNested(merged.categories, m.categories);
      for (const [cat, subs] of m.subcategories) {
        if (!merged.subcategories.has(cat)) merged.subcategories.set(cat, new Map());
        mergeNested(merged.subcategories.get(cat)!, subs);
      }
      mergeAmounts(merged.totalExpenses, m.totalExpenses);
      mergeAmounts(merged.totalIncome, m.totalIncome);
      mergeNested(merged.occasions, m.occasions);
      mergeAmounts(merged.totalOccasions, m.totalOccasions);
      mergeNested(merged.committed, m.committed);
      mergeAmounts(merged.totalCommitted, m.totalCommitted);
    }
    // Which months of the group the period covers (data or not).
    const year = Number(k.slice(0, 4));
    const firstMonth = g === 'year' ? 0 : (Number(k.slice(6)) - 1) * 3;
    const keys = Array.from({ length: groupSize(g) }, (_, i) =>
      `${year}-${String(firstMonth + i + 1).padStart(2, '0')}`
    );
    const covered = keys.filter((key) => !period || (key >= period.from && key <= period.to));
    const complete = covered.length === keys.length;
    const short = (key: string) =>
      new Date(Number(key.slice(0, 4)), Number(key.slice(5)) - 1, 1).toLocaleDateString(config.locale, { month: 'short' });
    merged.label = complete
      ? g === 'year' ? String(year) : `Q${k.slice(6)} ${year}`
      : covered.length === 1
        ? `${short(covered[0])} ${year}`
        : `${short(covered[0])} – ${short(covered[covered.length - 1])} ${year}`;
    out.push({ ...merged, complete, current: keys.includes(thisMonth) });
  }
  return out.sort((a, b) => a.month.localeCompare(b.month));
}

/**
 * A subcategory's entries: each one with a Description on its own line, its
 * amount in its column; the rest added up per column as "others".
 */
function EntryRows({
  entries,
  months,
  columnOf,
  render,
}: {
  entries: Entry[];
  months: { month: string }[];
  columnOf: (month: string) => string;
  render: (amounts: CurrencyAmounts, className?: string) => React.ReactNode;
}) {
  const described = entries.filter((e) => e.t.description.trim()).sort((a, b) => a.t.date.getTime() - b.t.date.getTime());
  const rest = entries.filter((e) => !e.t.description.trim());
  const restByColumn = new Map<string, CurrencyAmounts>();
  for (const e of rest) {
    const col = columnOf(e.month);
    if (!restByColumn.has(col)) restByColumn.set(col, new Map());
    addAmount(restByColumn.get(col)!, e.t.currency, e.amount);
  }
  const cell = 'text-right py-1 px-3 text-[14px]';
  return (
    <>
      {described.map((e, i) => (
        <tr key={i} className="border-b border-rule-soft/40 bg-surface/15">
          <td className="py-1 pl-14 pr-4 text-[14px] sticky left-0 bg-paper">
            <span className="text-ink">{e.t.description}</span>
            <span className="text-faded italic text-[12px] ml-2">
              {formatDate(e.t.date, { day: 'numeric', month: 'short' })}
              {e.t.vendor && ` · ${e.t.vendor}`}
            </span>
          </td>
          {months.map((m) => (
            <td key={m.month} className={cell}>
              {columnOf(e.month) === m.month ? render(new Map([[e.t.currency, e.amount]]), 'text-quill') : null}
            </td>
          ))}
          <td className="border-l border-rule-soft" />
        </tr>
      ))}
      {rest.length > 0 && (
        <tr className="border-b border-rule-soft/40 bg-surface/15">
          <td className="py-1 pl-14 pr-4 text-[14px] text-faded italic sticky left-0 bg-paper">
            others · {rest.length} {rest.length === 1 ? 'entry' : 'entries'} without a description
          </td>
          {months.map((m) => (
            <td key={m.month} className={cell}>
              {restByColumn.has(m.month) ? render(restByColumn.get(m.month)!, 'text-faded italic') : null}
            </td>
          ))}
          <td className="border-l border-rule-soft" />
        </tr>
      )}
    </>
  );
}
