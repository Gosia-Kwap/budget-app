# Budget

A private budgeting dashboard that reads an Excel file you keep yourself. Nothing is uploaded anywhere — your spreadsheet is read inside your own browser. There's no account to make, no server, and no internet connection involved once it's running.

It shows **several currencies side by side** without ever converting between them (CHF stays CHF, EUR stays EUR), tracks a balance per account, and cancels refunds against the original purchase even when the refund arrives in a different month.

Two looks, switchable from the header: **ledger** (the default, styled like a printed accounts book) and **classic** (a plain dashboard with a dark mode).

---

## Setting it up

**You don't need to know how to code to use this.** You do need to run a few commands once.

### 1. Install Node.js

If you've never used Node before, download the **LTS** version from [nodejs.org](https://nodejs.org) and install it. To check it worked, open Terminal (Mac) or Command Prompt (Windows) and type:

```bash
node --version
```

If it prints a number like `v22.11.0`, you're set.

### 2. Start the app

In Terminal, move into this folder and run these three commands, one at a time:

```bash
npm install        # once, the first time only — downloads what the app needs
npm run template   # creates budget-template.xlsx for you to fill in
npm run dev        # starts the app
```

The last one prints a web address, usually `http://localhost:5173`. Open it in your browser.

The app only works while that command is running. Leave the Terminal window open while you use it, and press `Ctrl+C` in it when you're done. Next time, `npm run dev` is the only command you need.

### 3. Put your numbers in

