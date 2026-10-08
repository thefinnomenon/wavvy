# Wavvy

Wavvy is a searchable and shareable library of short reaction audio items called
Wavvs. The MVP lets visitors browse, search, preview, download, and share Wavvs
as audio files. Authenticated users can create upload and link
submissions, and reviewers/admins have protected internal tool routes.

## Stack

- Next.js App Router on Vercel
- TypeScript strict mode
- Tailwind CSS and shadcn/ui-style primitives
- Prisma ORM with local Postgres for dev and a Prisma-managed database URL in
  preview/production
- Better Auth with Google OAuth and email magic-link wiring
- Cloudflare R2 storage abstraction
- Zod validation
- Vitest, ESLint, Prettier, Husky, lint-staged

## Local setup

```bash
npm install
npm run db:start
npm run db:create
cp .env.example .env
npm run prisma:migrate
npm run prisma:seed
npm run prisma:generate
npm run dev
```

Public browsing works without a reachable database; the app falls back to local
demo Wavvs and local fixture media at `public/media/demo-reaction.mp3` and
`public/media/demo-reaction.mp4`.

Local development uses the Homebrew Postgres service on `localhost:5432` with
the connection string already present in `.env.example`. Non-production
runtimes refuse remote database hosts and never enable R2, even if remote
credentials are present in another env file. Uploads and acquired previews are
stored under `.local`, and processed outputs are stored under
`.local/processed`.

Provider URL previews are acquired from the Next app before submission. Configure
`VIDEO_DOWNLOAD_API_KEY` or `SAVENOW_API_KEY` for Video Download API / SaveNow
YouTube imports. Configure `RAPIDAPI_VIDEO_DOWNLOADER_KEY` or `RAPIDAPI_KEY`
after subscribing to the social provider APIs. The default routing is split by
platform: YouTube uses SaveNow at 360p with merged audio/video, Instagram uses
Download Instagram Stories - Videos, TikTok uses Social Media Video Downloader
with a TikTok-specific fallback, and Facebook uses Social Media Video
Downloader.

The provider preview route calls RapidAPI synchronously, downloads the returned
media URL, stores it under the temp preview prefix, and returns a ready preview
to the upload UI. Cloud Run is not used for URL preview acquisition.

Downloader coverage is split into fast deterministic tests and live integration
tests. `npm run test` verifies provider adapter behavior without depending on
third-party uptime. To catch real platform breakage, configure public source
URLs and run:

```bash
WAVVY_LIVE_YOUTUBE_URL="https://www.youtube.com/watch?v=..." \
WAVVY_LIVE_TIKTOK_URL="https://www.tiktok.com/@.../video/..." \
WAVVY_LIVE_FACEBOOK_URL="https://www.facebook.com/watch/?v=..." \
WAVVY_LIVE_INSTAGRAM_URL="https://www.instagram.com/reel/..." \
npm run test:downloads:live
```

That suite runs real source acquisitions for YouTube, TikTok, Facebook, and
Instagram. It fails if any provider URL is missing or any live acquisition
breaks.

### RapidAPI downloader benchmark

To compare provider APIs before choosing one, copy
`test/fixtures/rapidapi-downloader-bench.example.json` to a local file, replace
the `TODO` sample URLs with real public posts, and run:

```bash
RAPIDAPI_KEY="..." \
RAPIDAPI_BENCH_CONFIG="test/fixtures/rapidapi-downloader-bench.local.json" \
npm run bench:rapidapi-downloaders
```

The benchmark tries each enabled candidate against the configured URLs and
writes a JSON report under `tmp/`. Each result records:

- whether the provider returned a usable media URL
- API latency
- whether Wavvy can fetch the returned media URL server-side
- whether the returned media URL includes permissive CORS headers, which matters
  for a future browser-download-then-R2-upload flow

The included candidate file has the current production candidates plus broader
all-in-one options for comparison. Disabled candidates need endpoint details
confirmed in the RapidAPI console before enabling. Keep `RAPIDAPI_KEY` in local
env only; never put it in the JSON fixture.

The current production routing is:

- YouTube: Video Download API / SaveNow, `format=360`, no fallback
- Instagram: `instagram-stories-videos4`
- TikTok: `social-media-video-downloader`, fallback `tiktok-7scorp-no-watermark`
- Facebook: `social-media-video-downloader`

## Local Worker

The processing worker can run directly on your laptop:

```bash
npm run worker -- --submission-id=<submission-id>
npm run worker:next
npm run worker:loop
```

It loads development env files using the same precedence as the app, uses local
Postgres, reads local source files from `.local`, and writes processed outputs
to `.local/processed`. R2 is enabled only when the worker runs with
`NODE_ENV=production`.

You can also run the same worker in Docker:

```bash
npm run docker:worker:build
npm run docker:worker:next
```

