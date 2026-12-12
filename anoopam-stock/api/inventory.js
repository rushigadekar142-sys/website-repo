// Vercel serverless function for Anoopam Stock.
// Wix member authentication is verified server-side before any Sheets operation.
// Required Vercel env vars:
// GOOGLE_APPS_SCRIPT_URL
// INVENTORY_API_SECRET
// INVENTORY_ALLOWED_EMAILS (comma-separated Wix member emails)

const ALLOWED_ACTIONS = new Set([
  "health",
  "collection.list",
  "collection.create",
  "collection.update",
  "collection.delete",
  "collection.bulkSave"
]);

async function verifyWixMember(req) {
  const rawAuthorization = req.headers.authorization || req.headers.Authorization;
  if (!rawAuthorization) {
    const error = new Error("Please sign in with your authorized Wix member account.");
    error.statusCode = 401;
    throw error;
  }

  const authorization = String(rawAuthorization).replace(/^Bearer\\s+/i, "");
  const response = await fetch(
    "https://www.wixapis.com/members/v1/members/my?fieldsets=FULL",
    {
      method: "GET",
      headers: {
        Authorization: authorization,
        Accept: "application/json"
      },
      cache: "no-store"
    }
  );

  if (!response.ok) {
    const error = new Error("Wix member session is invalid or expired. Sign in again.");
    error.statusCode = 401;
    throw error;
  }

  const payload = await response.json();
  const member = payload.member || {};
  const email = String(
    member.loginEmail ||
    member.contact?.emails?.[0] ||
    ""
  ).trim().toLowerCase();

  const allowedEmails = String(process.env.INVENTORY_ALLOWED_EMAILS || "")
    .split(",")
    .map(value => value.trim().toLowerCase())
    .filter(Boolean);

  if (!email || allowedEmails.length === 0 || !allowedEmails.includes(email)) {
    const error = new Error("This Wix member account is not authorized to access Anoopam Stock.");
    error.statusCode = 403;
    throw error;
  }

  return { memberId: member._id || member.id || null, email };
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");

  if (req.method !== "POST") {
    return res.status(405).json({ success: false, error: "Method not allowed" });
  }

  try {
    const { action, data = {} } = req.body || {};

    if (!ALLOWED_ACTIONS.has(action)) {
      return res.status(400).json({ success: false, error: "Unsupported action" });
    }

    // Do not rely on the frontend's logged-in state. Verify the Wix token here.
    const member = await verifyWixMember(req);

    const scriptUrl = process.env.GOOGLE_APPS_SCRIPT_URL;
    const secret = process.env.INVENTORY_API_SECRET;

    if (!scriptUrl || !secret) {
      return res.status(503).json({
        success: false,
        error: "Google Sheets API credentials are not configured in Vercel."
      });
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
    try {
      payload = JSON.parse(raw);
    } catch {
      throw new Error("Google Apps Script returned a non-JSON response.");
    }

    if (!payload.success) {
      return res.status(400).json({
        success: false,
        error: payload.error || payload.data?.error || "Google Sheets operation failed."
      });
    }

    return res.status(200).json({
      ...payload,
      meta: { memberId: member.memberId }
    });
  } catch (error) {
    const status = Number(error.statusCode) || 500;
    return res.status(status).json({
      success: false,
      error: error.message || "Inventory API failed."
    });
  }
}
