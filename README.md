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
Daybook is a static site with no build step. On Netlify, import this repository, pick branch `main` and deploy: `netlify.toml` serves the repository root. Then set the Netlify address as the Site URL in Supabase (Authentication, URL Configuration).

Installing only works over HTTPS (Netlify gives you that) or on `localhost`.

## Install it on a phone
Daybook is a web app that installs like a normal app, with its own home screen icon, full screen and offline opening. No app store is needed.

- **Android (Chrome):** open the Daybook address, then tap **Install** when Chrome offers it, or open the menu (three dots) and tap **Install app** or **Add to Home screen**. Settings in Daybook also has an **Install app** button.
- **iPhone or iPad (Safari):** open the Daybook address, tap the **Share** button, then **Add to Home Screen** and **Add**.

The service worker keeps only Daybook's own files. Supabase calls are never cached, so records always come fresh. It checks the network first, so app updates show up as soon as the phone is online.

## Payments
Using Daybook alone is free. Sharing a book costs ₦500 a month for each person: the owner needs an active subscription to add people, and each member needs their own to open the book or send entries. The database enforces this through row level security, so it holds even outside the app.

Payments go through Paystack. The `paystack` function starts the checkout, confirms the payment when the person comes back and opens Paystack's page to manage or cancel. The `paystack-webhook` function takes Paystack's events (each one checked against the secret key) and keeps subscriptions up to date each month.

To switch payments on, add the Edge Function secret `PAYSTACK_SECRET_KEY` in Supabase and set Paystack's webhook URL to `https://akbgsrblgfnvdzoebarq.supabase.co/functions/v1/paystack-webhook`. Step 2C in `SETUP-STEPS.txt` has the details. The secret key never goes in this repository or in `config.js`.
