// Vercel serverless function for Anoopam Stock (React + Vite).
// Set GOOGLE_APPS_SCRIPT_URL and INVENTORY_API_SECRET in Vercel project env vars.

const ALLOWED_ACTIONS = new Set([
  "health",
  "collection.list",
  "collection.create",
  "collection.update",
  "collection.delete",
  "collection.bulkSave"
]);

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    return res.status(405).json({ success: false, error: "Method not allowed" });
  }

  try {
    const { action, data = {} } = req.body || {};
    const scriptUrl = process.env.GOOGLE_APPS_SCRIPT_URL;
    const secret = process.env.INVENTORY_API_SECRET;

    if (!scriptUrl || !secret) {
      return res.status(503).json({
        success: false,
        error: "Google Sheets API is not configured in Vercel."
      });
    }
    if (!ALLOWED_ACTIONS.has(action)) {
      return res.status(400).json({ success: false, error: "Unsupported action" });
    }

    const upstream = await fetch(scriptUrl, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      redirect: "follow",
      cache: "no-store",
      body: JSON.stringify({ token: secret, action, data })
    });

    const raw = await upstream.text();
    let payload;
    try { payload = JSON.parse(raw); }
    catch { throw new Error("Google Apps Script returned a non-JSON response."); }

    if (!payload.success) {
      return res.status(400).json({
        success: false,
        error: payload.error || payload.data?.error || "Google Sheets operation failed."
      });
    }

    return res.status(200).json(payload);
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: error.message || "Inventory API failed."
    });
  }
};
