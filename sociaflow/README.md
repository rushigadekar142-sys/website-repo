# SociaFlow Platform

Multi-tenant client CRM platform.

## Stack
- Static frontend on Vercel.
- Wix Headless Member Authentication (email, Google and Facebook through Wix).
- Supabase PostgreSQL for CRM data, with a server-side identity bridge that maps verified Wix members to private Supabase workspace sessions.
- Row Level Security (RLS) for workspace isolation.
- GitHub source repository: `rushigadekar142-sys/website-repo`, folder `sociaflow/`.

## Features
- Custom SociaFlow login and registration UI powered by Wix Headless Member Authentication, with email/password, Google and Facebook entry points.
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
The Wix SociaFlow site is the identity provider. SociaFlow renders its own sign-in and registration forms, calls Wix Headless authentication, and verifies the returned Wix member access token server-side. A protected server-side bridge issues the internal workspace session used by the existing PostgreSQL row-level security policies. Supabase is not shown as a login provider to clients; it remains the CRM database and internal authorization session layer.

## Wix authentication setup
1. A dedicated Wix OAuth app record named `SociaFlow Production Headless Auth` was created with the production callback `https://sociaflow-platform.vercel.app/`. Its public client ID is `1596b6fe-d8f5-4ecf-9bee-94ab3f65bfd1`.
2. Wix Members Area is installed. Google and Facebook must be enabled in Wix Member Authentication settings and their provider credentials must be valid.
3. The Supabase Edge Function `wix-session-bridge` validates the Wix access token server-side, resolves the member profile, and issues an internal Supabase session. The service-role key remains server-side.
4. The custom login flow supports desktop SDK token exchange and a full-page PKCE callback for mobile browsers.
5. Before onboarding real clients, test registration, login, password reset, Google, Facebook, mobile login, and two-account workspace isolation.

## Environment variables
- No service-role secret is required in Vercel. The Supabase Edge Function uses Supabase's server-side environment.

## Security
- The frontend never receives a service-role key.
- Platform admin status is stored in a protected table and checked by database functions.
- Client tables are guarded by existing RLS policies scoped to workspace membership and role.
- Admin client directory and client workspace snapshots are server-side database functions that reject non-admin users.
- Admin workspace snapshot is read-only; admin can suspend/reactivate workspaces.
- The admin snapshot returns latest 100 contacts/leads/tasks/campaigns/activities to keep responses bounded.

## Verification before public launch
- Wix has not yet accepted the new OAuth app in the Headless redirect-session API test, so mobile PKCE and social OAuth are not verified.
- Google and Facebook must be enabled in Wix Member Authentication settings.
- Test registration, login, password reset, social sign-in, mobile sign-in, and tenant isolation with two separate member accounts before onboarding real client data.
