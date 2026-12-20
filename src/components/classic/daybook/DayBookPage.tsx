import { useDayBook } from '../../../hooks/useDayBook';
import { entryName, type EntryKind } from '../../../lib/daybook';
import { formatAmount } from '../../../lib/currency';
import { formatDate, formatNumber } from '../../../lib/format';

const KINDS: EntryKind[] = ['all', 'expenses', 'income', 'returns', 'transfers', 'committed'];

/** Classic look of the day book: same data and filters as the ledger page. */
export function DayBookPage() {
  const book = useDayBook();
  const sel = book.selectedOccasion;
  const select = 'rounded-md border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 px-2 py-1 text-sm';

  return (
    <div className="space-y-4">
      {sel && (
        <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-800 p-5">
          <div className="text-xs uppercase tracking-wide text-gray-500">Occasion</div>
          <div className="text-xl font-semibold">{sel.name}</div>
          <div className="text-2xl font-bold tabular-nums mt-1">
            {sel.homeTotal !== null && book.conv
              ? `${book.conv.home} ${formatNumber(Math.round(sel.homeTotal))}`
              : Array.from(sel.byCurrency).map(([c, v]) => formatAmount(v, c)).join(' · ')}
          </div>
          <div className="text-sm text-gray-500 mt-1">
            {formatDate(sel.first)} – {formatDate(sel.last)} · {sel.entries} entries
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {KINDS.map((k) => (
          <button
            key={k}
            onClick={() => book.setKind(k)}
            className={`px-3 py-1 rounded-full text-sm capitalize ${
              book.kind === k ? 'bg-indigo-600 text-white' : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300'
            }`}
          >
            {k}
          </button>
        ))}
        <span className="flex-1" />
        <select value={book.account} onChange={(e) => book.setAccount(e.target.value)} className={select}>
          <option value="">Every account</option>
          {book.accounts.map((a) => <option key={a} value={a}>{a}</option>)}
        </select>
        {book.occasions.length > 0 && (
          <select value={book.occasion ?? ''} onChange={(e) => book.setOccasion(e.target.value || null)} className={select}>
            <option value="">No occasion</option>
            {book.occasions.map((o) => <option key={o.name} value={o.name}>{o.name}</option>)}
          </select>
        )}
      </div>

      <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-800 overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-xs uppercase text-gray-500">
            <tr>
              <th className="px-4 py-2">Date</th>
              <th className="px-4 py-2">Entry</th>
              <th className="px-4 py-2">Category</th>
              <th className="px-4 py-2">Account</th>
              <th className="px-4 py-2">Occasion</th>
              <th className="px-4 py-2 text-right">Amount</th>
            </tr>
          </thead>
          <tbody>
            {book.days.flatMap((day) =>
              day.entries.map((t, i) => (
                <tr key={`${day.key}-${i}`} className="border-t border-gray-100 dark:border-gray-800">
                  <td className="px-4 py-2 whitespace-nowrap text-gray-500">{formatDate(t.date)}</td>
                  <td className="px-4 py-2">{entryName(t)}</td>
                  <td className="px-4 py-2 text-gray-500">
                    {t.type === 'Committed' ? `Committed · ${t.subcategory}` : [t.category, t.subcategory].filter(Boolean).join(' · ')}
                  </td>
                  <td className="px-4 py-2 text-gray-500">{t.account}</td>
                  <td className="px-4 py-2 text-gray-500">{book.cls?.occasionOf(t) ?? ''}</td>
                  <td className={`px-4 py-2 text-right tabular-nums whitespace-nowrap ${
                    t.type === 'Transfer' ? 'text-violet-500' : t.type === 'Committed' ? 'text-amber-600' : t.amount >= 0 ? 'text-emerald-600' : 'text-red-600'
                  }`}>
                    {formatAmount(t.amount, t.currency)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <p className="text-sm text-gray-500">
        Showing {book.shownCount} of {book.total} entries.{' '}
        {book.shownCount < book.total && (
          <button onClick={book.showMore} className="text-indigo-600 underline">Show more</button>
        )}
      </p>
    </div>
  );
}
