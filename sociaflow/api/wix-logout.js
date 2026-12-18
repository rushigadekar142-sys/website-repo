module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const WIX_CLIENT_ID = process.env.WIX_CLIENT_ID || "b8f2c592-ba18-4af7-9d13-8836a7116e33";
  const SITE_URL = process.env.SOCIAFLOW_SITE_URL || "https://sociaflow-platform.vercel.app";
  try {
    const accessToken = req.body && req.body.accessToken;
    if (!accessToken) return res.status(400).json({ error: "Missing Wix member session." });
    const response = await fetch("https://www.wixapis.com/_api/redirects-api/v1/redirect-session", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": accessToken },
      body: JSON.stringify({
        logout: { clientId: WIX_CLIENT_ID },
        callbacks: { postFlowUrl: SITE_URL + "/" }
      })
    });
    const result = await response.json();
    const fullUrl = result.redirectSession && result.redirectSession.fullUrl;
    if (!response.ok || !fullUrl) return res.status(502).json({ error: result.message || "Wix logout could not be started." });
    return res.status(200).json({ fullUrl });
  } catch (error) {
    return res.status(500).json({ error: error.message || "Unexpected Wix logout error." });
  }
};
