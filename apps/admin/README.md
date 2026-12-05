# MASTER Admin Panel — Standalone

This folder is the **Admin Panel only**. It does not include the MASTER Student app.

## Deploy to Vercel

1. Extract this ZIP on your computer.
2. In Vercel, choose **Add New → Project → Import** and select the extracted `MASTER-Admin-Panel` folder/repository.
3. Keep the project Root Directory as `./`.
4. Framework: Vite (auto-detected); Build Command: `npm run build`; Output Directory: `dist`.
5. Add these Environment Variables in Vercel → Project → Settings → Environment Variables:

   - `VITE_SUPABASE_URL` = your Supabase project URL
   - `VITE_SUPABASE_PUBLISHABLE_KEY` = your Supabase publishable/anon key

6. Deploy. After changing environment variables, redeploy.

> Never add a Supabase service-role key to Vercel frontend variables. This dashboard uses the publishable key and existing Supabase RLS / JWT-verified Edge Functions.

## Install on Android

1. Open the deployed HTTPS URL in Chrome.
2. Open Chrome menu (⋮) → **Install app** or **Add to Home screen**.
3. Confirm. MASTER Admin appears as a separate app icon and opens in standalone mode.

## Local run

```bash
npm install
cp .env.example .env.local
# Fill in the two VITE_SUPABASE_* values in .env.local
npm run dev
```

Production build: `npm run build`; preview: `npm run preview`.

## Included admin modules

Overview, Categories, Batches, Platforms, Notifications, Learning Content, Access Keys, Devices, Active Access, App Settings, App Buttons & Pages, and Activity Log.

Admin sign-in accepts only Supabase users whose `app_metadata.role` is `admin` or `super_admin`. Student users are denied.

## Offline behavior

The installable PWA caches its application shell for faster reopening. Admin data, login, uploads, key management, and Supabase operations still require an internet connection. No credentials or protected admin data are cached offline.

## Backup note

This ZIP is a source-code backup of the Admin Panel. Keep the ZIP and a separate backup of your Supabase database/storage; the ZIP does not contain database records, private files, secrets, or service-role keys.
