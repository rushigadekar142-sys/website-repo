module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const WIX_CLIENT_ID = process.env.WIX_CLIENT_ID || "b8f2c592-ba18-4af7-9d13-8836a7116e33";
  const SITE_URL = process.env.SOCIAFLOW_SITE_URL || "https://sociaflow-platform.vercel.app";
  try {
    const body = req.body || {};
    if (!/^[A-Za-z0-9_-]{32,128}$/.test(body.codeChallenge || "") || !/^[A-Za-z0-9_-]{32,128}$/.test(body.state || "")) {
      return res.status(400).json({ error: "Invalid login security parameters." });
    }
    const visitorResponse = await fetch("https://www.wixapis.com/oauth2/token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clientId: WIX_CLIENT_ID, grantType: "anonymous" })
    });
    const visitor = await visitorResponse.json();
    if (!visitorResponse.ok || !visitor.access_token) {
      return res.status(502).json({ error: visitor.message || visitor.error || "Wix visitor session could not be created." });
    }
    const redirectUri = SITE_URL + "/";
    const redirectResponse = await fetch("https://www.wixapis.com/_api/redirects-api/v1/redirect-session", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": visitor.access_token
      },
      body: JSON.stringify({
        auth: {
          authRequest: {
            redirectUri,
            clientId: WIX_CLIENT_ID,
            codeChallenge: body.codeChallenge,
            codeChallengeMethod: "S256",
            responseMode: "fragment",
            responseType: "code",
            scope: "offline_access",
            state: body.state
          }
        }
      })
    });
    const redirect = await redirectResponse.json();
    const fullUrl = redirect.redirectSession && redirect.redirectSession.fullUrl;
    if (!redirectResponse.ok || !fullUrl) {
      return res.status(502).json({ error: redirect.message || redirect.error || "Wix could not create a login redirect." });
    }
    return res.status(200).json({ fullUrl });
  } catch (error) {
    return res.status(500).json({ error: error.message || "Unexpected Wix login error." });
  }
};
