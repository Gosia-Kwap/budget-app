import type { CategoryMapping, Transaction, TransactionType } from '../../types';
import { brandOf, fold, merchantKey } from './merchant';
import type { StatementLine } from './types';

/**
 * Suggestions from your own workbook. No machine learning: a count, per
 * merchant key, of what you filed it under before. Rebuilt every time the
 * workbook loads, so a correction in Excel counts on the next load.
 */

export interface Outcome {
  type: TransactionType;
  category: string;
  subcategory: string;
}

interface Tally {
  outcome: Outcome;
  n: number;
}

export interface Memory {
  byKey: Map<string, Map<string, Tally>>;
  /** The same counts by first word, for "Migros Hauptbahnhof" vs "Migros". */
  byBrand: Map<string, Map<string, Tally>>;
}

const outcomeId = (o: Outcome) => `${o.type}|${o.category}|${o.subcategory}`;

export function emptyMemory(): Memory {
  return { byKey: new Map(), byBrand: new Map() };
}

export function remember(memory: Memory, merchantText: string, outcome: Outcome): void {
  const key = merchantKey(merchantText);
  if (!key) return;
  const add = (index: Map<string, Map<string, Tally>>, k: string) => {
    const tallies = index.get(k) ?? new Map<string, Tally>();
    const id = outcomeId(outcome);
    const t = tallies.get(id);
    if (t) t.n++;
    else tallies.set(id, { outcome, n: 1 });
    index.set(k, tallies);
  };
  add(memory.byKey, key);
  const brand = brandOf(key);
  if (brand) add(memory.byBrand, brand);
}

/**
 * Every Data row with a vendor teaches the memory. With a Vendor column the
 * memory reads only that, so Description stays free for your own notes;
 * without one it falls back to Description.
 */
export function buildMemory(transactions: Transaction[], hasVendorColumn: boolean): Memory {
  const memory = emptyMemory();
  for (const t of transactions) {
    const name = learnedName(t, hasVendorColumn);
    if (!name || t.type === 'Committed') continue;
    remember(memory, name, { type: t.type, category: t.category, subcategory: t.subcategory });
  }
  return memory;
}

/** The text a row is remembered by: its vendor, or its Description without a Vendor column. */
export function learnedName(t: Transaction, hasVendorColumn: boolean): string {
  return (hasVendorColumn ? t.vendor : t.description).trim();
}

/** Categories tab, Keywords column: "Migros, Coop, Lidl" → spożywcze. */
export interface Keyword {
  word: string;
  outcome: Outcome;
}

export function keywordsFrom(categories: CategoryMapping[]): Keyword[] {
  const out: Keyword[] = [];
  for (const c of categories) {
    for (const raw of c.keywords ?? []) {
      const word = fold(raw).trim();
      if (word) out.push({ word, outcome: { type: 'Expense', category: c.category, subcategory: c.subcategory } });
    }
  }
  // Longest first, so "migros restaurant" wins over "migros".
  return out.sort((a, b) => b.word.length - a.word.length);
}

export type Confidence = 'sure' | 'likely' | 'keyword' | 'rule' | 'none';

export interface Suggestion {
  outcome: Outcome | null;
  confidence: Confidence;
  /** Why, in a few words: "38 of 40 times", "keyword lidl". */
  reason: string;
  /** The runner-up, when the memory isn't sure. */
  alternative?: Outcome;
}

const SURE_MIN = 3;
const SURE_SHARE = 0.8;

export function suggest(line: StatementLine, memory: Memory, keywords: Keyword[]): Suggestion {
  const key = merchantKey(line.merchant);
  const brand = brandOf(key);
  const first = key.split(' ')[0];
  // Exact key, then the first word as a whole stored key ("SBB CFF" → "sbb"),
  // then any key starting with that word ("Migros Hauptbahnhof" → "migros …").
  const tallies =
    memory.byKey.get(key) ?? memory.byKey.get(first) ?? (brand ? memory.byBrand.get(brand) : undefined);

  if (tallies && tallies.size > 0) {
    const ranked = [...tallies.values()].sort((a, b) => b.n - a.n);
    const total = ranked.reduce((s, t) => s + t.n, 0);
    const top = ranked[0];
    const outcome = adjustForSign(top.outcome, line);
    const exact = memory.byKey.has(key);
    const sure = exact && top.n >= SURE_MIN && top.n / total >= SURE_SHARE;
    return {
      outcome,
      confidence: sure ? 'sure' : 'likely',
      reason: total === 1 ? 'filed this way once' : `${top.n} of ${total} times`,
      alternative: ranked[1] ? adjustForSign(ranked[1].outcome, line) : undefined,
    };
  }

  const folded = fold(line.merchant);
  const hit = keywords.find((k) => new RegExp(`(^|[^a-z0-9])${escape(k.word)}($|[^a-z0-9])`).test(folded));
  if (hit) return { outcome: adjustForSign(hit.outcome, line), confidence: 'keyword', reason: `keyword “${hit.word}”` };

  if (line.kind === 'topup') return { outcome: blank('Transfer'), confidence: 'rule', reason: 'a top-up' };
  if (line.kind === 'refund') return { outcome: blank('ExpenseReturn'), confidence: 'rule', reason: 'a refund' };
  if (line.amount > 0) return { outcome: blank('Income'), confidence: 'none', reason: 'money in, not seen before' };
  return { outcome: null, confidence: 'none', reason: 'not seen before' };
}

/** A refund from a shop you file as groceries is a return, not more groceries. */
function adjustForSign(o: Outcome, line: StatementLine): Outcome {
  if (o.type === 'Expense' && line.amount > 0) return { ...o, type: 'ExpenseReturn' };
  if (o.type === 'ExpenseReturn' && line.amount < 0) return { ...o, type: 'Expense' };
  return o;
}

const blank = (type: TransactionType): Outcome => ({ type, category: '', subcategory: '' });
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
