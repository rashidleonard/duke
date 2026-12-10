import type { Contribution } from './types';

function cell(value: string): string {
  // Guard against spreadsheet formula injection, then quote.
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function contributionsToCsv(rows: Contribution[]): string {
  const header = ['Date', 'Name', 'Email', 'Amount', 'Currency', 'Message'];
  const lines = rows
    .filter((r) => r.status === 'paid')
    .map((r) =>
      [
        r.paid_at ?? r.created_at,
        r.contributor_name ?? '',
        r.contributor_email ?? '',
        (r.amount / 100).toFixed(2),
        r.currency,
        r.message ?? '',
      ]
        .map(cell)
        .join(','),
    );
  return [header.map(cell).join(','), ...lines].join('\n');
}
