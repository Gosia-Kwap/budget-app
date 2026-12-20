import { describe, expect, it } from 'vitest';
import type { Transaction } from '../../types';
import { detectBank, parseStatement, StatementError } from './banks';
import { parseCsv } from './csv';
import { findDuplicates, findTransfers, type PlacedLine } from './match';
import { brandOf, merchantKey, titleCase } from './merchant';
import { copyPlan, describe as describeLine, guessAccount, hasVendorColumn, noteOf, toTsv, vendorFill, vendorOf } from './rows';
import { buildMemory, keywordsFrom, suggest } from './suggest';

// Made-up exports in each bank's exact format. No real data.
const REVOLUT = [
  'Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance',
  'Topup,Current,2026-10-01 12:03:22,2026-10-01 12:03:23,Payment from A PERSON,170.00,0.00,EUR,COMPLETED,250.09',
  'Card Payment,Current,2026-10-02 20:09:38,2026-10-03 13:45:38,Billa,-15.38,0.00,EUR,COMPLETED,234.71',
  'Card Payment,Current,2026-10-09 08:57:37,,ÖBB,-46.20,0.00,EUR,REVERTED,',
  'Card Payment,Current,2026-10-17 10:00:00,2026-10-18 10:00:00,Arriva,-16.68,0.17,EUR,COMPLETED,217.86',
  'Card Refund,Current,2026-10-11 09:00:00,2026-10-11 09:00:01,ÖBB,45.60,0.00,EUR,COMPLETED,263.46',
].join('\n');

const UBS = [
  '﻿Account number:;0000 00000000.40;',
  'IBAN:;CH00 0000 0000 0000 0000 0;',
  'From:;2026-11-26;',
  'Until:;2026-12-09;',
  'Valued in:;CHF;',
  '',
  'Trade date;Trade time;Booking date;Value date;Currency;Debit;Credit;Individual amount;Balance;Transaction no.;Description1;Description2;Description3;Footnotes;',
  '2026-12-07;;2026-12-09;2026-12-07;CHF;-32.03;;;;T1;"LIDL Fil. 211;0805 Zurich";"00000000-0 09/28; Debit card payment";Transaction no. T1;;',
  '2026-12-09;;2026-12-09;2026-12-09;CHF;-2.50;;;;T2;"BOOSTBAR; Payment UBS TWINT";;"Reason for payment: Somestrasse 1, 8000 ZuerichTWINT-Acc.:+41000000000; Transaction no. T2";;',
  '2026-11-27;;2026-11-27;2026-11-27;CHF;-575.00;;;;T3;"Some Landlord;Zürich; CH";Standing order;"Reason for payment: rent; Account no. IBAN: CH00 0000 0000 0000 0000 0; Transaction no. T3";;',
  '2026-12-03;;2026-12-03;2026-12-03;CHF;;600.00;;;T4;"A Person;Somestrasse 8; 8000 Zurich; CH";e-banking credit;"Costs: Incoming payment UBS; Transaction no. T4";;',
  '2026-11-30;;2026-11-30;2026-11-30;CHF;0.00;;;;T5;Balance closing of service prices;;Transaction no. T5;;',
].join('\r\n');

const tx = (p: Partial<Transaction>): Transaction => ({
  date: new Date(2026, 11, 1),
  week: 0,
  category: '',
  subcategory: '',
  type: 'Expense',
  amount: 0,
  currency: 'CHF',
  account: 'UBS Everyday',
  context: '',
  groupId: null,
  description: '',
  vendor: '',
  ...p,
});

describe('csv', () => {
  it('reads quoted fields with the delimiter and "" inside', () => {
    expect(parseCsv('a;"b;c";"say ""hi"""\r\nd;;e', ';')).toEqual([
      ['a', 'b;c', 'say "hi"'],
      ['d', '', 'e'],
    ]);
  });
});