The Docker image includes Node, `ffmpeg`, a bundled worker entrypoint, and the
Prisma runtime. It does not include the Next.js web dependency tree or provider
download tooling because source URL previews are acquired by the Next app before
submission processing.
`compose.worker.yml` mounts `.local` and defaults `DATABASE_URL` to
`postgresql://finn@host.docker.internal:5432/wavvy?schema=public`. If your local
Postgres setup needs a different container-visible connection string, set
`DOCKER_DATABASE_URL` before running the Docker worker.

## Warm Cloud Run submission processing

In production, Wavvy creates one `PROCESS_SUBMISSION` database job and enqueues
an authenticated Cloud Task. The task invokes a private Cloud Run service that
scales to zero when idle and processes exactly that submission:

- `CLOUD_RUN_PROCESSING_ENABLED` (optional locally; production enables by
  default)
- `CLOUD_RUN_PROCESSING_PROJECT_ID`
- `CLOUD_RUN_PROCESSING_REGION`
- `CLOUD_RUN_PROCESSING_SERVICE_URL`
- `CLOUD_RUN_PROCESSING_QUEUE_NAME`
- `CLOUD_RUN_PROCESSING_INVOKER_SERVICE_ACCOUNT`
- `CLOUD_RUN_PROCESSING_TASK_TIMEOUT` (optional, for example `900s`)
- `GOOGLE_CLOUD_SERVICE_ACCOUNT_JSON` when not running with Google Application
  Default Credentials

The production service is configured with request-based billing, no minimum
instances, concurrency one, a 900-second request timeout, and private IAM-only
access. Cloud Tasks signs each request with the configured invoker service
account. Scaling to zero avoids idle-instance charges but can add cold-start
latency to the first submission after an idle period. The legacy
`CLOUD_RUN_PROCESSING_JOB_NAME` path remains as a rollback fallback when the
service variables are absent.

Create or update the Cloud Run service from the worker image:

```bash
gcloud run deploy wavvy-process-submission-service \
  --image "$IMAGE_URL" \
  --region "$REGION" \
  --concurrency 1 \
  --min 0 \
  --max 2 \
  --timeout 900 \
  --no-allow-unauthenticated \
  --set-env-vars R2_BUCKET_NAME="$R2_BUCKET_NAME" \
  --set-env-vars R2_ENDPOINT="$R2_ENDPOINT" \
  --set-secrets DATABASE_URL=wavvy-database-url:latest \
  --set-secrets R2_ACCESS_KEY_ID=wavvy-r2-access-key-id:latest \
  --set-secrets R2_SECRET_ACCESS_KEY=wavvy-r2-secret-access-key:latest \
  --set-secrets OPENAI_API_KEY=OPENAI_API_KEY:latest
```

The worker publishes an audio and cover-image Wavv without generating an MP4
sharing derivative. The MP4 encoding stage remains available for a future
explicit social-video export, but is not part of normal submission processing.
The worker transcribes the standardized MP3 before publishing, applies a
transcript-derived title when the submission has no title, merges conservative
audio-event and AI tags, detects the transcript language, creates search aliases
and situations, and writes the pgvector semantic index. Empty/no-speech
transcripts are stored but skip semantic metadata and embedding generation.
Retries are idempotent: the Wavv, tags, AI aliases, situations, and semantic
index are upserted in one database transaction.

Tag associations retain their provenance. Explicit submission tags are stored
as `USER`, source-catalog tags as `IMPORTED`, and transcript/model-inferred tags
as `AI`. Public Wavv pages hide AI-only tags, while lexical and hybrid search use
all tag sources. If the same tag has both explicit and AI provenance, it remains
visible once. The internal review page shows AI search tags separately.

The Cloud Run service therefore requires `OPENAI_API_KEY` (or the legacy
`AI_API_KEY`) in addition to its database and R2 credentials. Optional
`TRANSCRIPTION_MODEL`, `AI_MODEL`, and `EMBEDDING_MODEL` variables override the
application defaults. Store API keys in Secret Manager; do not bake them into
the image or pass them as ordinary environment-variable values.

The web trigger service account can enqueue only on the dedicated processing
queue and invoke only the private worker service. It attaches its OIDC identity
to each task request.

## Environment

Copy `.env.example` to `.env` for local development and fill optional values as
services are enabled. In Vercel preview and production, let the Prisma
integration provide `DATABASE_URL`; do not hard-code deployed database
credentials in this repo.

Required for database/auth flows:

- `DATABASE_URL`
- `BETTER_AUTH_SECRET`
- `BETTER_AUTH_URL`

Optional until enabled:

- `GOOGLE_CLIENT_ID`
- `GOOGLE_CLIENT_SECRET`
- `EMAIL_FROM`
- `RESEND_API_KEY`
- Cloudflare R2 variables
- Cloud Run processing variables
- AI provider variables
- `VOICE_GENERATION_ENABLED=true` to expose the hidden voice-message MVP
- `FISH_API_KEY` for `/voice` voice-message generation
- `FISH_AUDIO_MODEL` to override the default Fish Audio TTS model

