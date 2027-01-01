import type { VlmAuditResult } from '../providers/vision.ts';

type Currency = 'BRL' | 'EUR' | 'GBP' | 'INR' | 'JPY' | 'RUB' | 'USD';

const ALLOWED_CURRENCIES = new Set<Currency>(['EUR', 'USD']);
const UNIT = String.raw`\/(?:m|mo|month|y|yr|year|hr|h|day|d|user|1M|req|gb)\b`;
const NUM = String.raw`\d+(?:\.\d+)?(?:\/\d+(?:\.\d+)?)?`;

const ROW_PRICE_PATTERNS: Array<{ currency: Currency; re: RegExp }> = [
  {
    currency: 'BRL',
    re: new RegExp(`\\(~?\\s*(?:R\\$\\s*${NUM}|${NUM}\\s*R\\$)\\s*${UNIT}`, 'i')
  },
  {
    currency: 'EUR',
    re: new RegExp(`\\(~?\\s*(?:€\\s*${NUM}|${NUM}\\s*€)\\s*${UNIT}`, 'i')
  },
  {
    currency: 'GBP',
    re: new RegExp(`\\(~?\\s*(?:£\\s*${NUM}|${NUM}\\s*£)\\s*${UNIT}`, 'i')
  },
  {
    currency: 'INR',
    re: new RegExp(`\\(~?\\s*(?:₹\\s*${NUM}|${NUM}\\s*₹)\\s*${UNIT}`, 'i')
  },
  {
    currency: 'JPY',
    re: new RegExp(`\\(~?\\s*(?:¥\\s*${NUM}|${NUM}\\s*¥)\\s*${UNIT}`, 'i')
  },
  {
    currency: 'RUB',
    re: new RegExp(`\\(~?\\s*(?:₽\\s*${NUM}|${NUM}\\s*₽)\\s*${UNIT}`, 'i')
  },
  {
    currency: 'USD',
    re: new RegExp(
      `\\(~?\\s*(?:(?<![A-Za-z])\\\\?\\$\\s*${NUM}|${NUM}\\s*\\\\?\\$)\\s*${UNIT}`,
      'i'
    )
  }
];

const TEXT_CURRENCY_PATTERNS: Array<{ currency: Currency; re: RegExp }> = [
  { currency: 'BRL', re: /\bR\$\s*\d+(?:\.\d+)?|\b\d+(?:\.\d+)?\s*BRL\b/i },
  { currency: 'EUR', re: /€\s*\d+(?:\.\d+)?|\b\d+(?:\.\d+)?\s*(?:€|EUR)\b/i },
  { currency: 'GBP', re: /£\s*\d+(?:\.\d+)?|\b\d+(?:\.\d+)?\s*(?:£|GBP)\b/i },
  { currency: 'INR', re: /₹\s*\d+(?:\.\d+)?|\b\d+(?:\.\d+)?\s*(?:₹|INR)\b/i },
  { currency: 'JPY', re: /¥\s*\d+(?:\.\d+)?|\b\d+(?:\.\d+)?\s*(?:¥|JPY)\b/i },
  { currency: 'RUB', re: /₽\s*\d+(?:\.\d+)?|\b\d+(?:\.\d+)?\s*(?:₽|RUB)\b/i },
  {
    currency: 'USD',
    re: /(?<![A-Za-z])\\?\$\s*\d+(?:\.\d+)?|\b\d+(?:\.\d+)?\s*(?:\\?\$|USD)\b/i
  }
];

export function extractRowCurrency(rawLine: string): Currency | null {
  for (const { currency, re } of ROW_PRICE_PATTERNS) {
    if (re.test(rawLine)) return currency;
  }
  return null;
}

export function detectCurrencyMismatch(
  rawLine: string,
  vlm: Pick<VlmAuditResult, 'notes' | 'summary'> | null
): string | null {
  const rowCurrency = extractRowCurrency(rawLine);
  if (!rowCurrency) return null;

  if (!ALLOWED_CURRENCIES.has(rowCurrency)) {
    return `Unsupported currency (${rowCurrency}): only USD ($) and EUR (€) are allowed; convert other currencies to the closest allowed currency.`;
  }

  if (!vlm) return null;
  const text = [vlm.summary, ...(vlm.notes ?? [])].filter(Boolean).join(' ');
  if (!text) return null;

  const found = new Set<Currency>();
  for (const { currency, re } of TEXT_CURRENCY_PATTERNS) {
    if (re.test(text)) found.add(currency);
  }
  if (found.size === 0 || found.has(rowCurrency)) return null;

  // Converting non-USD/EUR site currencies (e.g. GBP, BRL) to USD/EUR is expected.
  const otherAllowed: Currency = rowCurrency === 'USD' ? 'EUR' : 'USD';
  if (found.size === 1 && found.has(otherAllowed)) {
    return rowCurrency === 'USD'
      ? 'Currency mismatch: table lists USD, but the live pricing page bills in EUR (keep native EUR and sort by exchange rate).'
      : 'Currency mismatch: table lists EUR, but the live pricing page bills in USD.';
  }
  return null;
}