describe('bank exports', () => {
  it('recognises each bank by its header, and refuses anything else', () => {
    expect(detectBank(REVOLUT)).toBe('revolut');
    expect(detectBank(UBS)).toBe('ubs');
    expect(() => parseStatement('Date,Amount\n2026-01-01,5')).toThrow(StatementError);
  });

  it('Revolut: completed lines only, fee taken off the amount', () => {
    const s = parseStatement(REVOLUT);
    expect(s.sourceAccount).toBe('Revolut EUR');
    expect(s.skipped).toBe(1);
    expect(s.lines.map((l) => l.amount)).toEqual([170, -15.38, -16.85, 45.6]);
    expect(s.lines.map((l) => l.kind)).toEqual(['topup', 'card', 'card', 'refund']);
    expect(s.lines[1].date).toEqual(new Date(2026, 9, 2));
  });

  it('UBS: debit and credit, merchant, reason; zero lines skipped', () => {
    const s = parseStatement(UBS);
    expect(s.currency).toBe('CHF');
    expect(s.sourceAccount).toBe('CH00 0000 0000 0000 0000 0');
    expect(s.skipped).toBe(1);
    const [lidl, twint, rent, incoming] = s.lines;
    expect([lidl.merchant, lidl.amount, lidl.kind]).toEqual(['LIDL Fil. 211', -32.03, 'card']);
    expect([twint.merchant, twint.kind, twint.detail]).toEqual(['BOOSTBAR', 'twint', '']);
    expect([rent.kind, rent.detail]).toEqual(['standing-order', 'rent']);
    expect([incoming.amount, incoming.kind]).toEqual([600, 'incoming']);
  });
});

describe('merchantKey', () => {
  it.each([
    ['CRV*MIGROS ZUERICH 12.03.2026 Kartennr. XXXX1234', 'migros'],
    ['TWINT *MIGROS ZUERICH', 'migros'],
    ['LIDL Fil. 211', 'lidl'],
    ['LIDL Fil. 306', 'lidl'],
    ['Coop-1905 ZH Bahnhofbruc', 'coop'],
    ['OTHER STORIES ZUERICH    ZUERICH', 'other stories'],
    ['UZH ZENTRUM              ZURICH', 'uzh zentrum'],
    ['UZH Zentrum', 'uzh zentrum'],
    ['The National Gallery', 'national gallery'],
    ['ÖBB', 'obb'],
    ['Filiale 5921 ZH Bahnhofp', 'filiale 5921'],
  ])('%s → %s', (text, key) => expect(merchantKey(text)).toBe(key));

  it('keys a written-back Description to the same merchant', () => {
    for (const t of ['LIDL Fil. 211', 'Coop-1905 ZH Bahnhofbruc', 'Filiale 5921 ZH', 'Migros M Hauptbahnhof Zu']) {
      const key = merchantKey(t);
      expect(merchantKey(titleCase(key))).toBe(key);
    }
  });

  it('a brand is the first word, when distinctive', () => {
    expect(brandOf('migros hauptbahnhof')).toBe('migros');
    expect(brandOf('sv schweiz')).toBeNull();
  });
});

