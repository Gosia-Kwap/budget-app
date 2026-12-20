import type { Transaction } from '../../types';
import { merchantKey } from './merchant';
import type { StatementLine } from './types';

/**
 * Matching statement lines against the workbook (already entered?) and
 * against each other (a transfer between two of your own accounts).
 * Matching is greedy but in a fixed order — exact date first, then one day
 * apart, and so on — so the result doesn't depend on file order.
 */

/** A statement line once you've said which workbook account it belongs to. */
export interface PlacedLine extends StatementLine {
  account: string;
}

const DAY = 86_400_000;
export const MAX_DAYS_APART = 3;

const sameAccount = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const sameAmount = (a: number, b: number) => Math.abs(a - b) < 0.005;
const daysApart = (a: Date, b: Date) => Math.round(Math.abs(a.getTime() - b.getTime()) / DAY);

export interface DuplicateMatch {
  /** The workbook row this line already is. */
  row: Transaction;
  /**
   * Safe to learn "this merchant → that subcategory" from: every row this
   * line could be is filed the same way, and every line that row could be is
   * the same merchant. Two 6.10 lunches at the same place a few days apart
   * are interchangeable; a 5.00 coffee and a 5.00 bus ticket on one day are not.
   */
  learnable: boolean;
  /**
   * Safe to name this row's vendor from this line: no line of another
   * merchant competes for the rows this line could be. Filing doesn't matter
   * here, only who was paid.
   */
  vendorSafe: boolean;
}

/** Statement lines already in the workbook: same account, amount, ±3 days. */
export function findDuplicates(lines: PlacedLine[], rows: Transaction[]): Map<number, DuplicateMatch> {
  const candidates = lines.map((l) =>
    rows.filter(
      (r) => sameAccount(r.account, l.account) && sameAmount(r.amount, l.amount) && daysApart(r.date, l.date) <= MAX_DAYS_APART
    )
  );
  const linesPerRow = new Map<Transaction, number[]>();
  candidates.forEach((cs, i) => cs.forEach((r) => linesPerRow.set(r, [...(linesPerRow.get(r) ?? []), i])));
  const filedAs = (r: Transaction) => `${r.type}|${r.subcategory.trim().toLowerCase()}`;

  const used = new Set<Transaction>();
  const result = new Map<number, DuplicateMatch>();
  for (let d = 0; d <= MAX_DAYS_APART; d++) {
    lines.forEach((l, i) => {
      if (result.has(i)) return;
      const row = candidates[i].find((r) => !used.has(r) && daysApart(r.date, l.date) === d);
      if (!row) return;
      used.add(row);
      const key = merchantKey(l.merchant);
      const learnable =
        candidates[i].every((r) => filedAs(r) === filedAs(row)) &&
        (linesPerRow.get(row) ?? []).every((j) => merchantKey(lines[j].merchant) === key);
      const vendorSafe = candidates[i].every((r) =>
        (linesPerRow.get(r) ?? []).every((j) => merchantKey(lines[j].merchant) === key)
      );
      result.set(i, { row, learnable, vendorSafe });
    });
  }
  return result;
}

export interface TransferMatch {
  /** The other side: another statement line, or a Transfer row already in the workbook. */
  otherAccount: string;
  otherDate: Date;
}

/**
 * Money out of one of your accounts and into another within ±3 days.
 * Same currency: the same amount. Different currencies: within 3% after
 * converting with your rates (banks' own rates differ a little).
 */
export function findTransfers(
  lines: PlacedLine[],
  rows: Transaction[],
  convert: (amount: number, from: string, to: string) => number | null
): Map<number, TransferMatch> {
  const result = new Map<number, TransferMatch>();
  const matches = (a: { amount: number; currency: string }, b: { amount: number; currency: string }) => {
    if (Math.sign(a.amount) === Math.sign(b.amount)) return false;
    if (a.currency === b.currency) return sameAmount(a.amount, -b.amount);
    const c = convert(-b.amount, b.currency, a.currency);
    return c !== null && Math.abs(c - a.amount) <= Math.abs(a.amount) * 0.03;
  };

  // Between the lines being imported.
  for (let d = 0; d <= MAX_DAYS_APART; d++) {
    lines.forEach((a, i) => {
      if (result.has(i) || a.amount >= 0) return;
      const j = lines.findIndex(
        (b, k) => !result.has(k) && !sameAccount(a.account, b.account) && daysApart(a.date, b.date) === d && matches(a, b)
      );
      if (j < 0) return;
      result.set(i, { otherAccount: lines[j].account, otherDate: lines[j].date });
      result.set(j, { otherAccount: a.account, otherDate: a.date });
    });
  }

  // The other half already entered as a Transfer.
  const transfers = rows.filter((r) => r.type === 'Transfer');
  lines.forEach((l, i) => {
    if (result.has(i)) return;
    const r = transfers.find(
      (t) => !sameAccount(t.account, l.account) && daysApart(t.date, l.date) <= MAX_DAYS_APART && matches(l, t)
    );
    if (r) result.set(i, { otherAccount: r.account, otherDate: r.date });
  });
  return result;
}

/** The same line twice: two overlapping exports of one account. */
export function lineId(l: PlacedLine): string {
  return [l.account.toLowerCase(), l.date.getTime(), l.amount.toFixed(2), l.merchant, l.reference].join('|');
}
