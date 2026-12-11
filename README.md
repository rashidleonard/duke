# Duke

Duke is a mobile app. This repository holds the first slice: **event fundraising**. An organiser creates an event in the app, shares a link or QR code, and anyone in the world can contribute through a web page. Money goes straight to the organiser's mobile money or bank account.

The Duke voice assistant, reminders and insights, the animated face, and biometric identity checks are **not built yet** (see "Not built yet"). The product spec is in [`docs/Duke.pdf`](docs/Duke.pdf).

## Structure

| Folder | What it is |
| --- | --- |
| `mobile/` | Expo (React Native) app for organisers. No sign-in screen for now (each device gets a guest account), create events, payout account, live contributions, QR code and share link, CSV export. |
| `web/` | Next.js public event page and payment hand-off, with link previews for WhatsApp. Contributors do not need an account. |
| `supabase/` | Database migration (tables, row level security, triggers) and edge functions that talk to Paystack. |
| `tests/` | Unit tests, plus the real migration run in an in-memory Postgres. |

## How a payment works

1. A contributor opens `/e/<slug>` and fills in the form. The page calls `create-checkout`.
2. `create-checkout` saves a **pending** contribution, then asks Paystack for a checkout link with the organiser's subaccount and Duke's flat fee.
3. The contributor pays on Paystack and is sent back to `/e/<slug>/thanks`.
4. Both the thanks page and Paystack's webhook call the same function, which **asks Paystack for the result** and checks the amount and currency. Only then is the contribution marked paid. Nothing in the browser redirect or the webhook body is trusted for the amount or status.

## Set up

You need a Supabase project, a Paystack account (test keys are fine to start), and Node 22.

### 1. Supabase

```bash
npm install -g supabase            # or use npx supabase
supabase login
supabase link --project-ref YOUR-PROJECT-REF
supabase db push                   # applies supabase/migrations
supabase functions deploy banks payout-account create-checkout verify-contribution paystack-webhook
supabase secrets set \
  PAYSTACK_SECRET_KEY=sk_test_xxx \
  SITE_URL=https://your-duke-site.example \
  PLATFORM_FEE_PERCENT=2 \
  FEE_BEARER=subaccount \
  MIN_CONTRIBUTION_MINOR=100 \
  MAX_CONTRIBUTION_MINOR=100000000
```

In the Supabase dashboard, turn on **anonymous sign-ins** (Authentication > Sign In / Providers). For now the app has no sign-in screen: each device gets a guest account, and row level security still keeps each device's events private. Guest data is lost if the app is uninstalled.

### 2. Paystack

In the Paystack dashboard, set the **webhook URL** to
`https://YOUR-PROJECT-REF.supabase.co/functions/v1/paystack-webhook`.
Use test keys until you have tried the whole flow end to end.

### 3. Web page

```bash
cd web
cp .env.example .env.local        # fill in the Supabase URL and publishable key
npm install
npm run dev
```

Deploy `web/` to Vercel (set the root directory to `web` and add the same two variables), then put its address in `SITE_URL` above.

### 4. Mobile app

```bash
cd mobile
cp .env.example .env              # Supabase URL, publishable key, and the web page address
npm install
npx expo start                    # scan the code with Expo Go, or press "a" for an Android emulator
```

To build an installable Android file: `npx eas-cli build --platform android --profile preview`.

## Checks

```bash
npm install
npm test                  # unit tests and migration tests
npm run check:functions   # type-check the edge functions
npm run check:mobile
npm run check:web
```

## Decisions for the client

These are set to sensible defaults and are easy to change:

- **Platform fee:** `PLATFORM_FEE_PERCENT`, default 2% of each contribution.
- **Who pays Paystack's own fee:** `FEE_BEARER`. The default is `subaccount`, so the organiser bears it. Set `account` for Duke to bear it.
- **Currency:** events default to GHS. Contributions are taken in the event's currency.
- **Payment provider:** Paystack. The provider is isolated to `supabase/functions/`, so it can be swapped.

## Not built yet

- The Duke assistant ("Hey Duke", interruption, smart writing and speech evaluation)
- Personalised reminders and insights
- Animated face and weather reactions
- Sign-in (removed for now: the app uses a guest account per device), identity verification and biometric sign-in
- iPhone build and store release
- Refund handling beyond marking a refunded contribution

## Known limits

- The Paystack webhook signature check and the `refund.processed` payload shape follow Paystack's documented behaviour but have not been run against a live Paystack account. Test with your test keys first.
- The mobile app was type-checked but not run on a device or emulator in the build environment, and `expo lint` could not run there (no network access to its setup service).
