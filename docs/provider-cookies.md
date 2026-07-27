# Provider Cookies for URL Imports

Wavvy uses `yt-dlp` for YouTube, TikTok, Facebook, X/Twitter, and Instagram URL
imports. These providers can require login, CAPTCHA, or bot checks. When that
happens, anonymous downloads fail even though direct file upload still works.

Cookies improve reliability by letting the worker make requests as a Wavvy-owned
browser session. They are not a bypass for private media; use them only for
accounts and content you are allowed to access.

## Local cookie files

1. Install a browser extension that exports Netscape-format `cookies.txt` files,
   such as "Get cookies.txt LOCALLY".
2. Log in to the provider in the browser profile you want Wavvy to use.
3. Export cookies for each provider domain.
4. Save them outside git:

```bash
mkdir -p .local/cookies
mv ~/Downloads/youtube.com_cookies.txt .local/cookies/youtube.txt
mv ~/Downloads/tiktok.com_cookies.txt .local/cookies/tiktok.txt
mv ~/Downloads/instagram.com_cookies.txt .local/cookies/instagram.txt
mv ~/Downloads/facebook.com_cookies.txt .local/cookies/facebook.txt
mv ~/Downloads/x.com_cookies.txt .local/cookies/x.txt
```

5. Add only file paths to `.env`:

```bash
YTDLP_YOUTUBE_COOKIES_PATH=".local/cookies/youtube.txt"
YTDLP_TIKTOK_COOKIES_PATH=".local/cookies/tiktok.txt"
YTDLP_INSTAGRAM_COOKIES_PATH=".local/cookies/instagram.txt"
YTDLP_FACEBOOK_COOKIES_PATH=".local/cookies/facebook.txt"
YTDLP_X_COOKIES_PATH=".local/cookies/x.txt"
```

`YTDLP_COOKIES_PATH` is a fallback for every provider. Prefer the
provider-specific variables when multiple services need different browser
sessions.

## Cloud Run secrets

Create one Secret Manager secret per provider cookie file:

```bash
gcloud secrets create wavvy-youtube-cookies \
  --data-file=.local/cookies/youtube.txt \
  --project="$GCP_PROJECT_ID"

gcloud secrets create wavvy-tiktok-cookies \
  --data-file=.local/cookies/tiktok.txt \
  --project="$GCP_PROJECT_ID"

gcloud secrets create wavvy-instagram-cookies \
  --data-file=.local/cookies/instagram.txt \
  --project="$GCP_PROJECT_ID"
```

Grant the Cloud Run Job runtime service account access to the secrets:

```bash
gcloud secrets add-iam-policy-binding wavvy-youtube-cookies \
  --project="$GCP_PROJECT_ID" \
  --member="serviceAccount:$CLOUD_RUN_RUNTIME_SERVICE_ACCOUNT" \
  --role="roles/secretmanager.secretAccessor"
```

Mount the secrets as files and set the corresponding paths:

```bash
gcloud run jobs update wavvy-process-submission \
  --project="$GCP_PROJECT_ID" \
  --region="$GCP_REGION" \
  --set-secrets="/secrets/youtube-cookies.txt=wavvy-youtube-cookies:latest,/secrets/tiktok-cookies.txt=wavvy-tiktok-cookies:latest,/secrets/instagram-cookies.txt=wavvy-instagram-cookies:latest" \
  --set-env-vars="YTDLP_YOUTUBE_COOKIES_PATH=/secrets/youtube-cookies.txt,YTDLP_TIKTOK_COOKIES_PATH=/secrets/tiktok-cookies.txt,YTDLP_INSTAGRAM_COOKIES_PATH=/secrets/instagram-cookies.txt"
```

Repeat the same pattern for Facebook and X/Twitter if those imports need
cookies.

## Rotation

Provider cookies expire. When imports start failing with login, bot, CAPTCHA, or
cookie errors:

1. Re-export the cookie file from a logged-in browser.
2. Upload a new secret version:

```bash
gcloud secrets versions add wavvy-youtube-cookies \
  --data-file=.local/cookies/youtube.txt \
  --project="$GCP_PROJECT_ID"
```

3. Re-run a live download test.

## Live checks

Use the live suite when provider stability matters:

```bash
WAVVY_RUN_LIVE_DOWNLOAD_TESTS=1 npm run test:downloads:live
```

Set the `WAVVY_LIVE_*_URL` variables in `.env` to short public media URLs. The
test uses the same cookie-path variables as the worker.
