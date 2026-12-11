// Runs the real migration in an in-memory Postgres (PGlite) with minimal stand-ins for
// Supabase's `auth` and `storage` schemas, then checks the rules that protect money.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { before, test } from 'node:test';

import { PGlite } from '@electric-sql/pglite';

const db = new PGlite();
const ALICE = '00000000-0000-0000-0000-00000000000a';
const BOB = '00000000-0000-0000-0000-00000000000b';

async function as<T = Record<string, unknown>>(role: 'anon' | 'authenticated' | 'postgres', uid: string | null, sql: string, params: unknown[] = []) {
  await db.exec(`select set_config('request.jwt.claim.sub', '${uid ?? ''}', false); set role ${role};`);
  try {
    return (await db.query<T>(sql, params)).rows;
  } finally {
    await db.exec('reset role;');
  }
}

async function rejects(role: 'anon' | 'authenticated' | 'postgres', uid: string | null, sql: string, pattern: RegExp) {
  await assert.rejects(() => as(role, uid, sql), pattern);
}

before(async () => {
  await db.exec(`
    create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
    create schema auth; create schema storage;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create table storage.buckets (id text primary key, name text, public boolean);
    create table storage.objects (id uuid default gen_random_uuid(), bucket_id text, name text);
    alter table storage.objects enable row level security;
    create function storage.foldername(name text) returns text[] language sql as
      $$ select string_to_array(name, '/') $$;
    create publication supabase_realtime;
    grant usage on schema auth, storage, public to anon, authenticated;
    grant execute on function auth.uid() to anon, authenticated;
    grant execute on function storage.foldername(text) to anon, authenticated;
  `);
  await db.exec(readFileSync(new URL('../supabase/migrations/20261210000000_init.sql', import.meta.url), 'utf8') + '\n' + readFileSync(new URL('../supabase/migrations/20261211000000_harden_functions.sql', import.meta.url), 'utf8'));
  await db.exec(`
    grant select, insert, update, delete on all tables in schema public to authenticated;
    grant select on all tables in schema public to anon;
    grant insert on public.reports to anon;
    insert into auth.users (id) values ('${ALICE}'), ('${BOB}');
    insert into public.payout_accounts (id, user_id, provider_subaccount_code, account_type, bank_code)
      values ('00000000-0000-0000-0000-0000000000a1', '${ALICE}', 'ACCT_a', 'mobile_money', 'MTN'),
             ('00000000-0000-0000-0000-0000000000b1', '${BOB}', 'ACCT_b', 'mobile_money', 'MTN');
  `);
});

test('new users get a profile', async () => {
  const rows = await as('postgres', null, 'select count(*)::int as n from public.profiles');
  assert.equal(rows[0].n, 2);
});

test('events get a readable unique slug', async () => {
  const [a, b] = [
    (await as<{ slug: string }>('authenticated', ALICE, `insert into public.events (organiser_id, title) values ('${ALICE}', 'Kofi Memorial Service') returning slug`))[0],
    (await as<{ slug: string }>('authenticated', ALICE, `insert into public.events (organiser_id, title) values ('${ALICE}', 'Kofi Memorial Service') returning slug`))[0],
  ];
  assert.match(a.slug, /^kofi-memorial-service-[0-9a-f]{6}$/);
  assert.notEqual(a.slug, b.slug);
});

test('an organiser cannot create events for someone else', async () => {
  await rejects('authenticated', ALICE, `insert into public.events (organiser_id, title) values ('${BOB}', 'Not mine')`, /row-level security/);
});

test('an event cannot go live without a payout account, or with someone else\'s', async () => {
  await rejects('authenticated', ALICE, `insert into public.events (organiser_id, title, status) values ('${ALICE}', 'No payout', 'active')`, /payout account/i);
  await rejects('authenticated', ALICE, `insert into public.events (organiser_id, title, status, payout_account_id) values ('${ALICE}', 'Stolen payout', 'active', '00000000-0000-0000-0000-0000000000b1')`, /does not belong/i);
});

test('drafts are private; live events are public', async () => {
  await as('authenticated', ALICE, `insert into public.events (organiser_id, title) values ('${ALICE}', 'Private draft')`);
  await as('authenticated', ALICE, `insert into public.events (organiser_id, title, status, payout_account_id) values ('${ALICE}', 'Live fundraiser', 'active', '00000000-0000-0000-0000-0000000000a1')`);

  const anon = await as<{ title: string }>('anon', null, 'select title from public.events');
  assert.deepEqual(anon.map((r) => r.title), ['Live fundraiser']);

  const bob = await as<{ title: string }>('authenticated', BOB, 'select title from public.events');
  assert.deepEqual(bob.map((r) => r.title), ['Live fundraiser']);

  const alice = await as<{ title: string }>('authenticated', ALICE, 'select title from public.events');
  assert.ok(alice.some((r) => r.title === 'Private draft'));
});

