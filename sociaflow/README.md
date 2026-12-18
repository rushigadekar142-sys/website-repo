# SociaFlow Platform

Multi-tenant client CRM platform.

## Stack
- Static frontend on Vercel.
- Supabase Auth and PostgreSQL.
- Row Level Security (RLS) for workspace isolation.
- GitHub source repository: `rushigadekar142-sys/website-repo`, folder `sociaflow/`.

## Features
- Email/password, Google OAuth and Facebook OAuth UI.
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
The existing Wix SociaFlow Headless site remains published and is not used as the CRM data/auth authority. Supabase Auth and PostgreSQL own sign-in and tenant access for this app. This avoids exposing Wix CMS collections or using browser-only workspace checks as a security boundary. Wix can continue to host public marketing content; dashboard sign-in should point to the Vercel app.

## Important setup
1. In Supabase Authentication → Providers, enable Google and Facebook and add the OAuth client credentials from their developer consoles.
2. Register this Supabase callback URI with both OAuth providers: `https://zrkflcbcmqpxbvyklome.supabase.co/auth/v1/callback`.
3. In Supabase Authentication → URL Configuration, set Site URL to `https://sociaflow-platform.vercel.app` and allow this redirect: `https://sociaflow-platform.vercel.app/**`. Add the Vercel team alias too if you use it.
4. In Google/Facebook developer consoles, add the Supabase callback URI above; do not expose provider secrets in frontend code or GitHub.
5. Sign in at the deployed app using the Google/email account intended to own the platform.
6. On the login screen, choose **Platform owner? Set up Super Admin access**, sign in, and paste the one-time setup code delivered privately to the owner. It expires after 7 days and can be claimed once.
7. Client sign-ups create a workspace on first successful sign-in. Existing members see only workspaces where they have active membership.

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
