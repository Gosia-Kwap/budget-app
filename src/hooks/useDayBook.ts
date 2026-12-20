import { useMemo, useState } from 'react';
import { useBudget, useBudgetDispatch } from '../context/BudgetContext';
import { filterByDateRange, resolveExpenseReturns } from '../lib/transforms';
import { makeClassifier, makeConverter } from '../lib/allin';
import {
  groupByDay,
  groupNets,
  matchesKind,
  summarizeOccasions,
  type EntryKind,
} from '../lib/daybook';

/** How many entries to draw before "show more"; a whole volume can be long. */
const PAGE = 200;

/**
 * Everything the day book needs, shared by the ledger and classic views.
 * Rows are the sheet's own, un-netted; occasion totals use netted amounts.
 */
export function useDayBook() {
  const { data, filters } = useBudget();
  const dispatch = useBudgetDispatch();
  const [kind, setKind] = useState<EntryKind>('all');
  const [account, setAccount] = useState('');
  const [limit, setLimit] = useState(PAGE);

  const cls = useMemo(() => (data ? makeClassifier(data) : null), [data]);
  const conv = useMemo(() => (data ? makeConverter(data.settings) : null), [data]);
  const raw = useMemo(() => data?.transactions ?? [], [data]);
  const nets = useMemo(() => groupNets(raw), [raw]);

  const occasions = useMemo(
    () => (cls ? summarizeOccasions(resolveExpenseReturns(raw), cls, conv) : []),
    [raw, cls, conv]
  );
  const occasion = filters.occasion;
  const selectedOccasion = occasion ? occasions.find((o) => o.name === occasion) ?? null : null;

  const accounts = useMemo(
    () => Array.from(new Set(raw.map((t) => t.account).filter(Boolean))).sort(),
    [raw]
  );

  const entries = useMemo(() => {
    // An occasion shows whole, whatever month the picker is on.
    let rows = occasion
      ? raw.filter((t) => cls?.occasionOf(t) === occasion)
      : filterByDateRange(raw, filters.startDate, filters.endDate);
    if (filters.currencyMode === 'filtered') {
      rows = rows.filter((t) => t.currency === filters.filterCurrency);
    }
    if (account) rows = rows.filter((t) => t.account === account);
    return rows.filter((t) => matchesKind(t, kind));
  }, [raw, cls, occasion, filters, account, kind]);

  const shown = useMemo(() => entries.slice().sort((a, b) => b.date.getTime() - a.date.getTime()).slice(0, limit), [entries, limit]);
  const days = useMemo(() => groupByDay(shown), [shown]);

  const setOccasion = (name: string | null) =>
    dispatch({ type: 'SET_FILTERS', payload: { occasion: name } });

  return {
    cls,
    conv,
    days,
    nets,
    total: entries.length,
    shownCount: shown.length,
    showMore: () => setLimit((l) => l + PAGE),
    kind,
    setKind,
    account,
    setAccount,
    accounts,
    occasions,
    occasion,
    selectedOccasion,
    setOccasion,
  };
}

/** Opens the day book on one occasion; used by the Overview's list. */
export function useOpenOccasion() {
  const dispatch = useBudgetDispatch();
  return (name: string) => {
    dispatch({ type: 'SET_FILTERS', payload: { occasion: name } });
    dispatch({ type: 'SET_PAGE', payload: 'daybook' });
  };
}