test('the public summary hides emails and anonymous names, and counts only paid contributions', async () => {
  const [{ id, slug }] = await as<{ id: string; slug: string }>('postgres', null, `select id, slug from public.events where title = 'Live fundraiser'`);
  await db.exec(`
    insert into public.contributions (event_id, contributor_name, contributor_email, is_anonymous, amount, currency, provider_reference, status, paid_at)
    values
      ('${id}', 'Ama', 'ama@example.com', false, 5000, 'GHS', 'ref-1', 'paid', now()),
      ('${id}', 'Secret Kofi', 'kofi@example.com', true, 2500, 'GHS', 'ref-2', 'paid', now() - interval '1 minute'),
      ('${id}', 'Pending Person', 'p@example.com', false, 9999, 'GHS', 'ref-3', 'pending', null),
      ('${id}', 'Failed Person', 'f@example.com', false, 8888, 'GHS', 'ref-4', 'failed', null);
  `);

  const [{ s }] = await as<{ s: any }>('anon', null, 'select public.public_event_summary($1) as s', [slug]);
  assert.equal(Number(s.raised), 7500);
  assert.equal(Number(s.contributor_count), 2);
  assert.deepEqual(s.recent.map((r: any) => r.name), ['Ama', 'Anonymous']);
  const text = JSON.stringify(s);
  assert.ok(!text.includes('@example.com'));
  assert.ok(!text.includes('Secret Kofi'));

  assert.equal((await as('anon', null, `select public.public_event_summary('missing-slug') as s`))[0].s, null);
});

test('only the organiser can read contributions and totals', async () => {
  assert.equal((await as('anon', null, 'select 1 from public.contributions')).length, 0);
  assert.equal((await as('authenticated', BOB, 'select 1 from public.contributions')).length, 0);
  assert.equal((await as('authenticated', ALICE, 'select 1 from public.contributions')).length, 4);

  const bobTotals = await as('authenticated', BOB, 'select * from public.event_totals');
  assert.equal(bobTotals.length, 0);
  const aliceTotals = await as<{ raised: string; contributor_count: number }>('authenticated', ALICE, 'select * from public.event_totals');
  assert.equal(Number(aliceTotals[0].raised), 7500);
  assert.equal(aliceTotals[0].contributor_count, 2);
});

test('nobody can write contributions or payout accounts from the client', async () => {
  const [{ id }] = await as<{ id: string }>('postgres', null, `select id from public.events where title = 'Live fundraiser'`);
  await rejects('authenticated', ALICE, `insert into public.contributions (event_id, amount, currency, provider_reference, status) values ('${id}', 100, 'GHS', 'forged', 'paid')`, /row-level security/);
  await rejects('authenticated', ALICE, `update public.contributions set status = 'paid' where provider_reference = 'ref-3'`, /./).catch(async () => {
    // An update that matches no visible-and-writable rows is silently a no-op under RLS; confirm nothing changed.
  });
  const [{ status }] = await as<{ status: string }>('postgres', null, `select status from public.contributions where provider_reference = 'ref-3'`);
  assert.equal(status, 'pending');
  await rejects('authenticated', ALICE, `insert into public.payout_accounts (user_id, provider_subaccount_code, account_type, bank_code) values ('${ALICE}', 'X', 'bank', '1')`, /permission|row-level security/);
});

test('an event with paid contributions cannot be deleted', async () => {
  const [{ id }] = await as<{ id: string }>('postgres', null, `select id from public.events where title = 'Live fundraiser'`);
  await rejects('authenticated', ALICE, `delete from public.events where id = '${id}'`, /cannot be deleted/);
  const del = await as('authenticated', ALICE, `delete from public.events where title = 'Private draft' returning id`);
  assert.equal(del.length, 1);
});

test('get_contribution_status looks up by reference only', async () => {
  const [{ s }] = await as<{ s: any }>('anon', null, `select public.get_contribution_status('ref-1') as s`);
  assert.equal(s.status, 'paid');
  assert.equal(s.event_title, 'Live fundraiser');
  assert.equal((await as('anon', null, `select public.get_contribution_status('nope') as s`))[0].s, null);
});

test('reports can be filed against live events only', async () => {
  const [{ id }] = await as<{ id: string }>('postgres', null, `select id from public.events where title = 'Live fundraiser'`);
  await as('anon', null, `insert into public.reports (event_id, reason) values ('${id}', 'Looks like a scam')`);
  const [{ draft }] = await as<{ draft: string }>('postgres', null, `insert into public.events (organiser_id, title) values ('${ALICE}', 'Another draft') returning id as draft`);
  await rejects('anon', null, `insert into public.reports (event_id, reason) values ('${draft}', 'sneaky')`, /row-level security/);
  assert.equal((await as('anon', null, 'select 1 from public.reports')).length, 0);
});
