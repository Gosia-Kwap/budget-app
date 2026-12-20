# Handoff: Budget app, the new screens on top of `budget-app`

## Overview
This adds five read-only screens to the existing `budget-app` codebase (**Budget, Transactions,
Recurring, Goals, Accounts**) and redesigns **Overview**. Build them on the branch
**`claude/inspiring-noether`** in its **Ledger** aesthetic. The Excel workbook stays the system of record. The user assigns
categories in Excel, and the app never writes back to the file.

The design was drawn before the code was reviewed. This README has since been checked against the
repo. **Where the two disagree, the section "Code vs. design" lists both sides and a
recommendation.** Treat those recommendations as defaults and confirm them with the user.

Explicitly ruled out by the user, so do not build: in-app categorization, auto-categorization,
a categorize/edit screen, a cashflow-calendar screen, or an insights/reports screen.

## About the design files
These are **design references in HTML**, not code to copy. Rebuild them in the existing app using
its own patterns: React 19 + TypeScript, Tailwind v4, the `@theme` tokens in `src/index.css`,
the ornaments in `components/shared/Ornaments.tsx`, `recharts`, and the `BudgetContext` reducer.
The HTML uses a bespoke runtime (`support.js`, `<x-dc>`, `<sc-for>`). Ignore it and read only the
markup (layout, inline styles) and the logic class (sample data, derivations).

## Fidelity
**High-fidelity. `Budget App UI - Ledger v2.dc.html` is THE reference.** It is clickable: nav,
currency, category expand, transaction filters, recurring keep/ignore with undo, and the Overview
range switch. Match its layout, type scale, spacing, copy and states closely.

The Ledger look to keep:
- Parchment page (`#e8e0c8`) with faint radial washes, and no cards or shadows. Structure comes
  only from rules: a **double rule** under every section heading (1px `#8a8060` + 1px `#b0a585`,
  2–3px apart), single hairlines between rows (`#b0a585`, often at ~70% opacity).
- Type: **EB Garamond** for body text (old-style, tabular numerals), **Cormorant Garamond** for
  headings and large figures, and **Cormorant SC** (letter-spacing .2–.24em) for every label.
  Category names and notes are *italic*.
- Section pattern: a small-caps kicker in brass (`#6f5215`, 13px), then a Cormorant title (34px),
  then the double rule.
- Ink colours: ink `#0c1206`, faded `#2f3622`, quill `#4a4a2e`, moss `#2f4422` (plus/on
  pace), brass `#6f5215` (warning/labels), vermilion `#6a1f0e` (minus/over/active), indigo
  `#1c3454` (transfers). Currency ink: chf moss, eur indigo, pln clay `#6e4022`. Chart fills:
  income `#4a5d3a`, expenses `#7a3520`.
- **Map every hex to the existing `@theme` token in `src/index.css`**; they come from there.
  Don't add new colours.
- Active nav tab: vermilion with a ❦ marker in front. Toggles are small-caps words with a 1px
  underline when active, never pills or buttons. Bars are 3px (6px in Overview), square-ended,
  on a `#b0a585` track.
- Money uses the formatter in `config.ts`/`lib/currency.ts` (`en-GB`, e.g. `CHF 1,234.50`).
  In columns the currency is stated once in the header (`spent · chf`) and rows show bare numbers.

Ignore `Budget App UI.dc.html` (the gray/indigo version, for comparison only) and
`Budget App Wireframes.dc.html` (low-fi, context only).

---

## Existing stack (as found)
- Vite 6, React 19, TypeScript 5.9, Tailwind 4 (`@tailwindcss/vite`), recharts 3, lucide-react, SheetJS `xlsx` 0.18.
- **Client-only. No backend, no database.** The workbook is loaded in the browser in one of two ways:
  auto-fetched from `public/data/budget.xlsx`, or dropped or picked in `FileUpload.tsx`. It is
  parsed by `src/lib/parser.ts` into `BudgetData` and held in `BudgetContext` (`useReducer`).
- The only thing persisted today is `darkMode`, in `localStorage`.
- Existing pages (`ActivePage`): `overview`, `categories`, `accounts`, switched by `NavTabs.tsx`.
- Filters (`FilterState`): a date range (`startDate`/`endDate`, via `MonthPicker`) and a currency
  mode (`all` | `filtered` + `filterCurrency`). **There is no FX conversion.** "filtered" just
  drops the other currencies (`useCurrencyConvert.ts`).
