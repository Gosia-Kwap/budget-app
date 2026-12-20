/**
 * An ISO 4217 code as written in your workbook's Currency column — 'CHF',
 * 'EUR', 'PLN', 'GBP', anything. Deliberately a plain string so the app is
 * not limited to a fixed set; see src/lib/currency.ts.
 */
export type Currency = string;
export type TransactionType = 'Expense' | 'Income' | 'Transfer' | 'ExpenseReturn';
export type ActivePage = 'overview' | 'budget' | 'daybook' | 'categories' | 'accounts';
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
  /**
   * Money in this account that already has a job, e.g. tuition still to pay.
   * Null when the Committed column is empty.
   */
  commitment: Commitment | null;
}

/**
 * "5000 committed for czesne, as of 01.12.2026". Payments in that
 * subcategory on or after `since` lower what is still committed; every
 * payment in it, of any date, is kept out of what you lived on.
 */
export interface Commitment {
  amount: number;
  /** The Subcategory whose payments draw on this money, as written in Data. */
  subcategory: string;
  /** Null when CommittedSince is empty: then no payment lowers the amount. */
  since: Date | null;
}

/**
 * The Settings tab: single values that belong to no account or category.
 * Every field degrades to "not set" so a workbook without the tab still opens.
 */
export interface WorkbookSettings {
  /** The currency the Overview adds everything up in. Null when not set. */
  homeCurrency: Currency | null;
  /** 1 unit of the key currency = this much home currency. */
  rates: Record<Currency, number>;
  /** What an empty Context means, per currency, e.g. CHF → Switzerland. */
  defaultContexts: Record<Currency, string>;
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
  settings: WorkbookSettings;
}

export interface FilterState {
  startDate: Date | null;
  endDate: Date | null;
  currencyMode: 'all' | 'filtered';
  filterCurrency: Currency;
  /**
   * The day book's occasion filter. Set from the Overview's list of
   * occasions; while set, the day book ignores the month picker so an
   * occasion that crosses months shows whole.
   */
  occasion: string | null;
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