describe('suggestions', () => {
  const memory = buildMemory([
    ...Array.from({ length: 5 }, () => tx({ description: 'Lidl', category: 'Jedzenie', subcategory: 'spożywcze' })),
    tx({ description: 'SBB', category: 'Transport', subcategory: 'abonament' }),
    tx({ description: 'SBB', category: 'Transport', subcategory: 'bilety' }),
    tx({ description: 'Migros', category: 'Jedzenie', subcategory: 'spożywcze' }),
    tx({ description: 'Committed for tuition', type: 'Committed', subcategory: 'czesne' }),
  ], false);
  const keywords = keywordsFrom([{ subcategory: 'kawa', category: 'Jedzenie', keywords: ['Starbucks', 'Boostbar'] }]);
  const line = (merchant: string, amount = -10, kind: PlacedLine['kind'] = 'card'): PlacedLine => ({
    bank: 'ubs', sourceAccount: 'x', account: 'UBS Everyday', date: new Date(2026, 11, 1), amount,
    currency: 'CHF', merchant, detail: '', kind, reference: '',
  });

  it('sure after 3+ times, mostly the same', () => {
    const s = suggest(line('LIDL Fil. 306'), memory, keywords);
    expect(s.confidence).toBe('sure');
    expect(s.outcome?.subcategory).toBe('spożywcze');
    expect(s.reason).toBe('5 of 5 times');
  });

  it('likely, with the runner-up, when split', () => {
    const s = suggest(line('SBB CFF FFS'), memory, keywords);
    expect(s.confidence).toBe('likely');
    expect(s.alternative).toBeDefined();
  });

  it('falls back to the brand, then keywords, then rules', () => {
    expect(suggest(line('Migros M Hauptbahnhof Zu'), memory, keywords).confidence).toBe('likely');
    const k = suggest(line('BOOSTBAR'), memory, keywords);
    expect([k.confidence, k.outcome?.subcategory]).toEqual(['keyword', 'kawa']);
    expect(suggest(line('Payment from A PERSON', 100, 'topup'), memory, keywords).outcome?.type).toBe('Transfer');
    expect(suggest(line('Somewhere new'), memory, keywords)).toMatchObject({ outcome: null, confidence: 'none' });
  });

  it('a refund from a known shop is a return in the same subcategory', () => {
    const s = suggest(line('LIDL Fil. 211', 12, 'refund'), memory, keywords);
    expect(s.outcome).toMatchObject({ type: 'ExpenseReturn', subcategory: 'spożywcze' });
  });

  it('with a Vendor column, only Vendor teaches; Description stays free for notes', () => {
    const m = buildMemory(
      [
        ...Array.from({ length: 3 }, () => tx({ vendor: 'Lidl', description: 'prezent dla Ani', subcategory: 'spożywcze' })),
        tx({ description: 'Boostbar', subcategory: 'kawa' }),
      ],
      true
    );
    expect(suggest(line('LIDL Fil. 211'), m, []).confidence).toBe('sure');
    expect(m.byKey.has('prezent dla')).toBe(false);
    expect(m.byKey.has('boostbar')).toBe(false);
  });

  it('Committed rows teach nothing', () => {
    expect(memory.byKey.has('committed tuition')).toBe(false);
  });
});

