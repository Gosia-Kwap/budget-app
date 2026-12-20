import { useCallback, useEffect, useMemo, useState, type RefObject } from 'react';
import { useBudget, useBudgetDispatch } from '../context/BudgetContext';
import {
  addMonths,
  dataSpan,
  describePeriod,
  fromDates,
  keyOfDate,
  lastMonths,
  monthsWithData,
  parseKey,
  shiftPeriod,
  toDates,
  type Period,
} from '../lib/period';

export interface Preset {
  label: string;
  period: Period | null;
}

/**
 * Everything the period picker needs, shared by the ledger and classic looks.
 *
 * Picking: one click on a month selects that month and remembers it as the
 * anchor; a second click selects every month between the two. A click on a
 * year selects the whole year.
 */
export function usePeriod(ref: RefObject<HTMLDivElement | null>) {
  const { data, filters } = useBudget();
  const dispatch = useBudgetDispatch();
  const transactions = useMemo(() => data?.transactions ?? [], [data]);

  const period = fromDates(filters.startDate, filters.endDate);
  const span = useMemo(() => dataSpan(transactions), [transactions]);
  const withData = useMemo(() => monthsWithData(transactions), [transactions]);

  const setPeriod = (p: Period | null) =>
    dispatch({ type: 'SET_FILTERS', payload: { ...toDates(p), occasion: null } });

  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<string | null>(null);
  const close = useCallback(() => {
    setOpen(false);
    setAnchor(null);
  }, [setOpen, setAnchor]);

  // Close on a click outside the picker (the element `ref` points at) or on Escape.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, close, ref]);

  const pickMonth = (key: string) => {
    if (anchor === null) {
      setAnchor(key);
      setPeriod({ from: key, to: key });
      return;
    }
    const [from, to] = anchor <= key ? [anchor, key] : [key, anchor];
    setPeriod({ from, to });
    close();
  };

  const pickYear = (year: number) => {
    setPeriod({ from: `${year}-01`, to: `${year}-12` });
    close();
  };

  const pickPreset = (p: Period | null) => {
    setPeriod(p);
    close();
  };

  const years = useMemo(() => {
    if (!span) return [];
    const out: number[] = [];
    for (let y = parseKey(span.to).year; y >= parseKey(span.from).year; y--) out.push(y);
    return out;
  }, [span]);

  const presets: Preset[] = useMemo(() => {
    const now = keyOfDate(new Date());
    const thisYear = new Date().getFullYear();
    return [
      { label: 'this month', period: { from: now, to: now } },
      { label: 'last 3', period: lastMonths(transactions, 3) },
      { label: 'last 6', period: lastMonths(transactions, 6) },
      { label: 'last 12', period: lastMonths(transactions, 12) },
      { label: 'this year', period: { from: `${thisYear}-01`, to: now } },
      { label: 'all', period: null },
    ];
  }, [transactions]);

  const same = (a: Period | null, b: Period | null) =>
    a === b || (!!a && !!b && a.from === b.from && a.to === b.to);

  /** True for months outside the data, which can't be picked. */
  const outside = (key: string) => !span || key < span.from || key > span.to;

  // While choosing the second month, hovering previews the range.
  const [hover, setHover] = useState<string | null>(null);
  const inSelection = (key: string) => {
    if (anchor && hover) {
      const [a, b] = anchor <= hover ? [anchor, hover] : [hover, anchor];
      return key >= a && key <= b;
    }
    return !!period && key >= period.from && key <= period.to;
  };

  return {
    period,
    label: describePeriod(period),
    shift: (dir: 1 | -1) => {
      if (period) setPeriod(shiftPeriod(period, dir));
      else if (span) setPeriod({ from: span.to, to: span.to });
    },
    canShift: (dir: 1 | -1) => {
      if (!period || !span) return dir === -1 && !!span;
      return dir === -1 ? period.from > span.from : period.to < span.to;
    },
    open,
    toggle: () => (open ? close() : setOpen(true)),
    anchor,
    years,
    presets,
    isPreset: (p: Period | null) => same(p, period),
    pickMonth,
    pickYear,
    pickPreset,
    hasData: (key: string) => withData.has(key),
    outside,
    inSelection,
    setHover,
    monthKey: (year: number, month: number) => addMonths(`${year}-01`, month),
  };
}
