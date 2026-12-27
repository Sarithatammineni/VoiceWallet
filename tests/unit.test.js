import test from 'node:test';
import assert from 'node:assert/strict';
import { localExtract } from '../server/local-parser.js';
import { normalizeExtraction, normalizePaymentMethod } from '../server/extract.js';
import { maskAccount, parseAmountToPaise, todayIST, isValidISODate } from '../server/util.js';

const CATS = ['Food', 'Transport', 'Shopping', 'Bills', 'Health', 'Fun', 'Education', 'Other'];
const TODAY = '2026-12-27';

test('local parser: one sentence with two expenses', () => {
  const out = localExtract('I spent 120 on auto and 80 on chai', { today: TODAY, categories: CATS });
  assert.equal(out.expenses.length, 2);
  assert.equal(out.follow_up, null);

  const [auto, chai] = out.expenses;
  assert.equal(auto.amount, 120);
  assert.equal(auto.category, 'Transport');
  assert.equal(auto.merchant, 'Auto');
  assert.equal(auto.date, TODAY);
  assert.equal(auto.payment_method, 'cash');

  assert.equal(chai.amount, 80);
  assert.equal(chai.category, 'Food');
  assert.equal(chai.merchant, 'Chai');
  assert.equal(chai.date, TODAY);
  assert.ok(chai.confidence > 0 && chai.confidence <= 1);
});

test('local parser: resolves yesterday and UPI in Asia/Kolkata date terms', () => {
  const out = localExtract('I paid 250 via UPI for petrol yesterday', { today: TODAY, categories: CATS });
  assert.equal(out.expenses.length, 1);
  const [e] = out.expenses;
  assert.equal(e.amount, 250);
  assert.equal(e.category, 'Transport');
  assert.equal(e.payment_method, 'upi');
  assert.equal(e.date, '2026-12-26');
});

test('local parser: understands 1.5k and keeps a follow-up for missing amounts', () => {
  const rent = localExtract('I spent 1.5k on rent', { today: TODAY, categories: CATS });
  assert.equal(rent.expenses[0].amount, 1500);
  assert.equal(rent.expenses[0].category, 'Bills');

  const missing = localExtract('I spent 120 on auto and 80 on chai and on parking', { today: TODAY, categories: CATS });
  const chai = missing.expenses.find((e) => /chai/i.test(e.merchant));
  assert.equal(chai.amount, 80, 'the amount that was said is kept');
  const parking = missing.expenses.find((e) => /parking/i.test(e.merchant));
  assert.ok(parking, 'the expense without an amount should still be listed');
  assert.equal(parking.amount, null, 'a missing amount must never be guessed');
  assert.equal(parking.category, 'Transport');
  assert.match(missing.follow_up, /parking/i);
  assert.ok(missing.follow_up.endsWith('?'));
});

test('local parser: never invents an amount and asks a short follow-up', () => {
  const en = localExtract('I spent on auto', { today: TODAY, categories: CATS });
  assert.equal(en.expenses.length, 1);
  assert.equal(en.expenses[0].amount, null);
  assert.equal(en.expenses[0].category, 'Transport');
  assert.match(en.follow_up, /auto/i);
  assert.ok(en.follow_up.endsWith('?'));

  const hi = localExtract('मैंने ऑटो पर खर्च किया', { today: TODAY, categories: CATS, language: 'hi' });
  assert.equal(hi.expenses[0].amount, null);
  assert.ok(hi.follow_up.endsWith('?'));
  assert.match(hi.follow_up, /ऑटो/);

  const te = localExtract('నేను ఆటోకి ఖర్చు చేశాను', { today: TODAY, categories: CATS, language: 'te' });
  assert.equal(te.expenses[0].amount, null);
  assert.ok(te.follow_up.endsWith('?'));
  assert.match(te.follow_up, /ఎంతకు/);
});