- Existing transforms worth reusing (`src/lib/transforms.ts`): `resolveGroupNets` /
  `getEffectiveAmount` (nets refund pairs by `GroupID`), `groupByCategory` (expenses only,
  transfers excluded), `groupByMonth`, `calculateRunningBalances`, `getAvailableMonths`.
- Test data comes from `scripts/generate-mock.js`, which writes a mock workbook with the real
  shape. Extend it for any new tab or column.

## Real data model (from `parser.ts` + `types/index.ts`)

**Tab `Data`** is the transactions tab. It is called `Data`, not `Transactions`.

| Column | Parsed as | Notes |
|---|---|---|
| Date | `Date` | `DD.MM.YYYY` string or an Excel serial number |
| Week | `number` | Week number. Not used by the new screens. |
| Category | `string` | Top level, e.g. `Jedzenie`, `Obowiązkowe`, `Transport`, `Income`, `Transfer` |
| Subcategory | `string` | Second level, e.g. `spożywcze`, `czynsz`, `abonament` |
| Type | `'Expense' \| 'Income' \| 'Transfer' \| 'ExpenseReturn'` | **Transfers are never spend.** On this branch a return is its own `ExpenseReturn` row, linked to the purchase by `GroupID`, and is netted against spend. |
| Amount | `number`, signed | Negative = out, positive = in |
| Currency | `'CHF' \| 'EUR' \| 'PLN'` | Anything else becomes `CHF` |
| Account | `string` | Joins to `Accounts.Account` |
| Context | `string` | Free text, e.g. `Netherlands`, `Poland`. Often empty. |
| GroupID | `string \| null` | Links a purchase to its refund/return. Totals use the group's net. |
| Description | `string` | **Written by the user and often empty. This is not raw bank text.** |

**Tab `Accounts`**

| Column | Parsed as | Notes |
|---|---|---|
| Account | `string` | e.g. `UBS Everyday`, `UBS Save`, `ABN Everyday`, `mBank`, `Revolut CH` |
| StartingBalance | `number` | Also reads the truncated header `StartingB` |
| StartDate | `Date` | |
| Current balance | `number` | **Typed in the sheet by the user, not computed.** Also reads `Current b`. |
| Currency | `Currency` | One currency per account |

**Tab `Categories`**. This is **only a Subcategory → Category mapping**, with no limits:

| Column | Parsed as |
|---|---|
| Subcategory | `string` |
| Category | `string` |

### Derived on read (never stored)
These are computed with the existing transforms. Always use `getEffectiveAmount` so refund
pairs net out, and always exclude `Type = 'Transfer'`.

| Value | Computation |
|---|---|
| Spent per category (month, currency) | Σ \|effective amount\| where Type = Expense, grouped by Category, then by Subcategory |
| Left to spend | Σ limits − Σ spend for the selected month **and currency** |
| Daily allowance | Left to spend ÷ days remaining in month |
| Derived account balance | `StartingBalance` + Σ Amount for that account since `StartDate` (`calculateRunningBalances`) |
| Balance drift | Derived balance − sheet's `Current balance`, per account |
| Recurring items | Same Subcategory + Account + Currency seen in most recent months at a monthly cadence, with a stable amount |
| Projected low point (per account) | Derived balance − upcoming recurring items − (avg daily variable spend × days to next Income) |
| Goal ETA | Remaining ÷ monthly contribution |

---

## Code vs. design: conflicts and recommendations

Each item gives what the design assumed, what the code actually does, and a recommended call.

**1. Budget limits don't exist anywhere.**
- *Design:* the Categories tab carries `Monthly limit` and `Group` (fixed/variable).
- *Code:* `Categories` is a subcategory→category map. There are no limits, and the fixed/variable grouping is missing.
- *Call:* add a **new `Budgets` tab**: `Category | Currency | MonthlyLimit | Group (fixed/variable)`.
  Keep limits at Category level, not Subcategory, because the Categories tab has one row per
  subcategory and a limit column there would repeat per row. A new tab keeps Excel as the
  single source of truth. Add a `parseBudgets` next to the other parsers and a
  `budgets: CategoryBudget[]` field on `BudgetData`. If the tab is missing, the Budget screen shows
  spend without bars plus a note explaining how to add limits. It must not crash.

