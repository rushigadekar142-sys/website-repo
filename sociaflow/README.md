# SociaFlow Platform

Multi-tenant client CRM platform.

## Stack
- Static frontend on Vercel.
- Wix Headless Member Authentication (email, Google and Facebook through Wix).
- Supabase PostgreSQL for CRM data, with a server-side identity bridge that maps verified Wix members to private Supabase workspace sessions.
- Row Level Security (RLS) for workspace isolation.
- GitHub source repository: `rushigadekar142-sys/website-repo`, folder `sociaflow/`.

## Features
- Wix-hosted member login and sign-up; Wix can present email, Google and Facebook options enabled in the Wix Members login settings.
- One private workspace per new client account.
- Client-only views for leads, projects, tasks, campaigns and activity.
- Platform Super Admin client directory, workspace overview and suspend/reactivate controls.
- Super Admin access is granted by a one-time database bootstrap code, never by client-editable metadata.
- Admin workspace data access is through security-definer RPCs that verify the platform-admin table.
- Client records use the existing workspace-scoped RLS policies.

## Supabase project
- Project ref: `zrkflcbcmqpxbvyklome`
- Region: `ap-south-1`
- API URL: `https://zrkflcbcmqpxbvyklome.supabase.co`
- Public publishable key is embedded in `app.js`; it is designed for browser use. Never put a service-role key in the frontend.

## Deployment
- Production URL: https://sociaflow-platform.vercel.app
- Vercel project: `sociaflow-platform`
- GitHub production branch: `main`
- Vercel root directory: `sociaflow/`
- Source of truth: this folder in the GitHub repository.

## Wix role
The existing Wix SociaFlow Headless site is the identity provider. SociaFlow redirects members to Wix for sign-in, then verifies the returned Wix member token server-side. A protected server-side bridge issues the internal workspace session used by the existing PostgreSQL row-level security policies. Supabase is not shown as a login provider to clients; it remains the CRM database and internal authorization session layer.

## Wix authentication setup
1. Confirm the Wix Headless client ID in the SociaFlow site's Headless Settings. The current integration is configured with the previously recorded OAuth app ID `b8f2c592-ba18-4af7-9d13-8836a7116e33`; replace it if Headless Settings shows a different client ID.
2. Add this exact authorization redirect URI in Wix Headless Settings: `https://sociaflow-platform.vercel.app/`.
3. Enable the desired member sign-in methods in Wix Members Area / member login settings (email, Google, Facebook). Provider buttons are supplied by Wix's hosted login page.
4. In Vercel project `sociaflow-platform`, add the encrypted Production environment variable `SUPABASE_SERVICE_ROLE_KEY` using the server-side service_role key from Supabase Project Settings → API Keys. Never add this key to frontend code or GitHub.
5. Redeploy SociaFlow after adding the environment variable. The API route `/api/wix-session` uses it to validate the Wix member identity and create the internal session needed by existing workspace RLS.
6. Open `https://sociaflow-platform.vercel.app`, choose **Continue with Wix**, and sign in. For first admin setup, choose **Platform owner? Set up Super Admin access** before signing in, then enter the one-time setup code after authentication.
7. Test with two separate Wix member accounts: create a record in account A, then confirm account B cannot see it. Do not onboard real clients until this test passes.

## Environment variables
- `SUPABASE_SERVICE_ROLE_KEY`: required, encrypted, server-side only.
- Optional `WIX_CLIENT_ID`: the Wix Headless client ID. If omitted, the current recorded ID is used by the API routes.
- Optional `SOCIAFLOW_SITE_URL`: production origin. Defaults to `https://sociaflow-platform.vercel.app`.

## Security
- The frontend never receives a service-role key.
- Platform admin status is stored in a protected table and checked by database functions.
- Client tables are guarded by existing RLS policies scoped to workspace membership and role.
- Admin client directory and client workspace snapshots are server-side database functions that reject non-admin users.
- Admin workspace snapshot is read-only; admin can suspend/reactivate workspaces.
- The admin snapshot returns latest 100 contacts/leads/tasks/campaigns/activities to keep responses bounded.

## Limitations before public launch
- OAuth provider credentials and Supabase redirect allowlist must be configured in the Supabase dashboard.
- No live Google/Facebook social provider authentication has been verified yet.
- Do not use the app with real client data until OAuth setup and two-account tenant-isolation tests are completed.
