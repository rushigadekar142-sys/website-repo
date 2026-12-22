const crypto = require("crypto");

const GRAPH = process.env.META_GRAPH_API_VERSION || "v23.0";
const PRODUCTION_CALLBACK = "https://vistaar-crm.vercel.app/api/meta-oauth";
const PREVIEW_CALLBACK = "https://vistaar-git-feat-vistaar-meta-business-oauth-okay-7dcc.vercel.app/api/meta-oauth";
const ALLOWED_CALLBACKS = new Set([PRODUCTION_CALLBACK, PREVIEW_CALLBACK]);
function callbackFor(req) {
  const host = String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim().toLowerCase();
  return host === new URL(PREVIEW_CALLBACK).host ? PREVIEW_CALLBACK : PRODUCTION_CALLBACK;
}
const WIX_MEMBER_URL = "https://www.wixapis.com/members/v1/members/my?fieldSet=FULL";

function send(res, status, payload) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(payload));
}
function b64url(value) {
  return Buffer.from(value).toString("base64").replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}
function sign(value) {
  return crypto.createHmac("sha256", process.env.META_APP_SECRET).update(value).digest("base64url");
}
function appSecretProof(token) {
  return crypto.createHmac("sha256", process.env.META_APP_SECRET).update(String(token)).digest("hex");
}
function seal(value) {
  const key = Buffer.from(process.env.META_TOKEN_ENCRYPTION_KEY || "", "hex");
  if (key.length !== 32) throw new Error("Meta token encryption is not configured.");
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(String(value), "utf8"), cipher.final()]);
  return [iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), encrypted.toString("base64url")].join(".");
}
async function sheetsCall(payload) {
  const endpoint = process.env.VISTAAR_SHEETS_API_URL;
  const token = process.env.VISTAAR_SHEETS_API_SECRET;
  if (!endpoint || !token) throw new Error("Google Sheets is not configured.");
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ ...payload, token }),
    redirect: "follow",
    signal: AbortSignal.timeout(25000)
  });
  const raw = await response.text();
  let data;
  try { data = JSON.parse(raw); } catch { throw new Error("Google Sheets returned an invalid response."); }
  if (!response.ok || data.success !== true) throw new Error(data.error || "Google Sheets request failed.");
  return data.data;
}
async function authenticate(req) {
  const token = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return null;
  const response = await fetch(WIX_MEMBER_URL, {
    headers: { Authorization: token },
    signal: AbortSignal.timeout(12000)
  });
  if (!response.ok) return null;
  const data = await response.json();
  const member = data?.member;
  if (!member?.id || !member?.loginEmail || ["PENDING", "BLOCKED", "REJECTED"].includes(String(member.status || "").toUpperCase())) return null;
  return { id: member.id, email: member.loginEmail };
}
async function authorizeProject(projectId, email) {
  if (!projectId) throw new Error("Select a Vistaar project before connecting Meta.");
  const project = await sheetsCall({ action: "get", collection: "projects", id: projectId });
  const normalized = String(email || "").trim().toLowerCase();
  const shares = Array.isArray(project?.memberEmails) ? project.memberEmails : [];
  const share = shares.find(value => String(value).split("::")[0].trim().toLowerCase() === normalized);
  const role = String(project?.createdBy || "").trim().toLowerCase() === normalized
    ? "owner" : (String(share || "").split("::")[1] || "viewer").toLowerCase();
  if (!project || !["owner", "editor"].includes(role) || /paused|suspended|archived/i.test(String(project.status || ""))) {
    const error = new Error("Owner or Editor access to this project is required to connect Meta.");
    error.status = 403;
    throw error;
  }
  return project;
}
function cookieValue(req, name) {
  const raw = String(req.headers.cookie || "");
  const match = raw.split(";").map(x => x.trim()).find(x => x.startsWith(name + "="));
  return match ? decodeURIComponent(match.slice(name.length + 1)) : "";
}
function redirect(res, query, callback = PRODUCTION_CALLBACK) {
  res.statusCode = 302;
  res.setHeader("Cache-Control", "no-store");
  const origin = new URL(callback).origin;
  res.setHeader("Location", origin + "/?" + new URLSearchParams(query).toString());
  res.end();
}
async function start(req, res) {
  const member = await authenticate(req);
  if (!member) return send(res, 401, { success: false, error: "Sign in to Vistaar CRM again before connecting Meta." });
  let body = "";
  for await (const chunk of req) body += chunk.toString("utf8");
  let input;
  try { input = JSON.parse(body || "{}"); } catch { return send(res, 400, { success: false, error: "Invalid request." }); }
  await authorizeProject(String(input.projectId || ""), member.email);
  const appId = process.env.META_APP_ID;
  const configId = process.env.META_LOGIN_CONFIG_ID;
  if (!appId || !configId || !process.env.META_APP_SECRET) return send(res, 503, { success: false, error: "Meta Login for Business is not configured." });
  const nonce = crypto.randomBytes(24).toString("base64url");
  const callback = callbackFor(req);
  const payload = b64url(JSON.stringify({ nonce, memberId: member.id, email: member.email, projectId: String(input.projectId), callback, issuedAt: Date.now() }));
  const state = payload + "." + sign(payload);
  res.setHeader("Set-Cookie", "vistaar_meta_nonce=" + encodeURIComponent(nonce) + "; HttpOnly; Secure; SameSite=Lax; Path=/api/meta-oauth; Max-Age=600");
  const url = new URL("https://www.facebook.com/" + GRAPH + "/dialog/oauth");
  url.searchParams.set("client_id", appId);
  url.searchParams.set("redirect_uri", callback);
  url.searchParams.set("state", state);
  url.searchParams.set("config_id", configId);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "ads_read,business_management");
  url.searchParams.set("override_default_response_type", "true");
  res.statusCode = 200;
  return send(res, 200, { success: true, authorizationUrl: url.toString() });
}
async function callback(req, res, url) {
  let callback = PRODUCTION_CALLBACK;
  const fail = message => redirect(res, { meta_error: message }, callback);
  const code = url.searchParams.get("code");
  const state = String(url.searchParams.get("state") || "");
  if (url.searchParams.get("error")) return fail("Meta authorization was cancelled or denied.");
  const split = state.split(".");
  if (split.length !== 2) return fail("Meta sign-in state could not be verified. Try again.");
  const receivedSignature = Buffer.from(split[1]);
  const expectedSignature = Buffer.from(sign(split[0]));
  if (receivedSignature.length !== expectedSignature.length || !crypto.timingSafeEqual(receivedSignature, expectedSignature)) return fail("Meta sign-in state could not be verified. Try again.");
  let payload;
  try { payload = JSON.parse(Buffer.from(split[0], "base64url").toString("utf8")); } catch { return fail("Meta sign-in state is invalid."); }
  callback = ALLOWED_CALLBACKS.has(payload.callback) ? payload.callback : PRODUCTION_CALLBACK;
  const cookieNonce = cookieValue(req, "vistaar_meta_nonce");
  res.setHeader("Set-Cookie", "vistaar_meta_nonce=; HttpOnly; Secure; SameSite=Lax; Path=/api/meta-oauth; Max-Age=0");
  if (!cookieNonce || cookieNonce !== payload.nonce || Date.now() - Number(payload.issuedAt || 0) > 10 * 60 * 1000 || !code) return fail("Meta sign-in session expired. Start again.");
  const appId = process.env.META_APP_ID;
  const appSecret = process.env.META_APP_SECRET;
  if (!appId || !appSecret) return fail("Meta app credentials are not configured.");
  const exchange = new URL("https://graph.facebook.com/" + GRAPH + "/oauth/access_token");
  exchange.searchParams.set("client_id", appId);
  exchange.searchParams.set("client_secret", appSecret);
  exchange.searchParams.set("redirect_uri", callback);
  exchange.searchParams.set("code", code);
  const exchanged = await fetch(exchange, { signal: AbortSignal.timeout(20000) });
  const exchangeData = await exchanged.json();
  if (!exchanged.ok || !exchangeData.access_token) return fail(exchangeData.error?.message || "Meta could not exchange the authorization code.");
  const longUrl = new URL("https://graph.facebook.com/" + GRAPH + "/oauth/access_token");
  longUrl.searchParams.set("grant_type", "fb_exchange_token");
  longUrl.searchParams.set("client_id", appId);
  longUrl.searchParams.set("client_secret", appSecret);
  longUrl.searchParams.set("fb_exchange_token", exchangeData.access_token);
  const longResponse = await fetch(longUrl, { signal: AbortSignal.timeout(20000) });
  const longData = await longResponse.json();
  const userToken = longResponse.ok && longData.access_token ? longData.access_token : exchangeData.access_token;
  // Verify the permission actually granted by Meta before requesting Ad Accounts.
  const permissionsUrl = new URL("https://graph.facebook.com/" + GRAPH + "/me/permissions");
  permissionsUrl.searchParams.set("access_token", userToken);
  permissionsUrl.searchParams.set("appsecret_proof", appSecretProof(userToken));
  const permissionsResponse = await fetch(permissionsUrl, { signal: AbortSignal.timeout(15000) });
  const permissionsData = await permissionsResponse.json();
  if (!permissionsResponse.ok || permissionsData.error) {
    const e = permissionsData.error || {};
    return fail("Could not verify Meta permissions (code " + (e.code || "unknown") + "): " + (e.message || "Permission check failed."));
  }
  const granted = Array.isArray(permissionsData.data)
    ? permissionsData.data.filter(p => p.status === "granted").map(p => p.permission)
    : [];
  if (!granted.includes("ads_read")) {
    return fail("Meta did not grant ads_read. Granted: " + (granted.join(", ") || "none") + ". In Meta Login for Business configuration, enable ads_read and grant access to the intended Ad Account, then reconnect.");
  }
  // Ad Account access is independent of Facebook Page access. Retrieve and store it first.
  const adsAccountsUrl = new URL("https://graph.facebook.com/" + GRAPH + "/me/adaccounts");
  adsAccountsUrl.searchParams.set("fields", "id,name,account_status,currency,timezone_name");
  adsAccountsUrl.searchParams.set("limit", "100");
  adsAccountsUrl.searchParams.set("access_token", userToken);
  adsAccountsUrl.searchParams.set("appsecret_proof", appSecretProof(userToken));
  const adsAccountsResponse = await fetch(adsAccountsUrl, { signal: AbortSignal.timeout(20000) });
  const adsAccountsData = await adsAccountsResponse.json();
  if (!adsAccountsResponse.ok || adsAccountsData.error) {
    const e = adsAccountsData.error || {};
    const detail = [
      "Meta Ad Account access failed",
      "code " + (e.code || "unknown"),
      e.error_subcode ? "subcode " + e.error_subcode : "",
      e.type ? "type " + e.type : "",
      e.message || "No error message returned",
      "Granted permissions: " + (granted.join(", ") || "none"),
      e.fbtrace_id ? "trace " + e.fbtrace_id : ""
    ].filter(Boolean).join(" · ");
    return fail(detail);
  }
  const adAccounts = Array.isArray(adsAccountsData.data) ? adsAccountsData.data : [];
  // Page access is optional for Ads Manager. It is only needed for Lead Ads/webhooks.
  let pages = [];
  try {
    const pagesUrl = new URL("https://graph.facebook.com/" + GRAPH + "/me/accounts");
    pagesUrl.searchParams.set("fields", "id,name,access_token,tasks");
    pagesUrl.searchParams.set("access_token", userToken);
    pagesUrl.searchParams.set("appsecret_proof", appSecretProof(userToken));
    const pagesResponse = await fetch(pagesUrl, { signal: AbortSignal.timeout(20000) });
    const pagesData = await pagesResponse.json();
    if (pagesResponse.ok && !pagesData.error && Array.isArray(pagesData.data)) pages = pagesData.data;
  } catch (_) {}
  // Store the encrypted user token separately for read-only Marketing API access.
  for (const account of adAccounts) {
    if (!account.id) continue;
    const record = {
      _id: "meta_ads_" + String(payload.projectId) + "_" + String(account.id),
      projectId: String(payload.projectId),
      wixMemberId: String(payload.memberId),
      wixEmail: String(payload.email).toLowerCase(),
      provider: "facebook_ads",
      adAccountId: String(account.id),
      adAccountName: String(account.name || account.id),
      accountStatus: account.account_status,
      currency: String(account.currency || ""),
      timezoneName: String(account.timezone_name || ""),
      encryptedUserToken: seal(userToken),
      permissions: granted,
      tokenIssuedAt: new Date().toISOString(),
      tokenExpiresInSeconds: Number(longData.expires_in || exchangeData.expires_in || 0),
      tokenExpiresAt: (Number(longData.expires_in || exchangeData.expires_in || 0) > 0)
        ? new Date(Date.now() + Number(longData.expires_in || exchangeData.expires_in) * 1000).toISOString() : "",
      connectedAt: new Date().toISOString(),
      tokenType: "user_access_token"
    };
    await sheetsCall({ action: "upsert", collection: "settings", id: record._id, record });
  }
  let stored = 0;
  for (const page of pages) {
    if (!page.id || !page.access_token) continue;
    let webhookSubscribed = false;
    try {
      const subUrl = new URL("https://graph.facebook.com/" + GRAPH + "/" + encodeURIComponent(page.id) + "/subscribed_apps");
      subUrl.searchParams.set("subscribed_fields", "leadgen");
      subUrl.searchParams.set("access_token", page.access_token);
      subUrl.searchParams.set("appsecret_proof", appSecretProof(page.access_token));
      const sub = await fetch(subUrl, { method: "POST", signal: AbortSignal.timeout(15000) });
      const subData = await sub.json();
      webhookSubscribed = sub.ok && subData.success === true;
    } catch (_) {}
    const record = {
      _id: "meta_" + String(payload.projectId) + "_" + String(page.id),
      projectId: String(payload.projectId),
      wixMemberId: String(payload.memberId),
      wixEmail: String(payload.email).toLowerCase(),
      provider: "facebook",
      pageId: String(page.id),
      pageName: String(page.name || "Facebook Page"),
      pageTasks: Array.isArray(page.tasks) ? page.tasks : [],
      encryptedPageToken: seal(page.access_token),
      webhookSubscribed,
      grantedPermissions: granted,
      leadRetrievalGranted: granted.includes("leads_retrieval"),
      connectedAt: new Date().toISOString(),
      tokenType: "page_access_token"
    };
    await sheetsCall({ action: "upsert", collection: "settings", id: record._id, record });
    stored++;
  }
  if (!adAccounts.length && !stored) return fail("No Ad Accounts or Facebook Pages were available to this login. Grant ads_read and select the correct business assets in Meta Login for Business.");
  return redirect(res, { meta_connected: "1", meta_pages: String(stored), meta_ad_accounts: String(adAccounts.length) }, callback);
}
module.exports = async function handler(req, res) {
  const url = new URL(req.url || "/", "https://vistaar.local");
  try {
    if (req.method === "POST" && url.searchParams.get("action") === "start") return await start(req, res);
    if (req.method === "GET" && url.searchParams.has("code") || req.method === "GET" && url.searchParams.has("error")) return await callback(req, res, url);
    if (req.method === "GET") return send(res, 200, { application: "Vistaar CRM Meta OAuth", status: "online", callback: callbackFor(req) });
    res.setHeader("Allow", "GET, POST");
    return send(res, 405, { success: false, error: "Method not allowed." });
  } catch (error) {
    return send(res, Number(error.status) || 502, { success: false, error: error.message || "Meta connection failed." });
  }
};

module.exports.config = { api: { bodyParser: false } };
