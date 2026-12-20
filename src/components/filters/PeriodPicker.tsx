import { useRef } from 'react';
import { usePeriod } from '../../hooks/usePeriod';
import { formatDate } from '../../lib/format';

const MONTHS = Array.from({ length: 12 }, (_, m) =>
  formatDate(new Date(2000, m, 1), { month: 'short' }).toLowerCase().replace('.', '')
);

/**
 * The one period every screen reads: ‹ Oct – Dec 2025 ›. The arrows move the
 * whole period by its own length; the label opens a year-by-month grid.
 */
export function PeriodPicker() {
  const ref = useRef<HTMLDivElement>(null);
  const p = usePeriod(ref);

  const arrow = (dir: 1 | -1) => (
    <button
      onClick={() => p.shift(dir)}
      disabled={!p.canShift(dir)}
      className="text-faded hover:text-vermillion disabled:opacity-30 disabled:hover:text-faded transition-colors duration-150 text-xl leading-none"
      aria-label={dir === -1 ? 'Earlier period' : 'Later period'}
    >
      {dir === -1 ? '‹' : '›'}
    </button>
  );

  return (
    <div ref={ref} className="relative flex items-center gap-2.5">
      {arrow(-1)}
      <button
        onClick={p.toggle}
        aria-expanded={p.open}
        className="py-1 text-lg font-serif italic text-ink border-b border-faded hover:border-vermillion transition-colors duration-150 min-w-[12ch] text-center whitespace-nowrap"
      >
        {p.label.toLowerCase()} <span className="not-italic text-faded text-sm">▾</span>
      </button>
      {arrow(1)}

      {p.open && (
        <div
          className="absolute right-0 top-full mt-3 z-30 bg-page border border-rule shadow-[0_10px_30px_rgba(12,18,6,0.18)] p-5 w-[min(92vw,620px)]"
          onMouseLeave={() => p.setHover(null)}
        >
          <div className="flex flex-wrap gap-x-5 gap-y-2 pb-3 mb-3 border-b border-rule-soft font-smallcaps tracking-[0.2em] text-[15px]">
            {p.presets.map((pr) => (
              <button
                key={pr.label}
                onClick={() => p.pickPreset(pr.period)}
                className={`pb-[2px] border-b transition-colors duration-150 ${
                  p.isPreset(pr.period)
                    ? 'text-vermillion border-vermillion'
                    : 'text-faded border-transparent hover:text-ink'
                }`}
              >
                {pr.label}
              </button>
            ))}
          </div>

          <div className="max-h-[50vh] overflow-y-auto">
            {p.years.map((year) => (
              <div key={year} className="grid grid-cols-[56px_repeat(12,minmax(0,1fr))] items-center gap-0.5 py-1">
                <button
                  onClick={() => p.pickYear(year)}
                  className="text-left font-display text-[17px] text-brass hover:text-vermillion"
                  title={`The whole of ${year}`}
                >
                  {year}
                </button>
                {MONTHS.map((name, m) => {
                  const key = p.monthKey(year, m);
                  const disabled = p.outside(key);
                  const selected = p.inSelection(key);
                  const isAnchor = p.anchor === key;
                  return (
                    <button
                      key={key}
                      disabled={disabled}
                      onClick={() => p.pickMonth(key)}
                      onMouseEnter={() => p.setHover(key)}
                      className={`py-1.5 text-[15px] font-smallcaps tracking-[0.1em] transition-colors duration-100 ${
                        disabled
                          ? 'text-rule-soft cursor-default'
                          : selected
                            ? `bg-vermillion/85 text-page ${isAnchor ? 'ring-1 ring-ink' : ''}`
                            : p.hasData(key)
                              ? 'text-ink hover:bg-surface'
                              : 'text-rule hover:bg-surface'
                      }`}
                    >
                      {name}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>

          <p className="mt-3 pt-2 border-t border-rule-soft italic text-[14px] text-quill">
            {p.anchor
              ? 'Now click the last month of the period.'
              : 'Click a month, then another to take every month between. Click a year for the whole year.'}
          </p>
        </div>
      )}
    </div>
  );
}
