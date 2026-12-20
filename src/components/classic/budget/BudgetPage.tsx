import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { Currency } from '../../../types';
import {
  summarizeBudget,
  summarizeMonthlyLimit,
  budgetCurrencies,
  resolveBudgetMonths,
  type BudgetRow,
  type BudgetTone,
} from '../../../lib/budget';
import { useBudget, useBudgetDispatch } from '../../../context/BudgetContext';
import { useFilteredData } from '../../../hooks/useFilteredData';
import { formatAmount } from '../../../lib/currency';
import { formatNumber } from '../../../lib/format';
import { config } from '../../../config';

const TONE_TEXT: Record<BudgetTone, string> = {
  over: 'text-red-600 dark:text-red-400',
  offPace: 'text-amber-600 dark:text-amber-400',
  fixed: 'text-gray-600 dark:text-gray-400',
  onPace: 'text-emerald-600 dark:text-emerald-400',
  noLimit: 'text-gray-400',
};

const TONE_BAR: Record<BudgetTone, string> = {
  over: 'bg-red-500',
  offPace: 'bg-amber-500',
  fixed: 'bg-gray-400',
  onPace: 'bg-emerald-500',
  noLimit: 'bg-gray-300 dark:bg-gray-700',
};

export function BudgetPage() {
  const { data, filters } = useBudget();
  const dispatch = useBudgetDispatch();
  const transactions = useFilteredData();
  const [open, setOpen] = useState<string | null>(null);

  // One currency at a time: a limit can only be judged against spending in the
  // same currency, and this app never converts.
  const currencies = useMemo(() => budgetCurrencies(data), [data]);
  const currency: Currency =
    filters.currencyMode === 'filtered' && filters.filterCurrency
      ? filters.filterCurrency
      : currencies[0] ?? '';

  const months = useMemo(
    () => resolveBudgetMonths(data?.transactions ?? [], filters.startDate, filters.endDate),
    [data, filters.startDate, filters.endDate]
  );

  const summary = useMemo(
    () => summarizeBudget(data, transactions, currency, months),
    [data, transactions, currency, months]
  );

  const strip = useMemo(
    () => currencies.map((c) => ({ currency: c, summary: summarizeBudget(data, transactions, c, months) })),
    [currencies, data, transactions, months]
  );

  if (!data || currencies.length === 0) {
    return <div className="text-center py-20 text-gray-400">No entries yet.</div>;
  }

  const money = (n: number) => formatAmount(n, currency);
  const overall = summarizeMonthlyLimit(data, transactions, months);
  const home = (n: number) => (overall ? formatAmount(n, overall.home) : '');

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-800 p-5">
          {overall ? (
            <>
              <span className="text-sm font-medium text-gray-500 dark:text-gray-400">
                {overall.monthCount === 1 ? 'Left of the monthly limit' : `Left of the limit for these ${overall.monthCount} months`}
              </span>
              <div className={`mt-2 text-4xl font-semibold tabular-nums ${overall.left < 0 ? 'text-red-600' : 'text-gray-900 dark:text-gray-100'}`}>
                {home(overall.left)}
              </div>
              <p className={`mt-2 text-sm ${overall.left < 0 ? 'text-red-500' : 'text-gray-500 dark:text-gray-400'}`}>
                {overall.monthCount > 1
                  ? `About ${home(overall.perMonth)} a month against ${home(overall.monthlyLimit)}${overall.monthsOver > 0 ? ` · over in ${overall.monthsOver} of ${overall.monthCount} months` : ''}`
                  : overall.perDay !== null
                    ? `About ${home(overall.perDay)} a day for the ${overall.daysRemaining} days remaining`
                    : `${home(overall.spent)} spent of ${home(overall.limit)}`}
              </p>
              <div className="relative h-1.5 rounded-full bg-gray-200 dark:bg-gray-700 mt-4 overflow-hidden">
                <div
                  className={`absolute inset-y-0 left-0 ${overall.left < 0 ? 'bg-red-500' : 'bg-indigo-500'}`}
                  style={{ width: `${overall.limit > 0 ? Math.min(100, (overall.spent / overall.limit) * 100) : 0}%` }}
                />
              </div>
              <div className="mt-2 text-xs text-gray-500 dark:text-gray-400">
                {home(overall.spent)} spent, every currency in {overall.home}
                {overall.occasions.length > 0 && ` · incl. ${overall.occasions.map((x) => `${formatNumber(x.amount, { maximumFractionDigits: 0 })} from ${x.name}`).join(', ')}`}
                {overall.leavesOut.length > 0 && ` · leaves out ${overall.leavesOut.join(', ')}`}
              </div>
            </>
          ) : (
            <>
          <span className="text-sm font-medium text-gray-500 dark:text-gray-400">
            {summary.monthCount === 1 ? 'Left to spend this month' : `Left across these ${summary.monthCount} months`}
          </span>
          <div className="mt-2 text-4xl font-semibold tabular-nums text-gray-900 dark:text-gray-100">
            {summary.hasLimits ? money(summary.left) : '—'}
          </div>
          <p className={`mt-2 text-sm ${summary.left < 0 ? 'text-red-500' : 'text-gray-500 dark:text-gray-400'}`}>
            {!summary.hasLimits
              ? `${money(summary.totalSpent)} spent, with no limits to hold it against`
              : summary.monthCount > 1
                ? `About ${money(summary.totalSpent / summary.monthCount)} a month against limits of ${money(summary.totalLimit / summary.monthCount)}`
              : summary.left < 0
                ? `${money(-summary.left)} beyond the month's limits`
                : summary.perDay !== null
                  ? `About ${money(summary.perDay)} a day for the ${summary.daysRemaining} days remaining`
                  : `${money(summary.left)} unspent over the whole month`}
          </p>
          <div className="relative h-1.5 rounded-full bg-gray-200 dark:bg-gray-700 mt-4 overflow-hidden">
            <div
              className={`absolute inset-y-0 left-0 ${summary.left < 0 ? 'bg-red-500' : 'bg-indigo-500'}`}
              style={{ width: `${summary.totalLimit > 0 ? Math.min(100, (summary.totalSpent / summary.totalLimit) * 100) : 0}%` }}
            />
          </div>
          <div className="flex justify-between gap-3 flex-wrap mt-2 text-xs text-gray-500 dark:text-gray-400">
            <span>
              {money(summary.totalSpent)} spent in limited categories
            </span>
            <span>{summary.hasLimits ? `of ${money(summary.totalLimit)} set aside` : 'no limits set'}</span>
          </div>
            </>
          )}
        </div>

        <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-800 p-5">
          <h3 className="text-sm font-medium text-gray-500 dark:text-gray-400 mb-3">By currency</h3>
          <div className="space-y-1">
            {strip.map(({ currency: c, summary: s }) => (
              <button
                key={c}
                onClick={() => dispatch({ type: 'SET_FILTERS', payload: { currencyMode: 'filtered', filterCurrency: c } })}
                className={`w-full flex items-center justify-between gap-3 px-3 py-2 rounded-lg text-left transition-colors ${
                  c === currency ? 'bg-indigo-50 dark:bg-indigo-900/20' : 'hover:bg-gray-50 dark:hover:bg-gray-800/50'
                }`}
              >
                <span className="text-sm font-medium text-gray-700 dark:text-gray-300">{c}</span>
                <span className={`text-sm tabular-nums ${!s.hasLimits ? 'text-gray-400' : s.left < 0 ? 'text-red-500' : 'text-gray-700 dark:text-gray-300'}`}>
                  {s.hasLimits ? `${formatAmount(s.left, c)} left` : 'no limits'}
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-800 p-5">
        <div className="flex items-end justify-between gap-4 flex-wrap mb-4">
          <h3 className="text-sm font-medium text-gray-500 dark:text-gray-400">Limits &amp; spending</h3>
          <span className="text-xs text-gray-400">
            {summary.monthCount === 1
              ? `Day ${summary.dayOfMonth} of ${summary.daysInMonth}`
              : `${summary.monthCount} months · each limit × ${summary.monthCount}`}{' '}
            · limits from the {config.sheets.budgets} tab
          </span>
        </div>

        {summary.isEmpty ? (
          <div className="text-center py-12 text-gray-400">
            No limits in {currency}. Add rows to the {config.sheets.budgets} tab and reload the file.
          </div>
        ) : (
          <div className="space-y-1">
            {summary.rows.map((row, i) => {
              const key = `${row.category}|${row.subcategory ?? ''}`;
              const firstUnlimited = row.limit === null && (i === 0 || summary.rows[i - 1].limit !== null);
              return (
                <div key={key}>
                  {firstUnlimited && (
                    <h4 className="mt-5 mb-1 px-3 text-xs uppercase tracking-wide text-gray-400">
                      Without a limit{overall ? ' · counted in the monthly limit' : ''}
                    </h4>
                  )}
                  <Row
                    row={row}
                    months={summary.monthCount}
                    isOpen={open === key}
                    onToggle={() => setOpen(open === key ? null : key)}
                  />
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

function Row({ row, months, isOpen, onToggle }: { row: BudgetRow; months: number; isOpen: boolean; onToggle: () => void }) {
  const hasDetail = row.subcategories.length > 0;
  const n = (v: number) => formatNumber(v, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  return (
    <div>
      <button
        onClick={() => hasDetail && onToggle()}
        className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left transition-colors ${
          hasDetail ? 'hover:bg-gray-50 dark:hover:bg-gray-800/50' : 'cursor-default'
        }`}
      >
        {hasDetail && isOpen ? (
          <ChevronDown className="w-4 h-4 text-gray-400 shrink-0" />
        ) : (
          <ChevronRight className={`w-4 h-4 shrink-0 ${hasDetail ? 'text-gray-400' : 'text-transparent'}`} />
        )}
        <span className="flex-1 flex items-baseline gap-2 min-w-0">
          <span className="text-sm font-medium text-gray-800 dark:text-gray-200 truncate">{row.subcategory ?? row.category}</span>
          <span className="text-[10px] uppercase tracking-wide text-gray-400 shrink-0">
            {row.subcategory ? row.category : row.group ?? 'no limit'}
          </span>
        </span>
        <span className="text-sm tabular-nums text-gray-700 dark:text-gray-300 w-40 text-right shrink-0">
          {n(row.spent)}
          {row.limit !== null && <span className="text-xs text-gray-400"> of {n(row.limit)}</span>}
          {months > 1 && (
            <span className="block text-xs text-gray-400">
              ≈ {formatNumber(row.perMonth, { maximumFractionDigits: 0 })}/month
              {row.monthlyLimit !== null && ` of ${formatNumber(row.monthlyLimit, { maximumFractionDigits: 0 })}`}
            </span>
          )}
        </span>
        <span className="relative h-1.5 w-24 rounded-full bg-gray-200 dark:bg-gray-700 overflow-hidden shrink-0">
          {row.limit !== null && (
            <span className={`absolute inset-y-0 left-0 ${TONE_BAR[row.tone]}`} style={{ width: `${row.percentUsed}%` }} />
          )}
        </span>
        <span className="w-32 text-right shrink-0">
          <span className={`block text-sm font-semibold tabular-nums ${TONE_TEXT[row.tone]}`}>
            {row.remaining === null ? '—' : row.remaining >= 0 ? n(row.remaining) : `− ${n(-row.remaining)}`}
          </span>
          {(row.note || row.projectedOverBy > 0) && (
            <span className={`block text-[11px] ${TONE_TEXT[row.tone]}`}>
              {row.note || `≈ ${formatNumber(row.projectedOverBy, { maximumFractionDigits: 0 })} over at this pace`}
            </span>
          )}
          {row.occasions.length > 0 && (
            <span className="block text-[11px] text-gray-500 dark:text-gray-400">
              incl. {row.occasions.map((o) => `${formatNumber(o.amount, { maximumFractionDigits: 0 })} from ${o.name}`).join(', ')}
            </span>
          )}
          {row.committedApart && (
            <span className="block text-[11px] text-gray-500 dark:text-gray-400">
              {row.committedApart.subcategory} kept apart (committed savings)
            </span>
          )}
        </span>
      </button>

      {isOpen && (
        <div className="ml-7 mb-2">
          {row.subcategories.map((sub) => (
            <div key={sub.subcategory} className="flex items-center justify-between px-3 py-1.5 text-sm rounded-lg bg-gray-50 dark:bg-gray-800/30">
              <span className="text-gray-600 dark:text-gray-400">{sub.subcategory}</span>
              <span className="tabular-nums text-gray-600 dark:text-gray-400">{n(sub.spent)}</span>
            </div>
          ))}
          <p className="px-3 pt-1.5 text-xs text-gray-400">
            {row.entries} {row.entries === 1 ? 'entry' : 'entries'}
            {row.hasReturns && ' · a return netted against its purchase'}
          </p>
        </div>
      )}
    </div>
  );
}