describe('matching', () => {
  const placed = (p: Partial<PlacedLine>): PlacedLine => ({
    bank: 'ubs', sourceAccount: 'x', account: 'UBS Everyday', date: new Date(2026, 11, 3), amount: -10,
    currency: 'CHF', merchant: 'm', detail: '', kind: 'card', reference: '', ...p,
  });

  it('a line already in the workbook is found, within 3 days, once', () => {
    const rows = [tx({ amount: -10, date: new Date(2026, 11, 1) }), tx({ amount: -10, date: new Date(2026, 11, 9) })];
    const lines = [placed({}), placed({ date: new Date(2026, 11, 4) })];
    const d = findDuplicates(lines, rows);
    expect(d.get(0)?.row).toBe(rows[0]);
    expect(d.has(1)).toBe(false); // the only near row is taken, the other is 5 days off
  });

  it('learns only when it cannot matter which row is which', () => {
    const day = new Date(2026, 11, 3);
    const lunch = (date: Date) => tx({ amount: -6.1, date, subcategory: 'jedzenie na mieście' });
    // Two lunches at one place, a day apart: interchangeable.
    const same = findDuplicates(
      [placed({ amount: -6.1, merchant: 'UZH Zentrum' }), placed({ amount: -6.1, merchant: 'UZH Zentrum', date: new Date(2026, 11, 4) })],
      [lunch(day), lunch(new Date(2026, 11, 4))]
    );
    expect([same.get(0)?.learnable, same.get(1)?.learnable]).toEqual([true, true]);
    // Same amount, same day, filed differently: can't tell which is which.
    const split = findDuplicates([placed({ amount: -5 })], [tx({ amount: -5, date: day, subcategory: 'kawa' }), tx({ amount: -5, date: day, subcategory: 'bilety' })]);
    expect(split.get(0)?.learnable).toBe(false);
    // One row, two different merchants that could be it: no.
    const twoShops = findDuplicates([placed({ amount: -5, merchant: 'Coop' }), placed({ amount: -5, merchant: 'SBB' })], [tx({ amount: -5, date: day, subcategory: 'kawa' })]);
    expect(twoShops.get(0)?.learnable).toBe(false);
  });

  it('account names match loosely, other accounts never', () => {
    const rows = [tx({ amount: -10, date: new Date(2026, 11, 3), account: ' ubs everyday ' })];
    expect(findDuplicates([placed({})], rows).size).toBe(1);
    expect(findDuplicates([placed({ account: 'Revolut EUR' })], rows).size).toBe(0);
  });

  it('pairs a transfer between two of your accounts, also across currencies', () => {
    const convert = (a: number, from: string, to: string) => (from === to ? a : from === 'CHF' && to === 'EUR' ? a / 0.94 : a * 0.94);
    const lines = [
      placed({ amount: -500, date: new Date(2026, 11, 3) }),
      placed({ account: 'Revolut EUR', currency: 'EUR', amount: 527, date: new Date(2026, 11, 4) }),
      placed({ amount: -40 }),
    ];
    const t = findTransfers(lines, [], convert);
    expect(t.get(0)?.otherAccount).toBe('Revolut EUR');
    expect(t.get(1)?.otherAccount).toBe('UBS Everyday');
    expect(t.has(2)).toBe(false);
  });

  it('or with the other half already entered as a Transfer', () => {
    const rows = [tx({ type: 'Transfer', amount: -170, account: 'mBank', currency: 'EUR', date: new Date(2026, 9, 1) })];
    const t = findTransfers([placed({ account: 'Revolut EUR', currency: 'EUR', amount: 170, date: new Date(2026, 9, 1) })], rows, () => null);
    expect(t.get(0)?.otherAccount).toBe('mBank');
  });
});

describe('rows to copy', () => {
  const [lidl, , rent] = parseStatement(UBS).lines;

  it('Description: clean card merchants, payments keep name and reason', () => {
    expect(describeLine(lidl)).toBe('Lidl');
    expect(describeLine(rent)).toBe('Some Landlord · rent');
  });

  it('with a Vendor column: vendor and the reason for payment kept apart', () => {
    expect([vendorOf(lidl), noteOf(lidl)]).toEqual(['Lidl', '']);
    expect([vendorOf(rent), noteOf(rent)]).toEqual(['Some Landlord', 'rent']);
    expect(hasVendorColumn([{ name: 'Date', formula: false }, { name: ' vendor ', formula: false }])).toBe(true);
    expect(hasVendorColumn([{ name: 'Description', formula: false }])).toBe(false);
    const plan = copyPlan([
      { name: 'Date', formula: false },
      { name: 'Amount', formula: false },
      { name: 'Vendor', formula: false },
      { name: 'Description', formula: false },
    ]);
    const tsv = toTsv(
      [{ date: new Date(2026, 10, 27), amount: -575, currency: 'CHF', account: 'UBS Everyday', category: '', subcategory: 'czynsz', vendor: 'Some Landlord', description: 'rent', context: '', type: 'Expense' }],
      plan
    );
    expect(tsv).toBe('2026-11-27\t-575.00\tSome Landlord\trent');
  });

  it('guesses the account by bank name and currency, spending before savings', () => {
    const accounts = [
      { account: 'UBS Save', currency: 'CHF', isSavings: true },
      { account: 'UBS Everyday', currency: 'CHF', isSavings: false },
      { account: 'Revolut EUR', currency: 'EUR', isSavings: false },
    ].map((a) => ({ ...a, startingBalance: 0, startDate: new Date(), currentBalance: 0 }));
    expect(guessAccount(parseStatement(UBS), accounts)).toBe('UBS Everyday');
    expect(guessAccount(parseStatement(REVOLUT), accounts)).toBe('Revolut EUR');
  });

  it('copies your columns in your order, never over formulas at the edges', () => {
    const plan = copyPlan([
      { name: 'Date', formula: false },
      { name: 'Amount', formula: false },
      { name: 'Account', formula: false },
      { name: 'Subcategory', formula: false },
      { name: 'Description', formula: false },
      { name: 'Context', formula: false },
      { name: 'Type', formula: false },
      { name: 'Currency', formula: true },
      { name: 'Category', formula: true },
    ]);
    expect(plan.columns).toEqual(['Date', 'Amount', 'Account', 'Subcategory', 'Description', 'Context', 'Type']);
    expect(plan.formulasInside).toEqual([]);
    const tsv = toTsv(
      [
        { date: new Date(2026, 11, 9), amount: -2.5, currency: 'CHF', account: 'UBS Everyday', category: 'Jedzenie', subcategory: 'kawa', vendor: '', description: 'Boostbar', context: '', type: 'Expense' },
        { date: new Date(2026, 11, 3), amount: 600, currency: 'CHF', account: 'UBS Everyday', category: '', subcategory: '', vendor: '', description: 'A\tPerson', context: '', type: 'Transfer' },
      ],
      plan
    );
    expect(tsv.split('\n')).toEqual([
      '2026-12-03\t600.00\tUBS Everyday\t\tA Person\t\tTransfer',
      '2026-12-09\t-2.50\tUBS Everyday\tkawa\tBoostbar\t\t',
    ]);
  });

  it('warns about a formula column in the middle of the block', () => {
    const plan = copyPlan([
      { name: 'Date', formula: false },
      { name: 'Week', formula: true },
      { name: 'Amount', formula: false },
    ]);
    expect(plan.formulasInside).toEqual(['Week']);
  });
});

