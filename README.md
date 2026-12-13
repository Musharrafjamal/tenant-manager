# Tenant Manager

A mobile-first web app for managing rented rooms: rooms, tenants, electricity bills
with meter photos, payments, dues and advance, plus a private read-only page for each
tenant. Built with Next.js 16, TypeScript, Tailwind CSS 4, Motion and Supabase.

Design notes and money rules: [docs/design.md](docs/design.md).

## Set up

1. **Create a Supabase project** (the free plan is enough) at supabase.com.
2. **Create the tables**: open the SQL editor in the project, paste the contents of
   `supabase/migrations/0001_init.sql` and run it.
3. **Add your login**: in Authentication > Users, choose "Add user", enter your email and
   a password, and tick "Auto confirm". Then in Authentication > Sign In / Providers,
   turn off "Allow new users to sign up", so nobody else can make an account.
4. **Add the keys**: copy `.env.example` to `.env.local` and fill in the project URL,
   the publishable (anon) key and the secret (service role) key from Project Settings > API.
5. **Run it**:

   ```bash
   npm install
   npm run dev
   ```

   Open http://localhost:3000 and sign in.

To use it on your phone, deploy it (for example to Vercel, adding the same three
environment variables), open the site in Chrome or Safari and choose "Add to Home screen".

## Scripts

- `npm run dev`: development server
- `npm run build` / `npm start`: production build
- `npm test`: unit tests for the money logic
- `npm run lint`, `npm run typecheck`

## How it works day to day

- **Rooms** is the home screen: every room, who lives there and what they owe.
- Tap an empty room to add a tenant, or tap a tenant to record a payment or add an
  electricity bill (the last reading and rate are filled in for you).
- **Send link** shares the tenant's private page. **Make a new link** turns the old one off.
- **Move out** frees the room and stops rent; the tenant and their history stay.
