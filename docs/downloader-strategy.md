# Downloader strategy

Wavvy no longer runs `yt-dlp` for preview acquisition. The current MVP plan is:

1. Next.js calls a RapidAPI downloader for pasted social URLs.
2. Next.js stores the returned preview media in temp storage.
3. The browser trims and selects a cover against that preview.
4. Submission metadata includes the original canonical source URL and temp source object key.
5. One Cloud Run worker execution runs FFmpeg for the final audio and cover
   image, then publishes the Wavv. Share-video encoding is reserved for a
   future explicit export rather than every submission.

## RapidAPI candidates

Use `test/fixtures/rapidapi-downloader-bench.example.json` as the source of
truth for benchmark request shapes. Copy it to
`test/fixtures/rapidapi-downloader-bench.local.json`, add real public sample
URLs, set `RAPIDAPI_KEY`, and run:

```bash
npm run bench:rapidapi-downloaders
```

Current shortlist, pulled from public RapidAPI listings on 2026-07-27:

| API                                | Coverage                                                   | Public pricing snapshot                                             | Notes                                                                                   |
| ---------------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Social Media Video Downloader      | YouTube, Instagram, Facebook, TikTok                       | Free, $8.80, $35.50, $106 monthly tiers                             | Current default for TikTok and Facebook. Per-platform endpoints; no X route configured. |
| Best All In One Video Downloader   | YouTube, Instagram, TikTok, Facebook, Twitter, more        | Free, $12.99, $59.99, $199.99 monthly tiers                         | Looks like the cleanest all-in-one candidate to test first.                             |
| Popular Video Downloader           | YouTube, Instagram, Facebook, TikTok, Twitter, more        | Free 100/month, $15 2,000/day, $25 4,000/day, $50 10,000/day        | Has separate general and premium routes.                                                |
| All Video Downloader               | YouTube, TikTok, Twitter, Vimeo, Dailymotion, Reddit, more | Free, $10, $20, $50 monthly tiers                                   | Broad coverage. Test response quality and media URL stability.                          |
| All Social Media Video Downloader  | YouTube, TikTok, Instagram, Facebook, Twitter, more        | Free 100/month, $15 5,000/month, $55 40,000/month, $99 monthly tier | Endpoint shape should be confirmed in RapidAPI console.                                 |
| YouTube Video Download API         | YouTube only                                               | Free, $1, $3 tiers                                                  | Disabled fallback candidate for YouTube reliability testing.                            |
| YouTube Video FAST Downloader 24/7 | YouTube only                                               | Free, $11.87, $24.76, $74.39 monthly tiers                          | Disabled fallback candidate for YouTube reliability testing.                            |

## Production routing

The current implementation uses a split provider strategy based on live
benchmarks. YouTube uses Video Download API / SaveNow directly instead of the
older RapidAPI YouTube candidates:

| Platform  | Primary                       | Fallback                       | Result used for decision                           |
| --------- | ----------------------------- | ------------------------------ | -------------------------------------------------- |
| YouTube   | Video Download API / SaveNow  | None                           | 360p merged MP4 with audio; no fallback            |
| Instagram | Download Instagram Stories    | Social Media Video Downloader  | 10/10 server-fetchable, 1.6s average latency       |
| TikTok    | Social Media Video Downloader | 7scorp TikTok no-watermark API | Primary was faster; fallback was slightly steadier |
| Facebook  | Social Media Video Downloader | None                           | 8/10 server-fetchable in the initial sample        |

SaverAPI is configured in the benchmark harness but is not a primary provider.
It resolved 15/20 TikTok and Instagram samples and failed the YouTube smoke
sample, so it is best treated as a later fallback candidate.

The benchmark reports API success, API latency, whether the media URL is
server-fetchable, and whether the response exposes permissive CORS headers. CORS
matters if we later let the browser download the returned URL and upload it
directly to R2.

## Worker image size

The worker image should stay FFmpeg-only. It still needs:

- Node, because the processing pipeline is TypeScript/Node.
- The Prisma runtime and generated client, because the worker claims jobs,
  reads submission metadata, and writes Wavv records.
- FFmpeg and FFprobe, because final trim, audio extraction, cover extraction,
  and any future share-video rendering are server-side media operations.

The current `wavvy-worker:latest` image is roughly 414 MB locally. Docker
history shows the largest fixed layers are the Node base layer and the Alpine
FFmpeg dependency layer. The app bundle and pruned Prisma runtime are much
smaller than those base pieces.

Further reduction options:

- Keep current Alpine image for MVP. This is the lowest-risk choice and already
  removed Python, `yt-dlp`, and the Next app dependency tree.
- Replace Prisma writes with a tiny HTTP callback from the worker to the Next
  app. This could remove Prisma from the worker, but adds an internal API and
  auth surface.
- Split the media processor into a smaller non-Node binary or Go/Rust wrapper.
  This is not worth it for the MVP unless cold starts remain a product blocker.
- Use a custom static FFmpeg build with fewer codecs. This can reduce size, but
  it is easy to remove codec support we need for random social media uploads.

## YouTube provider

Product YouTube imports use SaveNow with `format=360`, `no_merge=0`, and no
fallback. Set `VIDEO_DOWNLOAD_API_KEY` or `SAVENOW_API_KEY` in the Next app. The
preview route polls SaveNow until it receives a media URL, downloads that MP4,
stores it in temporary storage, and submits the stored object key to the worker.

The old `youtubei.js` probe remains available only for local experiments:

```bash
npm run probe:youtubei -- --url "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
YOUTUBEI_PROXY_URL="http://user:pass@host:port" npm run probe:youtubei
```

The probe uses the Android InnerTube client, selects progressive 360p MP4
(`video+audio`), downloads it, and runs `ffprobe` to confirm both audio and
video streams. When `YOUTUBEI_PROXY_URL` is set, YouTube.js requests are routed
through the proxy via `undici`.

### SaveNow response handling

YouTube acquisition polls the provider's progress URL, falling back to
`/ajax/progress.php?id=...`. A response is ready only at progress 1000 with
`success=1` or `true` and a nonempty HTTP(S) `download_url`. Pending responses can
have `success=0`. Embedded button links and other URLs in provider metadata are
never treated as finished media. API redirects and invalid JSON fail explicitly.
The preview route verifies file signatures instead of trusting a successful
HTTP response or a content-type header.

On 2026-10-08, the cached Vercel environment contained a different SaveNow key
from the active credential in the logged-in account dashboard. The cached key
reported completed jobs but its file URLs redirected into advertising. After
using the dashboard's active credential, the live YouTube test passed, including
media fetching. The dashboard specifies the standard host `p.savenow.to`; no
custom hostname or hostname restriction was required. The local ignored env file
was updated. The app preview route was also changed to preserve the submitted
YouTube URL during provider acquisition rather than rewriting Shorts links to
watch URLs first. The full local preview test fetched a 1.5 MB MP4 with audio
and video streams. Canonical submission URLs are still used for deduplication.
Production credentials were not changed or verified.
