// Read-only operational health check for Anoopam Stock.
// Exposes only connection state and record counts; never returns inventory rows.
const COLLECTIONS = [
  "Products",
  "Categories",
  "Suppliers",
  "StockBatches",
  "StockMovements",
  "StockImportAudit"
];

async function callAppsScript(scriptUrl, token, request) {
  const response = await fetch(scriptUrl, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    redirect: "follow",
    cache: "no-store",
    body: JSON.stringify({ token, ...request })
  });
  const raw = await response.text();
  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    throw new Error("Apps Script returned a non-JSON response (HTTP " + response.status + ").");
  }
  if (!response.ok || !payload.success) {
    throw new Error(payload.error || "Apps Script request failed (HTTP " + response.status + ").");
  }
  return payload.data;
}

function countFromList(data) {
  if (Array.isArray(data)) return data.length;
  if (Array.isArray(data?.items)) {
    const total = Number(data.total);
    return Number.isFinite(total) ? total : data.items.length;
  }
  throw new Error("Unexpected list response from Google Sheets.");
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") {
    return res.status(405).json({ success: false, error: "Method not allowed" });
  }

  try {
    const scriptUrl = process.env.GOOGLE_APPS_SCRIPT_URL;
    const token = process.env.INVENTORY_API_SECRET;
    if (!scriptUrl || !token) {
      return res.status(503).json({ success: false, error: "Inventory backend is not configured." });
    }

    const health = await callAppsScript(scriptUrl, token, { action: "health" });
    const results = await Promise.all(COLLECTIONS.map(async collection => {
      const data = await callAppsScript(scriptUrl, token, {
        action: "list",
        collection,
        limit: 5000,
        offset: 0
      });
      return [collection, countFromList(data)];
    }));

    return res.status(200).json({
      success: true,
      service: "Anoopam Stock",
      backend: "Google Apps Script",
      database: "online",
      apiVersion: health?.version || "2.0",
      collections: Object.fromEntries(results)
    });
  } catch (error) {
    return res.status(502).json({
      success: false,
      service: "Anoopam Stock",
      database: "unavailable",
      error: error?.message || "Inventory health check failed."
    });
  }
}
