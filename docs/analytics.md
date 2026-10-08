# Analytics and admin management

`/admin` shows real first-party events from the application's Postgres database.
There is no external analytics subscription. Analytics start when this code is
deployed; historical visits and shares cannot be reconstructed. Submission
outcomes use current database records and can include older submissions.

## What is measured

- Browser visitors, sessions, page views, searches and plays.
- Share button clicks, browser handoffs, cancellations and errors, associated
  with the Wavv and the authenticated user at event ingestion.
- Ordered visit → play → share funnels by session.
- Ordered visit → Create click → authenticated editor entry by session.
- Ordered creation → source → details → submit → queued funnels by attempt.
- Preview/upload errors and server submission statuses.

A successful Web Share promise is labeled **browser handoff**, not delivery.
It does not prove that the recipient received or listened to an audio file.
Recipient clicks cannot be attributed when only the MP3 is shared. Link sharing
with an explicit referral token would be a separate feature.

Anonymous visitors get a random browser identifier in localStorage. Sessions
use sessionStorage, expiring after 30 minutes of inactivity. Disabled storage,
ad blockers, offline clients, bots, cross-device visits and late events affect
counts. Funnel drop-off means an ordered step was not recorded, not a confirmed
reason for leaving. Raw search strings, source URLs, IP addresses, user agents
and email addresses are not saved in event metadata.

Events are batched (up to 20), validated at the API, deduplicated by event ID,
limited per browser identifier, and attributed to server-verified sessions.
Only the submission completion routes can record a queued submission. The
analytics endpoint does not accept a client-supplied user ID or server event.
Internal admin requests are excluded. This is operational analytics, not an
auditable anti-fraud system; a determined client can forge behavioral events.

## Admin tools

Admin navigation contains Analytics, Wavvs and Upload. Wavv management supports
search, status filters, cursor pagination, title/tag editing, publication status
and confirmed deletion. Admin edits replace visible tags while preserving
AI tags, clear the obsolete semantic embedding, and invalidate public/detail
and account caches. Deletion removes the record and its unshared derived media;
the original submission is archived and source media is retained.

All analytics reads and management mutations require the existing admin access
cookie. Production requires an explicit `ADMIN_PASSWORD`; the local fallback
password is never accepted in production. Keep that password in deployment
secrets. Analytics are dynamic and never stored in a shared data cache.

## Deployment and verification

1. Vercel production builds apply pending migrations with `prisma migrate deploy`
   before building the web app. Preview builds do not migrate the database.
2. Configure `ADMIN_PASSWORD` in Vercel before deploying the web app.
3. Deploy the web app and the worker (the worker includes the audio-only cover
   fix). The existing GitHub worker workflow runs for schema/worker changes.
4. Test sign-in, creation, playback and mobile sharing on the deployed site.

For repeatable local checks, start a server using a matching auth origin:

```sh
BETTER_AUTH_URL=http://localhost:3001 NEXT_PUBLIC_APP_URL=http://localhost:3001 npm run dev -- --port 3001
npx tsx scripts/e2e-local.ts
WAVVY_RUN_LOCAL_DB_TESTS=1 npx vitest run test/admin-wavvs.integration.test.ts
```

The E2E script requires localhost and a local Postgres database. It exercises
local magic-link sign-in, 35-item search pagination, analytics attribution and
validation, an audio upload, the real OpenAI worker, and protected dashboard
reads. It creates and cleans up its own records. `WAVVY_E2E_AUDIO_FILE` optionally
supplies a speech fixture to exercise semantic metadata and embeddings too.
Native share outcomes are simulated in this script and require a real phone
for end-to-end validation. Downloader tests fetch media bytes, not just URLs:
`npm run test:downloads:live`.

## Query and cache behavior

The dashboard runs eight bounded aggregate/list queries, with a 7/30/90-day
window, top-20 users/sounds and the latest 50 share events. Event ingestion uses
a visitor rate-limit count, session lookup, an optional sound existence lookup,
and one deduplicated batch insert. Event indexes cover date, visitor, session,
creation attempt, user, Wavv and submission access patterns.

Additional search pages use the existing hybrid/lexical search service, fetch
only card fields, and omit the exact result count. Lexical ordering now includes
an ID tie-breaker. Search pages are not shared-cached; existing semantic query
embeddings keep their one-day cache. Existing public homepage/detail caches are
invalidated by admin changes. Concurrent catalog changes can affect pagination;
the client removes repeated IDs when appending results.

## Sharing metrics

Share-button clicks are the primary metric, grouped by user and sound. Successful
audio GET requests on `/media` provide a secondary referrer breakdown. Known
first-party hosts and admin-cookie requests are excluded. Missing, malformed or
non-HTTP referrers are classified as unknown, never automatically external. Only
the external hostname is stored, with no full URL, IP, user agent or media key.
This server-only event cannot be submitted through the client analytics API.

The referrer report is global even when the user filter is selected: a media
request does not identify the sharer. Its additional indexed aggregate query
returns at most 21 source groups in the selected period. HEAD requests, covers
and failed responses are not recorded; successful partial audio GETs are.
Counts represent requests accepted by the route, not completed transfers or
listens. Range retries, bots and downloads can inflate them. Caches and native
file forwarding hide subsequent playback. Recording runs after the response
and failures are logged without blocking media delivery.
