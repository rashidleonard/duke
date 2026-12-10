-- Duke: foundation + event fundraising
-- Money is stored in minor units (pesewas, cents) as bigint.

-- ---------------------------------------------------------------- enums
create type public.event_type as enum
  ('wedding', 'funeral', 'birthday', 'church', 'school', 'medical', 'other');

create type public.event_status as enum
  ('draft', 'active', 'closed', 'paused');

create type public.contribution_status as enum
  ('pending', 'paid', 'failed', 'refunded');

-- ---------------------------------------------------------------- profiles
create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  country     text,
  created_at  timestamptz not null default now()
);

-- Every new auth user gets a profile row.
create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id) values (new.id) on conflict do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------- payout accounts
-- The full account number lives only with the payment provider.
-- We keep the provider's subaccount code and the last four digits for display.
create table public.payout_accounts (
  id                        uuid primary key default gen_random_uuid(),
  user_id                   uuid not null references auth.users (id) on delete cascade,
  provider                  text not null default 'paystack',
  provider_subaccount_code  text not null,
  account_type              text not null check (account_type in ('bank', 'mobile_money')),
  bank_code                 text not null,
  bank_name                 text,
  account_name              text,
  account_last4             text,
  currency                  text not null default 'GHS',
  created_at                timestamptz not null default now(),
  unique (user_id, provider)
);

-- ---------------------------------------------------------------- events
create table public.events (
  id                 uuid primary key default gen_random_uuid(),
  organiser_id       uuid not null references auth.users (id) on delete cascade,
  slug               text not null unique,
  title              text not null check (char_length(title) between 3 and 120),
  type               public.event_type not null default 'other',
  story              text check (char_length(story) <= 5000),
  cover_url          text,
  goal_amount        bigint check (goal_amount is null or goal_amount > 0),
  currency           text not null default 'GHS',
  suggested_amounts  integer[] not null default '{50,100,200}',
  event_date         date,
  ends_at            timestamptz,
  status             public.event_status not null default 'draft',
  payout_account_id  uuid references public.payout_accounts (id),
  created_at         timestamptz not null default now()
);

create index events_organiser_idx on public.events (organiser_id, created_at desc);

-- Short, readable, unique slug: "kofi-memorial-a1b2c3".
create function public.generate_event_slug()
returns trigger
language plpgsql
as $$
declare
  base text;
  candidate text;
begin
  if new.slug is not null and new.slug <> '' then
    return new;
  end if;

  base := regexp_replace(lower(new.title), '[^a-z0-9]+', '-', 'g');
  base := trim(both '-' from base);
  base := left(base, 40);
  if base = '' then
    base := 'event';
  end if;

  loop
    candidate := base || '-' || substr(md5(random()::text || clock_timestamp()::text), 1, 6);
    exit when not exists (select 1 from public.events where slug = candidate);
  end loop;

  new.slug := candidate;
  return new;
end;
$$;

-- NOT NULL is enforced after BEFORE triggers run, so the trigger can fill the slug.
create trigger events_generate_slug
  before insert on public.events
  for each row execute function public.generate_event_slug();

-- A payout account must belong to the event's organiser, and an event can only
-- go live once it has one.
create function public.check_event_publishable()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.payout_account_id is not null and not exists (
    select 1 from public.payout_accounts p
    where p.id = new.payout_account_id and p.user_id = new.organiser_id
  ) then
    raise exception 'Payout account does not belong to the organiser';
  end if;

  if new.status = 'active' and new.payout_account_id is null then
    raise exception 'An event needs a payout account before it can be published';
  end if;

  return new;
end;
$$;

create trigger events_check_publishable
  before insert or update on public.events
  for each row execute function public.check_event_publishable();

-- Events that have received money can never be deleted (close them instead).
create function public.prevent_event_delete_with_money()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (
    select 1 from public.contributions c
    where c.event_id = old.id and c.status in ('paid', 'refunded')
  ) then
    raise exception 'An event with contributions cannot be deleted. Close it instead.';
  end if;
  return old;
end;
$$;

create trigger events_prevent_delete_with_money
  before delete on public.events
  for each row execute function public.prevent_event_delete_with_money();

-- ---------------------------------------------------------------- contributions
create table public.contributions (
  id                  uuid primary key default gen_random_uuid(),
  event_id            uuid not null references public.events (id) on delete cascade,
  contributor_name    text,
  contributor_email   text,
  is_anonymous        boolean not null default false,
  amount              bigint not null check (amount > 0),
  currency            text not null,
  platform_fee        bigint not null default 0,
  message             text check (char_length(message) <= 500),
  provider            text not null default 'paystack',
  provider_reference  text not null unique,
  status              public.contribution_status not null default 'pending',
  paid_at             timestamptz,
  created_at          timestamptz not null default now()
);

create index contributions_event_idx on public.contributions (event_id, created_at desc);

