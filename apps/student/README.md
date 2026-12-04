# MASTER Student App

New Expo + React Native + TypeScript mobile application.

## Local setup
1. Install Node.js LTS.
2. From the repository root, run `npm install`.
3. Copy `apps/student/.env.example` to `apps/student/.env`.
4. Run `npm run start` and open the QR code with Expo Go.

The Supabase URL and publishable key are public client configuration. Never add a service-role key or provider secret to this app.

## Current foundation
- M monogram placeholder (replace with the final supplied M logo asset).
- Home / Saved / Validity navigation in the rounded capsule style.
- Light and dark themes.
- Home sections for Batches and Platforms.
- Search and local Saved state prototype.
- Supabase client configured in `src/lib/supabase.ts`.

The content UI currently uses clearly identified sample cards. Live content queries are intentionally held until the existing database's public-read policies and server-side access gating are reviewed and corrected.