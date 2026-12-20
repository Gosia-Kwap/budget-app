import * as XLSX from 'xlsx';
import { config } from '../config';
import type { BudgetData, Transaction, AccountBalance, CategoryMapping, CategoryBudget, BudgetGroup, Currency, TransactionType, WorkbookSettings, DataColumn } from '../types';

/**
 * Thrown when the workbook doesn't look like the app expects. The message is
 * written to be read by the person who made the spreadsheet, not by a
 * developer — it names the sheet, the missing columns, and what was found
 * instead.
 */
export class WorkbookError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WorkbookError';
  }
}

const REQUIRED_TRANSACTION_COLUMNS = ['Date', 'Amount', 'Currency'];
const REQUIRED_ACCOUNT_COLUMNS = ['Account', 'Currency'];
const REQUIRED_CATEGORY_COLUMNS = ['Subcategory', 'Category'];
const REQUIRED_BUDGET_COLUMNS = ['Category', 'Currency', 'MonthlyLimit'];

function parseDate(value: unknown): Date | null {
  if (value instanceof Date) return value;
  if (typeof value === 'number') {
    // Excel serial date
    const date = XLSX.SSF.parse_date_code(value);
    if (!date) return null;
    return new Date(date.y, date.m - 1, date.d);
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    // DD.MM.YYYY / DD-MM-YYYY / DD/MM/YYYY
    const parts = trimmed.split(/[./-]/);
    if (parts.length === 3 && parts[0].length <= 2) {
      const [d, m, y] = parts.map(Number);
      if (!Number.isNaN(d) && !Number.isNaN(m) && !Number.isNaN(y)) {
        return new Date(y, m - 1, d);
      }
    }
    // Anything else the browser understands, e.g. YYYY-MM-DD
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return null;
}

/**
 * Reads a money cell, whichever way the spreadsheet wrote it:
 *
 *   -10.00  ·  -10,00  ·  1 234,50  ·  1.234,50  ·  1,234.50  ·  1'234.50
 *   (10,00) for a negative, and a trailing minus as some exports write it
 *
 * A number arrives here as a number and is used as-is. It arrives as TEXT
 * only when the spreadsheet itself stored text — which is what Excel does
 * when a cell's decimal separator doesn't match its locale (typing "-10,00"
 * into an Excel running with a dot decimal, for instance). Those cells are
 * invisible to Excel's own SUM too, so such a workbook looks wrong in Excel
 * before it ever reaches this app.
 *
 * Reading them anyway means the app is right even when the sheet is odd.
 * Returns null when the text isn't a number at all, so the caller can say so
 * out loud instead of silently counting it as zero.
 */
export function parseAmount(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;

  // Normalise the dashes that stand in for a minus sign before anything else
  // strips them: U+2212 minus, en dash, em dash.
  let s = value.trim().replace(/[−–—]/g, '-');
  if (!s) return null;

  let negative = false;

  // Accounting format: (10,00) is a negative ten.
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1).trim();
  }

  // Drop currency symbols and codes, and the spaces (including non-breaking
  // ones) and apostrophes used as thousands separators — but keep the signs,
  // because a minus can sit after a currency code ("PLN -10,00") and losing
  // it would turn an expense into income.
  s = s.replace(/[^\d.,+-]/g, '');
  if (!s) return null;

  // A sign at either end: leading normally, trailing as some exports write it.
  if (s.endsWith('-')) {
    negative = !negative;
    s = s.slice(0, -1);
  }
  if (s.startsWith('-')) {
    negative = !negative;
    s = s.slice(1);
  }
  s = s.replace(/[+-]/g, '');
  if (!s) return null;

  // Which separator is the decimal point?
  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');
  let decimalAt = -1;

  if (lastComma >= 0 && lastDot >= 0) {
    // Both present, so the later one is the decimal and the other groups
    // thousands: 1.234,50 and 1,234.50 both mean the same amount.
    decimalAt = Math.max(lastComma, lastDot);
  } else if (lastComma >= 0 || lastDot >= 0) {
    const at = Math.max(lastComma, lastDot);
    const separator = s[at];
    const occurrences = s.split(separator).length - 1;
    const digitsAfter = s.length - at - 1;
    // Repeated (1.234.567) groups thousands. So does a final group of
    // exactly three digits (1,234), since money never has three decimal
    // places — which is what makes "-10,00" unambiguously ten, not ten
    // thousand, whatever locale wrote it.
    decimalAt = occurrences > 1 || digitsAfter === 3 ? -1 : at;
  }

  const whole = (decimalAt >= 0 ? s.slice(0, decimalAt) : s).replace(/[.,]/g, '');
  const fraction = decimalAt >= 0 ? s.slice(decimalAt + 1).replace(/[.,]/g, '') : '';
  if (!whole && !fraction) return null;

  const parsed = Number(`${whole || '0'}.${fraction || '0'}`);
  if (!Number.isFinite(parsed)) return null;

  return negative ? -parsed : parsed;
}

