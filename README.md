# VISTAAR CRM

VISTAAR is a browser-based lead and contact management CRM workspace.

## Architecture

- Frontend: static HTML, CSS, and JavaScript modules.
- Authentication: Wix Headless email/password registration and login, Google and Facebook sign-in with PKCE, email verification, and Wix-managed password recovery.
- Data backend: Wix CMS collections.
- Hosting: Vercel.
- Production URL: https://vistaar-crm.vercel.app

## Source layout

- `index.html` — CRM application shell.
- `assets/app.js` — existing dashboard, contacts, project import, filters, follow-ups, reports, and team UI.
- `assets/crm-suite.js` — lead pipeline, call history, tasks, campaigns, client/project workspaces, activities, workflow rules, team access, and CRM reports.
- `js/wix/auth.js` — Wix member credentials, Google/Facebook OAuth, and password recovery.
- `assets/app.css`, `assets/auth.css` — application and authentication styles.
- `auth/callback.html` — OAuth callback page.
- `js/wix/` — Wix authentication, REST client, CMS item/collection, member, and media modules.
- `vercel.json` — response security headers and static hosting settings.

## Wix backend

The frontend uses the existing Wix Headless client and existing Wix CMS data. Task and campaign collections were added without modifying or migrating the existing project, contact, or activity records. The legacy Wix collection IDs are intentionally retained to preserve existing customer data during the VISTAAR rebrand:

- `EkdantProjects`
- `EkdantContacts`
- `EkdantActivity`
- `EkdantTasks` — task title, assignment, due date, status, priority, and linked lead.
- `EkdantCampaigns` — campaign platform, objective, status, budget, spend, leads and conversions.

The Vercel production domain and exact OAuth callback URI are registered on the existing Wix Headless OAuth app. Google and Facebook identity-provider connections are enabled on the Vistaar Wix site. The previous domain remains registered for compatibility:

- Allowed domain: `https://vistaar-crm.vercel.app`
- Callback URI: `https://vistaar-crm.vercel.app/auth/callback.html`

Do not commit Wix access tokens, refresh tokens, client secrets, or API keys. The OAuth client ID in the browser configuration is a public client identifier, not a secret.

## Authentication

- Email/password sign-in and registration remain on the existing custom Vistaar login screen.
- Google and Facebook use the enabled Wix identity-provider connections and the same PKCE callback.
- Forgot-password requests use Wix Recovery API and return members to the Vistaar production URL after password reset.
- Existing Wix member identity and token storage remain unchanged.

## Deployment

The current production deployment is published on Vercel. GitHub-to-Vercel automatic deployment is not linked yet; deployments were uploaded directly to the existing Vercel project. Once the Vercel GitHub Login Connection is configured, connect this repository and enable deployments from `main`.

## Important security note

Project roles and paused-workspace access are currently enforced in the browser UI, while Wix CMS collections allow site-member access. This is not server-side authorization. Before inviting external users or treating project-level Viewer/Editor roles as a security boundary, move authorization checks into a trusted backend and restrict direct collection access. The new task and campaign collections use the same existing site-member permission model; do not treat client-side project filtering as a tenant-isolation boundary.
