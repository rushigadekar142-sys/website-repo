const crypto = require("crypto");
const GRAPH = process.env.META_GRAPH_API_VERSION || "v23.0";
const WIX_MEMBER_URL = "https://www.wixapis.com/members/v1/members/my?fieldSet=FULL";

function send(res, status, payload) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(payload));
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
  const response = await fetch(WIX_MEMBER_URL, { headers: { Authorization: token }, signal: AbortSignal.timeout(12000) });
  if (!response.ok) return null;
  const data = await response.json();
  const member = data?.member;
  if (!member?.id || !member?.loginEmail || ["PENDING", "BLOCKED", "REJECTED"].includes(String(member.status || "").toUpperCase())) return null;
  return { id: member.id, email: member.loginEmail };
}
function appSecretProof(token) {
  return crypto.createHmac("sha256", process.env.META_APP_SECRET).update(String(token)).digest("hex");
}
async function graphGet(url, token) {
  url.searchParams.set("access_token", token);
  url.searchParams.set("appsecret_proof", appSecretProof(token));
  const response = await fetch(url, { signal: AbortSignal.timeout(25000) });
  const data = await response.json();
  return { response, data };
}
async function authorizeProject(projectId, email) {
  if (!projectId) throw new Error("Select a Vistaar project.");
  const project = await sheetsCall({ action: "get", collection: "projects", id: projectId });
  const normalized = String(email || "").trim().toLowerCase();
  const share = (Array.isArray(project?.memberEmails) ? project.memberEmails : [])
    .find(value => String(value).split("::")[0].trim().toLowerCase() === normalized);
  const role = String(project?.createdBy || "").trim().toLowerCase() === normalized
    ? "owner" : (String(share || "").split("::")[1] || "viewer").toLowerCase();
  // Ads Manager is read-only: any project member may view its connected
  // account and insights. Only the OAuth start endpoint requires editor rights.
  if (!project || !["owner", "editor", "viewer"].includes(role) || /paused|suspended|archived/i.test(String(project.status || ""))) {
    const error = new Error("You do not have access to this Vistaar project.");
    error.status = 403;
    throw error;
  }
}
function open(value) {
  const key = Buffer.from(process.env.META_TOKEN_ENCRYPTION_KEY || "", "hex");
  if (key.length !== 32) throw new Error("Meta token encryption is not configured.");
  const [iv, tag, encrypted] = String(value || "").split(".");
  if (!iv || !tag || !encrypted) throw new Error("Stored Meta Ad Account token is invalid.");
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(encrypted, "base64url")), decipher.final()]).toString("utf8");
}
module.exports = async function handler(req, res) {
  try {
    if (req.method !== "GET") { res.setHeader("Allow", "GET"); return send(res, 405, { success: false, error: "Method not allowed." }); }
    const member = await authenticate(req);
    if (!member) return send(res, 401, { success: false, error: "Sign in to Vistaar CRM again." });
    const url = new URL(req.url || "/", "https://vistaar.local");
    const projectId = String(url.searchParams.get("projectId") || "");
    const accountId = String(url.searchParams.get("accountId") || "");
    const datePreset = String(url.searchParams.get("datePreset") || "last_30d");
    await authorizeProject(projectId, member.email);
    if (url.searchParams.get("action") === "accounts") {
      const rows = [];
      for (let offset = 0; offset < 10000; offset += 500) {
        const listed = await sheetsCall({ action: "list", collection: "settings", limit: 500, offset });
        const batch = Array.isArray(listed) ? listed : Array.isArray(listed?.items) ? listed.items : Array.isArray(listed?.records) ? listed.records : [];
        rows.push(...batch);
        if (batch.length < 500) break;
      }
      const accounts = rows.filter(row => row && row.provider === "facebook_ads" && String(row.projectId) === projectId)
        .map(row => ({ id: row.adAccountId, name: row.adAccountName, currency: row.currency || "", timezoneName: row.timezoneName || "", accountStatus: row.accountStatus }))
        .filter(row => row.id);
      return send(res, 200, { success: true, accounts });
    }
    if (!/^act_?\d+$/.test(accountId)) return send(res, 400, { success: false, error: "A valid Ad Account ID is required." });
    if (!["today", "yesterday", "last_7d", "last_14d", "last_30d", "this_month", "last_month"].includes(datePreset)) return send(res, 400, { success: false, error: "Invalid date range." });
    const id = "meta_ads_" + projectId + "_" + accountId.replace(/^act_/, "");
    const connection = await sheetsCall({ action: "get", collection: "settings", id });
    if (!connection || connection.provider !== "facebook_ads") {
      return send(res, 404, { success: false, error: "This Ad Account is not connected to this project. Reconnect Meta with ads_read access." });
    }
    if (connection.tokenExpiresAt && Date.parse(connection.tokenExpiresAt) <= Date.now()) {
      return send(res, 401, { success: false, error: "The saved Meta connection has expired. Reconnect Meta to continue reading campaign data." });
    }
    const token = open(connection.encryptedUserToken);
    const fields = "id,name,objective,status,effective_status,daily_budget,lifetime_budget,start_time,stop_time,created_time,updated_time";
    let nextCampaignUrl = new URL("https://graph.facebook.com/" + GRAPH + "/" + accountId + "/campaigns");
    nextCampaignUrl.searchParams.set("fields", fields);
    nextCampaignUrl.searchParams.set("limit", "100");
    const campaigns = [];
    let campaignPages = 0;
    let hasMoreCampaigns = false;
    while (nextCampaignUrl && campaignPages < 5) {
      const { response, data } = await graphGet(nextCampaignUrl, token);
      if (!response.ok || data.error) {
        const detail = data.error?.message || "Meta Marketing API request failed.";
        return send(res, 502, { success: false, error: detail, metaErrorCode: data.error?.code || null, metaErrorSubcode: data.error?.error_subcode || null });
      }
      campaigns.push(...(Array.isArray(data.data) ? data.data : []));
      campaignPages++;
      nextCampaignUrl = data.paging?.next ? new URL(data.paging.next) : null;
    }
    hasMoreCampaigns = Boolean(nextCampaignUrl);
    const insightFields = "campaign_id,campaign_name,impressions,reach,frequency,spend,cpm,cpc,ctr,clicks,inline_link_clicks,actions,cost_per_action_type";
    const insightErrors = [];
    const insightsByCampaign = new Map();
    let nextInsightsUrl = new URL("https://graph.facebook.com/" + GRAPH + "/" + accountId + "/insights");
    nextInsightsUrl.searchParams.set("level", "campaign");
    nextInsightsUrl.searchParams.set("date_preset", datePreset);
    nextInsightsUrl.searchParams.set("fields", insightFields);
    nextInsightsUrl.searchParams.set("limit", "500");
    let insightPages = 0;
    let hasMoreInsights = false;
    while (nextInsightsUrl && insightPages < 5) {
      const { response: insightResponse, data: insightData } = await graphGet(nextInsightsUrl, token);
      if (!insightResponse.ok || insightData.error) {
        insightErrors.push(insightData.error?.message || "Campaign insights request failed.");
        break;
      }
      for (const insight of Array.isArray(insightData.data) ? insightData.data : []) {
        if (insight.campaign_id) insightsByCampaign.set(String(insight.campaign_id), insight);
      }
      insightPages++;
      nextInsightsUrl = insightData.paging?.next ? new URL(insightData.paging.next) : null;
    }
    hasMoreInsights = Boolean(nextInsightsUrl);
    for (const campaign of campaigns) {
      const insight = insightsByCampaign.get(String(campaign.id));
      campaign.insights = { data: insight ? [insight] : [] };
    }
    if (campaigns.length && insightErrors.length && insightsByCampaign.size === 0) {
      return send(res, 502, { success: false, error: insightErrors[0] });
    }
    let summary = null;
    try {
      const summaryUrl = new URL("https://graph.facebook.com/" + GRAPH + "/" + accountId + "/insights");
      summaryUrl.searchParams.set("date_preset", datePreset);
      summaryUrl.searchParams.set("fields", "impressions,reach,frequency,spend,cpm,cpc,ctr,clicks,inline_link_clicks,actions,cost_per_action_type");
      summaryUrl.searchParams.set("limit", "1");
      const { response: summaryResponse, data: summaryData } = await graphGet(summaryUrl, token);
      if (summaryResponse.ok && !summaryData.error && Array.isArray(summaryData.data)) summary = summaryData.data[0] || null;
      else if (summaryData.error?.message) insightErrors.push(summaryData.error.message);
    } catch (error) {
      insightErrors.push(error.message || "Account summary insights request failed.");
    }
    return send(res, 200, {
      success: true,
      account: { id: connection.adAccountId, name: connection.adAccountName, currency: connection.currency, timezoneName: connection.timezoneName },
      datePreset,
      summary,
      campaigns,
      warnings: [
        ...(insightErrors.length ? ["Campaign insights could not be fully loaded: " + insightErrors[0]] : []),
        ...(hasMoreInsights ? ["Campaign insights are capped at 2,500 rows for this request."] : []),
        ...(hasMoreCampaigns ? ["Campaign list is capped at 500 rows for this request."] : [])
      ],
      paging: { next: hasMoreCampaigns }
    });
  } catch (error) {
    return send(res, Number(error.status) || 502, { success: false, error: error.message || "Could not load Meta campaigns." });
  }
};
