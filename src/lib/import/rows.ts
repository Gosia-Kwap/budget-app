import type { AccountBalance, DataColumn, Transaction, TransactionType } from '../../types';
import { merchantKey, titleCase } from './merchant';
import type { ParsedStatement, StatementLine } from './types';

/**
 * Reviewed lines → rows for the Data tab, as tab-separated text Excel
 * pastes straight into columns.
 */

export interface DraftRow {
  date: Date;
  amount: number;
  currency: string;
  account: string;
  category: string;
  subcategory: string;
  vendor: string;
  description: string;
  context: string;
  type: TransactionType;
}

/**
 * Who was paid. Card payments get the cleaned merchant name ("Lidl", not
 * "LIDL Fil. 211"); payments to people and companies keep the name as the
 * bank wrote it. Either way it keys back to the same merchant next time.
 */
export function vendorOf(line: StatementLine): string {
  const key = merchantKey(line.merchant);
  if (line.bank === 'ubs' && (line.kind === 'card' || line.kind === 'twint')) return titleCase(key) || line.merchant;
  return line.merchant.replace(/\s{2,}/g, ' ').trim();
}

/** The bank's reason for payment ("rent Gosia"), when there is one. */
export function noteOf(line: StatementLine): string {
  return line.bank === 'ubs' ? line.detail : '';
}

/**
 * Description for a workbook without a Vendor column: the vendor, plus the
 * reason for payment. With a Vendor column, Description gets only the reason.
 */
export function describe(line: StatementLine): string {
  const note = noteOf(line);
  return note ? `${vendorOf(line)} · ${note}` : vendorOf(line);
}

/**
 * The workbook account a statement most likely belongs to: same currency,
 * and the bank's name in the account name. Spending accounts win over
 * savings ones. Null when nothing fits; you pick it once.
 */
export function guessAccount(statement: ParsedStatement, accounts: AccountBalance[]): string | null {
  const sameCurrency = accounts.filter((a) => a.currency === statement.currency);
  const named = sameCurrency.filter((a) => a.account.toLowerCase().includes(statement.bank));
  const pool = named.length ? named : sameCurrency.length === 1 ? sameCurrency : [];
  const spending = pool.filter((a) => !a.isSavings);
  return (spending[0] ?? pool[0])?.account ?? null;
}

/** True when the Data tab has a Vendor (or Merchant) column. */
export function hasVendorColumn(columns: DataColumn[] | undefined): boolean {
  return !!columns?.some((c) => ['vendor', 'merchant'].includes(c.name.trim().toLowerCase()));
}

/** Which of your columns the import fills, by header name (case-insensitive). */
const FIELDS: Record<string, (r: DraftRow) => string> = {
  date: (r) => isoDate(r.date),
  amount: (r) => r.amount.toFixed(2),
  currency: (r) => r.currency,
  account: (r) => r.account,
  category: (r) => r.category,
  subcategory: (r) => r.subcategory,
  vendor: (r) => r.vendor,
  merchant: (r) => r.vendor,
  description: (r) => r.description,
  context: (r) => r.context,
  // Plain spending is left empty, as you'd type it.
  type: (r) => (r.type === 'Expense' ? '' : r.type === 'ExpenseReturn' ? 'Return' : r.type),
};

export interface CopyPlan {
  /** The columns copied, left to right: a block you paste at its first column. */
  columns: string[];
  /** Formula columns inside that block: pasting would overwrite them. */
  formulasInside: string[];
  /** Your columns the import has nothing for, inside the block (left empty). */
  emptyInside: string[];
}

/**
 * The block to copy: from the first to the last column the import can fill,
 * leaving out formula columns at either end. Without a column list (an old
 * workbook) it falls back to the template order.
 */
export function copyPlan(columns: DataColumn[] | undefined): CopyPlan {
  const cols = columns?.length
    ? columns
    : ['Date', 'Amount', 'Currency', 'Account', 'Category', 'Subcategory', 'Vendor', 'Description', 'Context', 'Type'].map((name) => ({
        name,
        formula: false,
      }));
  const fillable = (c: DataColumn) => !c.formula && c.name.toLowerCase() in FIELDS;
  const first = cols.findIndex(fillable);
  let last = -1;
  cols.forEach((c, i) => fillable(c) && (last = i));
  const block = first < 0 ? [] : cols.slice(first, last + 1);
  return {
    columns: block.map((c) => c.name),
    formulasInside: block.filter((c) => c.formula).map((c) => c.name),
    emptyInside: block.filter((c) => !c.formula && !(c.name.toLowerCase() in FIELDS)).map((c) => c.name),
  };
}

/** Tab-separated rows, oldest first, no header: paste below your last row. */
export function toTsv(rows: DraftRow[], plan: CopyPlan): string {
  return [...rows]
    .sort((a, b) => a.date.getTime() - b.date.getTime())
    .map((r) =>
      plan.columns
        .map((name) => {
          const f = FIELDS[name.toLowerCase()];
          return f ? clean(f(r)) : '';
        })
        .join('\t')
    )
    .join('\n');
}

/** ISO dates are read as dates by Excel whatever its language. */
export function isoDate(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const clean = (s: string) => s.replace(/[\t\r\n]+/g, ' ');

export interface VendorFillRow {
  row: number;
  entry: Transaction;
  vendor: string;
}

export interface VendorFill {
  /** One value per Excel row, from firstRow to lastRow: paste at the Vendor cell of firstRow. */
  text: string;
  firstRow: number;
  lastRow: number;
  /** Rows that get a vendor. */
  filled: VendorFillRow[];
  /** Rows that already had one; they're copied back unchanged. */
  kept: number;
}

/**
 * A Vendor column for rows already in the workbook. Every row from the first
 * entry down to the last one that gets a vendor, in sheet order: the value
 * it already had, the vendor found for it, or empty. Pasted over the Vendor
 * column, it changes nothing but the empty cells it has a vendor for.
 */
export function vendorFill(transactions: Transaction[], found: Map<Transaction, string>, firstRow: number): VendorFill | null {
  const byRow = new Map<number, Transaction>();
  for (const t of transactions) if (t.row) byRow.set(t.row, t);
  const filled: VendorFillRow[] = [];
  for (const [entry, vendor] of found) {
    if (entry.row && !entry.vendor.trim() && vendor) filled.push({ row: entry.row, entry, vendor });
  }
  if (filled.length === 0) return null;
  filled.sort((a, b) => a.row - b.row);
  const lastRow = filled[filled.length - 1].row;
  const fill = new Map(filled.map((f) => [f.row, f.vendor]));
  const values: string[] = [];
  let kept = 0;
  for (let r = firstRow; r <= lastRow; r++) {
    const own = byRow.get(r)?.vendor.trim() ?? '';
    if (own) kept++;
    values.push(clean(own || fill.get(r) || ''));
  }
  return { text: values.join('\n'), firstRow, lastRow, filled, kept };
}
