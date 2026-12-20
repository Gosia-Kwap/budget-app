/**
 * An ISO 4217 code as written in your workbook's Currency column — 'CHF',
 * 'EUR', 'PLN', 'GBP', anything. Deliberately a plain string so the app is
 * not limited to a fixed set; see src/lib/currency.ts.
 */
export type Currency = string;
/**
 * Committed: money in an account put aside for something (tuition, a loan).
 * Nothing leaves the account; the amount moves from "yours" to "committed".
 * Never income or spending.
 */
export type TransactionType = 'Expense' | 'Income' | 'Transfer' | 'ExpenseReturn' | 'Committed';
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
  /** Data tab, Vendor (or Merchant) column: who was paid. What the import learns from. */
  vendor: string;
  /** The Excel row this entry is on (1 = the first row of the sheet). */
  row?: number;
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
  /**
   * The most to spend in a month, all currencies counted in the home
   * currency. Null when not set.
   */
  monthlyLimit: number | null;
  /** Categories the monthly limit leaves out (fixed bills), as written. */
  monthlyLimitLeavesOut: string[];
}

export interface CategoryMapping {
  subcategory: string;
  category: string;
  /** Categories tab, Keywords column: merchant words that mean this subcategory. */
  keywords?: string[];
}

/** One column of the Data tab, in sheet order. */
export interface DataColumn {
  name: string;
  /** True when its cells are Excel formulas: the import never writes there. */
  formula: boolean;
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
  /** Set when the limit is for one subcategory only (e.g. eating out). */
  subcategory: string | null;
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
  /** The Data tab's columns, left to right, so imported rows paste into place. */
  dataColumns?: DataColumn[];
  /** The Excel row of the first entry under the Data header. */
  dataFirstRow?: number;
}

export interface FilterState {
  startDate: Date | null;
  endDate: Date | null;
  currencyMode: 'all' | 'filtered';
  /**
   * With currencyMode 'all': show everything converted into the home currency
   * (Settings rates) instead of each currency apart. Screens where converting
   * means nothing (Budget, Accounts, Day book) keep currencies apart.
   */
  inHome: boolean;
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