function normalizeType(type: string): TransactionType {
  const t = type?.trim().toLowerCase();
  const { income, transfer, expenseReturn, committed } = config.transactionTypes;
  if (income.includes(t)) return 'Income';
  // Also catches the usual misspellings (commited, comitted, comited …): a
  // missed one would silently count as spending.
  if (committed.includes(t) || /^kom+it+(ed|ment)?$|^com+it+(ed|ment)?$/.test(t)) return 'Committed';
  if (transfer.includes(t)) return 'Transfer';
  if (expenseReturn.includes(t)) return 'ExpenseReturn';
  return 'Expense';
}

/**
 * Currency codes are taken as written (upper-cased and trimmed) — the app
 * doesn't hold a list of "allowed" currencies, so nothing gets silently
 * relabelled as something else.
 */
function normalizeCurrency(c: unknown): Currency {
  return String(c ?? '').trim().toUpperCase();
}

/** True when the text contains any of the savings words from config.ts. */
function looksLikeSavings(text: string): boolean {
  const t = text.trim().toLowerCase();
  if (!t) return false;
  return config.savingsAccountWords.some((w) => w && t.includes(w.toLowerCase()));
}

function isTruthyFlag(value: unknown): boolean {
  const v = String(value ?? '').trim().toLowerCase();
  return v === 'true' || v === 'yes' || v === 'y' || v === '1' || v === 'x';
}

function sheetOrThrow(wb: XLSX.WorkBook, configKey: keyof typeof config.sheets): XLSX.WorkSheet {
  const name = config.sheets[configKey];
  const sheet = wb.Sheets[name];
  if (!sheet) {
    throw new WorkbookError(
      `This workbook has no sheet named "${name}" (the ${configKey} sheet). ` +
        `Sheets found: ${wb.SheetNames.map((s) => `"${s}"`).join(', ') || 'none'}. ` +
        `Rename your sheet, or change sheets.${configKey} in src/config.ts.`
    );
  }
  return sheet;
}

/**
 * The literal header row of a sheet. Read from row 1 rather than from the
 * keys of a parsed row, because blank cells simply don't produce keys — a
 * first transaction with no Description would otherwise look like a
 * workbook with no Description column at all.
 */
function sheetHeaders(sheet: XLSX.WorkSheet): string[] {
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, blankrows: false });
  const first = rows[0];
  if (!Array.isArray(first)) return [];
  return first.map((h) => String(h ?? '').trim()).filter(Boolean);
}

function requireColumns(sheet: XLSX.WorkSheet, required: string[], sheetName: string): Set<string> {
  const headers = new Set(sheetHeaders(sheet));
  if (headers.size === 0) {
    throw new WorkbookError(`The "${sheetName}" sheet is empty — it needs a header row and at least one row of data.`);
  }
  const missing = required.filter((c) => !headers.has(c));
  if (missing.length > 0) {
    throw new WorkbookError(
      `The "${sheetName}" sheet is missing the column${missing.length > 1 ? 's' : ''} ` +
        `${missing.map((m) => `"${m}"`).join(', ')}. ` +
        `Columns found: ${Array.from(headers).map((h) => `"${h}"`).join(', ')}.`
    );
  }
  return headers;
}

