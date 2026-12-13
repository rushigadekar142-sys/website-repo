// Independent live-presence endpoint for Anoopam Stock.
// Uses a dedicated Upstash Redis store only. It never reads or writes inventory data,
// Google Sheets, Apps Script, or the inventory collections.
const SITE_ID = "6d70170c-a79e-44b2-a630-df6d969c9207";
const ACTIVE_KEY = "anoopam:presence:active";
const INFO_KEY = "anoopam:presence:info";
const ONLINE_WINDOW_MS = 75000;

async function verifyWixMember(req) {
  const authorization = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim();
  if (!authorization) {
    const error = new Error("Please sign in with your authorized Wix member account.");
    error.statusCode = 401;
    throw error;
  }
  const response = await fetch("https://www.wixapis.com/members/v1/members/my?fieldsets=FULL", {
    method: "GET",
    headers: { Authorization: authorization, "wix-site-id": SITE_ID, Accept: "application/json" },
    cache: "no-store"
  });
  if (!response.ok) {
    const error = new Error("Wix member session could not be verified.");
    error.statusCode = 401;
    throw error;
  }
  const payload = await response.json();
  const member = payload.member || {};
  const emails = Array.isArray(member.contact?.emails)
    ? member.contact.emails.map(item => typeof item === "string" ? item : item?.email)
    : [];
  const email = String(member.loginEmail || emails.find(Boolean) || "").trim().toLowerCase();
  const allowlist = String(process.env.INVENTORY_ALLOWED_EMAILS || "")
    .split(",").map(value => value.trim().toLowerCase()).filter(Boolean);
  if (!email || !allowlist.includes(email) && email !== "admin.anoopam@gmail.com") {
    const error = new Error("This Wix member account is not authorized.");
    error.statusCode = 403;
    throw error;
  }
  return { memberId: String(member._id || member.id || email), email };
}

async function redisPipeline(commands) {
  const base = String(process.env.UPSTASH_REDIS_REST_URL || "").replace(/\/$/, "");
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!base || !token) {
    const error = new Error("Live presence storage is not configured.");
    error.statusCode = 503;
    throw error;
  }
  const response = await fetch(base + "/pipeline", {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify(commands),
    cache: "no-store"
  });
  if (!response.ok) {
    const error = new Error("Live presence storage is temporarily unavailable.");
    error.statusCode = 503;
    throw error;
  }
  const results = await response.json();
  const failed = Array.isArray(results) && results.find(item => item?.error);
  if (failed) {
    const error = new Error("Live presence storage returned an error.");
    error.statusCode = 503;
    throw error;
  }
  return results;
}

async function getOnlineUsers(now) {
  await redisPipeline([["ZREMRANGEBYSCORE", ACTIVE_KEY, "-inf", String(now - ONLINE_WINDOW_MS)]]);
  const result = await redisPipeline([["ZRANGEBYSCORE", ACTIVE_KEY, String(now - ONLINE_WINDOW_MS), "+inf"]]);
  const sessions = result?.[0]?.result || [];
  if (!sessions.length) return [];
  const details = await redisPipeline([["HMGET", INFO_KEY, ...sessions]]);
  const users = (details?.[0]?.result || []).filter(Boolean).map(value => {
    try { return JSON.parse(value); } catch { return null; }
  }).filter(Boolean);
  const unique = new Map();
  users.forEach(user => unique.set(user.memberId || user.email, user));
  return [...unique.values()].sort((a, b) => String(a.email).localeCompare(String(b.email)));
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ success: false, error: "Method not allowed" });
  try {
    if (!process.env.UPSTASH_REDIS_REST_URL || !process.env.UPSTASH_REDIS_REST_TOKEN) {
      return res.status(200).json({ success: true, enabled: false, users: [] });
    }
    const member = await verifyWixMember(req);
    const { action, sessionId } = req.body || {};
    if (!["heartbeat", "list", "leave"].includes(action)) return res.status(400).json({ success: false, error: "Unsupported presence action" });
    if (typeof sessionId !== "string" || !/^[a-zA-Z0-9-]{12,90}$/.test(sessionId)) return res.status(400).json({ success: false, error: "Invalid browser session" });
    const now = Date.now();
    if (action === "heartbeat") {
      const info = JSON.stringify({ memberId: member.memberId, email: member.email, lastSeen: now });
      await redisPipeline([
        ["ZADD", ACTIVE_KEY, String(now), sessionId],
        ["HSET", INFO_KEY, sessionId, info],
        ["EXPIRE", ACTIVE_KEY, "120"],
        ["EXPIRE", INFO_KEY, "120"]
      ]);
    } else if (action === "leave") {
      await redisPipeline([["ZREM", ACTIVE_KEY, sessionId], ["HDEL", INFO_KEY, sessionId]]);
    }
    const users = await getOnlineUsers(now);
    return res.status(200).json({ success: true, enabled: true, users });
  } catch (error) {
    return res.status(Number(error.statusCode) || 500).json({ success: false, error: error.message || "Presence service unavailable" });
  }
}
