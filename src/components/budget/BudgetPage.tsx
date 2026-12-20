import { useMemo, useState } from 'react';
import type { Currency } from '../../types';
import {
  summarizeBudget,
  summarizeMonthlyLimit,
  budgetCurrencies,
  type MonthlyLimitSummary,
  resolveBudgetMonths,
  type BudgetRow,
  type BudgetTone,
} from '../../lib/budget';
import { useBudget, useBudgetDispatch } from '../../context/BudgetContext';
import { useFilteredData } from '../../hooks/useFilteredData';
import { formatAmount } from '../../lib/currency';
import { formatNumber, toRoman } from '../../lib/format';
import { SectionHeading } from '../overview/SummaryCards';
import { config } from '../../config';

/** Ink per tone, straight from the theme tokens. */
const TONE_INK: Record<BudgetTone, string> = {
  over: 'text-vermillion',
  offPace: 'text-brass',
  fixed: 'text-quill',
  onPace: 'text-moss',
  noLimit: 'text-faded',
};

const TONE_BAR: Record<BudgetTone, string> = {
  over: 'bg-vermillion',
  offPace: 'bg-brass',
  fixed: 'bg-quill',
  onPace: 'bg-moss',
  noLimit: 'bg-rule',
};

/** The one grid the header, rows and subcategory rows all align to. */
const COLS = 'grid-cols-[18px_minmax(0,1fr)_200px_minmax(80px,180px)_150px]';

