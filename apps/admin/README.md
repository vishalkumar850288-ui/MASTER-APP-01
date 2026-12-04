# MASTER Admin Website

Responsive administrator-only dashboard built with React, Vite, TypeScript, and Supabase Auth.

## Local setup

1. From the repository root, install workspace dependencies: `npm install`.
2. Copy `apps/admin/.env.example` to `apps/admin/.env.local`.
3. Set the Supabase project URL and publishable key. Never put a service-role/secret key in this app.
4. Start the dashboard: `npm run admin:dev`.
5. Create a production bundle: `npm run admin:build`.

## Implemented in this foundation

- Supabase email/password sign-in and sign-out.
- Trusted `app_metadata.role` gate for `admin` and `super_admin`; student accounts are rejected.
- Responsive dashboard overview and live counts.
- Initial CRUD workflows for categories, batches, platforms, and notifications.
- Activate/deactivate controls using Supabase RLS-protected updates.

## Security

The browser only uses the Supabase publishable key. It does not contain a service-role key. Data operations depend on the project's existing RLS policies and `is_admin()` authorization. The separate `master-admin` Edge Function currently reserves user listing/invitation/role changes for `super_admin`.

## Remaining work

Learning hierarchy management (subjects, chapters, topics, classes, PDFs, quizzes), protected media uploads, access-key generation/management, device associations, app settings, activity log views, and full end-to-end testing are not yet implemented. Do not deploy this foundation as a complete admin product until those areas and production build checks are complete.
