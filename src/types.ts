export type Language = 'en' | 'te' | 'hi';
export type PaymentMethod = 'cash' | 'upi' | 'card';

export interface User {
  id: number;
  name: string;
  email: string;
  language: Language;
  monthly_budget: number;
  created_at: string;
}

export interface Category {
  id: number;
  name: string;
  icon: string;
  color: string;
  usage_count?: number;
}

export interface Entry {
  id: number;
  amount: number;
  category: string;
  merchant: string;
  date: string;
  payment_method: PaymentMethod;
  source: string;
  created_at: string;
  updated_at: string;
}

export interface Transaction {
  id: number;
  date: string;
  amount: number;
  description: string;
  reference: string | null;
  account_masked: string;
  status: 'unmatched' | 'matched' | 'ignored';
  matched_entry_id: number | null;
  statement_id: number;
}

export interface MissedCandidate {
  entry: Entry;
  date_gap_days: number;
  score: number;
}

export interface UncertainMatch {
  transaction: Transaction;
  candidates: MissedCandidate[];
  extra_candidates: number;
}

export interface MissedData {
  uncertain: UncertainMatch[];
  unmatched: Transaction[];
  counts: { uncertain: number; unmatched: number; total: number };
}

export interface Summary {
  today: string;
  month: string;
  todayTotal: number;
  todayCount: number;
  monthTotal: number;
  monthCount: number;
  budget: { monthly: number; spent: number; month: string };
  recentEntries: Entry[];
  missedCounts: { uncertain: number; unmatched: number; total: number };
  totalEntries: number;
}

export interface ExtractedEntry {
  amount: number | null;
  category: string;
  merchant: string;
  date: string;
  payment_method: PaymentMethod;
  confidence: number;
}

export interface ExtractResponse {
  entries: ExtractedEntry[];
  follow_up: string | null;
  mode: 'sarvam' | 'local' | 'local-fallback';
  notice: string | null;
}

export interface InsightsCategory {
  category: string;
  total: number;
  count: number;
  percent: number;
  color: string;
  icon: string;
}

export interface InsightsData {
  month: string;
  previousMonth: string;
  nextMonth: string;
  currentMonth: string;
  total: number;
  count: number;
  previousMonthTotal: number;
  previousMonthCount: number;
  byCategory: InsightsCategory[];
  topSpends: Entry[];
  budget: {
    isSet: boolean;
    monthly: number;
    spent: number;
    remaining: number;
    over: boolean;
    progressPercent: number;
  };
}

export type MappingKey =
  | 'date'
  | 'description'
  | 'debit'
  | 'credit'
  | 'amount'
  | 'type'
  | 'reference'
  | 'account';

export type ColumnMapping = Record<MappingKey, string | null>;

export interface StatementPreview {
  headers: string[];
  rows: Record<string, string>[];
  totalRows: number;
  mapping: ColumnMapping;
}

export interface StatementSummary {
  alreadyImported: boolean;
  statementId: number;
  filename: string;
  importedAt: string;
  totalRows: number;
  debits: number;
  added: number;
  duplicates: number;
  skippedCredits: number;
  matched: number;
  errorCount: number;
  errors: { row: number; message: string }[];
  accountMasked: string | null;
}

export interface StatementRecord {
  id: number;
  filename: string;
  account_masked: string;
  imported_at: string;
  total_rows: number;
  debit_rows: number;
  credit_rows: number;
  duplicate_rows: number;
  error_count: number;
  matched_count: number;
  unmatched_count: number;
  ignored_count: number;
}

export interface DraftEntry {
  clientId: string;
  amount: string;
  category: string;
  merchant: string;
  date: string;
  payment_method: PaymentMethod;
  confidence: number;
  isNew?: boolean;
  needsAmount?: boolean;
}

export interface Draft {
  entries: DraftEntry[];
  transcript: string | null;
  followUp: string | null;
  notice: string | null;
  mode: string | null;
  sourceTxn: Transaction | null;
  origin: 'voice' | 'typed' | 'bank';
  typed: boolean;
}
