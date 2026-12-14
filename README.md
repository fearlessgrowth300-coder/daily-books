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

## Put it online
Daybook is a static site with no build step. On Netlify, import this repository, pick branch `main` and deploy: `netlify.toml` serves the repository root. Then set the Netlify address as the Site URL in Supabase (Authentication, URL Configuration).

Installing only works over HTTPS (Netlify gives you that) or on `localhost`.

## Install it on a phone
Daybook is a web app that installs like a normal app, with its own home screen icon, full screen and offline opening. No app store is needed.

- **Android (Chrome):** open the Daybook address, then tap **Install** when Chrome offers it, or open the menu (three dots) and tap **Install app** or **Add to Home screen**. Settings in Daybook also has an **Install app** button.
- **iPhone or iPad (Safari):** open the Daybook address, tap the **Share** button, then **Add to Home Screen** and **Add**.

The service worker keeps only Daybook's own files. Supabase calls are never cached, so records always come fresh. It checks the network first, so app updates show up as soon as the phone is online.
