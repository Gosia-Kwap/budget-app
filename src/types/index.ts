/**
 * An ISO 4217 code as written in your workbook's Currency column — 'CHF',
 * 'EUR', 'PLN', 'GBP', anything. Deliberately a plain string so the app is
 * not limited to a fixed set; see src/lib/currency.ts.
 */
export type Currency = string;
export type TransactionType = 'Expense' | 'Income' | 'Transfer' | 'ExpenseReturn';
export type ActivePage = 'overview' | 'budget' | 'categories' | 'accounts';
export type ViewMode = 'ledger' | 'classic';

export interface Transaction {
  date: Date;
  week: number;
  category: string;
  subcategory: string;
  type: TransactionType;
  amount: number;
  currency: Currency;
  account: string;
  context: string;
  groupId: string | null;
  description: string;
}

export interface AccountBalance {
  account: string;
  startingBalance: number;
  startDate: Date;
  currentBalance: number;
  currency: Currency;
  /** True when this account counts towards the Savings Overview. */
  isSavings: boolean;
}

export interface CategoryMapping {
  subcategory: string;
  category: string;
}

/**
 * A monthly spending limit for one category, in one currency.
 *
 * Limits live at Category level, not Subcategory: the Categories sheet has one
 * row per subcategory, so a limit column there would have to repeat itself.
 * They are per currency because this app never converts between currencies.
 */
export interface CategoryBudget {
  category: string;
  currency: Currency;
  monthlyLimit: number;
  /**
   * 'fixed' for bills you cannot move (rent, insurance), 'variable' for
   * everything you steer week to week. Only variable categories are judged
   * against the pace of the month — a fixed bill paid on the 1st is not
   * "overspending" just because the month has barely started.
   */
  group: BudgetGroup;
}

export type BudgetGroup = 'fixed' | 'variable';

export interface BudgetData {
  transactions: Transaction[];
  accounts: AccountBalance[];
  categories: CategoryMapping[];
  /** Empty when the workbook has no Budgets tab; the UI degrades, never crashes. */
  budgets: CategoryBudget[];
}

export interface FilterState {
  startDate: Date | null;
  endDate: Date | null;
  currencyMode: 'all' | 'filtered';
  filterCurrency: Currency;
}

export interface AppState {
  data: BudgetData | null;
  filters: FilterState;
  activePage: ActivePage;
  darkMode: boolean;
  viewMode: ViewMode;
  loading: boolean;
  error: string | null;
}

export type AppAction =
  | { type: 'SET_DATA'; payload: BudgetData }
  | { type: 'SET_LOADING'; payload: boolean }
  | { type: 'SET_ERROR'; payload: string | null }
  | { type: 'SET_PAGE'; payload: ActivePage }
  | { type: 'SET_FILTERS'; payload: Partial<FilterState> }
  | { type: 'TOGGLE_DARK_MODE' }
  | { type: 'TOGGLE_VIEW_MODE' };
