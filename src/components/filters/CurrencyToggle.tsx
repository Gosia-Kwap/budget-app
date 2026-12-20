import { useMemo } from 'react';
import { useBudget, useBudgetDispatch } from '../../context/BudgetContext';
import { listCurrencies } from '../../lib/currency';

export function CurrencyToggle() {
  const { filters, data } = useBudget();
  const dispatch = useBudgetDispatch();

  // Whatever currencies the workbook actually contains, in the order they
  // first appear in it.
  const currencies = useMemo(() => listCurrencies(data), [data]);

  // Nothing to toggle between when everything is in one currency.
  if (currencies.length < 2) return null;

  const isAll = filters.currencyMode === 'all';
  const home = data?.settings.homeCurrency;
  const cls = (active: boolean) =>
    `pb-[2px] border-b transition-colors duration-150 ${
      active
        ? 'text-vermillion border-vermillion'
        : 'text-faded border-transparent hover:text-ink hover:border-rule'
    }`;

  return (
    <div className="flex items-center gap-3 font-smallcaps tracking-[0.12em] text-[16px]">
      <button
        onClick={() => dispatch({ type: 'SET_FILTERS', payload: { currencyMode: 'all', inHome: false } })}
        className={cls(isAll && !filters.inHome)}
        title="Every currency, each apart"
      >
        all
      </button>
      {home && (
        <button
          onClick={() => dispatch({ type: 'SET_FILTERS', payload: { currencyMode: 'all', inHome: true } })}
          className={cls(isAll && filters.inHome)}
          title={`Every currency, converted into ${home} at the Settings rates`}
        >
          in {home.toLowerCase()}
        </button>
      )}
      {currencies.map((c) => {
        const active = !isAll && filters.filterCurrency === c;
        return (
          <button
            key={c}
            onClick={() =>
              dispatch({
                type: 'SET_FILTERS',
                payload: { currencyMode: 'filtered', filterCurrency: c },
              })
            }
            className={`pb-[2px] border-b transition-colors duration-150 ${
              active
                ? 'text-vermillion border-vermillion'
                : 'text-faded border-transparent hover:text-ink hover:border-rule'
            }`}
          >
            {c.toLowerCase()}
          </button>
        );
      })}
    </div>
  );
}
