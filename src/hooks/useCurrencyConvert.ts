import { useMemo } from 'react';
import { useBudget } from '../context/BudgetContext';
import type { Transaction } from '../types';
import { makeConverter, toHomeTransactions } from '../lib/allin';

/**
 * The transactions in the header's currency choice: every currency apart
 * ("all"), all converted into the home currency ("in chf"), or one currency.
 */
export function useCurrencyConvert(transactions: Transaction[]): Transaction[] {
  const { filters, data } = useBudget();
  const conv = useMemo(() => (data ? makeConverter(data.settings) : null), [data]);

  return useMemo(() => {
    if (filters.currencyMode === 'all') {
      return filters.inHome && conv ? toHomeTransactions(transactions, conv) : transactions;
    }
    return transactions.filter((t) => t.currency === filters.filterCurrency);
  }, [transactions, filters.currencyMode, filters.filterCurrency, filters.inHome, conv]);
}
