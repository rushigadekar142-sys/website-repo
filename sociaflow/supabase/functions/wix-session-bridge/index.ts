import { createClient } from "npm:@supabase/supabase-js@2";

const WIX_CLIENT_IDS = ["1596b6fe-d8f5-4ecf-9bee-94ab3f65bfd1", "a1a12138-ce0d-4a00-b121-cec332cdd4ae"];
const SITE_URL = "https://sociaflow-platform.vercel.app";
const ALLOWED_ORIGIN = SITE_URL;

const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin"
};

function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" }
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const origin = req.headers.get("origin");
  if (origin && origin !== ALLOWED_ORIGIN) return json({ error: "Origin not allowed" }, 403);

  try {
    const body = await req.json();
    let wixAccessToken = typeof body.wixAccessToken === "string" ? body.wixAccessToken : "";

    // Mobile full-page PKCE callback: exchange the one-time code server-side.
    if (!wixAccessToken) {
      const code = typeof body.code === "string" ? body.code : "";
      const codeVerifier = typeof body.codeVerifier === "string" ? body.codeVerifier : "";
      const redirectUri = typeof body.redirectUri === "string" ? body.redirectUri : "";

      if (!code || code.length > 4096 ||
          !/^[A-Za-z0-9_-]{43,128}$/.test(codeVerifier) ||
          redirectUri !== SITE_URL + "/") {
        return json({ error: "Invalid Wix callback request." }, 400);
      }

      let tokenError = "Wix authorization could not be verified.";
      for (const clientId of WIX_CLIENT_IDS) {
        const tokenResponse = await fetch("https://www.wixapis.com/oauth2/token", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            clientId,
            grantType: "authorization_code",
            redirectUri: SITE_URL + "/",
            code,
            codeVerifier
          })
        });
        const tokens = await tokenResponse.json();
        if (tokenResponse.ok && tokens.access_token) {
          wixAccessToken = tokens.access_token;
          break;
        }
        tokenError = tokens.message || tokens.error || tokenError;
      }
      if (!wixAccessToken) return json({ error: tokenError }, 401);
    }

    if (!wixAccessToken || wixAccessToken.length > 12000) {
      return json({ error: "A valid Wix member access token is required." }, 401);
    }

    // Resolve the authenticated Wix member on the server. Never trust an email
    // or member ID supplied by the browser.
    const memberResponse = await fetch("https://www.wixapis.com/members/v1/members/my?fieldSet=FULL", {
      headers: { "Authorization": wixAccessToken }
    });
    const memberResult = await memberResponse.json();
    const member = memberResult.member;
    if (!memberResponse.ok || !member?.id || !member?.loginEmail) {
      return json({ error: memberResult.message || "Wix did not return a valid member profile." }, 401);
    }
    if (member.loginEmailVerified === false) {
      return json({ error: "Verify your email address in Wix before accessing SociaFlow." }, 403);
    }

    const email = String(member.loginEmail).trim().toLowerCase();
    const fullName = [
      member.contact?.firstName,
      member.contact?.lastName
    ].filter(Boolean).join(" ") || member.profile?.nickname || email.split("@")[0];

    // Supabase Auth is used only as an internal session primitive so existing
    // auth.uid()-based Postgres RLS policies remain enforced. Wix is the only
    // user-facing identity/login provider.
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceRoleKey) {
      return json({ error: "SociaFlow identity bridge is not configured on the server." }, 503);
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false }
    });
    const { data, error } = await admin.auth.admin.generateLink({
      type: "magiclink",
      email,
      options: {
        redirectTo: SITE_URL + "/",
        data: {
          full_name: fullName,
          wix_member_id: member.id,
          auth_source: "wix"
        }
      }
    });
    if (error) {
      return json({ error: "Could not create the private SociaFlow session: " + error.message }, 502);
    }
    const tokenHash = data?.properties?.hashed_token;
    if (!tokenHash) return json({ error: "SociaFlow did not receive a secure session token." }, 502);

    return json({ token_hash: tokenHash });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Unexpected Wix session error." }, 500);
  }
});
