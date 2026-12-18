module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const WIX_CLIENT_ID = process.env.WIX_CLIENT_ID || "b8f2c592-ba18-4af7-9d13-8836a7116e33";
  const SITE_URL = process.env.SOCIAFLOW_SITE_URL || "https://sociaflow-platform.vercel.app";
  const SUPABASE_URL = process.env.SUPABASE_URL || "https://zrkflcbcmqpxbvyklome.supabase.co";
  const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || "sb_publishable_uMlVD7-Y-mkHpzxT5XwXuw_4Nnr_dvP";
  const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!SERVICE_KEY) return res.status(503).json({ error: "Server setup incomplete: add SUPABASE_SERVICE_ROLE_KEY to the SociaFlow Vercel project environment variables." });
  try {
    const body = req.body || {};
    if (!body.code || !body.codeVerifier || body.redirectUri !== SITE_URL + "/") {
      return res.status(400).json({ error: "Invalid Wix callback request." });
    }
    const tokenResponse = await fetch("https://www.wixapis.com/oauth2/token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        clientId: WIX_CLIENT_ID,
        grantType: "authorization_code",
        redirectUri: SITE_URL + "/",
        code: body.code,
        codeVerifier: body.codeVerifier
      })
    });
    const tokens = await tokenResponse.json();
    if (!tokenResponse.ok || !tokens.access_token) {
      return res.status(401).json({ error: tokens.message || tokens.error || "Wix authorization code could not be exchanged." });
    }
    const memberResponse = await fetch("https://www.wixapis.com/members/v1/members/my?fieldSet=FULL", {
      headers: { "Authorization": tokens.access_token }
    });
    const memberResult = await memberResponse.json();
    const member = memberResult.member;
    if (!memberResponse.ok || !member || !member.id || !member.loginEmail) {
      return res.status(401).json({ error: memberResult.message || "Wix did not return a valid member profile." });
    }
    if (member.loginEmailVerified === false) {
      return res.status(403).json({ error: "Verify your email address in Wix before accessing SociaFlow." });
    }
    const fullName = [member.contact && member.contact.firstName, member.contact && member.contact.lastName].filter(Boolean).join(" ") || (member.profile && member.profile.nickname) || member.loginEmail.split("@")[0];
    const linkResponse = await fetch(SUPABASE_URL + "/auth/v1/admin/generate_link", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "apikey": SERVICE_KEY,
        "Authorization": "Bearer " + SERVICE_KEY
      },
      body: JSON.stringify({
        type: "magiclink",
        email: member.loginEmail,
        options: {
          redirectTo: SITE_URL + "/",
          data: { full_name: fullName, wix_member_id: member.id, auth_source: "wix" }
        }
      })
    });
    const link = await linkResponse.json();
    const tokenHash = link.properties && link.properties.hashed_token || link.hashed_token;
    if (!linkResponse.ok || !tokenHash) {
      return res.status(502).json({ error: link.msg || link.message || link.error_description || "Could not create the secure SociaFlow workspace session." });
    }
    return res.status(200).json({ token_hash: tokenHash, wix_access_token: tokens.access_token, member_id: member.id });
  } catch (error) {
    return res.status(500).json({ error: error.message || "Unexpected Wix session error." });
  }
};
