import { useMemo, useState } from 'react';
import type { BudgetData, TransactionType } from '../../types';
import { parseStatement, StatementError } from '../../lib/import/banks';
import { findDuplicates, findTransfers, lineId, type PlacedLine } from '../../lib/import/match';
import { merchantKey, titleCase } from '../../lib/import/merchant';
import { copyPlan, describe, guessAccount, hasVendorColumn, noteOf, toTsv, vendorFill, vendorOf, type DraftRow } from '../../lib/import/rows';
import type { Transaction } from '../../types';
import { buildMemory, keywordsFrom, learnedName, remember, suggest, type Suggestion } from '../../lib/import/suggest';
import type { ParsedStatement } from '../../lib/import/types';
import { makeConverter } from '../../lib/allin';
import { formatAmount } from '../../lib/currency';
import { formatDate } from '../../lib/format';

/**
 * Bank exports in, rows for the Data tab out. Nothing is written anywhere:
 * you review the suggestions, copy the rows, paste them into Excel, and
 * reload the workbook here.
 */

interface LoadedFile {
  name: string;
  statement: ParsedStatement;
  account: string | null;
}

type Edit = Partial<Pick<DraftRow, 'type' | 'subcategory' | 'vendor' | 'description' | 'context'>> & { skip?: boolean };

const TYPES: { value: TransactionType; label: string }[] = [
  { value: 'Expense', label: 'expense' },
  { value: 'Income', label: 'income' },
  { value: 'Transfer', label: 'transfer' },
  { value: 'ExpenseReturn', label: 'return' },
  { value: 'Committed', label: 'committed' },
];

/** Which workbook account each bank account was last matched to. A convenience only. */
const ACCOUNT_MEMORY = 'ledger.import.accounts';
const rememberedAccounts = (): Record<string, string> => {
  try {
    return JSON.parse(localStorage.getItem(ACCOUNT_MEMORY) ?? '{}');
  } catch {
    return {};
  }
};

