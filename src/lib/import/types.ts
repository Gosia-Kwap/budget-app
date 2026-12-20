import type { Currency } from '../../types';

/** Which bank an export came from. */
export type Bank = 'ubs' | 'revolut';

/**
 * What kind of movement a statement line is, as far as the bank says.
 * Used to suggest Type (a refund, a top-up between your own accounts …).
 */
export type LineKind =
  | 'card'
  | 'twint'
  | 'payment'
  | 'standing-order'
  | 'incoming'
  | 'topup'
  | 'refund'
  | 'transfer'
  | 'other';

/** One line of a bank export, the same shape whatever the bank. */
export interface StatementLine {
  bank: Bank;
  /** The account as the bank names it: an IBAN, or "Revolut EUR". */
  sourceAccount: string;
  date: Date;
  /** Signed, fees included: −16.85 is what actually left the account. */
  amount: number;
  currency: Currency;
  /** The merchant or counterparty, as the bank wrote it. */
  merchant: string;
  /** Extra text worth keeping, e.g. a payment reason ("rent Gosia"). */
  detail: string;
  kind: LineKind;
  /** The bank's own reference, when it gives one. */
  reference: string;
}

export interface ParsedStatement {
  bank: Bank;
  sourceAccount: string;
  currency: Currency;
  lines: StatementLine[];
  /** Lines left out on purpose (cancelled, zero amounts), for the summary. */
  skipped: number;
}
