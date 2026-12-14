# Daybook

A money record app for small businesses: books, cash in and cash out entries, members with roles, and sign-up with a 6-digit email code.

## Files
- `index.html`: the whole app
- `supabase.js`: the Supabase sign-in library (do not change it)
- `config.js`: the Supabase project address and public key
- `supabase-setup.sql`: the database setup (already run on the Daybook Supabase project)
- `SETUP-STEPS.txt`: what is left to set up
- `manifest.webmanifest`, `sw.js`, `icons/`: make Daybook installable on phones and let it open offline
- `netlify.toml`: settings for hosting on Netlify straight from this repository
- `supabase/payments-setup.sql`: the subscriptions tables and sharing rules (already run on the Daybook project)
- `supabase/functions/paystack`, `supabase/functions/paystack-webhook`: the Paystack Edge Functions (already deployed)

## Put it online
Daybook is a static site with no build step. On Netlify, import this repository, pick branch `main` and deploy: `netlify.toml` serves the repository root. On Cloudflare Pages, connect this repository with no framework, no build command and the repository root as the output directory: `_headers` sets the file rules (Netlify reads the same file). On Vercel, import this repository as a new project, leave the framework as Other with no build command, and deploy: `vercel.json` sets the same file rules. Then set the address you use as the Site URL in Supabase (Authentication, URL Configuration). The app works out its own address, so it runs on either host.

Installing only works over HTTPS (all three hosts give you that) or on `localhost`.

## Install it on a phone
Daybook is a web app that installs like a normal app, with its own home screen icon, full screen and offline opening. No app store is needed.

- **Android (Chrome):** open the Daybook address, then tap **Install** when Chrome offers it, or open the menu (three dots) and tap **Install app** or **Add to Home screen**. Settings in Daybook also has an **Install app** button.
- **iPhone or iPad (Safari):** open the Daybook address, tap the **Share** button, then **Add to Home Screen** and **Add**.

The service worker keeps only Daybook's own files. Supabase calls are never cached, so records always come fresh. It checks the network first, so app updates show up as soon as the phone is online.

## Payments
Using Daybook alone is free. Only the book owner pays: ₦1,200 for 30 days lets them add as many people as they want. Members never pay; a shared book opens for them, and takes their entries, while the owner is paid up. The database enforces this through row level security, so it holds even outside the app.

Payments go through Paystack. Checkout opens with Pay with Transfer first (a one-time account number), then card and USSD. Each payment adds 30 days from now or from the current end date, whichever is later; nothing renews by itself. The `paystack` function starts the checkout and confirms the payment when the person comes back. The `paystack-webhook` function records each successful payment (each event checked against the secret key), which covers transfers that arrive later.

To switch payments on, add the Edge Function secret `PAYSTACK_SECRET_KEY` in Supabase and set Paystack's webhook URL to `https://akbgsrblgfnvdzoebarq.supabase.co/functions/v1/paystack-webhook`. Step 2C in `SETUP-STEPS.txt` has the details. The secret key never goes in this repository or in `config.js`.
