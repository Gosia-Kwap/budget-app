/**
 * Builds a ready-to-paste `Budgets` tab from a workbook you already keep.
 *
 *   npm run budgets-tab                      reads public/data/budget.xlsx
 *   npm run budgets-tab -- path/to/file.xlsx reads that file instead
 *
 * It READS your workbook and never writes to it. Rewriting a real spreadsheet
 * through a library like this can quietly drop formulas, formatting and charts,
 * and your workbook has formulas in it — so the suggestions go into a separate
 * file, `budgets-starter.xlsx`, for you to copy into your own.
 *
 * Every category you actually spend in gets a row, per currency, with a
 * suggested limit based on what you typically spend there — rounded up to
 * something tidy. They are suggestions. Edit them; that's the point.
 */
import XLSX from 'xlsx';
import { existsSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join, resolve } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const projectRoot = join(__dirname, '..');

const input = resolve(projectRoot, process.argv[2] ?? 'public/data/budget.xlsx');
const output = join(projectRoot, 'budgets-starter.xlsx');

if (!existsSync(input)) {
  console.error(`Could not find ${input}`);
  console.error('Pass the path to your workbook, e.g. npm run budgets-tab -- ~/Documents/budget.xlsx');
  process.exit(1);
}

const wb = XLSX.readFile(input);

if (!wb.Sheets['Data']) {
  console.error(`"${input}" has no Data sheet. Sheets found: ${wb.SheetNames.join(', ')}`);
  process.exit(1);
}

/** Same tolerant number reading the app uses, so comma decimals work here too. */
function parseAmount(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  let s = value.trim().replace(/[−–—]/g, '-');
  if (!s) return null;
  let negative = false;
  if (/^\(.*\)$/.test(s)) { negative = true; s = s.slice(1, -1).trim(); }
  s = s.replace(/[^\d.,+-]/g, '');
  if (!s) return null;
  if (s.endsWith('-')) { negative = !negative; s = s.slice(0, -1); }
  if (s.startsWith('-')) { negative = !negative; s = s.slice(1); }
  s = s.replace(/[+-]/g, '');
  if (!s) return null;
  const lastComma = s.lastIndexOf(','), lastDot = s.lastIndexOf('.');
  let decimalAt = -1;
  if (lastComma >= 0 && lastDot >= 0) decimalAt = Math.max(lastComma, lastDot);
  else if (lastComma >= 0 || lastDot >= 0) {
    const at = Math.max(lastComma, lastDot), sep = s[at];
    const occurrences = s.split(sep).length - 1, digitsAfter = s.length - at - 1;
    decimalAt = occurrences > 1 || digitsAfter === 3 ? -1 : at;
  }
  const whole = (decimalAt >= 0 ? s.slice(0, decimalAt) : s).replace(/[.,]/g, '');
  const fraction = decimalAt >= 0 ? s.slice(decimalAt + 1).replace(/[.,]/g, '') : '';
  if (!whole && !fraction) return null;
  const n = Number(`${whole || '0'}.${fraction || '0'}`);
  return Number.isFinite(n) ? (negative ? -n : n) : null;
}

function monthKey(value) {
  if (value instanceof Date) {
    return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}`;
  }
  if (typeof value === 'number') {
    const d = XLSX.SSF.parse_date_code(value);
    return d ? `${d.y}-${String(d.m).padStart(2, '0')}` : null;
  }
  if (typeof value === 'string') {
    const parts = value.trim().split(/[./-]/);
    if (parts.length === 3 && parts[0].length <= 2) return `${parts[2]}-${parts[1].padStart(2, '0')}`;
  }
  return null;
}

// Words that mean "this row is an expense", matching the app's defaults.
const INCOME = ['income', 'przychód', 'przychod'];
const TRANSFER = ['transfer', 'przelew'];
const RETURN = ['expense return', 'expensereturn', 'return', 'refund', 'zwrot'];

const rows = XLSX.utils.sheet_to_json(wb.Sheets['Data']);

// category|currency -> { months: Map<monthKey, total> }
const spend = new Map();

for (const r of rows) {
  const type = String(r['Type'] ?? '').trim().toLowerCase();
  // Transfers are movement, not spending; income isn't budgeted.
  if (INCOME.includes(type) || TRANSFER.includes(type)) continue;

  const amount = parseAmount(r['Amount']);
  const category = String(r['Category'] ?? '').trim();
  const currency = String(r['Currency'] ?? '').trim().toUpperCase();
  const month = monthKey(r['Date']);
  if (amount === null || !category || !currency || !month) continue;

  // A refund reduces what the category cost that month.
  const value = RETURN.includes(type) ? -Math.abs(amount) : Math.abs(amount);

  const key = `${category}|${currency}`;
  if (!spend.has(key)) spend.set(key, { category, currency, months: new Map() });
  const entry = spend.get(key);
  entry.months.set(month, (entry.months.get(month) ?? 0) + value);
}

if (spend.size === 0) {
  console.error('No expense rows found, so there is nothing to suggest limits for.');
  process.exit(1);
}

/** Round up to something a person would actually write down. */
function tidy(n) {
  if (n <= 0) return 0;
  if (n < 50) return Math.ceil(n / 5) * 5;
  if (n < 500) return Math.ceil(n / 10) * 10;
  return Math.ceil(n / 50) * 50;
}

const budgets = Array.from(spend.values())
  .map(({ category, currency, months }) => {
    const totals = Array.from(months.values());
    const average = totals.reduce((s, v) => s + v, 0) / totals.length;
    const busiest = Math.max(...totals);
    return {
      category,
      currency,
      monthsSeen: totals.length,
      average,
      // A limit at the average would be breached half the time. Sit a little
      // above it, but never below the worst month by much.
      suggested: tidy(Math.max(average * 1.1, busiest * 0.9)),
    };
  })
  .filter((b) => b.suggested > 0)
  .sort((a, b) => (a.currency === b.currency ? b.average - a.average : a.currency.localeCompare(b.currency)));

const sheetRows = budgets.map((b) => ({
  Category: b.category,
  Currency: b.currency,
  MonthlyLimit: b.suggested,
  // Everything starts variable; mark your rent and insurance as fixed so the
  // app stops judging them against how far through the month you are.
  Group: 'variable',
}));

const out = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(out, XLSX.utils.json_to_sheet(sheetRows), 'Budgets');
XLSX.writeFile(out, output);

console.log(`Read ${rows.length} rows from ${input}`);
console.log(`Wrote ${sheetRows.length} suggested limits to ${output}\n`);

let currency = null;
for (const b of budgets) {
  if (b.currency !== currency) {
    currency = b.currency;
    console.log(`  ${currency}`);
  }
  const avg = b.average.toFixed(2).padStart(10);
  console.log(
    `    ${b.category.padEnd(16)} avg ${avg} over ${String(b.monthsSeen).padStart(2)} month${b.monthsSeen === 1 ? ' ' : 's'}` +
      `  ->  suggest ${String(b.suggested).padStart(6)}`
  );
}

console.log(`
Next:
  1. Open ${output} and the workbook you keep, side by side in Excel.
  2. Right-click the "Budgets" tab -> Move or Copy -> choose your workbook -> tick "Create a copy".
  3. Adjust the limits, and set Group to "fixed" for bills you cannot move (rent, insurance, phone).
  4. Reload the app.

Your workbook was only read, never written to — formulas and formatting are untouched.`);
