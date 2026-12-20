import { Fragment, useMemo } from 'react';
import type { Transaction, Currency } from '../../types';
import { summarizeByCurrency } from '../../lib/transforms';
import { currencySymbol, formatAmount } from '../../lib/currency';
import { formatDate, formatNumber } from '../../lib/format';
import { useBudget } from '../../context/BudgetContext';
import {
  makeClassifier,
  makeConverter,
  monthKeyOf,
  regularMonthKept,
  summarizeAllIn,
} from '../../lib/allin';
import { dataSpan, describePeriod, fromDates, periodLength } from '../../lib/period';

interface Props {
  transactions: Transaction[];
  /** Every transaction, netted, for the "a regular month keeps" comparison. */
  allTransactions?: Transaction[];
}

/**
 * With a home currency in Settings and the toggle on "all", the period is
 * summed up in one currency: earned, lived on, kept. Otherwise each currency
 * gets its own column, as before.
 */
export function SummaryCards({ transactions, allTransactions }: Props) {
  const { data, filters } = useBudget();
  const conv = useMemo(() => (data ? makeConverter(data.settings) : null), [data]);
  if (data && conv && filters.currencyMode === 'all') {
    return (
      <AllInSummaryView
        transactions={transactions}
        allTransactions={allTransactions ?? transactions}
      />
    );
  }
  return <PerCurrencySummary transactions={transactions} />;
}

