import { useMemo } from 'react';
import { useBudget } from '../../context/BudgetContext';
import { useOpenOccasion } from '../../hooks/useDayBook';
import { makeClassifier, makeConverter } from '../../lib/allin';
import { resolveExpenseReturns } from '../../lib/transforms';
import { summarizeOccasions } from '../../lib/daybook';
import { formatDate, formatNumber, toRoman } from '../../lib/format';
import { SectionHeading } from './SummaryCards';

/**
 * Every occasion (anything typed in the Context column) that touches the
 * period, newest first, with its dates and what the whole occasion cost, even
 * the part outside the period. Each one opens in the day book.
 */
export function SundryAccounts() {
  const { data, filters } = useBudget();
  const open = useOpenOccasion();
  const { startDate, endDate } = filters;
  const occasions = useMemo(() => {
    if (!data) return [];
    return summarizeOccasions(
      resolveExpenseReturns(data.transactions),
      makeClassifier(data),
      makeConverter(data.settings)
    ).filter((o) => (!startDate || o.last >= startDate) && (!endDate || o.first <= endDate));
  }, [data, startDate, endDate]);
  if (occasions.length === 0) return null;

  const home = data?.settings.homeCurrency;
  const span = (a: Date, b: Date) =>
    a.toDateString() === b.toDateString()
      ? formatDate(a, { day: 'numeric', month: 'short', year: 'numeric' })
      : `${formatDate(a, { day: 'numeric', month: 'short' })} – ${formatDate(b, { day: 'numeric', month: 'short', year: 'numeric' })}`;

  return (
    <section className="mb-12">
      <SectionHeading
        kicker="Occasions"
        title="Sundry accounts"
        right={<span className="italic text-[16px]">anything typed in the Context column</span>}
      />
      <div className="border-t border-rule" />
      <div className="border-t border-rule-soft mt-[2px]" />
      <div className="overflow-x-auto">
        {occasions.map((o, i) => {
          const native = Array.from(o.byCurrency.entries())
            .map(([c, v]) => `${c.toLowerCase()} ${formatNumber(Math.round(v))}`)
            .join(' · ');
          const onlyHome = o.byCurrency.size === 1 && home != null && o.byCurrency.has(home);
          return (
            <div
              key={o.name}
              className="grid grid-cols-[44px_minmax(160px,1.4fr)_minmax(170px,1.2fr)_minmax(150px,1.3fr)_110px_160px] gap-x-4 items-baseline py-3.5 border-b border-rule-soft/70 min-w-[860px]"
            >
              <span className="font-smallcaps tracking-[0.22em] text-brass">{toRoman(occasions.length - i).toLowerCase()}</span>
              <span className="italic text-[19px] truncate">{o.name}</span>
              <span className="text-[16px] text-faded">
                {span(o.first, o.last)} · {o.entries} {o.entries === 1 ? 'entry' : 'entries'}
              </span>
              <span className="text-[16px] text-faded">{native}</span>
              <span className="font-display text-[21px] text-right tabular-nums">
                {o.homeTotal !== null ? `${onlyHome ? '' : '≈ '}${formatNumber(Math.round(o.homeTotal))}` : '—'}
              </span>
              <span className="text-right">
                <button
                  onClick={() => open(o.name)}
                  className="text-[16px] text-vermillion hover:text-ink"
                >
                  open in day book →
                </button>
              </span>
            </div>
          );
        })}
      </div>
      <p className="mt-3 italic text-faded text-[15px]">
        {home ? `Totals in ${home} at your rates; each currency is also shown as it was spent. ` : ''}Newest first.
      </p>
    </section>
  );
}