export async function parseExcelFile(file: File | ArrayBuffer): Promise<BudgetData> {
  const buffer = file instanceof File ? await file.arrayBuffer() : file;

  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(buffer, { type: 'array' });
  } catch (e) {
    throw new WorkbookError(`That file could not be opened as a spreadsheet (${String(e)}).`);
  }

  const transactions = parseTransactions(workbook);
  const accounts = parseAccounts(workbook);
  const categories = parseCategories(workbook);
  const budgets = parseBudgets(workbook);
  const settings = parseSettings(workbook);

  if (transactions.length === 0) {
    throw new WorkbookError(
      `The "${config.sheets.transactions}" sheet has no usable rows — every row needs at least a Date and an Amount.`
    );
  }

  const dataRef = workbook.Sheets[config.sheets.transactions]?.['!ref'];
  const dataFirstRow = dataRef ? XLSX.utils.decode_range(dataRef).s.r + 2 : 2;
  return { transactions, accounts, categories, budgets, settings, dataColumns: dataColumnsOf(workbook), dataFirstRow };
}

/**
 * The Data tab's header row, left to right, and which columns hold formulas
 * (most of their filled cells are formulas). The import uses this to copy
 * rows in your column order and to never paste over a formula.
 */
function dataColumnsOf(wb: XLSX.WorkBook): DataColumn[] {
  const sheet = wb.Sheets[config.sheets.transactions];
  if (!sheet?.['!ref']) return [];
  const range = XLSX.utils.decode_range(sheet['!ref']);
  const columns: DataColumn[] = [];
  for (let c = range.s.c; c <= range.e.c; c++) {
    const head = sheet[XLSX.utils.encode_cell({ r: range.s.r, c })];
    const name = head ? String(head.v ?? '').trim() : '';
    let filled = 0;
    let formulas = 0;
    for (let r = range.s.r + 1; r <= Math.min(range.e.r, range.s.r + 400); r++) {
      const cell = sheet[XLSX.utils.encode_cell({ r, c })];
      if (!cell) continue;
      filled++;
      if (cell.f) formulas++;
    }
    columns.push({ name, formula: filled > 0 && formulas / filled > 0.5 });
  }
  // Trailing unnamed columns are just the sheet's used range, not columns.
  while (columns.length && !columns[columns.length - 1].name) columns.pop();
  return columns;
}

function parseTransactions(wb: XLSX.WorkBook): Transaction[] {
  const name = config.sheets.transactions;
  const sheet = sheetOrThrow(wb, 'transactions');
  requireColumns(sheet, REQUIRED_TRANSACTION_COLUMNS, name);
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet);

  const badDates: number[] = [];
  const badAmounts: { row: number; value: string }[] = [];

  const transactions: Transaction[] = [];
  rows.forEach((r, i) => {
    if (r['Date'] == null || r['Amount'] == null) return;
    // A cell holding only spaces counts as an empty row, not a broken one.
    if (typeof r['Amount'] === 'string' && r['Amount'].trim() === '') return;

    const date = parseDate(r['Date']);
    if (!date) {
      badDates.push(i + 2); // +2: header row, and spreadsheets are 1-indexed
      return;
    }

    const amount = parseAmount(r['Amount']);
    if (amount === null) {
      badAmounts.push({ row: i + 2, value: String(r['Amount']) });
      return;
    }
    transactions.push({
      date,
        week: Number(r['Week']) || 0,
      category: String(r['Category'] ?? ''),
      subcategory: String(r['Subcategory'] ?? ''),
      type: normalizeType(String(r['Type'] ?? '')),
      amount,
      currency: normalizeCurrency(r['Currency']),
      account: String(r['Account'] ?? ''),
      context: String(r['Context'] ?? ''),
      groupId: r['GroupID'] ? String(r['GroupID']) : null,
      description: String(r['Description'] ?? ''),
      vendor: String(r['Vendor'] ?? r['Merchant'] ?? '').trim(),
      // SheetJS keeps each row's 0-based position in the sheet, blank rows counted.
      row: ((r as { __rowNum__?: number }).__rowNum__ ?? i + 1) + 1,
    });
  });

  if (badDates.length > 0) {
    throw new WorkbookError(
      `The "${name}" sheet has ${badDates.length} row${badDates.length > 1 ? 's' : ''} with a date that ` +
        `couldn't be read (row${badDates.length > 1 ? 's' : ''} ${badDates.slice(0, 5).join(', ')}` +
        `${badDates.length > 5 ? ', …' : ''}). Use real Excel dates or the DD.MM.YYYY format.`
    );
  }

  if (badAmounts.length > 0) {
    const shown = badAmounts.slice(0, 5).map((b) => `row ${b.row} ("${b.value}")`).join(', ');
    throw new WorkbookError(
      `The "${name}" sheet has ${badAmounts.length} amount${badAmounts.length > 1 ? 's' : ''} that ` +
        `could not be read as a number: ${shown}${badAmounts.length > 5 ? ', …' : ''}. ` +
        `Check that cell for stray characters — and note that if it looks left-aligned in Excel, ` +
        `Excel is treating it as text, which is why your own totals there are wrong too.`
    );
  }

  const missingCurrency = transactions.filter((t) => !t.currency).length;
  if (missingCurrency > 0) {
    throw new WorkbookError(
      `${missingCurrency} row${missingCurrency > 1 ? 's' : ''} in "${name}" ha${missingCurrency > 1 ? 've' : 's'} ` +
        `no Currency. Every amount needs a currency code (CHF, EUR, GBP …) so it isn't counted in the wrong total.`
    );
  }

  return transactions;
}