describe('vendor fill for rows already in the workbook', () => {
  it('one value per Excel row from the first entry, existing vendors kept, blank rows empty', () => {
    const a = tx({ row: 2, vendor: '' });
    const b = tx({ row: 3, vendor: 'Typed By Hand' });
    // row 4 is blank in the sheet
    const c = tx({ row: 5, vendor: '' });
    const d = tx({ row: 6, vendor: '' });
    const fill = vendorFill([a, b, c, d], new Map([[a, 'Lidl'], [b, 'Coop'], [c, 'SBB']]), 2)!;
    expect(fill.text.split('\n')).toEqual(['Lidl', 'Typed By Hand', '', 'SBB']);
    expect([fill.firstRow, fill.lastRow, fill.kept]).toEqual([2, 5, 1]);
    expect(fill.filled.map((f) => f.row)).toEqual([2, 5]); // b already had one, d wasn't found
  });

  it('nothing to fill → null', () => {
    const a = tx({ row: 2, vendor: 'Lidl' });
    expect(vendorFill([a], new Map([[a, 'Lidl']]), 2)).toBeNull();
  });

  it('a row is only named from a line when no other merchant competes for it', () => {
    const placed = (merchant: string): PlacedLine => ({
      bank: 'ubs', sourceAccount: 'x', account: 'UBS Everyday', date: new Date(2026, 11, 3), amount: -5,
      currency: 'CHF', merchant, detail: '', kind: 'card', reference: '',
    });
    const rows = [tx({ amount: -5, date: new Date(2026, 11, 3), subcategory: 'kawa' }), tx({ amount: -5, date: new Date(2026, 11, 3), subcategory: 'bilety' })];
    const mixed = findDuplicates([placed('Coop'), placed('SBB')], rows);
    expect([mixed.get(0)?.vendorSafe, mixed.get(1)?.vendorSafe]).toEqual([false, false]);
    // Same merchant twice, filed differently: who was paid is still certain.
    const same = findDuplicates([placed('Coop'), placed('Coop')], rows);
    expect([same.get(0)?.vendorSafe, same.get(0)?.learnable]).toEqual([true, false]);
  });
});
