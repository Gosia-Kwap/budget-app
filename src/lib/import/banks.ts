import { parseCsv, parseIsoDate, parseNumber } from './csv';
import type { Bank, LineKind, ParsedStatement, StatementLine } from './types';

/**
 * Bank exports → StatementLines. One reader per bank, each recognised by the
 * exact header row the bank writes, so a file is never read with the wrong
 * reader.
 */

const REVOLUT_HEADER = 'Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance';
const UBS_HEADER_START = 'Trade date;Trade time;Booking date;Value date;Currency;Debit;Credit';

export class StatementError extends Error {}

export function detectBank(text: string): Bank | null {
  const s = text.replace(/^\uFEFF/, '');
  if (s.startsWith(REVOLUT_HEADER)) return 'revolut';
  if (s.split(/\r?\n/).some((l) => l.startsWith(UBS_HEADER_START))) return 'ubs';
  return null;
}

export function parseStatement(text: string): ParsedStatement {
  const bank = detectBank(text);
  if (bank === 'revolut') return parseRevolut(text);
  if (bank === 'ubs') return parseUbs(text);
  throw new StatementError(
    'This file is not an export the app knows yet. It reads Revolut and UBS CSV exports so far.'
  );
}

/**
 * Revolut: one header row, comma-separated. The fee is a separate column and
 * is charged on top, so what left the account is Amount − Fee. Only
 * COMPLETED lines count; REVERTED (cancelled) and PENDING ones are skipped.
 */
export function parseRevolut(text: string): ParsedStatement {
  const rows = parseCsv(text, ',');
  const header = rows[0];
  const col = (name: string) => header.indexOf(name);
  const [cType, cProduct, cStarted, cDesc, cAmount, cFee, cCurrency, cState] = [
    'Type', 'Product', 'Started Date', 'Description', 'Amount', 'Fee', 'Currency', 'State',
  ].map(col);

  const lines: StatementLine[] = [];
  let skipped = 0;
  let currency = '';
  for (const r of rows.slice(1)) {
    if (r.length < header.length) continue;
    const date = parseIsoDate(r[cStarted]);
    const amount = parseNumber(r[cAmount]);
    const fee = parseNumber(r[cFee]) ?? 0;
    if (r[cState] !== 'COMPLETED' || !date || amount === null) {
      skipped++;
      continue;
    }
    currency = r[cCurrency].trim().toUpperCase();
    const product = r[cProduct].trim();
    lines.push({
      bank: 'revolut',
      sourceAccount: `Revolut ${product === 'Current' ? '' : `${product} `}${currency}`,
      date,
      amount: round2(amount - fee),
      currency,
      merchant: r[cDesc].trim(),
      detail: fee ? `fee ${fee.toFixed(2)}` : '',
      kind: revolutKind(r[cType]),
      reference: '',
    });
  }
  return {
    bank: 'revolut',
    sourceAccount: lines[0]?.sourceAccount ?? `Revolut ${currency}`,
    currency,
    lines,
    skipped,
  };
}

function revolutKind(type: string): LineKind {
  switch (type.trim()) {
    case 'Card Payment': return 'card';
    case 'Card Refund': return 'refund';
    case 'Topup': return 'topup';
    case 'Transfer': return 'transfer';
    case 'Exchange': return 'transfer';
    default: return 'other';
  }
}

/**
 * UBS: a few "Label:;value;" lines (account number, IBAN, period …), a blank
 * line, then a semicolon-separated table. Debit is already negative, Credit
 * positive. Description1 holds "Merchant;postcode city" (or "Merchant;
 * Payment UBS TWINT"), Description2 the kind of payment, Description3 the
 * reason for payment and the transaction number.
 */
export function parseUbs(text: string): ParsedStatement {
  const rows = parseCsv(text, ';');
  const headerAt = rows.findIndex((r) => r.join(';').startsWith(UBS_HEADER_START));
  if (headerAt < 0) throw new StatementError('No transaction table found in this UBS export.');

  const meta = new Map<string, string>();
  for (const r of rows.slice(0, headerAt)) {
    if (r[0]) meta.set(r[0].replace(/:$/, '').trim().toLowerCase(), (r[1] ?? '').trim());
  }
  const iban = (meta.get('iban') ?? meta.get('account number') ?? 'UBS').replace(/\s+/g, ' ');

  const header = rows[headerAt];
  const col = (name: string) => header.indexOf(name);
  const [cTrade, cCurrency, cDebit, cCredit, cRef, cD1, cD2, cD3] = [
    'Trade date', 'Currency', 'Debit', 'Credit', 'Transaction no.', 'Description1', 'Description2', 'Description3',
  ].map(col);

  const lines: StatementLine[] = [];
  let skipped = 0;
  let currency = (meta.get('valued in') ?? '').toUpperCase();
  for (const r of rows.slice(headerAt + 1)) {
    if (r.length < 8 || !r[cTrade]) continue;
    const date = parseIsoDate(r[cTrade]);
    const amount = parseNumber(r[cDebit]) ?? parseNumber(r[cCredit]);
    if (!date || amount === null || amount === 0) {
      skipped++;
      continue;
    }
    currency = r[cCurrency].trim().toUpperCase() || currency;
    const d1 = r[cD1] ?? '';
    const d2 = r[cD2] ?? '';
    const d3 = r[cD3] ?? '';
    lines.push({
      bank: 'ubs',
      sourceAccount: iban,
      date,
      amount: round2(amount),
      currency,
      merchant: d1.split(';')[0].trim(),
      detail: reasonFor(d3),
      kind: ubsKind(d1, d2, amount),
      reference: r[cRef]?.trim() ?? '',
    });
  }
  return { bank: 'ubs', sourceAccount: iban, currency, lines, skipped };
}

function ubsKind(d1: string, d2: string, amount: number): LineKind {
  if (/payment ubs twint/i.test(d1)) return 'twint';
  if (/debit card payment/i.test(d2)) return 'card';
  if (/standing order/i.test(d2)) return 'standing-order';
  if (/payment order|e-bill|paynet/i.test(d2)) return 'payment';
  if (amount > 0) return 'incoming';
  return 'other';
}

/** "Reason for payment: rent Gosia; Account no. …" → "rent Gosia". */
function reasonFor(d3: string): string {
  const m = /Reason for payment:\s*([^;]*)/i.exec(d3);
  if (!m) return '';
  const reason = m[1].trim();
  // TWINT puts an address and phone number here; invoices and QR bills put
  // reference numbers. Only a short reason a person typed is worth keeping.
  if (/TWINT-Acc/i.test(reason) || /^QRR$/i.test(reason)) return '';
  const digits = (reason.match(/\d/g) ?? []).length;
  if (digits >= 4 || (!/\s/.test(reason) && digits > 0)) return '';
  return reason;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