function AllInSummaryView({
  transactions,
  allTransactions,
}: {
  transactions: Transaction[];
  allTransactions: Transaction[];
}) {
  const { data, filters } = useBudget();
  const cls = useMemo(() => makeClassifier(data!), [data]);
  const conv = useMemo(() => makeConverter(data!.settings)!, [data]);
  const s = useMemo(() => summarizeAllIn(transactions, cls, conv), [transactions, cls, conv]);

  const today = new Date();
  const start = filters.startDate;
  const period = fromDates(filters.startDate, filters.endDate) ?? dataSpan(data!.transactions);
  const monthCount = period ? periodLength(period) : 1;
  const isOneMonth = !!start && monthCount === 1;
  const nowKey = monthKeyOf(today);
  const runsToDate = !!period && period.from <= nowKey && period.to >= nowKey;
  const kicker = start
    ? `${describePeriod(period).toLowerCase()}${runsToDate ? ' · to date' : ''}`
    : 'the whole volume';

  const regularKeeps = useMemo(
    () => (isOneMonth ? regularMonthKept(allTransactions, cls, conv, monthKeyOf(start!)) : null),
    [allTransactions, cls, conv, start, isOneMonth]
  );

  // The last time committed money was spent, for "none this month · last …".
  const lastCommitted = useMemo(() => {
    if (!start) return null;
    let last: Transaction | null = null;
    for (const t of allTransactions) {
      if (t.date >= start || cls.kindOf(t) !== 'committed') continue;
      if (!last || t.date > last.date) last = t;
    }
    if (!last) return null;
    const month = monthKeyOf(last.date);
    const sum = summarizeAllIn(
      allTransactions.filter((t) => monthKeyOf(t.date) === month),
      cls,
      conv
    ).committedTotal;
    return { date: last.date, amount: sum };
  }, [allTransactions, cls, conv, start]);

  const home = conv.home;
  const money = (n: number) => `${home} ${formatNumber(Math.round(n))}`;
  const approx = (n: number, isHome: boolean) =>
    `${isHome ? '' : '≈ '}${formatNumber(Math.round(n))}`;
  const rates = Object.entries(data!.settings.rates)
    .filter(([c]) => c !== home)
    .map(([c, r]) => `${currencySymbol(c)}1 = ${formatNumber(r, { maximumFractionDigits: 4 })}`);
  // Tuition-style commitments: money spent from them. A loan that only gets
  // interest put aside has no spending yet and shows under "set aside" instead.
  const spentFrom = new Set(
    allTransactions.filter((t) => cls.kindOf(t) === 'committed').map((t) => cls.committedFor(t)!)
  );
  const committedLabel = s.committed.map((c) => c.subcategory).join(', ') ||
    cls.committedSubcategories.filter((c) => spentFrom.has(c)).join(', ');

  return (
    <section className="mb-12">
      <SectionHeading kicker={kicker} title="Earned, lived on, kept" />
      <div className="border-t border-rule">
        <div className="border-t border-rule-soft mt-[2px]" />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-y-8 py-7">
        <div className="md:pr-10">
          <div className="font-smallcaps tracking-[0.24em] text-[16px] text-faded">earned</div>
          <div className="font-display text-5xl text-moss mt-2 whitespace-nowrap">{money(s.earned)}</div>
        </div>

        <div className="md:px-10 md:border-l md:border-rule-soft">
          <div className="font-smallcaps tracking-[0.24em] text-[16px] text-faded">lived on</div>
          <div className="font-display text-5xl text-vermillion mt-2 whitespace-nowrap">{money(s.livedOn)}</div>
          <div className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-1 mt-4 text-[17px]">
            {s.regularByContext.map((c) => (
              <Fragment key={c.context}>
                <span className="italic">{c.context}</span>
                <span className="text-right">{approx(c.amount, s.allHome)}</span>
              </Fragment>
            ))}
            {s.occasionsTotal !== 0 && (
              <>
                <span className="italic">
                  occasions
                  <span className="text-quill"> · {s.occasions.map((o) => o.name).join(', ')}</span>
                </span>
                <span className="text-right">{approx(s.occasionsTotal, s.allHome)}</span>
              </>
            )}
          </div>
        </div>

        <div className="md:pl-10 md:border-l md:border-rule-soft">
          <div className="font-smallcaps tracking-[0.24em] text-[16px] text-faded">kept</div>
          <div className={`font-display text-5xl mt-2 whitespace-nowrap ${s.kept >= 0 ? 'text-moss' : 'text-vermillion'}`}>
            {s.kept >= 0 ? '+ ' : '− '}{money(Math.abs(s.kept))}
          </div>
          {monthCount > 1 && (
            <div className="italic text-quill text-[16px] mt-2">
              {s.kept >= 0 ? 'keeps' : 'short by'} about {money(Math.abs(s.kept) / monthCount)} a month · lived on about{' '}
              {money(s.livedOn / monthCount)} a month, over {monthCount} months
            </div>
          )}
          {isOneMonth && regularKeeps !== null && (
            <div className="italic text-quill text-[16px] mt-2">
              a regular month keeps about {money(regularKeeps)}
            </div>
          )}
        </div>
      </div>

      <div className="border-t border-rule-soft pt-3 flex flex-wrap justify-between gap-x-8 gap-y-2 text-[16px] text-faded">
        {committedLabel ? (
          <span className="italic">
            <span className="not-italic font-smallcaps tracking-[0.22em] text-[15px] text-brass mr-3">
              {committedLabel}, kept apart
            </span>
            {s.committedTotal !== 0
              ? `${money(s.committedTotal)} paid from committed savings · with it, ${money(s.livedOn + s.committedTotal)} spent`
              : `none paid ${isOneMonth ? 'this month' : 'in this period'}${
                  lastCommitted ? ` · last ${money(lastCommitted.amount)} in ${formatDate(lastCommitted.date, { month: 'long', year: 'numeric' })}` : ''
                }`}
          </span>
        ) : <span />}
        {s.setAside.length > 0 && (
          <span className="italic">
            <span className="not-italic font-smallcaps tracking-[0.22em] text-[15px] text-brass mr-3">
              set aside {isOneMonth ? 'this month' : 'in this period'}
            </span>
            {s.setAside
              .map((e) => `${formatAmount(e.amount, e.currency)} for ${e.subcategory}`)
              .join(' · ')}
            <span className="text-quill"> · not in lived on</span>
          </span>
        )}
        {!s.allHome && rates.length > 0 && (
          <span className="italic">all in {home} at your rates: {rates.join(' · ')}</span>
        )}
      </div>
      {s.missingRates.length > 0 && (
        <p className="mt-2 italic text-vermillion text-[16px]">
          Left out: {s.missingRates.join(', ')}, which {s.missingRates.length > 1 ? 'have' : 'has'} no rate on the
          Settings tab. Add a row like “Rate {s.missingRates[0]}” to count {s.missingRates.length > 1 ? 'them' : 'it'}.
        </p>
      )}
      <div className="border-t border-rule mt-3" />
    </section>
  );
}