function parseAccounts(wb: XLSX.WorkBook): AccountBalance[] {
  const name = config.sheets.accounts;
  const sheet = sheetOrThrow(wb, 'accounts');
  // A `Type` or `Savings` column is the reliable way to mark savings accounts.
  // Without one, fall back to matching the account name — see config.ts.
  const headers = requireColumns(sheet, REQUIRED_ACCOUNT_COLUMNS, name);
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet);
  const hasTypeColumn = headers.has('Type');
  const hasSavingsColumn = headers.has('Savings');

  return rows
    .filter((r) => r['Account'] != null)
    .map((r) => {
      const account = String(r['Account'] ?? '');
      let isSavings: boolean;
      if (hasSavingsColumn) {
        isSavings = isTruthyFlag(r['Savings']);
      } else if (hasTypeColumn) {
        isSavings = looksLikeSavings(String(r['Type'] ?? ''));
      } else {
        isSavings = looksLikeSavings(account);
      }

      return {
        account,
        // 'StartingB' / 'Current b' are truncated headers some older
        // workbooks were saved with — kept so those files still open.
        startingBalance: parseAmount(r['StartingBalance'] ?? r['StartingB']) ?? 0,
        startDate: parseDate(r['StartDate']) ?? new Date(),
        currentBalance: parseAmount(r['Current balance'] ?? r['CurrentBalance'] ?? r['Current b']) ?? 0,
        currency: normalizeCurrency(r['Currency']),
        isSavings,
      };
    });
}


const EMPTY_SETTINGS: WorkbookSettings = {
  homeCurrency: null, rates: {}, defaultContexts: {}, monthlyLimit: null, monthlyLimitLeavesOut: [],
};

/**
 * The Settings tab: two columns, Setting and Value. Recognised settings:
 *
 *   Home currency          CHF
 *   Rate EUR               0.94     (1 EUR = 0.94 CHF)
 *   Default context EUR    Austria  (what an empty Context means)
 *
 * Optional, and unknown rows are ignored, so it can hold notes too.
 */
function parseSettings(wb: XLSX.WorkBook): WorkbookSettings {
  const name = config.sheets.settings;
  const sheet = wb.Sheets[name];
  if (!sheet) return EMPTY_SETTINGS;
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet);
  if (rows.length === 0) return EMPTY_SETTINGS;
  requireColumns(sheet, ['Setting', 'Value'], name);

  const settings: WorkbookSettings = { ...EMPTY_SETTINGS, rates: {}, defaultContexts: {}, monthlyLimitLeavesOut: [] };
  for (const r of rows) {
    const key = String(r['Setting'] ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
    const value = r['Value'];
    if (!key || value == null || String(value).trim() === '') continue;

    if (key === 'home currency') {
      settings.homeCurrency = normalizeCurrency(value);
    } else if (key.startsWith('rate ')) {
      const currency = normalizeCurrency(key.slice(5));
      const rate = parseAmount(value);
      if (rate === null || rate <= 0) {
        throw new WorkbookError(
          `The "${String(r['Setting'])}" row on the "${name}" sheet needs a positive number ` +
            `(how much of your home currency one ${currency} is worth), not "${String(value)}".`
        );
      }
      settings.rates[currency] = rate;
    } else if (key.startsWith('default context ')) {
      settings.defaultContexts[normalizeCurrency(key.slice(16))] = String(value).trim();
    } else if (key === 'monthly limit') {
      const limit = parseAmount(value);
      if (limit === null || limit <= 0) {
        throw new WorkbookError(
          `The "Monthly limit" row on the "${name}" sheet needs a positive number, not "${String(value)}".`
        );
      }
      settings.monthlyLimit = limit;
    } else if (key === 'monthly limit leaves out' || key === 'monthly limit excludes') {
      settings.monthlyLimitLeavesOut = String(value)
        .split(/[,;]/)
        .map((c) => c.trim())
        .filter(Boolean);
    }
  }
  return settings;
}

