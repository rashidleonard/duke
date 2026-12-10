import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';

import { makeReference, platformFee, toMinorUnits, verifySignature } from '../supabase/functions/_shared/paystack.ts';

test('toMinorUnits converts major to minor units', () => {
  assert.equal(toMinorUnits(12.5), 1250);
  assert.equal(toMinorUnits(0.1 + 0.2 + 1), 130);
  assert.equal(toMinorUnits(100), 10000);
});

test('toMinorUnits rejects bad amounts', () => {
  for (const bad of [0, -5, NaN, Infinity, 1.005]) {
    assert.throws(() => toMinorUnits(bad), RangeError, String(bad));
  }
});

test('platformFee rounds to the nearest minor unit', () => {
  assert.equal(platformFee(10000, 2), 200);
  assert.equal(platformFee(1050, 2), 21);
  assert.equal(platformFee(100, 0), 0);
  assert.throws(() => platformFee(100, 51), RangeError);
  assert.throws(() => platformFee(0, 2), RangeError);
  assert.throws(() => platformFee(10.5, 2), RangeError);
});

test('makeReference is unique and Paystack-safe', () => {
  const a = makeReference();
  const b = makeReference();
  assert.notEqual(a, b);
  assert.match(a, /^duke-[0-9a-f]{24}$/);
});

test('verifySignature accepts a valid HMAC-SHA512 and rejects everything else', async () => {
  const body = JSON.stringify({ event: 'charge.success', data: { reference: 'duke-abc' } });
  const good = createHmac('sha512', 'sk_test_secret').update(body).digest('hex');
  assert.equal(await verifySignature(body, good, 'sk_test_secret'), true);
  assert.equal(await verifySignature(body, good.toUpperCase(), 'sk_test_secret'), true);
  assert.equal(await verifySignature(body, good, 'other_secret'), false);
  assert.equal(await verifySignature(body + ' ', good, 'sk_test_secret'), false);
  assert.equal(await verifySignature(body, null, 'sk_test_secret'), false);
  assert.equal(await verifySignature(body, 'abc', 'sk_test_secret'), false);
});
