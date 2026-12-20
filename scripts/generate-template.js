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
    Category: 'Food', Subcategory: 'groceries', Vendor: 'Migros', Description: '',
    Context: '', Type: '', GroupID: '',
  },
  {
    // Context names an occasion: a move, a visit, a trip. Leave it empty for
    // regular life; the Settings tab fills in the default for the currency.
    Date: '12.01.2026', Amount: -380, Currency: 'CHF', Account: 'Everyday',
    Category: 'Home', Subcategory: 'furniture', Vendor: '', Description: 'Shelf and desk',
    Context: 'Moving 2026', Type: '', GroupID: '',
  },
  {
    Date: '14.01.2026', Amount: -64, Currency: 'EUR', Account: 'Euro account',
    Category: 'Food', Subcategory: 'eating out', Vendor: '', Description: '',
    Context: '', Type: '', GroupID: '',
  },
  {
    // Committed: put money aside inside an account for something. Nothing
    // leaves the account; the Accounts screen shows it as committed, not yours.
    // Subcategory says what it is for. A negative amount releases money again.
    Date: '01.01.2026', Amount: 2000, Currency: 'CHF', Account: 'Rainy day',
    Category: '', Subcategory: 'tuition', Vendor: '', Description: 'Tuition still to pay',
    Context: '', Type: 'Committed', GroupID: '',
  },
  {
    // One Committed row a month makes a commitment grow, e.g. loan interest.
    Date: '31.01.2026', Amount: 12.5, Currency: 'CHF', Account: 'Rainy day',
    Category: '', Subcategory: 'student loan', Vendor: '', Description: 'Loan interest January',
    Context: '', Type: 'Committed', GroupID: '',
  },
  {
    // Spending in a committed subcategory lowers the commitment, and is kept
    // out of what you "lived on" and out of the averages.
    Date: '20.01.2026', Amount: -1200, Currency: 'CHF', Account: 'Rainy day',
    Category: 'Fixed', Subcategory: 'tuition', Vendor: '', Description: 'Spring semester',
    Context: '', Type: '', GroupID: '',
  },
];

// Committed money comes from Committed rows on Data, not from this tab. Extra
// columns you add here for yourself are ignored.
const accounts = [
  {
    Account: 'Everyday', Currency: 'CHF', Type: 'Everyday',
    StartingBalance: 1000, StartDate: '01.01.2026', 'Current balance': 577.5,
  },
  {
    Account: 'Rainy day', Currency: 'CHF', Type: 'Savings',
    StartingBalance: 5000, StartDate: '01.01.2026', 'Current balance': 3800,
  },
  {
    Account: 'Euro account', Currency: 'EUR', Type: 'Savings',
    StartingBalance: 2000, StartDate: '01.01.2026', 'Current balance': 1936,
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
// Subcategory is optional: fill it in to limit one part of a category.
const budgets = [
  { Category: 'Food', Subcategory: 'eating out', Currency: 'CHF', MonthlyLimit: 100, Group: 'variable' },
  { Category: 'Food', Subcategory: '', Currency: 'CHF', MonthlyLimit: 600, Group: 'variable' },
  { Category: 'Food', Subcategory: '', Currency: 'EUR', MonthlyLimit: 250, Group: 'variable' },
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
  // The most to spend in a month, every currency counted in the home currency.
  { Setting: 'Monthly limit', Value: 1800 },
  // Categories it leaves out, comma-separated: fixed bills that don't move.
  { Setting: 'Monthly limit leaves out', Value: 'Fixed' },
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
