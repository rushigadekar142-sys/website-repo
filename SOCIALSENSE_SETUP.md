# SocialSense deployment and integration setup

## Current architecture
- Wix Members remains the authentication provider.
- Google Sheets remains the CRM datastore through the existing server-side Apps Script bridge.
- Vercel hosts the frontend and serverless API routes.
- Workspace membership and role checks are enforced by server APIs. New SocialSense module records are stored in the existing Settings collection with a workspace ID.

## Google OAuth
Configure these Vercel environment variables for Production and Preview:
- GOOGLE_CLIENT_ID
- GOOGLE_CLIENT_SECRET
- GOOGLE_TOKEN_ENCRYPTION_KEY (dedicated AES-256-GCM key; the existing META_TOKEN_ENCRYPTION_KEY is a compatibility fallback)

Add this exact Authorized Redirect URI in the Google Cloud OAuth client:
https://vistaar-crm.vercel.app/api/google-oauth

Enable the Google APIs required by the providers you plan to use. Gmail, Google Business Profile and other sensitive scopes may require OAuth verification or API access approval. Drive uses drive.file scope and therefore does not automatically grant unrestricted access to every Drive file.

## AI assistant
Set OPENAI_API_KEY in Vercel to enable the AI assistant. OPENAI_MODEL is optional and defaults to gpt-4o-mini. Requests are sent only when a signed-in user submits a question; the server includes data from the selected authorized workspace only. Provider usage may incur charges.

## Meta
Meta OAuth and the read-only Ads API are retained. The existing Meta app has not granted ads_read to the tested user token, so campaign/ad-account analytics remain blocked until Meta grants the required permission. pages_manage_ads is not a substitute for ads_read. Do not paste access tokens into chat or source files.

## Chrome Companion
Load the extension directory as an unpacked Manifest V3 extension at chrome://extensions. Sign in to the CRM, then use Pair / Refresh Login in the extension. The extension source is not published to the Chrome Web Store.

## Data and feature boundaries
- Sales, invoice payments, reviews, social metrics and competitor observations may be manually entered; these are not externally verified unless an official provider connection supplies them.
- Google Drive upload through the API is limited to 4 MB per request.
- Google Calendar event creation, Gmail draft creation, Drive operations, Sheets read/append, Docs and Forms creation, Business Profile account listing and YouTube read operations require the matching OAuth connection and enabled API.
- Automatic social publishing, payment verification, scheduled outbound reminders and public Chrome Web Store distribution are not implied by the current implementation.

## Deployment
A production deployment must be created after source changes. Vercel returned HTTP 402 with the api-deployments-free-per-day limit (100 deployments per 24 hours) and its Git deployment checks also reported build-rate-limit. The latest code is committed to feat/vistaar-google-sheets-backend and passes the repository JavaScript syntax workflow, but it is not yet the live production deployment. Retry after the quota window resets or resolve the Vercel plan/build limit.