-- Totals per event for the organiser's app. security_invoker makes the view obey the
-- caller's row level security, so an organiser only ever sees their own events' totals.
create view public.event_totals
with (security_invoker = true) as
select
  c.event_id,
  coalesce(sum(c.amount) filter (where c.status = 'paid'), 0)::bigint as raised,
  count(*) filter (where c.status = 'paid')::int as contributor_count
from public.contributions c
group by c.event_id;

grant select on public.event_totals to authenticated;

-- ---------------------------------------------------------------- reports
create table public.reports (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references public.events (id) on delete cascade,
  reason      text not null check (char_length(reason) between 3 and 1000),
  created_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------- row level security
alter table public.profiles        enable row level security;
alter table public.payout_accounts enable row level security;
alter table public.events          enable row level security;
alter table public.contributions   enable row level security;
alter table public.reports         enable row level security;

-- profiles: own row only
create policy profiles_select_own on public.profiles
  for select to authenticated using (id = auth.uid());
create policy profiles_update_own on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

-- payout accounts: owner can read; rows are written only by the edge function (service role)
create policy payout_accounts_select_own on public.payout_accounts
  for select to authenticated using (user_id = auth.uid());

-- events: owner has full control; the public sees only live or finished events
create policy events_owner_all on public.events
  for all to authenticated
  using (organiser_id = auth.uid())
  with check (organiser_id = auth.uid());

create policy events_public_read on public.events
  for select to anon, authenticated
  using (status in ('active', 'closed'));

-- contributions: only the organiser of the event can read them.
-- Inserts and updates happen in edge functions (service role).
create policy contributions_select_organiser on public.contributions
  for select to authenticated
  using (exists (
    select 1 from public.events e
    where e.id = contributions.event_id and e.organiser_id = auth.uid()
  ));

-- reports: anyone may report a live event; nobody can read them through the API
create policy reports_insert_public on public.reports
  for insert to anon, authenticated
  with check (exists (
    select 1 from public.events e
    where e.id = reports.event_id and e.status in ('active', 'closed')
  ));

-- ---------------------------------------------------------------- public page data
-- Totals and recent supporters for the public event page, without exposing
-- contributor emails or anonymous names.
create function public.public_event_summary(p_slug text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'id',                e.id,
    'slug',              e.slug,
    'title',             e.title,
    'type',              e.type,
    'story',             e.story,
    'cover_url',         e.cover_url,
    'goal_amount',       e.goal_amount,
    'currency',          e.currency,
    'suggested_amounts', e.suggested_amounts,
    'event_date',        e.event_date,
    'ends_at',           e.ends_at,
    'status',            e.status,
    'organiser_name',    coalesce(pr.display_name, 'The organiser'),
    'raised',            coalesce(t.raised, 0),
    'contributor_count', coalesce(t.cnt, 0),
    'recent', coalesce((
      select jsonb_agg(r order by r.paid_at desc)
      from (
        select
          case when c.is_anonymous or coalesce(c.contributor_name, '') = ''
               then 'Anonymous' else c.contributor_name end as name,
          c.amount,
          c.message,
          c.paid_at
        from public.contributions c
        where c.event_id = e.id and c.status = 'paid'
        order by c.paid_at desc
        limit 10
      ) r
    ), '[]'::jsonb)
  )
  from public.events e
  left join public.profiles pr on pr.id = e.organiser_id
  left join lateral (
    select sum(c.amount) as raised, count(*) as cnt
    from public.contributions c
    where c.event_id = e.id and c.status = 'paid'
  ) t on true
  where e.slug = p_slug and e.status in ('active', 'closed');
$$;

-- Status of one contribution, looked up by its (unguessable) reference.
create function public.get_contribution_status(p_reference text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'status',     c.status,
    'amount',     c.amount,
    'currency',   c.currency,
    'event_slug', e.slug,
    'event_title', e.title
  )
  from public.contributions c
  join public.events e on e.id = c.event_id
  where c.provider_reference = p_reference;
$$;

revoke all on function public.public_event_summary(text) from public;
revoke all on function public.get_contribution_status(text) from public;
grant execute on function public.public_event_summary(text) to anon, authenticated;
grant execute on function public.get_contribution_status(text) to anon, authenticated;

-- ---------------------------------------------------------------- storage: event cover photos
insert into storage.buckets (id, name, public)
values ('event-covers', 'event-covers', true)
on conflict (id) do nothing;

-- Anyone can view covers; a user can write only inside their own folder: <user id>/<file>
create policy event_covers_read on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'event-covers');

create policy event_covers_insert_own on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'event-covers'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy event_covers_update_own on storage.objects
  for update to authenticated
  using (
    bucket_id = 'event-covers'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy event_covers_delete_own on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'event-covers'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- ---------------------------------------------------------------- realtime for the organiser dashboard
alter publication supabase_realtime add table public.contributions;
