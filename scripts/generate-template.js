/**
 * Writes a budget-template.xlsx with every tab and the exact column headers
 * the app expects, plus a few example rows so the formats are obvious. Run with: npm run template
 */
import XLSX from 'xlsx';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));

// A few example rows: delete them once you start entering your own.
// Columns you fill every time come first; the app finds columns by their
// header name, so you can reorder them freely.
const transactions = [
  {
    Date: '05.01.2026', Amount: -42.5, Currency: 'CHF', Account: 'Everyday',
    Category: 'Food', Subcategory: 'groceries', Description: 'Migros',
    Context: '', Type: '', GroupID: '',
  },
  {
    // Context names an occasion: a move, a visit, a trip. Leave it empty for
    // regular life; the Settings tab fills in the default for the currency.
    Date: '12.01.2026', Amount: -380, Currency: 'CHF', Account: 'Everyday',
    Category: 'Home', Subcategory: 'furniture', Description: 'Shelf and desk',
    Context: 'Moving 2026', Type: '', GroupID: '',
  },
  {
    Date: '14.01.2026', Amount: -64, Currency: 'EUR', Account: 'Euro account',
    Category: 'Food', Subcategory: 'eating out', Description: '',
    Context: '', Type: '', GroupID: '',
  },
  {
    // Paid from money committed on the Accounts tab: kept out of what you
    // "lived on" and out of the averages, shown on its own line instead.
    Date: '20.01.2026', Amount: -1200, Currency: 'CHF', Account: 'Rainy day',
    Category: 'Fixed', Subcategory: 'tuition', Description: 'Spring semester',
    Context: '', Type: '', GroupID: '',
  },
];

// Committed / CommittedFor / CommittedSince: savings that already have a job.
// "2000 committed for tuition, as of 01.01.2026": every tuition payment on or
// after that date lowers the committed amount on its own. Leave the three
// columns empty for accounts with nothing committed.
const accounts = [
  {
    Account: 'Everyday', Currency: 'CHF', Type: 'Everyday',
    StartingBalance: 1000, StartDate: '01.01.2026', 'Current balance': 577.5,
    Committed: '', CommittedFor: '', CommittedSince: '',
  },
  {
    Account: 'Rainy day', Currency: 'CHF', Type: 'Savings',
    StartingBalance: 5000, StartDate: '01.01.2026', 'Current balance': 3800,
    Committed: 2000, CommittedFor: 'tuition', CommittedSince: '01.01.2026',
  },
  {
    Account: 'Euro account', Currency: 'EUR', Type: 'Savings',
    StartingBalance: 2000, StartDate: '01.01.2026', 'Current balance': 1936,
    Committed: '', CommittedFor: '', CommittedSince: '',
  },
];

// The order of this sheet is the order categories appear in the app.
const categories = [
  { Subcategory: 'groceries', Category: 'Food' },
  { Subcategory: 'eating out', Category: 'Food' },
  { Subcategory: 'furniture', Category: 'Home' },
  { Subcategory: 'rent', Category: 'Fixed' },
  { Subcategory: 'tuition', Category: 'Fixed' },
  { Subcategory: 'Salary', Category: 'Income' },
  { Subcategory: 'Savings', Category: 'Transfer' },
];

// Optional. Without this tab the Budget screen shows spend and no limits.
const budgets = [
  { Category: 'Food', Currency: 'CHF', MonthlyLimit: 600, Group: 'variable' },
  { Category: 'Fixed', Currency: 'CHF', MonthlyLimit: 1800, Group: 'fixed' },
  { Category: 'Food', Currency: 'EUR', MonthlyLimit: 250, Group: 'variable' },
];

// One small tab for everything that isn't a list of rows.
// Rate EUR 0.94 means 1 EUR = 0.94 in your home currency. Rates are yours to
// set; the app never looks them up. They are used only to add currencies
// together on the Overview. Every other screen keeps each currency as it is.
const settings = [
  { Setting: 'Home currency', Value: 'CHF' },
  { Setting: 'Rate EUR', Value: 0.94 },
  { Setting: 'Default context CHF', Value: 'Switzerland' },
  { Setting: 'Default context EUR', Value: 'Abroad' },
];

const wb = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(transactions), 'Data');
XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(accounts), 'Accounts');
XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(categories), 'Categories');
XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(budgets), 'Budgets');
XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(settings), 'Settings');

const outPath = join(__dirname, '..', 'budget-template.xlsx');
XLSX.writeFile(wb, outPath);
console.log(`Blank template written to ${outPath}`);
