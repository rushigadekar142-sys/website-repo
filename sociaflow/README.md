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

## Important setup
1. In Supabase Authentication, enable Google and Facebook providers and add the provider credentials from their respective developer consoles.
2. Add the deployed Vercel origin to Supabase Auth URL Configuration (Site URL and Redirect URLs).
3. Sign in to the deployed app using the Google/email account intended to own the platform.
4. Paste the one-time Super Admin setup code supplied to the owner. It expires after 7 days and can be claimed once.
5. Client sign-ups create a workspace on first successful sign-in. Existing members see only workspaces where they have active membership.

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