test('local parser: Hindi and Telugu sentences', () => {
  const hi = localExtract('मैंने ऑटो पर 120 और चाय पर 80 खर्च किए', { today: TODAY, categories: CATS, language: 'hi' });
  assert.deepEqual(hi.expenses.map((e) => e.amount), [120, 80]);
  assert.deepEqual(hi.expenses.map((e) => e.category), ['Transport', 'Food']);
  assert.equal(hi.follow_up, null);

  const te = localExtract('నేను ఆటోకి 120 ఖర్చు చేశాను', { today: TODAY, categories: CATS, language: 'te' });
  assert.equal(te.expenses.length, 1);
  assert.equal(te.expenses[0].amount, 120);
  assert.equal(te.expenses[0].category, 'Transport');
  assert.equal(te.follow_up, null);
});

test('normalizeExtraction: strict six-field entries, safe amounts and follow-up', () => {
  const shaped = normalizeExtraction(
    {
      expenses: [
        { amount: '1,200.50', category: 'food', merchant: '  chai   point ', date: '27/12/2026', payment_method: 'GPay', confidence: 1.7 },
        { amount: null, category: 'Unknown', merchant: '', date: 'bad', payment_method: 'weird', confidence: 0.9 },
      ],
      follow_up: null,
    },
    { text: 'test', categories: CATS, today: TODAY }
  );

  assert.equal(shaped.expenses.length, 2);
  for (const entry of shaped.expenses) {
    assert.deepEqual(Object.keys(entry).sort(), ['amount', 'category', 'confidence', 'date', 'merchant', 'payment_method']);
  }

  const [first, second] = shaped.expenses;
  assert.equal(first.amount, 1200.5);
  assert.equal(first.category, 'Food');
  assert.equal(first.merchant, 'Chai point');
  assert.equal(first.date, '2026-12-27');
  assert.equal(first.payment_method, 'upi');
  assert.equal(first.confidence, 1);

  assert.equal(second.amount, null);
  assert.equal(second.category, 'Other');
  assert.equal(second.merchant, 'Expense');
  assert.equal(second.date, TODAY);
  assert.equal(second.payment_method, 'cash');
  assert.ok(second.confidence <= 0.4);
  assert.ok(shaped.follow_up && shaped.follow_up.endsWith('?'));
});

test('normalizeExtraction accepts an array and applies defaultDate to bad dates', () => {
  const shaped = normalizeExtraction(
    [{ amount: 60, category: 'Transport', merchant: 'Metro', date: 'not-a-date', payment_method: 'Cash', confidence: 0.8 }],
    { text: 'metro 60', categories: CATS, today: TODAY, defaultDate: '2026-12-20' }
  );
  assert.equal(shaped.expenses.length, 1);
  assert.equal(shaped.expenses[0].date, '2026-12-20');
  assert.equal(shaped.expenses[0].payment_method, 'cash');
  assert.equal(shaped.follow_up, null);
});

test('payment method synonyms and amount parsing', () => {
  assert.equal(normalizePaymentMethod('GPay'), 'upi');
  assert.equal(normalizePaymentMethod('UPI'), 'upi');
  assert.equal(normalizePaymentMethod('Debit Card'), 'card');
  assert.equal(normalizePaymentMethod('नकद'), 'cash');
  assert.equal(normalizePaymentMethod('anything else'), 'cash');

  assert.equal(parseAmountToPaise('₹1,200.50'), 120050);
  assert.equal(parseAmountToPaise('80'), 8000);
  assert.equal(parseAmountToPaise('Rs. 45'), 4500);
  assert.equal(parseAmountToPaise('(50)'), -5000);
  assert.equal(parseAmountToPaise('abc'), null);
  assert.equal(parseAmountToPaise(''), null);
  assert.equal(parseAmountToPaise(-10), -1000);
});

test('account masking keeps only the last four digits', () => {
  assert.equal(maskAccount('5010023456784321'), '•••• 4321');
  assert.equal(maskAccount(''), '••••');
  assert.equal(maskAccount('12'), '••••');
  assert.ok(!maskAccount('5010023456784321').includes('50100234'));
});

test('Asia/Kolkata date helper and ISO date validation', () => {
  const today = todayIST();
  assert.match(today, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(isValidISODate(today));
  assert.equal(isValidISODate('2026-02-30'), false);
  assert.equal(isValidISODate('27-12-2026'), false);
});
