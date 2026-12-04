# MASTER — Product Blueprint

## Brand and visual system
- Product name: MASTER. Brand symbol is M, never H.
- Primary accent: blue. Light and dark themes.
- Modern mobile-first cards, clear typography, accessible contrast.
- Header order: M mark, MASTER, Search, Notifications, Hamburger.
- Bottom navigation: exactly Home, Saved, Validity; thin fully rounded floating capsule.
- Actual supplied M logo and reference artwork must replace the temporary M monogram once provided.

## Student experience
- No student login, signup, or profile. App opens directly to Home.
- Home has two independent sections: Batches grouped by category, and Platforms.
- Search across batches/platforms; notifications and update feed.
- Saved applies only to batches and platforms and remains after expiry.
- Platform destinations open in an in-app WebView without browser chrome.
- Hamburger: Change Theme, Saved Items, Notifications, Admin Panel, Share App, Support, About MASTER. Admin entry requires admin email/password.

## Learning hierarchy
Home → Batch Category → Batch List → Subjects → Chapters → Topics → Videos.
Video detail: embedded player, then PDF Notes and Quiz below it. No separate Videos category.
Player: play/pause, seek, fullscreen, speed, supported quality selection, volume, skip controls, landscape.
Sources: direct MP4 and YouTube embed. Both play inside MASTER.
Quiz supports uploaded HTML/content and URL. Platform URLs open in app.

## Content authoring
Every relevant asset supports manual upload/content entry and URL/link:
- Batch/platform thumbnail: upload or image URL, 16:9.
- Video: upload or MP4/YouTube URL.
- PDF: upload or PDF URL.
- Quiz: HTML/file upload or manual entry, or quiz URL.
Allow replace/edit/remove; validate types, sizes, URLs. Keep files private and serve protected content with short-lived signed URLs.

## Validity and device access
- Countdown uses server time and authoritative expiry timestamp.
- Default key validity 1440 minutes; admin may choose minutes or unlimited.
- Validity starts only on first successful redemption, not key generation.
- Key device limit is configurable, including unlimited.
- Key record and active access record are separate: deleting a key prevents future redemption but does not cancel existing active access.
- Expiry locks batches and platforms, but Home, Saved, Validity, Notifications remain available. No device ban/block on expiry.
- Device verification is independent from key duration/device limit. Removing an association is not a global device ban.
- VPLINK must return a provider-verifiable signed completion proof/callback; a redirect alone is not proof.
- Generate Key URL and VPLINK URL are admin-editable.

## Admin surfaces
- In-app admin panel and separate responsive admin website.
- Supabase email/password auth, server-side role checks, RLS.
- CRUD: categories, batches, subjects, chapters, topics, videos/classes, PDFs, quizzes, platforms, notifications, updates, keys, settings, device associations.
- Dashboard search/filter/sort/pagination, safe deletes, audit logs.
- Notifications are in-app only; no push notification requirement.
- Admin roles/users managed only by super-admin.

## Support URLs
- WhatsApp: https://whatsapp.com/channel/0029VbDhCb617EmrsE2wyX1U
- Telegram: https://t.me/master_mind_batch
- Telegram support bot: https://t.me/masersupportbot

## Backend/security
- Review current Supabase schema before migration; do not wipe legacy tables blindly.
- Separate content hierarchy, app settings, notifications/read states, admin roles, keys/redemptions, active access, devices, verification sessions/provider events, audit logs.
- RLS on exposed tables; explicit least privilege.
- SECURITY DEFINER functions require fixed search_path, authorization checks, and restricted EXECUTE grants.
- Never expose service-role keys or provider secrets in client bundles.
- Rate-limit key redemption and verification. Validate uploads, MIME types, file size, and URLs.
- Use server time, private storage, short-lived signed URLs, and audit all admin actions.

## Acceptance checks
M branding, no H; themes; capsule navigation; student no-login; complete content hierarchy; in-app player/WebView; uploads and URL paths; Saved and notifications; key rules; expiry behavior; VPLINK proof; admin auth/roles/CRUD; RLS/storage/function grants; real Android device testing; verified release build.
