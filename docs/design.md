# Tenant Manager: design and plan

A small app for one landlord (Musharraf) to run the rooms he lets out: who lives where,
what rent and electricity they owe, and what they have paid. Each tenant gets a private,
read-only page they can open from a link.

## Scope of v1

In:

- Rooms: add, rename, archive. A room with history is archived, never deleted.
- Tenants: name, phone, move-in date, monthly rent, advance paid, note.
- Stays: put a tenant in a room, shift them to another room, move them out.
  Past tenants stay in each room's history.
- Electricity: a monthly bill from previous and current meter readings times the rate
  per unit, with a meter photo. The next bill prefills the last reading and rate.
- Payments: amount, date, method (UPI, cash, bank, other, or "from advance").
- Balances: dues, money paid ahead, advance held and advance left, and a month-by-month
  list where each rent month and bill is paid, part paid or due.
- Tenant page at `/t/<token>`: their room, balance, latest bill with photo, months,
  bills and payments. "Make a new link" replaces the token, so the old link stops working.
- Mobile first, installable (web app manifest and a minimal service worker), light theme.

Not in v1: collecting payments in the app, tenant logins, reminders, several landlords,
rent changes over time (see below).

## Money rules

All maths is in `src/lib/money.ts` (pure functions, unit tested in `money.test.ts`),
done in paise so there is no floating point drift.

- **Rent** is charged on the move-in day and then on the same day every month
  (31st clamps to the last day of shorter months). A month that has started is charged
  in full, including the last one before move-out. A move-out on the exact anniversary
  does not start a new month.
- **Electricity**: `(current - previous) x rate`, rounded to the paisa. The database also
  stores this as a generated column, and the stored value is used when present.
- **Allocation**: everything paid is applied to the oldest charge first. That gives each
  month its status without asking the landlord to say what each payment was for.
- **Dues** = charges - payments, never negative; any extra shows as "paid ahead".
- **Advance**: the amount held is the tenant's `advance_amount`. A payment with method
  "from advance" settles dues and lowers the advance left, and can't exceed what's left.
- **Rent changes**: rent lives on the tenant, so editing it re-prices past months too.
  For a rent rise, move the tenant out and add them again from the new date, or wait for
  v2, which would add a rent history table.
- **Coming back**: someone who moved out and returns is added again as a new tenant,
  so the months away are not charged.

## Data model (Supabase Postgres)

See `supabase/migrations/0001_init.sql`.

- `rooms` (name, note, archived)
- `tenants` (name, phone, move_in_date, move_out_date, monthly_rent, advance_amount,
  note, share_token)
- `tenancies` (tenant_id, room_id, start_date, end_date): which room, when. Partial unique
  indexes allow one open stay per room and per tenant.
- `electricity_bills` (tenant_id, room_id, bill_month, readings, rate, generated units
  and amount, photo_path)
- `payments` (tenant_id, amount, paid_on, method, note)
- Storage bucket `meter-photos` (private), files under `<owner_id>/...`.

## Security

- Every table has `owner_id` (defaulting to `auth.uid()`) and row level security that
  only lets that signed-in user read or write their rows. New sign-ups should be turned
  off in Supabase so nobody else can create an account.
- The landlord's screens use the publishable key plus his session cookie, so RLS applies.
- Tenant pages are rendered on the server by token with the service role key, which never
  reaches the browser (`server-only`). Only that tenant's rows are read and only the
  fields the page shows are sent. Tokens are 48 hex characters (192 bits) of randomness.
- Meter photos are private; pages get signed links that expire (1 hour for the landlord,
  30 minutes for tenants).
- `src/proxy.ts` refreshes the session and sends anyone not signed in to `/login`,
  except for `/t/*`.

## App structure

- `src/app/(app)/` landlord screens: rooms (home), room detail, tenants, tenant detail.
- `src/app/t/[token]/` tenant page.
- `src/app/actions.ts` server actions for every change; each checks the session.
- `src/components/` sheet (bottom sheet with drag to close), forms, ledger lists, UI bits.
- Forms live in bottom sheets so you never leave the screen you're on.

