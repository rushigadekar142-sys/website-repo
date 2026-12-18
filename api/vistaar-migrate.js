/**
 * TEMPORARY, one-time Vistaar migration runner.
 * Protected by VISTAAR_MIGRATION_SECRET and intended for a Preview deployment only.
 * It reads Wix CMS with a public visitor token and upserts stable Wix IDs into Sheets.
 * Existing target IDs are skipped; Wix is never changed.
 */
const CLIENT_ID = "5f4e3f32-82a7-4bb1-9b51-4d3f893abf61";
const WIX_BASE = "https://www.wixapis.com";
const WIX_COLLECTIONS = {
  projects: "EkdantProjects",
  contacts: "EkdantContacts",
  activities: "EkdantActivity",
  tasks: "EkdantTasks",
  campaigns: "EkdantCampaigns"
};
function send(res, status, data) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(data));
}
async function wixToken() {
  const response = await fetch(WIX_BASE + "/oauth2/token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ clientId: CLIENT_ID, grantType: "anonymous" })
  });
  const data = await response.json();
  if (!response.ok || !data.access_token) throw new Error("Wix visitor token could not be created: " + (data.error_description || data.error || response.status));
  return data.access_token;
}
async function wixPage(token, collection, offset, limit) {
  const response = await fetch(WIX_BASE + "/wix-data/v2/items/query", {
    method: "POST",
    headers: { Authorization: token, "Content-Type": "application/json" },
    body: JSON.stringify({
      dataCollectionId: collection,
      query: { paging: { limit, offset } },
      returnTotalCount: true
    })
  });
  const data = await response.json();
  if (!response.ok) throw new Error("Wix read failed for " + collection + " (" + response.status + "): " + (data.message || JSON.stringify(data).slice(0,300)));
  return { rows: (data.dataItems || []).map(item => item.data || {}), total: Number(data.pagingMetadata?.total) || 0 };
}
async function sheetsCall(payload) {
  const response = await fetch(process.env.VISTAAR_SHEETS_API_URL, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ ...payload, token: process.env.VISTAAR_SHEETS_API_SECRET }),
    redirect: "follow",
    signal: AbortSignal.timeout(25000)
  });
  const raw = await response.text();
  let data;
  try { data = JSON.parse(raw); } catch { throw new Error("Apps Script returned an invalid response."); }
  if (!response.ok || data.success !== true) throw new Error(data.error || "Sheets write failed.");
  return data.data;
}
async function targetIds(collection) {
  const ids = new Set();
  const pageSize = 500;
  for (let offset = 0; offset < 20000; offset += pageSize) {
    const data = await sheetsCall({ action: "list", collection, limit: pageSize, offset });
    const rows = Array.isArray(data) ? data : (data?.items || []);
    for (const row of rows) if (row?._id) ids.add(String(row._id));
    if (rows.length < pageSize) break;
  }
  return ids;
}
module.exports = async function handler(req, res) {
  if (req.method !== "GET") return send(res, 405, { success: false, error: "GET only." });
  const url = new URL(req.url || "/", "https://vistaar.local");
  const expected = process.env.VISTAAR_MIGRATION_SECRET || process.env.VISTAAR_SHEETS_API_SECRET;
  if (!expected || url.searchParams.get("key") !== expected) return send(res, 401, { success: false, error: "Unauthorized migration request." });
  if (!process.env.VISTAAR_SHEETS_API_URL || !process.env.VISTAAR_SHEETS_API_SECRET) return send(res, 503, { success: false, error: "Sheets is not configured." });

  try {
    const action = url.searchParams.get("action") || "inspect";
    const token = await wixToken();
    const collections = Object.keys(WIX_COLLECTIONS);
    if (action === "inspect") {
      const output = [];
      for (const name of collections) {
        const [source, ids] = await Promise.all([
          wixPage(token, WIX_COLLECTIONS[name], 0, 1),
          targetIds(name)
        ]);
        output.push({ collection: name, wixTotal: source.total, sheetsExistingIds: ids.size });
      }
      return send(res, 200, { success: true, mode: "read-only-inspect", collections: output });
    }
    if (action !== "import") return send(res, 400, { success: false, error: "Use action=inspect or action=import." });

    const name = String(url.searchParams.get("collection") || "");
    if (!Object.prototype.hasOwnProperty.call(WIX_COLLECTIONS, name)) return send(res, 400, { success: false, error: "Unknown collection." });
    const offset = Math.max(0, Number(url.searchParams.get("offset")) || 0);
    const limit = Math.max(1, Math.min(50, Number(url.searchParams.get("limit")) || 50));
    const [page, ids] = await Promise.all([
      wixPage(token, WIX_COLLECTIONS[name], offset, limit),
      targetIds(name)
    ]);
    const pending = page.rows.filter(row => row?._id && !ids.has(String(row._id)));
    let cursor = 0, imported = 0, failed = [];
    const workers = Array.from({ length: 8 }, async () => {
      while (cursor < pending.length) {
        const row = pending[cursor++];
        try {
          await sheetsCall({ action: "upsert", collection: name, id: String(row._id), record: row });
          imported++;
        } catch (error) {
          failed.push({ id: row._id, error: error.message });
        }
      }
    });
    await Promise.all(workers);
    return send(res, 200, {
      success: failed.length === 0,
      collection: name,
      sourceTotal: page.total,
      offset,
      fetched: page.rows.length,
      imported,
      skippedExisting: page.rows.length - pending.length,
      failed,
      nextOffset: offset + page.rows.length < page.total ? offset + page.rows.length : null
    });
  } catch (error) {
    return send(res, 502, { success: false, error: error.message || "Migration failed." });
  }
};