type Col = {
  label: string;
  key: 'income' | 'expenses' | 'net' | 'transfers';
  tone: 'moss' | 'vermillion' | 'brass' | 'indigo';
};

const COLS: Col[] = [
  { label: 'Income',    key: 'income',    tone: 'moss' },
  { label: 'Expenses',  key: 'expenses',  tone: 'vermillion' },
  { label: 'Net',       key: 'net',       tone: 'brass' },
  { label: 'Transfers', key: 'transfers', tone: 'indigo' },
];

const toneClass: Record<Col['tone'], string> = {
  moss: 'text-moss',
  vermillion: 'text-vermillion',
  brass: 'text-brass',
  indigo: 'text-indigoink',
};

function PerCurrencySummary({ transactions }: { transactions: Transaction[] }) {
  const summary = useMemo(() => summarizeByCurrency(transactions), [transactions]);
  const currencies = Array.from(summary.keys()).sort();

  return (
    <section className="mb-10">
      <SectionHeading kicker="Recapitulation" title="Summary of the period" />

      <div className="border-t border-rule">
        <div className="border-t border-rule-soft mt-[2px]" />
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-x-8 md:gap-x-12 py-6">
        {COLS.map((col, idx) => (
          <div
            key={col.key}
            className={`relative ${idx > 0 ? 'md:pl-8 md:border-l md:border-rule-soft' : ''}`}
          >
            <div className="font-smallcaps tracking-[0.24em] text-[16px] text-faded mb-4">
              {col.label}
            </div>
            <div className="space-y-2">
              {currencies.map((c) => {
                const s = summary.get(c)!;
                let val: number;
                if (col.key === 'net') val = s.net;
                else if (col.key === 'transfers') val = s.transfers;
                else if (col.key === 'income') val = s.income;
                else val = Math.abs(s.expenses);
                if (col.key === 'transfers' && val === 0) return null;

                const isNegativeNet = col.key === 'net' && val < 0;
                const display = formatLedger(Math.abs(val), c);

                return (
                  <div key={c} className="flex items-baseline justify-between gap-3">
                    <span className="font-smallcaps tracking-[0.2em] text-[16px] text-quill">
                      {c.toLowerCase()}
                    </span>
                    <span className={`font-display text-xl font-normal ${toneClass[col.tone]} ${isNegativeNet ? 'text-vermillion' : ''}`}>
                      {col.key === 'net' && val !== 0 && (val > 0 ? '+ ' : '− ')}
                      {display}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      <div className="border-t border-rule-soft" />
      <div className="border-t border-rule mt-[2px]" />
    </section>
  );
}

function formatLedger(n: number, c: Currency): string {
  const sym = currencySymbol(c);
  const fixed = n >= 1000
    ? formatNumber(n, { maximumFractionDigits: 0 })
    : n.toFixed(2);
  return `${sym} ${fixed}`;
}

export function SectionHeading({
  kicker,
  title,
  right,
}: {
  kicker?: string;
  title: string;
  right?: React.ReactNode;
}) {
  return (
    <div className="flex items-end justify-between mb-4 gap-6 flex-wrap">
      <div>
        {kicker && (
          <div className="font-smallcaps tracking-[0.24em] text-[16px] text-brass mb-2">
            {kicker}
          </div>
        )}
        <h2 className="font-display text-4xl font-normal text-ink leading-none">
          {title}
        </h2>
      </div>
      {right && <div className="text-faded">{right}</div>}
    </div>
  );
}
