# MASTER Admin Website

Responsive administrator-only dashboard built with React, Vite, TypeScript, and Supabase Auth.

## Local setup

1. From the repository root, install workspace dependencies: `npm install`.
2. Copy `apps/admin/.env.example` to `apps/admin/.env.local`.
3. Set the Supabase URL and publishable key. Never put a service-role/secret key in this app.
4. Start the dashboard: `npm run admin:dev`.
5. Create a production bundle: `npm run admin:build`.

## Implemented foundation

- Supabase email/password sign-in; `admin` and `super_admin` roles only.
- Responsive dashboard overview and counts.
- Initial create/list/activate workflows for categories, batches, platforms, and notifications.
- Learning content hierarchy: Platform → Batch → Subject → Chapter → Topic → Class.
- Edit, activate/deactivate, and soft-delete learning records; video files upload to the private `master-protected` bucket, with MP4/WebM/MOV support up to the bucket limit (512 MB).
- PDF and quiz records can be edited, including replacing uploaded files or switching back to HTTPS URLs.
- Content and app-link database operations run through the JWT-verified `master-admin` Edge Function with an explicit table/column allowlist; the service-role key is never sent to the browser.
- App Buttons (verify/home/menu placements), App Pages, and App Updates can be created, edited, enabled/disabled, and deleted.
- Activity Log viewer reads recent audit entries.
- Class video URL, PDF notes by URL/private-bucket upload, and quizzes by URL, HTML content, or private-bucket file upload.
- Access-key generation (random/custom), bulk quantities, custom validity, lifetime keys, device limits including unlimited, reveal/copy, enable/disable, suspend/resume, extend, reset device associations, and soft-delete.
- Device inventory with verification status, installation block/unblock, access association list, and association removal.
- Active access management with status changes, expiry extension, and removal using the existing admin RPCs.
- App settings editor for existing JSON settings, including ads, maintenance, verification, announcements, and support URLs.

## Security

The browser only uses the Supabase publishable key. It does not contain a service-role key. Existing RLS policies and `is_admin()` protect database operations. Key plaintext is encrypted at rest and revealed only through the existing admin-only RPC. Device association removal does not globally block an installation. Student access continues through protected Edge Functions and signed URLs.

## Remaining work

- Edit/delete workflows for learning content and the initial catalog records.
- Video file upload and management of app buttons/pages/update content.
- Activity log views and remaining admin configuration screens.
- Production build, type-check, browser QA, and end-to-end tests. A GitHub Actions workflow now runs Admin build and Student type-check on pushes to `fresh-build` and uploads the Admin `dist` artifact when successful.

This is still an in-progress foundation, not a production-ready release.