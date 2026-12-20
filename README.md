# VISTAAR CRM

VISTAAR is a browser-based lead and contact management CRM workspace.

## Architecture

- Frontend: static HTML, CSS, and JavaScript modules.
- Authentication: Wix Headless email/password registration and login, Google and Facebook sign-in with PKCE, email verification, and Wix-managed password recovery.
- Primary CRM database: Google Sheets through a private Google Apps Script web app.
- Trusted API: Vercel serverless functions.
- Hosting: Vercel.
- Production URL: https://vistaar-crm.vercel.app

## Source layout

- `index.html` — CRM application shell.
- `assets/app.js` — existing dashboard, contacts, project import, filters, follow-ups, reports, and team UI.
- `assets/crm-suite.js` — lead pipeline, call history, tasks, campaigns, client/project workspaces, activities, workflow rules, team access, and CRM reports.
- `js/vistaar/sheets.js` — browser adapter for the authenticated Sheets API.
- `api/vistaar-db.js` — Wix member verification, server-side project authorization, and Google Sheets CRUD.
- `api/meta-oauth.js` — Wix-member-authorized Meta Login for Business OAuth, encrypted Page-token storage, and Page subscription setup.
- `api/meta-leads.js` — signed, project-scoped Meta Lead Ads webhook ingestion.
- `js/wix/auth.js` — Wix member credentials, Google/Facebook OAuth, and password recovery.
- `assets/app.css`, `assets/auth.css` — application and authentication styles.
- `auth/callback.html` — OAuth callback page.
- `js/wix/` — Wix authentication, REST client, member, and media modules.
- `vercel.json` — response security headers and static hosting settings.

## Data model and migration

The existing Wix CMS collection IDs were retained as the migration source and archive:

- `EkdantProjects`
- `EkdantContacts`
- `EkdantActivity`
- `EkdantTasks`
- `EkdantCampaigns`

The Google Sheets Apps Script uses the following tabs:

- `Vistaar_projects`
- `Vistaar_contacts`
- `Vistaar_activities`
- `Vistaar_tasks`
- `Vistaar_campaigns`
- `Vistaar_leads`
- `Vistaar_followups`
- `Vistaar_team`
- `Vistaar_settings`

Each tab stores `_id | record_json | updated_at`. The migration preserved original Wix record IDs and normalized date values. Verified destination totals:

| Collection | Migrated records |
|---|---:|
| Projects | 7 |
| Contacts | 780 |
| Activities | 30 |
| Tasks | 0 |
| Campaigns | 0 |

Wix CMS records were not deleted or modified by the migration.

## Authentication and authorization

- Wix remains the identity provider. The custom Vistaar login screen supports email/password, Google, Facebook, and password recovery.
- The browser sends its Wix member access token to `/api/vistaar-db`.
- The Vercel API verifies the token with Wix Get My Member using the FULL fieldset.
- The server checks project membership and role before returning or changing CRM records.
- Viewers can read project records. Editors and Owners can create or update records. Only Owners can change project sharing.
- The Apps Script secret stays in Vercel environment variables and is never sent to the browser.

## Meta Lead Ads

The signed webhook endpoint is `/api/meta-leads`. It validates Meta's HMAC signature, retrieves the lead with the Page access token, and idempotently writes the contact and activity to the configured Vistaar project.

Vistaar connects a Facebook Page from the CRM using Meta Login for Business. The OAuth callback is `https://vistaar-crm.vercel.app/api/meta-oauth`. Connected Page access tokens are encrypted with AES-256-GCM before being stored in the private `settings` collection. The signed webhook resolves each Page to its destination project and imports leads idempotently. Required Vercel variables: `META_APP_ID`, `META_APP_SECRET`, `META_LOGIN_CONFIG_ID`, `META_TOKEN_ENCRYPTION_KEY`, `META_WEBHOOK_VERIFY_TOKEN`, `VISTAAR_SHEETS_API_URL`, and `VISTAAR_SHEETS_API_SECRET`. In Meta Developer Dashboard, add `https://vistaar-crm.vercel.app/api/meta-oauth` as a Valid OAuth Redirect URI and configure the Webhooks product for the Page object with the `leadgen` field and callback `https://vistaar-crm.vercel.app/api/meta-leads`. The Meta Login for Business configuration must grant the Page and lead retrieval permissions needed by the selected assets; Page subscription requires `pages_manage_metadata`. External customer availability may require Meta App Review and Advanced Access.

## Deployment and release

The existing production deployment remains unchanged while the Sheets adapter and authorization changes are reviewed. The Vercel project is not connected to GitHub, so the branch has been built through the Vercel deployment API. The Vercel free daily deployment API limit was reached during this session; the updated branch still requires a fresh preview build and authenticated read/write verification before it is promoted to production.