export function ImportPanel({ data }: { data: BudgetData }) {
  const [files, setFiles] = useState<LoadedFile[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  const [copied, setCopied] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const [vendorsCopied, setVendorsCopied] = useState(false);
  const [showFill, setShowFill] = useState(false);

  const accounts = data.accounts.map((a) => a.account);
  // With a Vendor column the merchant goes there and Description stays yours.
  const vendorCol = hasVendorColumn(data.dataColumns);
  const categoryOf = useMemo(() => new Map(data.categories.map((c) => [c.subcategory.toLowerCase(), c.category])), [data]);
  const subcategories = useMemo(() => {
    const all = new Set<string>();
    data.categories.forEach((c) => c.subcategory && all.add(c.subcategory));
    data.transactions.forEach((t) => t.subcategory && all.add(t.subcategory));
    return [...all].sort((a, b) => a.localeCompare(b));
  }, [data]);

  async function addFiles(list: FileList | null) {
    if (!list) return;
    const remembered = rememberedAccounts();
    const loaded: LoadedFile[] = [];
    const errs: string[] = [];
    for (const f of Array.from(list)) {
      try {
        const statement = parseStatement(await f.text());
        const account = remembered[statement.sourceAccount] ?? guessAccount(statement, data.accounts);
        loaded.push({ name: f.name, statement, account: account && accounts.includes(account) ? account : null });
      } catch (e) {
        errs.push(`${f.name}: ${e instanceof StatementError ? e.message : String(e)}`);
      }
    }
    setFiles((prev) => [...prev, ...loaded]);
    setVendorsCopied(false);
    setErrors(errs);
    setCopied(null);
  }

  function setAccount(i: number, account: string) {
    setFiles((prev) => prev.map((f, k) => (k === i ? { ...f, account: account || null } : f)));
    const sourceAccount = files[i].statement.sourceAccount;
    localStorage.setItem(ACCOUNT_MEMORY, JSON.stringify({ ...rememberedAccounts(), [sourceAccount]: account }));
  }

  const review = useMemo(() => {
    // Every line of every placed file, each line once even if two exports overlap.
    const seen = new Set<string>();
    const placed: PlacedLine[] = [];
    for (const f of files) {
      if (!f.account) continue;
      for (const l of f.statement.lines) {
        const p = { ...l, account: f.account };
        const id = lineId(p);
        if (seen.has(id)) continue;
        seen.add(id);
        placed.push(p);
      }
    }

    const dupes = findDuplicates(placed, data.transactions);
    // Lines already in the workbook teach the memory what their merchant is.
    const memory = buildMemory(data.transactions, vendorCol);
    const learned = new Map<string, { subcategory: string; n: number }>();
    dupes.forEach((d, i) => {
      if (!d.learnable || !d.row.subcategory || learnedName(d.row, vendorCol)) return;
      remember(memory, placed[i].merchant, { type: d.row.type, category: d.row.category, subcategory: d.row.subcategory });
      const key = merchantKey(placed[i].merchant);
      const k = `${key}|${d.row.subcategory}`;
      learned.set(k, { subcategory: d.row.subcategory, n: (learned.get(k)?.n ?? 0) + 1 });
    });

    // Lines already in the workbook can also name their row's vendor.
    const found = new Map<Transaction, string>();
    const bankText = new Map<Transaction, string>();
    dupes.forEach((d, i) => {
      if (!d.vendorSafe) return;
      found.set(d.row, vendorOf(placed[i]));
      bankText.set(d.row, placed[i].merchant);
    });
    const fill = vendorFill(data.transactions, found, data.dataFirstRow ?? 2);

    const fresh = placed.filter((_, i) => !dupes.has(i)).sort((a, b) => a.date.getTime() - b.date.getTime());
    const conv = makeConverter(data.settings);
    const convert = (amount: number, from: string, to: string) => {
      if (from === to) return amount;
      const a = conv?.toHome(amount, from);
      const one = conv?.toHome(1, to);
      return a == null || !one ? null : a / one;
    };
    const transfers = findTransfers(fresh, data.transactions, convert);
    const keywords = keywordsFrom(data.categories);

    const rows = fresh.map((line, i) => {
      const t = transfers.get(i);
      const s: Suggestion = t
        ? {
            outcome: { type: 'Transfer', category: '', subcategory: '' },
            confidence: 'rule',
            reason: `${line.amount < 0 ? 'to' : 'from'} ${t.otherAccount}, ${formatDate(t.otherDate)}`,
          }
        : suggest(line, memory, keywords);
      return { id: lineId(line), line, key: merchantKey(line.merchant), suggestion: s };
    });

    const byFile = files.map((f) => {
      const ids = new Set(f.account ? f.statement.lines.map((l) => lineId({ ...l, account: f.account! })) : []);
      const already = placed.filter((p, i) => dupes.has(i) && ids.has(lineId(p))).length;
      return { total: f.statement.lines.length, already };
    });

    const learnedList = [...learned.entries()]
      .map(([k, v]) => ({ merchant: titleCase(k.split('|')[0]), ...v }))
      .sort((a, b) => b.n - a.n);

    return { rows, byFile, learnedList, fill, bankText, matched: dupes.size };
  }, [files, data, vendorCol]);

  const drafts = review.rows.map(({ id, line, suggestion }) => {
    const e = edits[id] ?? {};
    const subcategory = e.subcategory ?? suggestion.outcome?.subcategory ?? '';
    const draft: DraftRow = {
      date: line.date,
      amount: line.amount,
      currency: line.currency,
      account: line.account,
      type: e.type ?? suggestion.outcome?.type ?? (line.amount > 0 ? 'Income' : 'Expense'),
      subcategory,
      category: categoryOf.get(subcategory.toLowerCase()) ?? suggestion.outcome?.category ?? '',
      vendor: e.vendor ?? vendorOf(line),
      description: e.description ?? (vendorCol ? noteOf(line) : describe(line)),
      context: e.context ?? '',
    };
    return { id, draft, skip: !!e.skip };
  });
  const toCopy = drafts.filter((d) => !d.skip).map((d) => d.draft);
  const unsure = review.rows.filter((r, i) => !drafts[i].skip && !edits[r.id]?.subcategory && !edits[r.id]?.type && (r.suggestion.confidence === 'none' || r.suggestion.confidence === 'likely')).length;
  const plan = copyPlan(data.dataColumns);

  /** A change to one row's type or subcategory carries to the same merchant's other rows you haven't touched. */
  function edit(id: string, patch: Edit) {
    setCopied(null);
    setEdits((prev) => {
      const next = { ...prev, [id]: { ...prev[id], ...patch } };
      if (patch.subcategory !== undefined || patch.type !== undefined) {
        const key = review.rows.find((r) => r.id === id)?.key;
        for (const r of review.rows) {
          if (r.id === id || r.key !== key) continue;
          const own = prev[r.id] ?? {};
          const carried: Edit = {};
          if (patch.subcategory !== undefined && own.subcategory === undefined) carried.subcategory = patch.subcategory;
          if (patch.type !== undefined && own.type === undefined) carried.type = patch.type;
          next[r.id] = { ...own, ...carried };
        }
      }
      return next;
    });
  }

  async function copy() {
    await toClipboard(toTsv(toCopy, plan));
    setCopied(toCopy.length);
  }

  async function copyVendors() {
    if (!review.fill) return;
    await toClipboard(review.fill.text);
    setVendorsCopied(true);
  }

  async function toClipboard(text: string) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Some browsers refuse the clipboard on a page opened from a file.
      const area = document.createElement('textarea');
      area.value = text;
      document.body.appendChild(area);
      area.select();
      document.execCommand('copy');
      area.remove();
    }
  }

  return (
    <div className="pt-4">
      {/* Files */}
      <label
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          addFiles(e.dataTransfer.files);
        }}
        className={`block text-center py-8 border border-dashed cursor-pointer transition-colors duration-150 ${
          dragging ? 'border-vermillion bg-surface' : 'border-faded hover:border-ink'
        }`}
      >
        <input type="file" accept=".csv,text/csv" multiple className="hidden" onChange={(e) => addFiles(e.target.files)} />
        <p className="font-display text-2xl italic">drop bank exports here</p>
        <p className="font-serif italic text-faded text-sm mt-1">
          UBS and Revolut CSV · several at once is fine · overlapping dates are fine, rows already in your workbook are left out
        </p>
      </label>

      {errors.map((e) => (
        <p key={e} className="font-serif italic text-vermillion text-sm mt-2">{e}</p>
      ))}

      {files.length > 0 && (
        <div className="mt-4 border-t border-rule-soft">
          {files.map((f, i) => (
            <div key={`${f.name}-${i}`} className="flex flex-wrap items-baseline gap-x-6 gap-y-1 py-2 border-b border-rule-soft">
              <span className="font-smallcaps tracking-[0.2em] text-[14px] text-faded w-20">{f.statement.bank}</span>
              <span className="font-serif text-[16px] truncate max-w-[22rem]" title={f.name}>{f.name}</span>
              <label className="flex items-baseline gap-2 font-smallcaps tracking-[0.2em] text-[14px] text-faded">
                into
                <select
                  value={f.account ?? ''}
                  onChange={(e) => setAccount(i, e.target.value)}
                  className={`font-serif italic normal-case tracking-normal text-[16px] bg-transparent border-b focus:outline-none focus:border-vermillion ${
                    f.account ? 'border-faded text-ink' : 'border-vermillion text-vermillion'
                  }`}
                >
                  <option value="">pick an account</option>
                  {accounts.map((a) => <option key={a} value={a}>{a}</option>)}
                </select>
              </label>
              <span className="flex-1" />
              <span className="font-serif italic text-faded text-sm">
                {f.account
                  ? `${review.byFile[i].total} lines · ${review.byFile[i].already} already in the workbook`
                  : `${f.statement.lines.length} lines · pick the account to read them`}
              </span>
              <button
                onClick={() => setFiles((prev) => prev.filter((_, k) => k !== i))}
                className="font-smallcaps tracking-[0.2em] text-[13px] text-faded hover:text-vermillion"
              >
                remove ×
              </button>
            </div>
          ))}
        </div>
      )}

      {review.learnedList.length > 0 && (
        <p className="font-serif italic text-faded text-sm mt-3 leading-relaxed">
          Learned from rows already in your workbook:{' '}
          {review.learnedList.slice(0, 12).map((l, i) => (
            <span key={l.merchant + l.subcategory}>
              {i > 0 && ' · '}
              <span className="text-ink not-italic">{l.merchant}</span> → {l.subcategory}
            </span>
          ))}
          {review.learnedList.length > 12 && ` · and ${review.learnedList.length - 12} more`}
        </p>
      )}

      {review.fill && vendorCol && (
        <div className="mt-6 border-t border-rule pt-4">
          <div className="flex flex-wrap items-baseline gap-x-6 gap-y-2">
            <h3 className="font-display text-2xl">Vendors for rows already in your workbook</h3>
            <span className="font-serif italic text-faded text-sm">
              {review.fill.filled.length} {review.fill.filled.length === 1 ? 'row gets' : 'rows get'} a vendor · Excel rows{' '}
              {review.fill.firstRow}–{review.fill.lastRow}
              {review.fill.kept > 0 && ` · ${review.fill.kept} that already have one stay as they are`}
            </span>
          </div>
          <div className="mt-3 flex flex-wrap items-baseline gap-x-6 gap-y-2">
            <button
              onClick={copyVendors}
              className="font-smallcaps tracking-[0.2em] text-[15px] px-4 py-2 border border-ink hover:bg-ink hover:text-paper transition-colors duration-150"
            >
              copy vendor column
            </button>
            <button
              onClick={() => setShowFill((v) => !v)}
              className="font-smallcaps tracking-[0.2em] text-[14px] text-faded hover:text-ink border-b border-transparent hover:border-ink"
            >
              {showFill ? 'hide the rows' : 'check the rows first'}
            </button>
          </div>
          <p className={`font-serif italic text-sm mt-3 leading-relaxed ${vendorsCopied ? 'text-moss' : 'text-faded'}`}>
            {vendorsCopied ? 'Copied. ' : ''}In Excel, first clear any filter and sort on the Data table, then click the{' '}
            <b className="not-italic">Vendor</b> cell on <b className="not-italic">row {review.fill.firstRow}</b> and paste (⌘V).
            Only rows {review.fill.firstRow}–{review.fill.lastRow} are touched; a vendor you already typed is pasted back as it was.
            Save, reload here, and these merchants are known for good.
          </p>
          {showFill && (
            <div className="mt-3 max-h-96 overflow-auto border-t border-rule-soft">
              {review.fill.filled.map((f) => (
                <div
                  key={f.row}
                  className="grid grid-cols-[4.5rem_5.5rem_7rem_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.3fr)] gap-x-4 items-baseline py-1 border-b border-rule-soft text-[15px]"
                >
                  <span className="font-smallcaps tracking-[0.15em] text-faded text-[13px]">row {f.row}</span>
                  <span className="font-serif text-faded tabular-nums">{formatDate(f.entry.date)}</span>
                  <span className={`font-serif text-right tabular-nums ${f.entry.amount < 0 ? 'text-vermillion' : 'text-moss'}`}>
                    {formatAmount(f.entry.amount, f.entry.currency)}
                  </span>
                  <span className="font-serif italic text-faded truncate">{f.entry.subcategory || f.entry.type}</span>
                  <span className="font-serif truncate">→ {f.vendor}</span>
                  <span className="font-serif italic text-faded text-[12px] truncate" title={review.bankText.get(f.entry)}>
                    {review.bankText.get(f.entry)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {!vendorCol && review.matched > 0 && (
        <p className="font-serif italic text-faded text-sm mt-3">
          Add a <b className="not-italic">Vendor</b> column to your Data table and reload: the app can then fill it in for
          the {review.matched} rows it recognised, so it remembers their merchants for good.
        </p>
      )}

      {/* Review */}
      {review.rows.length > 0 && (
        <>
          <div className="flex flex-wrap items-baseline gap-x-6 gap-y-2 mt-8 pb-2 border-b border-rule">
            <h3 className="font-display text-2xl">{review.rows.length} new {review.rows.length === 1 ? 'entry' : 'entries'}</h3>
            <span className="font-serif italic text-faded text-sm">
              {unsure > 0 ? (
                <>
                  <span className="text-vermillion">{unsure}</span> to look at · the rest the app is sure of
                </>
              ) : (
                'the app is sure of every one · check and copy'
              )}
            </span>
          </div>

          <datalist id="import-subcategories">
            {subcategories.map((s) => <option key={s} value={s} />)}
          </datalist>

          <div>
            {review.rows.map((r, i) => {
              const d = drafts[i];
              const touched = edits[r.id]?.subcategory !== undefined || edits[r.id]?.type !== undefined;
              const level = touched ? 'sure' : r.suggestion.confidence;
              const needsLook = level === 'none';
              return (
                <div
                  key={r.id}
                  className={`grid ${
                    vendorCol
                      ? 'grid-cols-[5.5rem_minmax(0,1.3fr)_7rem_6rem_minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,0.8fr)_1.5rem]'
                      : 'grid-cols-[5.5rem_minmax(0,1.6fr)_7.5rem_6.5rem_minmax(0,1.2fr)_minmax(0,0.9fr)_1.5rem]'
                  } gap-x-4 items-baseline py-2 border-b border-rule-soft ${
                    d.skip ? 'opacity-40' : ''
                  } ${needsLook && !d.skip ? 'bg-surface' : ''}`}
                >
                  <span className="font-serif text-[15px] text-faded tabular-nums">{formatDate(r.line.date)}</span>
                  <div className="min-w-0">
                    <input
                      value={vendorCol ? d.draft.vendor : d.draft.description}
                      title={vendorCol ? 'Vendor' : 'Description'}
                      onChange={(e) => edit(r.id, vendorCol ? { vendor: e.target.value } : { description: e.target.value })}
                      className="w-full font-serif text-[16px] bg-transparent border-b border-transparent hover:border-rule-soft focus:outline-none focus:border-vermillion"
                    />
                    <p className="font-serif italic text-faded text-[12px] truncate" title={r.line.merchant}>
                      {r.line.account}
                      {r.line.merchant !== (vendorCol ? d.draft.vendor : d.draft.description) && ` · ${r.line.merchant}`}
                    </p>
                  </div>
                  <span className={`font-serif text-[16px] text-right tabular-nums ${r.line.amount < 0 ? 'text-vermillion' : 'text-moss'}`}>
                    {formatAmount(r.line.amount, r.line.currency)}
                  </span>
                  <select
                    value={d.draft.type}
                    onChange={(e) => edit(r.id, { type: e.target.value as TransactionType })}
                    className="font-serif italic text-[15px] bg-transparent border-b border-faded focus:outline-none focus:border-vermillion"
                  >
                    {TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                  </select>
                  <div className="min-w-0">
                    <input
                      list="import-subcategories"
                      value={d.draft.subcategory}
                      placeholder={d.draft.type === 'Expense' ? 'subcategory' : '—'}
                      onChange={(e) => edit(r.id, { subcategory: e.target.value })}
                      className={`w-full font-serif text-[16px] bg-transparent border-b focus:outline-none focus:border-vermillion placeholder:text-faded placeholder:italic ${
                        needsLook && d.draft.type === 'Expense' && !d.draft.subcategory ? 'border-vermillion' : 'border-faded'
                      }`}
                    />
                    <p
                      className={`font-serif italic text-[12px] truncate ${
                        level === 'sure' ? 'text-faded' : level === 'none' ? 'text-vermillion' : 'text-brass'
                      }`}
                    >
                      {touched
                        ? 'your choice'
                        : r.suggestion.alternative
                          ? `${r.suggestion.reason} · or ${r.suggestion.alternative.subcategory || r.suggestion.alternative.type}`
                          : r.suggestion.reason}
                      {d.draft.category && ` · ${d.draft.category}`}
                    </p>
                  </div>
                  {vendorCol && (
                    <input
                      value={d.draft.description}
                      placeholder="note"
                      title="Description"
                      onChange={(e) => edit(r.id, { description: e.target.value })}
                      className="min-w-0 font-serif text-[15px] bg-transparent border-b border-transparent hover:border-rule-soft focus:outline-none focus:border-vermillion placeholder:text-rule placeholder:italic"
                    />
                  )}
                  <input
                    value={d.draft.context}
                    placeholder="occasion"
                    onChange={(e) => edit(r.id, { context: e.target.value })}
                    className="font-serif italic text-[15px] bg-transparent border-b border-transparent hover:border-rule-soft focus:outline-none focus:border-vermillion placeholder:text-rule"
                  />
                  <button
                    onClick={() => edit(r.id, { skip: !d.skip })}
                    title={d.skip ? 'include this entry' : 'leave this entry out'}
                    className="text-faded hover:text-vermillion text-[15px]"
                  >
                    {d.skip ? '↺' : '×'}
                  </button>
                </div>
              );
            })}
          </div>

          {/* Copy */}
          <div className="mt-6 flex flex-wrap items-baseline gap-x-6 gap-y-2">
            <button
              onClick={copy}
              disabled={toCopy.length === 0}
              className="font-smallcaps tracking-[0.2em] text-[15px] px-4 py-2 border border-ink hover:bg-ink hover:text-paper transition-colors duration-150 disabled:opacity-40"
            >
              copy {toCopy.length} {toCopy.length === 1 ? 'row' : 'rows'}
            </button>
            <span className="font-serif italic text-faded text-sm">
              columns: {plan.columns.join(' · ')}
            </span>
          </div>
          {plan.formulasInside.length > 0 && (
            <p className="font-serif italic text-vermillion text-sm mt-2">
              {plan.formulasInside.join(', ')} {plan.formulasInside.length === 1 ? 'holds' : 'hold'} formulas but{' '}
              {plan.formulasInside.length === 1 ? 'sits' : 'sit'} between columns the import fills, so pasting would
              overwrite {plan.formulasInside.length === 1 ? 'it' : 'them'}. Move formula columns to the right of your
              Data tab first.
            </p>
          )}
          {copied !== null && (
            <p className="font-serif italic text-moss text-sm mt-3 leading-relaxed">
              Copied {copied} {copied === 1 ? 'row' : 'rows'}. In Excel, click the <b className="not-italic">{plan.columns[0]}</b> cell of
              the first empty row on the Data tab and paste (⌘V). Save, then reload the workbook here.
            </p>
          )}
        </>
      )}

      {files.length > 0 && review.rows.length === 0 && files.every((f) => f.account) && (
        <p className="text-center font-serif italic text-faded mt-10">nothing new: every line is already in your workbook</p>
      )}
    </div>
  );
}