export function BudgetPage() {
  const { data, filters } = useBudget();
  const dispatch = useBudgetDispatch();
  const transactions = useFilteredData();
  const [open, setOpen] = useState<string | null>(null);

  // This screen works in one currency at a time — a limit in CHF can only be
  // judged against CHF spending, and the app never converts.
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

  // The one limit for everything, all currencies in home currency.
  const overall = useMemo(
    () => summarizeMonthlyLimit(data, transactions, months),
    [data, transactions, months]
  );

  // Every currency's headline figure, so the others are never hidden.
  const strip = useMemo(
    () =>
      currencies.map((c) => ({
        currency: c,
        summary: summarizeBudget(data, transactions, c, months),
      })),
    [currencies, data, transactions, months]
  );

  if (!data || currencies.length === 0) {
    return <EmptyLeaf title="a blank leaf —" message="no entries yet" />;
  }

  const money = (n: number) => formatAmount(n, currency);
  const limitedRows = summary.rows.filter((r) => r.limit !== null);
  const unlimitedRows = summary.rows.filter((r) => r.limit === null);

  return (
    <div className="flex flex-col gap-16">
      {/* Hero: what is left, and what that means per day */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-8 lg:gap-x-16 items-end">
        <div className="lg:col-span-2 min-w-0">
          {overall ? (
            <OverallHero o={overall} />
          ) : (
            <>
              <div className="font-smallcaps tracking-[0.24em] text-[15px] text-brass">
                {summary.monthCount === 1
                  ? 'left within your limits this month'
                  : `left within your limits across these ${summary.monthCount} months`}
              </div>
              <div className="mt-2.5 font-display text-[72px] leading-none font-normal text-ink tabular-nums">
                {summary.hasLimits ? money(summary.left) : '—'}
              </div>
              <p className={`mt-2.5 italic text-lg ${heroTone(summary)}`}>
                {heroLine(summary, money)}
              </p>

              <div className="relative h-[3px] bg-rule-soft mt-6">
                <div
                  className={`absolute inset-y-0 left-0 ${summary.left < 0 ? 'bg-vermillion' : 'bg-brass'}`}
                  style={{
                    width: `${
                      summary.totalLimit > 0
                        ? Math.min(100, (summary.totalSpent / summary.totalLimit) * 100)
                        : 0
                    }%`,
                  }}
                />
              </div>
              <div className="flex justify-between gap-3 flex-wrap mt-2 text-[15px] text-quill">
                <span>
                  {money(summary.totalSpent)} spent in limited categories
                  {summary.unlimitedSpent > 0 && ` · ${money(summary.unlimitedSpent)} elsewhere`}
                </span>
                <span className="italic">
                  {summary.hasLimits ? `of ${money(summary.totalLimit)} set aside` : 'no limits set'}
                </span>
              </div>
              <p className="mt-2 italic text-[14px] text-faded">
                A “Monthly limit” row on the {config.sheets.settings} tab would give one limit for everything.
              </p>
            </>
          )}
        </div>

        {/* By currency — clicking a row switches which one this page is about */}
        <div className="min-w-0">
          <div className="font-smallcaps tracking-[0.24em] text-[15px] text-brass pb-2 border-b border-rule">
            category limits, by currency
          </div>
          {strip.map(({ currency: c, summary: s }) => (
            <button
              key={c}
              onClick={() =>
                dispatch({
                  type: 'SET_FILTERS',
                  payload: { currencyMode: 'filtered', filterCurrency: c },
                })
              }
              className={`w-full flex items-baseline justify-between gap-3 px-1.5 py-2.5 border-b border-rule-soft/70 text-left transition-colors duration-150 hover:bg-surface/45 ${
                c === currency ? 'bg-surface/60' : ''
              }`}
            >
              <span className="font-smallcaps tracking-[0.22em] text-[15px] text-faded">
                {c.toLowerCase()}
              </span>
              <span
                className={`font-display text-xl tabular-nums ${
                  !s.hasLimits ? 'text-quill' : s.left < 0 ? 'text-vermillion' : 'text-ink'
                }`}
              >
                {s.hasLimits ? `${formatAmount(s.left, c)} left` : 'no limits'}
              </span>
            </button>
          ))}
        </div>
      </section>

      {/* Limits & spending */}
      <section>
        <SectionHeading
          kicker="Index"
          title="Limits &amp; spending"
          right={
            <span className="italic text-[15px] text-faded">
              {summary.monthCount === 1
                ? `day ${toRoman(summary.dayOfMonth).toLowerCase()} of ${toRoman(summary.daysInMonth).toLowerCase()}`
                : `${summary.monthCount} months · each limit × ${summary.monthCount}`}{' '}
              · limits from the {config.sheets.budgets} tab
            </span>
          }
        />
        <div className="border-t border-rule" />
        <div className="border-t border-rule-soft mt-[2px]" />

        {summary.isEmpty ? (
          <EmptyLeaf
            title={`no limits in ${currency.toLowerCase()} —`}
            message={`add rows to the ${config.sheets.budgets} tab and open the volume again`}
          />
        ) : (
          <>
            <div
              className={`grid ${COLS} gap-5 px-1.5 py-2.5 border-b border-rule-soft font-smallcaps tracking-[0.2em] text-[13.5px] text-quill`}
            >
              <span />
              <span>category</span>
              <span className="text-right">spent · {currency.toLowerCase()}</span>
              <span />
              <span className="text-right">remaining</span>
            </div>

            {limitedRows.length === 0 && (
              <p className="px-1.5 py-4 italic text-faded">
                No limits in {currency.toLowerCase()} yet: add rows to the {config.sheets.budgets} tab.
              </p>
            )}
            {limitedRows.map((row) => (
              <Row
                key={rowKey(row)}
                row={row}
                months={summary.monthCount}
                isOpen={open === rowKey(row)}
                onToggle={() => setOpen(open === rowKey(row) ? null : rowKey(row))}
              />
            ))}
          </>
        )}
      </section>

      {/* Everything no limit covers: listed, counted in the monthly limit, not judged */}
      {unlimitedRows.length > 0 && (
        <section>
          <SectionHeading
            kicker="Unbound"
            title="Without a limit"
            right={
              <span className="italic text-[15px] text-faded">
                {overall
                  ? `counted in the monthly limit${overall.leavesOut.length ? `, except ${overall.leavesOut.join(', ')}` : ''}`
                  : 'not judged'}{' '}
                · {money(summary.unlimitedSpent)}
              </span>
            }
          />
          <div className="border-t border-rule" />
          {unlimitedRows.map((row) => (
            <Row
              key={rowKey(row)}
              row={row}
              months={summary.monthCount}
              leftOut={!!overall && overall.leavesOut.some((c) => c.trim().toLowerCase() === row.category.trim().toLowerCase())}
              isOpen={open === rowKey(row)}
              onToggle={() => setOpen(open === rowKey(row) ? null : rowKey(row))}
            />
          ))}
        </section>
      )}
    </div>
  );
}

const rowKey = (r: BudgetRow) => `${r.category}|${r.subcategory ?? ''}`;

function Row({
  row,
  months,
  leftOut = false,
  isOpen,
  onToggle,
}: {
  row: BudgetRow;
  months: number;
  /** True for a category the monthly limit leaves out (fixed bills). */
  leftOut?: boolean;
  isOpen: boolean;
  onToggle: () => void;
}) {
  const hasDetail = row.subcategories.length > 0;

  return (
    <div className="border-b border-rule-soft/70">
      <button
        onClick={() => hasDetail && onToggle()}
        className={`w-full grid ${COLS} gap-5 items-center px-1.5 py-3.5 text-left transition-colors duration-150 ${
          hasDetail ? 'hover:bg-surface/45' : 'cursor-default'
        }`}
      >
        <span className="text-rule text-[13px]">{hasDetail ? (isOpen ? '▾' : '▸') : ''}</span>

        <span className="flex items-baseline gap-3 min-w-0">
          <span className="italic text-[19px] text-ink truncate">{row.subcategory ?? row.category}</span>
          <span className="font-smallcaps tracking-[0.2em] text-[13px] text-quill shrink-0">
            {row.subcategory
              ? `${row.category}${row.group ? ` · ${row.group}` : ''}`
              : leftOut
                ? 'left out of the monthly limit'
                : row.group ?? ''}
          </span>
        </span>

        <span className="text-right text-[17px] text-ink tabular-nums">
          {formatNumber(row.spent, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          {row.limit !== null && (
            <span className="italic text-[15px] text-quill ml-1.5">
              of {formatNumber(row.limit, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          )}
          {/* Several months: the average month against the limit as typed */}
          {months > 1 && (
            <span className="block italic text-sm text-quill">
              ≈ {formatNumber(row.perMonth, { maximumFractionDigits: 0 })} a month
              {row.monthlyLimit !== null && ` of ${formatNumber(row.monthlyLimit, { maximumFractionDigits: 0 })}`}
            </span>
          )}
        </span>

        {/* A category with no limit gets a dashed track — nothing to fill */}
        <span
          className={`relative h-[3px] ${
            row.limit === null ? 'border-t border-dashed border-rule' : 'bg-rule-soft'
          }`}
        >
          {row.limit !== null && (
            <span
              className={`absolute inset-y-0 left-0 ${TONE_BAR[row.tone]}`}
              style={{ width: `${row.percentUsed}%` }}
            />
          )}
        </span>

        <span className="text-right">
          <span className={`block font-display text-[21px] leading-tight tabular-nums ${TONE_INK[row.tone]}`}>
            {row.remaining === null
              ? '—'
              : row.remaining >= 0
                ? formatNumber(row.remaining, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
                : `− ${formatNumber(-row.remaining, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
          </span>
          {/* Only said when there is something to say */}
          {(row.note || row.projectedOverBy > 0) && (
            <span className={`block mt-0.5 italic text-sm ${TONE_INK[row.tone]}`}>
              {row.note ||
                `≈ ${formatNumber(row.projectedOverBy, { maximumFractionDigits: 0 })} over at this pace`}
            </span>
          )}
          {row.occasions.length > 0 && (
            <span className="block mt-0.5 italic text-sm text-faded">
              incl. {row.occasions
                .map((o) => `${formatNumber(o.amount, { maximumFractionDigits: 0 })} from ${o.name}`)
                .join(', ')}
            </span>
          )}
          {row.committedApart && (
            <span className="block mt-0.5 italic text-sm text-faded">
              {row.committedApart.subcategory} {formatNumber(row.committedApart.amount, { maximumFractionDigits: 0 })} kept apart
            </span>
          )}
        </span>
      </button>

      {isOpen && (
        <div className="px-1.5 pb-3.5">
          {row.subcategories.map((sub) => (
            <div key={sub.subcategory} className={`grid ${COLS} gap-5 items-center py-1`}>
              <span />
              <span className="italic text-base text-faded pl-4 truncate">{sub.subcategory}</span>
              <span className="text-right text-base text-faded tabular-nums">
                {formatNumber(sub.spent, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
              <span className="relative h-[2px] bg-rule-soft/70">
                <span
                  className="absolute inset-y-0 left-0 bg-rule"
                  style={{ width: `${sub.percentOfCategory}%` }}
                />
              </span>
              <span />
            </div>
          ))}
          <p className="pl-4 pt-2 italic text-sm text-quill">
            {row.entries} {row.entries === 1 ? 'entry' : 'entries'}
            {row.hasReturns && ' · a return netted against its purchase'}
            {row.limit === null && ` · no limit set in the ${config.sheets.budgets} tab`}
          </p>
        </div>
      )}
    </div>
  );
}

/** The italic line under the big figure. */
function heroLine(
  summary: ReturnType<typeof summarizeBudget>,
  money: (n: number) => string
): string {
  if (!summary.hasLimits) {
    return `${money(summary.totalSpent)} spent, with no limits to hold it against`;
  }
  if (summary.monthCount > 1) {
    const perMonth = summary.totalSpent / summary.monthCount;
    const limit = summary.totalLimit / summary.monthCount;
    return summary.left < 0
      ? `${money(-summary.left)} beyond the limits · about ${money(perMonth)} a month against ${money(limit)}`
      : `about ${money(perMonth)} a month against limits of ${money(limit)}`;
  }
  if (summary.left < 0) {
    return `${money(-summary.left)} beyond the month's limits`;
  }
  // A finished month has no days left to spread anything over.
  if (summary.perDay === null) {
    return summary.isCurrentMonth
      ? `${money(summary.left)} left on the last day`
      : `${money(summary.left)} unspent over the whole month`;
  }
  return `about ${money(summary.perDay)} a day for the ${summary.daysRemaining} days remaining`;
}

function heroTone(summary: ReturnType<typeof summarizeBudget>): string {
  if (!summary.hasLimits) return 'text-faded';
  if (summary.left < 0) return 'text-vermillion';
  // "Running thin" is relative to the currency, so it is a share of the
  // month's own allowance rather than a hard number of francs.
  if (summary.perDay !== null && summary.totalLimit > 0) {
    const evenPace = summary.totalLimit / summary.daysInMonth;
    if (summary.perDay < evenPace * 0.5) return 'text-brass';
  }
  return 'text-moss';
}

function EmptyLeaf({ title, message }: { title: string; message: string }) {
  return (
    <div className="text-center py-14">
      <p className="font-display text-[28px] italic text-faded">{title}</p>
      <p className="mt-2 italic text-[15px] text-faded">{message}</p>
    </div>
  );
}

/**
 * The big figure when Settings has a monthly limit: what is left of it, all
 * currencies in home currency, fixed bills and committed money left out.
 */
function OverallHero({ o }: { o: MonthlyLimitSummary }) {
  const money = (n: number) => formatAmount(n, o.home);
  const over = o.left < 0;
  const share = o.limit > 0 ? Math.min(100, (o.spent / o.limit) * 100) : 0;

  let line: string;
  if (o.monthCount > 1) {
    line = `about ${money(o.perMonth)} a month against ${money(o.monthlyLimit)}`;
    if (o.monthsOver > 0) line += ` · over in ${o.monthsOver} of ${o.monthCount} months`;
  } else if (over) {
    line = `${money(-o.left)} beyond the monthly limit`;
  } else if (o.perDay !== null) {
    line = `about ${money(o.perDay)} a day for the ${o.daysRemaining} days remaining`;
  } else {
    line = `${money(o.left)} unspent over the whole month`;
  }
  const tone = over ? 'text-vermillion' : o.monthsOver > 0 ? 'text-brass' : 'text-moss';

  return (
    <>
      <div className="font-smallcaps tracking-[0.24em] text-[15px] text-brass">
        {o.monthCount === 1
          ? 'left of the monthly limit'
          : `left of the limit for these ${o.monthCount} months`}
      </div>
      <div className={`mt-2.5 font-display text-[72px] leading-none font-normal tabular-nums ${over ? 'text-vermillion' : 'text-ink'}`}>
        {over ? '− ' : ''}{money(Math.abs(o.left))}
      </div>
      <p className={`mt-2.5 italic text-lg ${tone}`}>{line}</p>

      <div className="relative h-[3px] bg-rule-soft mt-6">
        <div
          className={`absolute inset-y-0 left-0 ${over ? 'bg-vermillion' : 'bg-brass'}`}
          style={{ width: `${share}%` }}
        />
      </div>
      <div className="flex justify-between gap-3 flex-wrap mt-2 text-[15px] text-quill">
        <span>
          {money(o.spent)} spent, every currency counted in {o.home}
          {o.occasions.length > 0 &&
            ` · incl. ${o.occasions.map((x) => `${formatNumber(x.amount, { maximumFractionDigits: 0 })} from ${x.name}`).join(', ')}`}
        </span>
        <span className="italic">of {money(o.limit)}</span>
      </div>
      <p className="mt-2 italic text-[14px] text-faded">
        {o.leavesOut.length > 0 ? `Leaves out ${o.leavesOut.join(', ')}` : 'Counts every category'} and money paid
        from committed savings.
        {o.missingRates.length > 0 &&
          ` Not counted: ${o.missingRates.join(', ')}, which ${o.missingRates.length > 1 ? 'have' : 'has'} no rate on the ${config.sheets.settings} tab.`}
      </p>
    </>
  );
}
