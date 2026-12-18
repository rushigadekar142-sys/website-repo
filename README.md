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
- `api/meta-leads.js` — signed Meta Lead Ads webhook ingestion.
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

Live activation requires Vercel environment variables for the Meta App secret, webhook verify token, Page access token with lead retrieval permission, Page ID, and destination Vistaar project ID. The Meta App must subscribe to the Page's `leadgen` webhook field.

## Deployment and release

The existing production deployment remains unchanged while the Sheets adapter and authorization changes are reviewed. The Vercel project is not connected to GitHub, so the branch has been built through the Vercel deployment API. The Vercel free daily deployment API limit was reached during this session; the updated branch still requires a fresh preview build and authenticated read/write verification before it is promoted to production.
