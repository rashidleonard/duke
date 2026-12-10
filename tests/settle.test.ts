import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';

import { settleContribution } from '../supabase/functions/_shared/settle.ts';

type Row = { id: string; status: string; amount: number; currency: string };

// A tiny stand-in for the Supabase client that supports only what settleContribution uses.
function fakeAdmin(row: Row | null) {
  const updates: Record<string, unknown>[] = [];
  const admin = {
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: row, error: null }) }) }),
      update: (patch: Record<string, unknown>) => ({
        eq: () => ({
          in: async (_col: string, allowed: string[]) => {
            if (row && allowed.includes(row.status)) {
              Object.assign(row, patch);
              updates.push(patch);
            }
            return { error: null };
          },
          eq: async (_col: string, expected: string) => {
            if (row && row.status === expected) {
              Object.assign(row, patch);
              updates.push(patch);
            }
            return { error: null };
          },
        }),
      }),
    }),
  };
  return { admin: admin as never, updates };
}

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

function paystackReplies(status: number, data: unknown, message = 'ok') {
  let calls = 0;
  globalThis.fetch = (async () => {
    calls++;
    return new Response(JSON.stringify({ status: status < 400, message, data }), { status });
  }) as typeof fetch;
  return () => calls;
}

const pending = (): Row => ({ id: '1', status: 'pending', amount: 5000, currency: 'GHS' });

test('unknown reference', async () => {
  const { admin } = fakeAdmin(null);
  assert.equal(await settleContribution(admin, 'sk', 'nope'), 'unknown');
});

test('a verified payment with the right amount is marked paid', async () => {
  const row = pending();
  const { admin, updates } = fakeAdmin(row);
  paystackReplies(200, { status: 'success', reference: 'r', amount: 5000, currency: 'GHS' });
  assert.equal(await settleContribution(admin, 'sk', 'r'), 'paid');
  assert.equal(row.status, 'paid');
  assert.equal(updates.length, 1);
});

test('a payment of a different amount is never marked paid', async () => {
  const row = pending();
  const { admin } = fakeAdmin(row);
  paystackReplies(200, { status: 'success', reference: 'r', amount: 100, currency: 'GHS' });
  assert.equal(await settleContribution(admin, 'sk', 'r'), 'mismatch');
  assert.equal(row.status, 'pending');
});

test('a payment in a different currency is never marked paid', async () => {
  const row = pending();
  const { admin } = fakeAdmin(row);
  paystackReplies(200, { status: 'success', reference: 'r', amount: 5000, currency: 'USD' });
  assert.equal(await settleContribution(admin, 'sk', 'r'), 'mismatch');
  assert.equal(row.status, 'pending');
});

test('settling twice is safe and does not call Paystack again once paid', async () => {
  const row = pending();
  const { admin, updates } = fakeAdmin(row);
  const calls = paystackReplies(200, { status: 'success', reference: 'r', amount: 5000, currency: 'GHS' });
  await settleContribution(admin, 'sk', 'r');
  assert.equal(await settleContribution(admin, 'sk', 'r'), 'paid');
  assert.equal(calls(), 1);
  assert.equal(updates.length, 1);
});

test('a reference Paystack does not know yet stays pending', async () => {
  const row = pending();
  const { admin } = fakeAdmin(row);
  paystackReplies(404, null, 'Transaction reference not found');
  assert.equal(await settleContribution(admin, 'sk', 'r'), 'pending');
  assert.equal(row.status, 'pending');
});

test('abandoned stays pending, failed is recorded', async () => {
  const a = pending();
  paystackReplies(200, { status: 'abandoned', reference: 'r', amount: 5000, currency: 'GHS' });
  assert.equal(await settleContribution(fakeAdmin(a).admin, 'sk', 'r'), 'pending');
  assert.equal(a.status, 'pending');

  const f = pending();
  paystackReplies(200, { status: 'failed', reference: 'r', amount: 5000, currency: 'GHS' });
  assert.equal(await settleContribution(fakeAdmin(f).admin, 'sk', 'r'), 'failed');
  assert.equal(f.status, 'failed');
});

test('a Paystack outage is an error, not a silent pass', async () => {
  const { admin } = fakeAdmin(pending());
  paystackReplies(500, null, 'boom');
  await assert.rejects(() => settleContribution(admin, 'sk', 'r'));
});
