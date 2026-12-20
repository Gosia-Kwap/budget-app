import { useState } from 'react';
import type { Transaction } from '../../types';
import { useBudget } from '../../context/BudgetContext';
import { ImportPanel } from './ImportPanel';
import { useDayBook } from '../../hooks/useDayBook';
import { entryName, type EntryKind, type OccasionSummary } from '../../lib/daybook';
import { formatAmount, currencySymbol } from '../../lib/currency';
import { formatDate, formatNumber } from '../../lib/format';
import { SectionHeading } from '../overview/SummaryCards';
import { CurrencyBadge } from '../shared/CurrencyBadge';
import type { Converter } from '../../lib/allin';

const KINDS: EntryKind[] = ['all', 'expenses', 'income', 'returns', 'transfers', 'committed'];

/**
 * The day book: every entry, newest day first, read-only. Filters narrow it
 * by kind, account and occasion; the currency and month come from the header.
 */
export function DayBookPage() {
  const book = useDayBook();
  const { data } = useBudget();
  const [adding, setAdding] = useState(false);
  const sel = adding ? null : book.selectedOccasion;

  return (
    <div>
      <SectionHeading
        kicker={adding ? 'Day book · new entries' : sel ? 'Day book · one occasion' : 'Day book'}
        title={adding ? 'Add from the bank' : sel ? sel.name : 'Entries, day by day'}
      />
      <div className="border-t border-rule" />
      <div className="border-t border-rule-soft mt-[2px]" />

      <div className="flex items-baseline gap-5 pt-3 font-smallcaps tracking-[0.2em] text-[14px]">
        {(['entries', 'add from the bank'] as const).map((label, i) => {
          const on = adding === (i === 1);
          return (
            <button
              key={label}
              onClick={() => setAdding(i === 1)}
              className={`pb-[2px] border-b transition-colors duration-150 ${
                on ? 'text-vermillion border-vermillion' : 'text-faded border-transparent hover:text-ink'
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>

      {adding && data ? (
        <ImportPanel data={data} />
      ) : (
      <>

      {sel && <OccasionHeader occasion={sel} conv={book.conv} />}

      {/* Filters */}
      <div className="flex flex-wrap items-baseline gap-x-6 gap-y-3 py-3 border-b border-rule-soft font-smallcaps tracking-[0.2em] text-[15px]">
        {KINDS.map((k) => (
          <button
            key={k}
            onClick={() => book.setKind(k)}
            className={`pb-[2px] border-b transition-colors duration-150 ${
              book.kind === k ? 'text-vermillion border-vermillion' : 'text-faded border-transparent hover:text-ink'
            }`}
          >
            {k}
          </button>
        ))}
        <span className="flex-1" />
        <label className="flex items-baseline gap-2 text-faded">
          account
          <select
            value={book.account}
            onChange={(e) => book.setAccount(e.target.value)}
            className="font-serif italic normal-case tracking-normal text-[16px] bg-transparent border-b border-faded focus:outline-none focus:border-vermillion"
          >
            <option value="">every account</option>
            {book.accounts.map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
        </label>
        {book.occasions.length > 0 && (
          <label className={`flex items-baseline gap-2 ${book.occasion ? 'text-vermillion' : 'text-faded'}`}>
            {book.occasion && <span className="text-brass">❦</span>}
            occasion
            <select
              value={book.occasion ?? ''}
              onChange={(e) => book.setOccasion(e.target.value || null)}
              className="font-serif italic normal-case tracking-normal text-[16px] bg-transparent border-b border-faded focus:outline-none focus:border-vermillion"
            >
              <option value="">none</option>
              {book.occasions.map((o) => <option key={o.name} value={o.name}>{o.name}</option>)}
            </select>
          </label>
        )}
        {book.occasion && (
          <button onClick={() => book.setOccasion(null)} className="text-[14px] text-vermillion hover:text-ink">
            clear ×
          </button>
        )}
      </div>

      {book.days.length === 0 ? (
        <div className="text-center py-20">
          <p className="font-display text-3xl text-faded italic">a blank leaf —</p>
          <p className="font-serif italic text-faded text-sm mt-2">no entries match</p>
        </div>
      ) : (
        book.days.map((day) => (
          <section key={day.key}>
            <h3 className="font-smallcaps tracking-[0.22em] text-[14px] text-brass pt-6 pb-1">
              {formatDate(day.date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).toLowerCase()}
            </h3>
            {day.entries.map((t, i) => (
              <Entry key={`${day.key}-${i}`} t={t} occasion={book.cls?.occasionOf(t) ?? null} net={t.groupId ? book.nets.get(t.groupId) : undefined} />
            ))}
          </section>
        ))
      )}

      <p className="mt-5 italic text-faded text-[15px]">
        {book.shownCount < book.total ? (
          <>
            Showing {book.shownCount} of {book.total} entries.{' '}
            <button onClick={book.showMore} className="not-italic font-smallcaps tracking-[0.2em] text-vermillion border-b border-vermillion">
              show more
            </button>
          </>
        ) : (
          `${book.total} ${book.total === 1 ? 'entry' : 'entries'}.`
        )}
        {book.occasion && ' Picking an occasion ignores the month picker, so the whole occasion shows even when it crosses months.'}
      </p>
      </>
      )}
    </div>
  );
}

function Entry({ t, occasion, net }: { t: Transaction; occasion: string | null; net?: number }) {
  const tone =
    t.type === 'Transfer' ? 'text-indigoink'
    : t.type === 'Committed' ? 'text-brass'
    : t.amount >= 0 ? 'text-moss' : 'text-vermillion';
  const detail = [t.category, t.subcategory].filter(Boolean).join(' · ');
  return (
    <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,1.2fr)_auto] gap-x-6 gap-y-1 items-baseline py-3 border-b border-rule-soft/70">
      <div className="min-w-0">
        <div className="truncate">{entryName(t)}</div>
        <div className="italic text-quill text-[16px] truncate">
          {t.type === 'Transfer' ? 'transfer'
            : t.type === 'Committed' ? `committed${t.subcategory ? ` for ${t.subcategory}` : ''} · stays in the account`
            : detail}
          {t.type === 'ExpenseReturn' && ' · return'}
          {net !== undefined && (
            <span> · ⁂ {t.type === 'ExpenseReturn' ? 'group' : 'return'}, nets to {formatNumber(net, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
          )}
        </div>
      </div>
      <div className="min-w-0 text-[16px]">
        <div className="truncate">{t.account}</div>
        {occasion && <div className="italic text-quill truncate">{occasion}</div>}
      </div>
      <div className="text-right whitespace-nowrap">
        <CurrencyBadge currency={t.currency} />{' '}
        <span className={`font-display text-[21px] tabular-nums ${tone}`}>
          {t.type === 'Committed' ? (t.amount >= 0 ? '⟶ ' : '⟵ ') : t.amount >= 0 ? '+ ' : '− '}
          {formatNumber(Math.abs(t.amount), { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
        </span>
      </div>
    </div>
  );
}

function OccasionHeader({ occasion: o, conv }: { occasion: OccasionSummary; conv: Converter | null }) {
  const native = Array.from(o.byCurrency.entries()).map(([c, v]) => formatAmount(v, c)).join(' · ');
  const span =
    o.first.toDateString() === o.last.toDateString()
      ? formatDate(o.first, { day: 'numeric', month: 'long', year: 'numeric' })
      : `${formatDate(o.first, { day: 'numeric', month: 'long' })} – ${formatDate(o.last, { day: 'numeric', month: 'long', year: 'numeric' })}`;
  const subUnit = o.homeTotal !== null && conv ? conv.home : o.byCurrency.size === 1 ? Array.from(o.byCurrency.keys())[0] : null;

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-x-12 gap-y-6 py-6">
      <div>
        <div className="font-display text-5xl text-vermillion">
          {o.homeTotal !== null && conv
            ? `${o.byCurrency.size > 1 || !o.byCurrency.has(conv.home) ? '≈ ' : ''}${conv.home} ${formatNumber(Math.round(o.homeTotal))}`
            : native}
        </div>
        {o.homeTotal !== null && o.byCurrency.size > 0 && <div className="text-[17px] mt-2">{native}</div>}
        <div className="italic text-faded text-[16px] mt-1">
          {span} · {o.entries} {o.entries === 1 ? 'entry' : 'entries'}
        </div>
      </div>
      {o.subcategoriesInHome && o.bySubcategory.length > 0 && (
        <div className="md:pl-10 md:border-l md:border-rule-soft">
          <div className="font-smallcaps tracking-[0.22em] text-[14px] text-faded mb-2">
            where it went{subUnit ? ` · ${currencySymbol(subUnit)}` : ''}
          </div>
          <div className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-1 text-[17px]">
            {o.bySubcategory.slice(0, 6).map((s) => (
              <Row key={s.subcategory} label={s.subcategory} value={s.amount} />
            ))}
            {o.bySubcategory.length > 6 && (
              <Row label="other" value={o.bySubcategory.slice(6).reduce((a, s) => a + s.amount, 0)} />
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function Row({ label, value }: { label: string; value: number }) {
  return (
    <>
      <span className="italic">{label}</span>
      <span className="text-right tabular-nums">{formatNumber(Math.round(value))}</span>
    </>
  );
}