## Look and motion

- Paper `#f3f4f0`, surface white, ink `#1c1f1a`, indigo `#2b3a8f` for the one main action,
  leaf green / turmeric / sindoor red for paid / part paid / due. Font: Onest.
- Room tiles read like door plates: the room number is the big type on the home screen.
- Motion answers what you do: sheets spring up and drag down, tab pills slide, screens
  ease in, the balance figure settles when it changes. `prefers-reduced-motion` is respected.

## Build plan (done in this order)

1. Schema and RLS migration.
2. Money logic with tests.
3. Supabase clients, proxy, sign-in.
4. Rooms, tenants, stays and move-outs.
5. Electricity bills with photo upload, payments.
6. Tenant page by token, link sharing and regeneration.
7. Manifest, icons, service worker; polish.

## Tenant documents (added Dec 13)

ID proof, agreements and other papers per tenant: photos (compressed to 2200px so text stays
readable) or PDFs up to 10 MB, several at a time, each with a kind and an optional note.
Files live in the private `tenant-docs` bucket under `<owner_id>/<tenant_id>/`, the table
`tenant_documents` has owner-only RLS, and pages get links that expire after an hour.
The tenant's shared page never reads documents. Migration: `0003_tenant_documents.sql`.

## Speed and caching (Dec 13)

- Landlord screens are static shells that draw from one copy of the data kept on the phone
  (`src/lib/store.ts`, saved in localStorage). Moving between screens makes no server call.
- `/api/data` returns all of the signed-in landlord's rows (RLS) plus 6-hour links to private
  photos and documents, with `Cache-Control: private, no-store`. The store refreshes it when the
  app opens, when it comes back to the front (if older than 15 s), when back online, and after
  every save. Payments and bills appear at once and are then replaced by the server's copy.
- Sign-out and a 401 wipe the saved copy; a different user id discards it.
- The proxy only checks for a session cookie (no network call); real checks happen in
  `/api/data`, every server action, and RLS.
- The service worker caches built files (cache first) and screen shells (network first, 2.5 s,
  then the stored copy). It never stores `/api/*`, `/t/*` tenant pages or sign-in pages.
- The Supabase browser client loads only when a file is uploaded.
- Derived numbers live in `src/lib/derive.ts` (pure, tested).

## Dues, move-out settlement, Trash and the AI connector (Dec 22)

- **Month by month.** `monthlyStatement()` groups charges and payments by calendar month. Each month opens
  with the balance carried in, adds that month's rent, electricity and other charges, takes off what was paid,
  and carries the rest forward. Payments still clear the oldest charge first (FIFO), extra is credit.
- **Dues from before the app.** `tenants.ledger_start` makes the app count rent from that date only. What was
  pending before then is one `extra_charges` row of kind `past_dues`, dated the day before, so payments clear it first.
- **Move-out settlement.** Deductions (damage, cleaning, other) are `extra_charges` on the move-out date.
  `settle()` sets the advance left against everything owed. The part used is a payment with method `advance`;
  the result is a `settlements` row with the refund owed (and when it was given) or the balance to collect.
  The advance left is `advance - paid from advance - refunded`.
- **Trash.** Tenants, bills, payments, documents, charges and settlements have `deleted_at`. Deleting sets it,
  and screens use `live(dataset)`. Trash restores, or deletes for good with photos and files (app only).
- **AI connector.** A remote MCP server at `/mcp` (mcp-handler), with its own small OAuth 2.1 server:
  `/.well-known/oauth-authorization-server`, `/.well-known/oauth-protected-resource/mcp`, dynamic client
  registration at `/oauth/register`, approval at `/oauth/authorize` (needs the landlord's sign-in), and
  `/oauth/token` (PKCE S256, 1 hour access tokens, rotating 60 day refresh tokens). Only SHA-256 hashes of codes
  and tokens are stored. Tools run through `src/lib/ops.ts` with the server key, and every query is filtered to
  the approving landlord's `owner_id`. Tools never read tenant documents and can only move things to Trash.
  The landlord can disconnect apps on the Connect an AI app screen.
