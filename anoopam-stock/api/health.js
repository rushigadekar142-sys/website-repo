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

function summarizeList(data) {
  if (Array.isArray(data)) return { shape: "array", count: data.length };
  if (Array.isArray(data?.items)) {
    const total = Number(data.total);
    return { shape: "items", count: Number.isFinite(total) ? total : data.items.length };
  }
  if (Array.isArray(data?.records)) {
    return {
      count: Number(data.total) || data.records.length,
      pageSize: Number(data.pageSize) || data.records.length,
      totalPages: Number(data.totalPages) || 1
    };
  }
  if (Array.isArray(data?.results)) return { shape: "results", count: data.results.length };
  return {
    shape: data === null ? "null" : typeof data,
    keys: data && typeof data === "object" ? Object.keys(data).slice(0, 20) : []
  };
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
      try {
        const first = await callAppsScript(scriptUrl, token, {
          action: "collection.list",
          collection,
          page: 1,
          pageSize: 500
        });
        const firstRecords = Array.isArray(first?.records) ? first.records : [];
        const total = Number(first?.total) || firstRecords.length;
        const totalPages = Math.max(1, Number(first?.totalPages) ||
          Math.ceil(total / (Number(first?.pageSize) || 500)));
        const rest = await Promise.all(
          Array.from({ length: totalPages - 1 }, (_, index) => index + 2)
            .map(async page => {
              const next = await callAppsScript(scriptUrl, token, {
                action: "collection.list",
                collection,
                page,
                pageSize: 500
              });
              if (!Array.isArray(next?.records)) throw new Error("Invalid page " + page);
              return next.records;
            })
        );
        const loaded = firstRecords.length + rest.reduce((sum, records) => sum + records.length, 0);
        return [collection, { total, loaded, totalPages, complete: loaded === total }];
      } catch (error) {
        return [collection, { error: error?.message || "List failed" }];
      }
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