Open `budget-template.xlsx`, delete the example rows, and fill in your own — the layout is explained under [The spreadsheet](#the-spreadsheet) below. Then either:

- **drag the file onto the page**, every time you open the app, or
- **save it as `public/data/budget.xlsx`** and it opens automatically from then on.

Anything in the `public/data/` folder stays on your computer and is never committed to git.

Want to see what the app looks like before typing in a year of your own spending? `npm run mock` fills it with fake data.

### All the commands

| command | what it does |
| --- | --- |
| `npm run dev` | start the app |
| `npm run template` | create a blank `budget-template.xlsx` |
| `npm run mock` | fill the app with fake data to try it out |
| `npm run budgets-tab` | suggest monthly limits from your own spending |
| `npm run build` | package it up for hosting |
| `npm run preview` | check the packaged version |
| `npm run lint` | check the code (for developers) |
| `npm test` | run the tests (for developers) |

---

## Making it yours

**Open [`src/config.ts`](src/config.ts) in any text editor.** It's written for non-programmers, it explains each setting next to the setting itself, and it tells you the three rules for editing it without breaking anything. That file holds the app's name, the tagline, your date and number format, and which accounts count as savings.

The one worth changing immediately is `locale`, which controls how every date and amount is written — `pl-PL` gives you `1 234,50`, `de-CH` gives `1'234.50`, `en-GB` gives `1,234.50`.

Your **categories, accounts and currencies are not in that file** — they come from your spreadsheet. To add a category or start tracking a new currency, just type it into the spreadsheet. Nothing in the code needs to change.

---

## The spreadsheet

Your Excel file needs the tabs `Data` and `Accounts`. `Categories`, `Budgets` and `Settings` are optional. Column names must be spelled and capitalised exactly as below. If one is wrong, the app tells you which tab and which column rather than just showing an empty page.

### `Data` — one row per transaction

This is the tab you'll live in.

| column | needed? | what goes in it |
| --- | --- | --- |
| `Date` | **required** | a real date cell, or text like `05.11.2025` |
| `Amount` | **required** | **negative for spending**, positive for money coming in |
| `Currency` | **required** | `CHF`, `EUR`, `PLN`, `GBP`, `SEK` — any currency code |
| `Type` | optional | leave empty for normal spending; see below |
| `Category` | optional | the broad group, e.g. `Food` |
| `Subcategory` | optional | the detail, e.g. `groceries` |
| `Account` | optional | must match a name from the `Accounts` tab |
| `GroupID` | optional | links a refund to its purchase — see below |
| `Vendor` | optional | who was paid (`Lidl`, `SBB`). The import fills it in and learns from it; also accepted as `Merchant` |
| `Description` | optional | your own note. Names the entry in the day book; when empty, the vendor or subcategory is shown instead |
| `Context` | optional | leave empty for everyday life; type a name for an occasion, see below |

**About `Type`:** leave it empty for ordinary spending. Write `Income` for money arriving, `Transfer` for moving money between your own accounts, `Expense Return` for a refund, and `Committed` to put money aside (see below). You can use your own language's words instead — they're listed in `src/config.ts`.

**About `Context`:** leave it empty for ordinary life. The app fills in the
default for the currency from the `Settings` tab (e.g. CHF → Switzerland,
EUR → Austria). Type a name only for an **occasion**: something out of the
ordinary you'd like to total up later, like `Moving 2026`, `Ania visit Mar` or
`Rome 2026`. Occasions count in what you lived on and against your Budget
limits, but stay out of the monthly averages, and the Overview lists each one
with what it cost. Add a month or year to the name so two trips don't merge.

**About `Committed`:** a `Committed` row sets money aside inside an account
for something, without it leaving the account. Write the account, the amount
(positive to set aside, negative to release) and, in `Subcategory`, what it is
for: e.g. `5000 · CHF · UBS Save · czesne · Committed` on 01.12.2026.

- The Accounts screen splits that account's balance into **yours** and
  **committed**.
- Spending in that subcategory, in that currency, from the first `Committed`
  row on, lowers what is still committed on its own. Older payments don't
  count. That spending is also kept out of what you "lived on", out of the
  averages and out of the Budget limits, and shown on its own line instead.
- A commitment that grows, such as interest on a student loan, gets one
  `Committed` row a month. The Overview shows what was set aside in the month
  under its headline, outside "lived on".
- `Committed` rows are never income or spending and don't change any balance.

**About `Amount`:** spending must be negative. A grocery shop is `-45.30`, not `45.30`. This is the single most common mistake.

### `Accounts` — one row per account

| column | needed? | what goes in it |
| --- | --- | --- |
| `Account` | **required** | the name you use in the `Data` tab |
| `Currency` | **required** | one currency per account |
| `Type` | optional | write `Savings` here for savings accounts |
| `StartingBalance` | optional | what it held on `StartDate` |
| `StartDate` | optional | when you started tracking it |
| `Current balance` | optional | note the lowercase `b` |

Money that already has a job comes from `Committed` rows on the `Data` tab, not from this tab. Any extra columns you keep here for yourself are ignored.

If you have a savings account, adding the `Type` column and writing `Savings` in it is the reliable way to make the Savings Overview work. Without that column, the app guesses from the account's **name** instead, looking for the words listed in `savingsAccountWords` in `src/config.ts` — by default `sav`, `spar` and `oszcz`. **An empty Savings Overview is almost always this.**

### `Budgets` — optional, sets your monthly limits

Only needed for the Budget screen. Without it that screen still shows what you
spent, just with no limits to judge it against.

| column | needed? | what goes in it |
| --- | --- | --- |
| `Category` | **required** | must match a `Category` from the `Data` tab |
| `Subcategory` | optional | limit one part of the category only, e.g. `jedzenie na mieście` for eating out |
| `Currency` | **required** | limits are per currency — the app never converts |
| `MonthlyLimit` | **required** | what you allow yourself per month |
| `Group` | optional | `fixed` for bills you can't move; anything else counts as variable |

**`Group` matters more than it looks.** A variable category is judged against
how far through the month you are — spend half your food budget by the 5th and
it warns you. A `fixed` one isn't, because rent paid on the 1st is not
overspending. Mark rent, insurance and phone as `fixed` or they'll look alarming
all month.

Limits sit at **Category** level, not Subcategory, because the `Categories` tab
already has one row per subcategory and a limit column there would repeat itself.

**To get started quickly**, run this against your own workbook:

```bash
npm run budgets-tab -- path/to/your/budget.xlsx
```

It reads your file — never writes to it, so your formulas and formatting are
safe — works out what you typically spend per category, and writes
`budgets-starter.xlsx` with suggested limits. Copy that `Budgets` tab into your
workbook (right-click the tab → Move or Copy → tick "Create a copy"), adjust the
numbers, and set `Group` to `fixed` where it belongs.

### `Settings` — optional, single values

Two columns, `Setting` and `Value`, one setting per row:

| Setting | Value | what it does |
| --- | --- | --- |
| `Home currency` | `CHF` | the currency the Overview adds everything up in |
| `Rate EUR` | `0.94` | 1 EUR = 0.94 of your home currency. One row per other currency |
| `Default context CHF` | `Switzerland` | what an empty `Context` means for that currency |
| `Monthly limit` | `1800` | the most to spend in a month, every currency counted in the home currency |
| `Monthly limit leaves out` | `obowiązkowe` | categories the monthly limit ignores (fixed bills), comma-separated |

Rates are yours to set; the app never looks them up. They're used to add
currencies together on the Overview, for "in chf", and for the monthly limit. A currency with no rate is left out of the total, and the
Overview says so.

### `Categories` — optional, sets the order

| column | needed? |
| --- | --- |
| `Subcategory` | **required** |
| `Category` | **required** |
| `Keywords` | optional: merchant words that mean this subcategory, comma-separated, e.g. `Migros, Coop, Lidl, Billa` |

List each subcategory next to the category it belongs to. The order of the rows here is the order categories appear in the app, so put them how you like to read them. Without this tab everything still works — you just don't control the ordering.

---

## The Budget screen

The landing page. It answers one question: **what's left to spend this month.**

- A headline figure, with what that works out to per day for the days still to
  come. It turns amber when you're running thin and vermillion once you're past
  your limits.
- A **by currency** list beside it, so the other currencies are never hidden.
  Click one to switch the whole page to it.
- **Limits & spending**: every category with what you've spent, its limit, a
  bar, and what remains. Expand a row for its subcategories.

Colour means something specific:

| | |
| --- | --- |
| **green** | on pace |
| **amber** | not over yet, but on course to be by month's end |
| **red** | already past the limit |
| **grey** | a fixed bill, not judged against the pace of the month |
| **dashed** | you spent here, but set no limit |

**Two kinds of limit.** The limits on the `Budgets` tab judge single
categories or subcategories, each in its own currency. The `Monthly limit` on
`Settings` is one limit for everything: it counts every currency at your
rates, leaves out the categories you name (fixed bills) and money paid from
committed savings, and counts occasions with a note. With it set, the big
figure on the Budget screen is what is left of it. Categories with no limit of
their own are listed apart under "Without a limit": counted in the monthly
limit, never judged on their own.

A past month is shown whole, with no pace judgement and no per-day figure —
"days remaining" means nothing in November when it's December.

With **several months** picked, each limit is multiplied by the number of
months and judged against the total, and each row also shows the average month
against the limit as typed. A category within its limits overall but over in
some single month is tinted brass with "over in 1 of 3 months", so a bulk buy
that evens out still shows.

---

## The period

Every screen looks at the same period, set in the header: `‹ Oct – Dec 2025 ›`.
A volume opens on its last three months.

- The arrows move the whole period by its own length: from three months to
  the three before.
- Clicking the label opens a grid with one line per year. Click a month for
  that month; click a second month to take every month between. Click a year
  for the whole year. Shortcuts: this month, last 3, last 6, last 12, this
  year, all. Months with no entries are greyed out.

## The Overview

With a `Home currency` in Settings and the currency toggle on **all**, the
Overview opens on one line: **earned · lived on · kept**, all in your home
currency. "Lived on" is split by context (Switzerland, Austria …) plus
occasions. Committed spending such as tuition sits underneath on its own,
with the total including it.

Over several months it also says what a month kept and lived on, on average.

The **comparison of months** below it does the same per month: regular
spending by category, then occasions (named), then what you lived on and kept,
and committed spending below a line. Averages use full months only and leave
out occasions and committed spending, so they show what a normal month costs.
Click a category for its subcategories; a subcategory with ▸ opens further to
its entries: each one with a Description on its own line, in its month, and
the rest added up as "others". Subcategories where no entry has a Description
don't open.
The header's currency choice decides how amounts are shown, on every screen:
**all** shows each currency apart (the table's total rows add a line in your
home currency); **in chf** (your home currency) converts everything at the
Settings rates; **chf / eur / pln** shows one currency. Budget, Accounts and
the day book always keep currencies apart, since a limit or a balance is in
one currency. Its columns are the months of the period. **By quarter** and **by year** merge
them; long periods start out merged. A quarter or year the period only partly
covers is labelled with its months and left out of the average.

**Sundry accounts** lists every occasion that touches the period, with its
dates and its whole total. Each one
opens in the day book.

## The day book

Every entry, newest day first, read-only. Filter by kind (expenses, income,
returns, transfers), by account, or by occasion. Picking an occasion ignores
the period, so a move that ran from August into September shows whole,
with its total and where the money went.

### Add from the bank

Switch the day book to **add from the bank** and drop your bank exports on
it (UBS and Revolut CSV so far; several files at once is fine).

1. **Each file goes into one of your accounts.** The app guesses from the
   bank's name and the currency, and remembers what you pick.
2. **Lines already in your workbook are left out**: same account, same
   amount, up to 3 days apart. So overlapping exports are harmless:
   download "the last month" without counting days.
3. **Every new line gets a suggestion**, in this order:
   - what you filed **that merchant** under before, read from the
     `Description` column (*sure* after 3 times, mostly the same way;
     otherwise *likely*, with the runner-up);
   - a **keyword** from the `Keywords` column on Categories;
   - a **transfer** between two of your accounts (money out of one, the
     same amount into another within 3 days, across currencies at your
     rates), a top-up or a refund;
   - otherwise nothing, and the row is marked for you.
   Changing a row's subcategory changes the same merchant's other rows you
   haven't touched. With a Vendor column, each row also has a **note**
   field for Description (filled with the bank's reason for payment when
   there is one) and an **occasion** field for Context.
4. **Copy the rows** and paste them into the Data tab, at the first empty
   row. They come in your own column order, oldest first, with dates as
   `2026-12-09`. Columns that hold formulas are never copied: keep them to
   the right of the typed ones (the app warns if one sits in between). If
   Data is an Excel Table (Insert → Table), the formulas fill themselves in
   for the new rows.
5. Save, and reload the workbook in the app.

**How it learns.** Every imported row gets the merchant's name ("Lidl",
not "LIDL Fil. 211") in a `Vendor` column, so the workbook itself records
what each merchant is, and the next import knows. Description stays your
own note (it only gets the bank's reason for payment, like "rent").
Without a Vendor column, the name goes into Description instead and the
app learns from that. For rows typed
before the import existed, drop in old exports too: a line that's already
in the workbook teaches the app its merchant for that session, without
adding anything. To keep that for good, the app also offers a **vendor
column for rows already in your workbook**: one value per Excel row, the
vendors it recognised filled in, vendors you typed yourself kept. Clear
any filter or sort on Data, click the Vendor cell on the row it names,
and paste. "Check the rows first" lists every row it fills, with the
bank's text next to it. The app never writes to your file and keeps nothing but
which bank account goes into which of your accounts.

## Refunds that cross months

Buy a jacket for 65 EUR in November, return it in December, and you don't want November showing a 65 EUR jacket and December showing a mysterious +65.

Put the same `GroupID` on both rows — any label works, `G001`, `jacket`, anything, as long as the two match. The app cancels them against each other and attributes the result to the **original purchase's** month and category, so November correctly shows a jacket that cost nothing.

Leave `GroupID` empty for a refund that isn't tied to a particular purchase. It's then simply subtracted from the month it lands in.

---

## If something goes wrong

**The page is blank after editing `src/config.ts`.** You broke one of the three rules at the top of that file — most likely an apostrophe inside `'single quotes'`, or a deleted comma. Undo (`Ctrl+Z` / `Cmd+Z`), save, and it comes back.

**"This workbook has no sheet named Data".** A tab in your Excel file is named something else. Rename the tab, or change the names under `sheets` in `src/config.ts`.

**"The Data sheet is missing the column …".** Check the spelling and capitalisation in the header row — `date` is not `Date`.

**My expenses show as income.** Your amounts are positive. Spending has to be negative.

**The Savings Overview is empty.** See the `Accounts` section above.

**`npm: command not found`.** Node.js isn't installed — go back to step 1.

---

## Privacy

Your spreadsheet is read in the browser by [SheetJS](https://sheetjs.com) and never leaves your machine. The `public/data/` folder is excluded from git.

Two warnings worth taking seriously:

- If you publish this as a website, publish it **without** a spreadsheet in `public/data/` and drag yours in each time — otherwise you're putting your finances online.
- If you send this folder to someone as a **zip** rather than through git, check `public/data/` yourself first. The git exclusion doesn't protect you there.
