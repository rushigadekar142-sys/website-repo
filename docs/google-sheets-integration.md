# Vistaar CRM — Google Sheets database

## Architecture
- **Identity:** Wix Members (email/password, Google sign-in, Facebook sign-in, password recovery).
- **Application:** Vercel static site and serverless API.
- **Primary CRM database:** Google Sheets through the deployed Apps Script web app.
- **Wix CMS:** retained as the original source archive; it is not used for live CRM reads/writes after the Sheets adapter is deployed.

## Data model
The Apps Script creates or uses these tabs:
`Vistaar_projects`, `Vistaar_contacts`, `Vistaar_activities`, `Vistaar_tasks`, `Vistaar_campaigns`, `Vistaar_leads`, `Vistaar_followups`, `Vistaar_team`, and `Vistaar_settings`.

Each row stores `_id | record_json | updated_at`. Wix record IDs are preserved during migration. Date wrappers are normalized to ISO date strings.

## Security
The browser sends its Wix member access token to `/api/vistaar-db`. The Vercel API verifies that token against Wix's Get My Member endpoint before serving CRM data. It then enforces project membership and role permissions server-side. The Apps Script secret remains in Vercel environment variables and is never sent to the browser.

## Migration
The original Wix CMS collections are preserved. The migration is idempotent by stable record ID and does not delete source records. Expected source totals at migration time:
- Projects: 7
- Contacts: 780
- Activities: 30
- Tasks: 0
- Campaigns: 0

## Meta Lead Ads
The CRM source field supports Facebook Ads leads. Live webhook ingestion still requires a Meta App secret, webhook verify token, Page access token with lead retrieval permission, and the destination Vistaar project ID. Do not put these credentials in browser code.

## Meta Lead Ads webhook
The server-side webhook endpoint is `/api/meta-leads`. It verifies Meta's `X-Hub-Signature-256` HMAC before accepting events, retrieves the lead with the Page access token, and idempotently writes the lead to the configured project in Sheets.

Required Vercel environment variables for activation:
- `META_APP_SECRET`
- `META_WEBHOOK_VERIFY_TOKEN`
- `META_PAGE_ACCESS_TOKEN` (must have lead retrieval permission)
- `VISTAAR_META_PROJECT_ID`
- `META_PAGE_ID`
- Optional: `META_GRAPH_API_VERSION` (defaults to `v23.0`)

The Meta app must subscribe to the Page's `leadgen` webhook field. Do not expose any of these secrets in frontend code.
