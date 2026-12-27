import type { Category, Draft, DraftEntry, ExtractedEntry, Transaction } from '../types';
import { parseAmountInput, todayISTClient } from './format';

const DRAFT_KEY = 'spendsay_draft_v1';

function newId(): string {
  return `e_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function draftEntryFromExtracted(entry: ExtractedEntry, categories: Category[]): DraftEntry {
  const known = categories.some((c) => c.name.toLowerCase() === entry.category.toLowerCase());
  return {
    clientId: newId(),
    amount: entry.amount === null ? '' : String(entry.amount),
    category: known ? entry.category : categories.find((c) => c.name.toLowerCase() === 'other')?.name || categories[0]?.name || 'Other',
    merchant: entry.merchant,
    date: entry.date || todayISTClient(),
    payment_method: entry.payment_method || 'cash',
    confidence: entry.confidence,
    needsAmount: entry.amount === null,
  };
}

export function blankDraftEntry(categories: Category[]): DraftEntry {
  return {
    clientId: newId(),
    amount: '',
    category: categories.find((c) => c.name.toLowerCase() === 'other')?.name || categories[0]?.name || 'Other',
    merchant: '',
    date: todayISTClient(),
    payment_method: 'cash',
    confidence: 1,
    isNew: true,
    needsAmount: false,
  };
}

export function draftEntryFromBank(txn: Transaction, categories: Category[], merchant: string, category: string, payment: DraftEntry['payment_method']): DraftEntry {
  return {
    clientId: newId(),
    amount: String(txn.amount),
    category: category || categories.find((c) => c.name.toLowerCase() === 'other')?.name || categories[0]?.name || 'Other',
    merchant: merchant || 'Bank debit',
    date: txn.date,
    payment_method: payment,
    confidence: 0.8,
    needsAmount: false,
  };
}

export function entryAmount(entry: DraftEntry): number | null {
  return parseAmountInput(entry.amount);
}

export function saveDraft(draft: Draft) {
  try {
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // Storage can be full or blocked; the in-memory navigation state still works.
  }
}

export function loadDraft(): Draft | null {
  try {
    const raw = sessionStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Draft;
    if (!parsed || !Array.isArray(parsed.entries) || parsed.entries.length === 0) return null;
    return {
      entries: parsed.entries.map((e) => ({
        ...e,
        clientId: e.clientId || newId(),
        amount: typeof e.amount === 'string' ? e.amount : e.amount === null || e.amount === undefined ? '' : String(e.amount),
      })),
      transcript: parsed.transcript ?? null,
      followUp: parsed.followUp ?? null,
      notice: parsed.notice ?? null,
      mode: parsed.mode ?? null,
      sourceTxn: parsed.sourceTxn ?? null,
      origin: parsed.origin === 'typed' || parsed.origin === 'bank' ? parsed.origin : 'voice',
      typed: Boolean(parsed.typed),
    };
  } catch {
    return null;
  }
}

export function clearDraft() {
  try {
    sessionStorage.removeItem(DRAFT_KEY);
  } catch {
    // Ignore storage errors.
  }
}
