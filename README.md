# MASTER — New App Project

This repository contains a completely new MASTER educational app. It is not based on any old backup ZIP, Parmar SSC project, or legacy HTML application.

## Project structure
- `apps/student`: Android-first Expo React Native student app.
- `apps/admin`: Responsive admin website (planned).
- `supabase`: New, reviewed migrations and Edge Functions (planned).

## Product rules
- Brand symbol: M (never H).
- Student app opens directly to Home; no student login/signup.
- Bottom navigation: Home, Saved, Validity in a thin rounded capsule.
- Admin access requires Supabase Email + Password authentication.
- Protected learning content is enforced server-side.
- Key validity starts on first successful redemption.
- Expiry never blocks/bans a device.
- Existing active access survives deletion of its originating key.
- Manual upload and URL entry are both supported for content.

## Development
The mobile app uses Expo / React Native with TypeScript. See the project blueprint for the full feature and design specification.