**2. Three currencies, and no FX.**
- *Design:* one currency (DKK), with a single "left to spend" figure.
- *Code:* CHF/EUR/PLN, one currency per account, and no conversion. The currency toggle only filters.
- *Call:* **scope the Budget, Goals and Recurring screens to one currency at a time** using the
  existing `CurrencyToggle`, defaulting to CHF. Budgets are per currency (see #1). Show a
  compact per-currency strip (e.g. `CHF 412 left · EUR 88 left · PLN —`) above the hero so the
  other currencies aren't hidden. Don't add FX rates. That brings in an external dependency and
  a hidden source of numbers.
- Formatting: use the formatter configured in `config.ts` (`en-GB`, e.g. `CHF 1,234.50`), **not** the Danish
  `1.234,50 kr` shown in the wireframes. All sample numbers in the wireframes are illustrative.

**3. Two-level categories.**
- *Design:* flat category rows.
- *Code:* Category → Subcategory. The names are Polish, and `groupByCategory` already returns subcategory totals.
- *Call:* budget rows stay at Category level. Each row can **expand** to show its subcategory
  totals, with no limits on those. Show category names exactly as written in the sheet, in
  Polish, and don't translate them. Exclude the `Income` and `Transfer` categories from budget
  rows.

**4. Transfers and refunds.**
- *Design:* worried about credit-card settlements being double-counted, and didn't know about refunds.
- *Code:* already solved. `Type = Transfer` is excluded from spend, and `GroupID` nets
  purchase/refund pairs.
- *Call:* reuse both on every new screen. Drop the "credit-card rows" open question.

**5. There is no raw bank text, so recurring detection can't match on it.**
- *Design:* Recurring detects bills by matching raw bank text (`ELSELSKAB A/S`) across months.
- *Code:* `Description` is user-written and often empty (`''`, `'Rent November'`, `'Swisscom'`).
- *Call:* detect on **Subcategory + Account + Currency** at a monthly cadence (e.g. `czynsz`,
  `telefon`, `ubezpieczenia`, `abonament`), and show the Description when present. Key the
  confirmed/dismissed judgements on that same triple. As an alternative, the user could add a
  `Recurring` Y/N column to `Data` and skip detection entirely. That's simpler, more accurate, and
  in keeping with "categorize in Excel". **Ask the user which one they want.**

**6. No transaction ID.**
- *Design:* asked for an ID column.
- *Code:* there isn't one. `GroupID` covers pairs only.
- *Call:* **not needed**, because nothing keys on individual rows once recurring keys on the
  triple in #5. Use array index + date as the React `key`.

**7. Account balance: two sources of truth.**
- *Design:* balance = opening balance + transactions, with the Accounts screen as the place to reconcile.
- *Code:* `AccountCard` displays the sheet's typed `Current balance`. It computes income and expenses but never checks them against that value.
- *Call:* show the sheet's `Current balance` as the headline, since that's what the user trusts
  today. Beneath it, show the derived balance **only when it differs** (e.g.
  `derived CHF 4’180.00 · 20.00 off`). This is the reconciliation surface the design intended,
  built into the existing card.

**8. Accounts have no Type.**
- *Design:* everyday/credit/savings/prepaid.
- *Code:* no such column. Savings accounts are only implied by name (`UBS Save`, `ABN Save`).
- *Call:* add an optional `Type` column to `Accounts`. Until it exists, don't guess from names.
  Goals then can't auto-link to a savings account (see #10).

**9. Persistence: no database, and not even a cache server.**
- *Design:* a cache of the sheet plus small tables (recurring judgements, goals, settings), e.g. SQLite.
- *Code:* purely client-side. The workbook is re-parsed on every load, and only `darkMode` is persisted.
- *Call:* **stay serverless.** Store everything in the browser:
  - `localStorage['budget.recurring']` holds `{ [subcategory|account|currency]: 'confirmed'|'dismissed' }`
  - `localStorage['budget.goals']` holds `Goal[]`, if goals are app-side (see #10)
  - `localStorage['budget.settings']` holds default currency and default page
  - `localStorage['budget.lastLoaded']` holds `{ at: ISO string, source: 'auto'|'upload', rows: number }`, shown as "last loaded"
  - Optional: cache the parsed `BudgetData` in IndexedDB so the last upload survives a reload.
    Only bother if the user uploads rather than using `public/data/budget.xlsx`.

  "Sync" in the wireframes means **re-loading the workbook** (re-fetch or re-upload). Rename the
  `re-sync` action to `reload file`.

**10. Goals have no home.**
- *Design:* either a Goals tab or app-side state.
- *Code:* neither exists.
- *Call:* follow the rest of the data model and add a **`Goals` tab**:
  `Name | Currency | Target | Saved | Monthly | Status (active/paused)`. The user updates `Saved`
  in Excel. If the user would rather not touch the sheet, use `localStorage['budget.goals']`
  instead, which gives the same UI and a single `Goal` type. The "Income minus every limit" funding
  panel is computed per currency.

**11. Navigation.**
- *Design:* Budget · Transactions · Recurring · Goals · Accounts, with Budget as the landing page.
- *Code:* Overview · Categories · Accounts, with Overview as the landing page.
- *Call:* extend `ActivePage` to
  `'budget' | 'transactions' | 'recurring' | 'goals' | 'accounts' | 'overview'`.
  **Budget replaces Categories**, because it's the same data plus limits. Merge
  `CategoryPieChart` into Budget only if the user wants it. **Keep Overview** as a secondary tab,
  since it already works and the user only rejected building a *new* insights screen. Make
  Budget the default `activePage`. **Confirm with the user** whether Overview should stay.

**12. Month vs. date range.**
- *Design:* everything is calendar-month based.
- *Code:* `FilterState` is a free date range.
- *Call:* Budget, Recurring and Goals always operate on one calendar month, derived from the
  `startDate` month, or the latest month in the data if none is set. Transactions keeps using the
  free range. Reuse `MonthPicker` and `getAvailableMonths`.

**13. The Transactions table uses the real columns.**
- *Design:* DATE · ACCOUNT · TEXT · CATEGORY · AMOUNT.
- *Call:* **DATE · ACCOUNT · CATEGORY / SUBCATEGORY · DESCRIPTION · CONTEXT · AMOUNT (+ currency badge)**.
  Transfers get a violet `Transfer` pill, and grouped rows get a small link icon plus their
  group's net on hover. The filters are account, category, type, currency and "recurring only".
  Keep it read-only, with no checkboxes, bulk actions or inline editing.

---

## Screens (as in Ledger v2)
All screens share a header: small-caps date line and `fol. {roman}`; the centred title “The Ledger”
with an italic subtitle and flourish; the double rule; then one row with the nav on the left, and
on the right the month picker, the currency words (`all · chf · eur · pln`) and `new volume`. On Budget,
Recurring, Goals and Overview, `all` is dimmed because those pages work in one currency at a time.

### Budget (default; replaces Categories)
- The hero spans two columns: kicker `left to spend this month`, a 72px figure, then the italic
  line `about CHF x a day for the n days remaining` (moss, brass when under ~15/day, vermilion when
  over). A 3px bar underneath, then `{spent} spent across n entries` / `of {limit} set aside`.
- On the right, the **by currency** list: one row per currency showing what's left. Clicking a row
  switches the currency, and the selected row is shaded.
- **Limits & spending**: a table with columns caret · category (+ small-caps group) ·
  `spent of limit` · bar · remaining. A note under the remaining figure appears **only** when a row
  is over or projected over. Rows expand to show subcategory rows, aligned to the same columns.
  Categories without a limit sit in the same table, marked `no limit` with a dashed bar.
- Tone: over the limit → vermilion; variable and projected over → brass; fixed → quill; on pace → moss.

### Transactions (“Day book”)
Grouped by day under a brass small-caps heading (`tuesday · 18 november`). Each row has
description over `category · subcategory` (italic), account over context, and on the right the
currency code plus the amount (moss for in, vermilion for out, indigo for transfers). Refund pairs
show `⁂ return, nets to x`. Filters: `all · expenses · income · returns · transfers` plus an
account select. Read-only, with no running balance.

### Recurring (“Standing orders”)
The header shows the monthly total, with `a month · found in the last six months` stated once.
Suggested items come first as one shaded row with a ❦ and the words **keep** / **ignore** (undo
appears afterwards). Rows: day number · description over `subcategory · account (· varies x–y)` ·
amount over `paid`/`due`. Paid rows are faded. Aside, **until the next salary**: the projected
lowest balance as a large figure with an explanatory line, the list of orders still to go out, and
their sum.

### Goals
Three columns split by vertical rules: **free this month** (income less limits), **promised to
goals**, **unassigned**, with `assign to a goal →`. Then **Sums set aside**: a grid of entries
showing roman number · name · status, `saved of target` with a %, a 3px bar, and an italic
`n a month · complete by {month}`. Paused goals use a soft bar.

### Accounts (“Holdings”)
Per-currency totals in the section header, never summed across currencies. A grid of entries
showing roman number · name · currency code, the balance (the sheet's Current balance, 30px), a
brass italic drift note **only if** the entries don't add up to it, and one line `in x · out y ·
moved z`.

### Overview (redesigned; keep as the last tab)
Reuses the data behind the existing `SummaryCards`, `MonthlyTrendChart`, `TopCategoriesChart`
and `MonthlyComparison`, but for **one currency at a time**.
1. **Summary**: four columns (income · spent so far · kept so far · share kept), each with a
   comparison line against an average month *at the same day* (`an average month has spent CHF
   605 by the 18th`). Figures never wrap.
2. **Plate I, income against expenses**: 6 months of paired bars (income `#4a5d3a`,
   expenses `#7a3520`) on ruled gridlines, with the net printed above each pair. The current
   month is labelled `nov · to date` in vermilion and slightly faded. Implement with recharts using
   the same colours; hide axes and use the ruled background instead.
3. **Plate II, where {month} went**: the top 6 categories as 6px bars, with an upright ink tick
   marking where an average month stands by today. Fixed categories are compared to the full
   month. A bar turns vermilion only when it is ≥ 50% ahead of pace.
4. **Comparison of months**: a category × month table with a `last 3 · last 6` switch, an italic
   average column, subtotal rows **compulsory** / **discretionary** (lightly shaded, small caps),
   then **total expenses** and **net to keep** at 20px. The current month header is `nov*` with
   a footnote. A cell turns vermilion when it is ≥ 20% above its average (the current month is
   compared at pace; fixed costs against the full month). Averages use full months only. No trend
   arrows and no stacked multi-currency cells.

## Interactions & behavior
- Switching nav tabs, choosing a currency (`CurrencyToggle`), and choosing a month (`MonthPicker`).
- Transactions: filters and sort.
- Recurring: confirm/dismiss, the only write, which goes to `localStorage`.
- Goals: assign unallocated money, only if goals are app-side.
- Reload the file, which re-runs `FileUpload`'s load path.
- States to handle: `Budgets`/`Goals` tab missing (show guidance, don't crash); a currency with
  no budgets; a month with no rows; a Category with no match in `Categories`; the parse errors
  already handled by `App.tsx`.

## Copy & tone
Keep the plain-language numbers from the wireframes:
- `190 left, 18 days to go`, not `93% used`.
- `no transport since Jul, still paying abonament?`, not `Anomaly detected`.
- `UBS Everyday bottoms out at ≈ CHF 1’150 on 27 Sep`, not `Projected minimum balance`.
- Show category, subcategory and account names exactly as in the sheet (Polish included).
- Format money with the `config.ts` formatter. Don't hard-code `kr`.
- Ledger wording is deliberate: “Standing orders”, “Day book”, “Sums set aside”, “Holdings”, “new volume”, roman numerals for day/goal/account numbers.

## Open questions for the user
1. For recurring items, should the app detect them by Subcategory + Account + Currency, or will you add a `Recurring` column to `Data`? (#5)
2. For limits, is a new `Budgets` tab with per-currency limits at Category level OK? (#1)
3. Should goals live in a `Goals` tab or in the browser? (#10)
4. Should Overview stay as a secondary tab once Budget replaces Categories? (#11)
5. Will you add an optional `Type` column to `Accounts`? (#8)

## Implementation notes
Suggested components: `budget/BudgetPage`, `budget/CurrencyList`, `budget/LimitsTable`,
`transactions/DayBook`, `recurring/RecurringPage` + `UntilSalary`, `goals/GoalsPage`, extend
`accounts/AccountCard` (drift line), and rework `overview/*` as above. Put the pure logic in
`lib/budget.ts` (spend per category, pace/forecast tone), `lib/recurring.ts` (detection) and
`lib/overview.ts` (averages over full months, pace comparison) so it's testable. The prototype's
logic class holds sample data (`TX`, `BUDGETS`, `RECURRING`, `GOALS`, `HIST`) that is a good
seed for extending `scripts/generate-mock.js` with the new `Budgets` and `Goals` tabs and
6 months of history.

## Files in this bundle
- `Budget App UI - Ledger v2.dc.html`: **the reference**. All six screens are interactive. Open it in a browser.
- `Budget App UI.dc.html`: the gray/indigo alternative, for comparison only.
- `Budget App Wireframes.dc.html`: low-fi, context only (section `t2`; ignore `t1`).
- `Budget App Data Model.dc.html`: the pre-code data spec, **superseded by this README**.
- `support.js`: the runtime the HTML files need in order to open.
