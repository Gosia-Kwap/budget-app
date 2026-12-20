import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react';
import { useRef } from 'react';
import { usePeriod } from '../../../hooks/usePeriod';
import { formatDate } from '../../../lib/format';

const MONTHS = Array.from({ length: 12 }, (_, m) => formatDate(new Date(2000, m, 1), { month: 'short' }));

/** Classic look of the period picker: same behaviour as the ledger one. */
export function PeriodPicker() {
  const ref = useRef<HTMLDivElement>(null);
  const p = usePeriod(ref);
  const arrow = 'p-1.5 rounded-lg text-gray-500 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-800 disabled:opacity-30 transition-colors';

  return (
    <div ref={ref} className="relative flex items-center gap-1">
      <button onClick={() => p.shift(-1)} disabled={!p.canShift(-1)} className={arrow} aria-label="Earlier period">
        <ChevronLeft className="w-4 h-4" />
      </button>
      <button
        onClick={p.toggle}
        aria-expanded={p.open}
        className="flex items-center gap-2 px-3 py-1.5 text-sm font-medium rounded-lg border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800 whitespace-nowrap"
      >
        <Calendar className="w-3.5 h-3.5 text-gray-400" />
        {p.label}
      </button>
      <button onClick={() => p.shift(1)} disabled={!p.canShift(1)} className={arrow} aria-label="Later period">
        <ChevronRight className="w-4 h-4" />
      </button>

      {p.open && (
        <div
          className="absolute right-0 top-full mt-2 z-30 w-[min(92vw,560px)] rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 shadow-lg p-4"
          onMouseLeave={() => p.setHover(null)}
        >
          <div className="flex flex-wrap gap-1.5 pb-3 mb-2 border-b border-gray-100 dark:border-gray-800">
            {p.presets.map((pr) => (
              <button
                key={pr.label}
                onClick={() => p.pickPreset(pr.period)}
                className={`px-2.5 py-1 rounded-full text-xs capitalize ${
                  p.isPreset(pr.period)
                    ? 'bg-indigo-600 text-white'
                    : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300'
                }`}
              >
                {pr.label}
              </button>
            ))}
          </div>
          <div className="max-h-[50vh] overflow-y-auto">
            {p.years.map((year) => (
              <div key={year} className="grid grid-cols-[48px_repeat(12,minmax(0,1fr))] items-center gap-0.5 py-0.5">
                <button onClick={() => p.pickYear(year)} className="text-left text-xs font-semibold text-gray-500 hover:text-indigo-600">
                  {year}
                </button>
                {MONTHS.map((name, m) => {
                  const key = p.monthKey(year, m);
                  const disabled = p.outside(key);
                  const selected = p.inSelection(key);
                  return (
                    <button
                      key={key}
                      disabled={disabled}
                      onClick={() => p.pickMonth(key)}
                      onMouseEnter={() => p.setHover(key)}
                      className={`py-1 rounded text-xs ${
                        disabled
                          ? 'text-gray-300 dark:text-gray-700 cursor-default'
                          : selected
                            ? `bg-indigo-600 text-white ${p.anchor === key ? 'ring-2 ring-indigo-300' : ''}`
                            : p.hasData(key)
                              ? 'text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800'
                              : 'text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800'
                      }`}
                    >
                      {name}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
          <p className="mt-2 text-xs text-gray-500">
            {p.anchor ? 'Now click the last month of the period.' : 'Click a month, then another to take the months between. Click a year for all of it.'}
          </p>
        </div>
      )}
    </div>
  );
}