function parseCategories(wb: XLSX.WorkBook): CategoryMapping[] {
  const name = config.sheets.categories;
  const sheet = wb.Sheets[name];
  // The Categories sheet is optional: without it the app still works, it just
  // falls back to alphabetical ordering instead of your preferred order.
  if (!sheet) return [];

  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet);
  if (rows.length === 0) return [];
  requireColumns(sheet, REQUIRED_CATEGORY_COLUMNS, name);

  return rows
    .filter((r) => r['Subcategory'] != null)
    .map((r) => ({
      subcategory: String(r['Subcategory'] ?? ''),
      category: String(r['Category'] ?? ''),
      keywords: String(r['Keywords'] ?? '')
        .split(/[,;]/)
        .map((k) => k.trim())
        .filter(Boolean),
    }));
}

/**
 * Monthly spending limits, one row per category per currency.
 *
 * Entirely optional: without this tab the Budget screen still shows what you
 * spent, just with no limits to hold it against. A limit that can't be read as
 * a number is reported rather than silently treated as zero, which would make
 * a category look wildly overspent.
 */
function parseBudgets(wb: XLSX.WorkBook): CategoryBudget[] {
  const name = config.sheets.budgets;
  const sheet = wb.Sheets[name];
  if (!sheet) return [];

  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet);
  if (rows.length === 0) return [];
  requireColumns(sheet, REQUIRED_BUDGET_COLUMNS, name);

  const badLimits: { row: number; value: string }[] = [];
  const budgets: CategoryBudget[] = [];

  rows.forEach((r, i) => {
    const category = String(r['Category'] ?? '').trim();
    if (!category) return;

    const monthlyLimit = parseAmount(r['MonthlyLimit']);
    if (monthlyLimit === null) {
      badLimits.push({ row: i + 2, value: String(r['MonthlyLimit'] ?? '') });
      return;
    }

    const subcategory = String(r['Subcategory'] ?? '').trim();
    budgets.push({
      category,
      subcategory: subcategory || null,
      currency: normalizeCurrency(r['Currency']),
      // A limit is a size, not a direction — a negative one is a typo.
      monthlyLimit: Math.abs(monthlyLimit),
      group: normalizeBudgetGroup(r['Group']),
    });
  });

  if (badLimits.length > 0) {
    const shown = badLimits.slice(0, 5).map((b) => `row ${b.row} ("${b.value}")`).join(', ');
    throw new WorkbookError(
      `The "${name}" sheet has ${badLimits.length} MonthlyLimit value${badLimits.length > 1 ? 's' : ''} ` +
        `that could not be read as a number: ${shown}${badLimits.length > 5 ? ', …' : ''}.`
    );
  }

  const missingCurrency = budgets.filter((b) => !b.currency).length;
  if (missingCurrency > 0) {
    throw new WorkbookError(
      `${missingCurrency} row${missingCurrency > 1 ? 's' : ''} in "${name}" ha${missingCurrency > 1 ? 've' : 's'} ` +
        `no Currency. A limit only means something against spending in the same currency.`
    );
  }

  return budgets;
}

/** Anything that isn't recognisably a fixed bill is treated as variable. */
function normalizeBudgetGroup(value: unknown): BudgetGroup {
  const v = String(value ?? '').trim().toLowerCase();
  return v === 'fixed' || v === 'sta\u0142e' || v === 'stale' ? 'fixed' : 'variable';
}