Public read-only pages intentionally do not crash when optional processing,
email, AI, or R2 services are missing.

The voice-message MVP is hidden by default: its homepage entry point is omitted,
and `/voice` plus its API return `404`. Set
`VOICE_GENERATION_ENABLED="true"` and configure `FISH_API_KEY` to enable it.
Reference audio is sent to Fish Audio as a private temporary voice and the app
requests deletion immediately after generation.

## Prisma Postgres

```bash
npm run prisma:migrate
npm run prisma:generate
```

The schema includes Better Auth models, Wavvs, categories, tags, search aliases,
situations, submissions, processing jobs, import batches, import candidates,
duplicate candidates, and analytics events.

Seed data lives in `prisma/seed.ts` and includes demo categories, English and
Brazilian Portuguese Wavvs, a pending submission, a failed processing job, an
import batch, and duplicate-ready metadata.

## Cloudflare R2

Media access is isolated behind `lib/storage/media-storage.ts`.

Expected key layout:

- `uploads/originals/{userId}/{submissionId}/{filename}`
- `processing/{submissionId}/source.{extension}`
- `waves/{wavvId}/audio.mp3`
- `waves/{wavvId}/thumbnail.webp`
- `waves/{wavvId}/metadata.json`

The browser never receives secret R2 credentials.

Authenticated creation and internal file ingestion use a direct-to-R2 flow when
R2 is configured:

1. `/create` or `/admin/upload` requests a signed PUT URL.
2. The browser uploads the original file directly to R2.
3. The browser calls the completion endpoint.
4. The app marks the submission as processing and queues pipeline jobs.

If R2 is not configured in local development, the uploader falls back to local
`.local/uploads` storage.

For browser PUT uploads, configure the R2 bucket CORS policy to allow the app
origin, `PUT`, and the `content-type` header.

## Better Auth

The auth handler is mounted at `app/api/auth/[...all]/route.ts`.

Configured capabilities:

- Google OAuth when Google env vars are present
- Email magic links through Better Auth’s magic-link plugin
- Session lookup for protected create and account routes
- User roles: `USER`, `REVIEWER`, `ADMIN`

Without `RESEND_API_KEY`, development magic links are logged and shown directly
on the local sign-in page.

## Running checks

```bash
npm run format:check
npm run lint
npm run typecheck
npm run test
npm run build
```

## Vercel deployment

Connect Prisma in Vercel so preview and production receive `DATABASE_URL`, run
Prisma migrations against that database, configure Better Auth callback URLs,
and configure R2 public/private access. `NEXT_PUBLIC_APP_URL` and
`BETTER_AUTH_URL` should point at the deployed HTTPS origin.

## Real features in this pass

- Public Wavvs home page
- URL-backed `/search?q=...`
- `/wavvs/[slug]` detail pages with Open Graph metadata
- One-at-a-time audio playback controller
- Audio sharing through the native share sheet
- Download fallbacks and Copy Link
- Browser share diagnostics
- Prisma schema and client generation
- Better Auth route and sign-in UI
- Authenticated `/create` uploads and media-link submissions
- Protected account page with sign out
- Internal `/admin/upload` ingestion form for local files and media links
- Interactive upload/link preview scrubber for trim start/end selection
- Direct-to-R2 internal file upload execution with local storage fallback
- TikTok/Facebook/Instagram preview acquisition through configurable RapidAPI
  provider adapters
- Submission-to-processing job queue creation
- Local worker command and Docker image with `ffmpeg`
- R2 storage abstraction and key helpers
- Direct media provider classification
- Upload validation
- Processing-state transition helpers
- AI metadata Zod schema
- Duplicate scoring helpers
- Vitest coverage for critical helpers

## Intentional scaffolding

These are structured but not faked as complete:

- Soundboard download execution
- Full soundboard import management UI
- Category and tag management screens

The data model and service contracts are present so these can be implemented
without restructuring the app.

## Adding a media-source adapter

Add an adapter in `server/importers/` that implements `MediaSourceAdapter` from
`lib/media/source-adapters.ts`. Keep provider-specific logic inside the adapter,
return unsupported/manual-review states when access is blocked, and do not bypass
login walls, CAPTCHAs, or anti-bot protections.

## Adding an AI provider

Implement `WavvMetadataGenerator` from `lib/ai/metadata.ts`. Validate all output
with `generatedWavvMetadataSchema` before saving it.

## Internal review tools

Admin routes live under `/admin` and require the configured admin password.
The navigation focuses on analytics, Wavv management, and uploads.

## Analytics and management

The admin dashboard now records visits, plays, sharing outcomes, and creation
funnels. Admins can search, edit, publish/archive, and delete Wavvs. Public search
loads subsequent pages automatically and has a keyboard-accessible Load more
fallback. Sharing is audio-only; voice generation remains hidden by default.
See [analytics setup and verification](docs/analytics.md) for the database
migration, required production admin password, tracking limits, and local E2E
commands.
