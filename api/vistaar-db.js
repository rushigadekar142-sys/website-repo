/**
 * Vistaar CRM — Google Sheets server-side bridge.
 *
 * Browser -> /api/vistaar-db -> Apps Script -> Google Sheets
 * Secrets stay in Vercel environment variables and never reach the browser.
 *
 * Required Vercel environment variables:
 *   VISTAAR_SHEETS_API_URL
 *   VISTAAR_SHEETS_API_SECRET
 */

const ALLOWED_COLLECTIONS = new Set([
  "leads", "contacts", "projects", "tasks", "campaigns",
  "activities", "followups", "team", "settings"
]);
const ALLOWED_ACTIONS = new Set(["ping", "list", "get", "upsert", "delete"]);
const MAX_BODY_BYTES = 1024 * 1024;

function send(res, status, payload) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(payload));
}

module.exports = async function handler(req, res) {
  if (req.method === "GET") {
    const endpoint = process.env.VISTAAR_SHEETS_API_URL;
    const secret = process.env.VISTAAR_SHEETS_API_SECRET;
    const configured = Boolean(endpoint && secret);
    const url = new URL(req.url || "/", "https://vistaar.local");

    // A read-only ping verifies the complete Vercel -> Apps Script -> Sheets path.
    // It does not create, update, or delete any CRM record.
    if (url.searchParams.get("check") === "1") {
      if (!configured) {
        return send(res, 503, {
          application: "Vistaar CRM Sheets Bridge",
          status: "awaiting_configuration"
        });
      }
      try {
        const upstream = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({ action: "ping", token: secret }),
          redirect: "follow",
          signal: AbortSignal.timeout(25000)
        });
        const body = await upstream.text();
        let data;
        try { data = JSON.parse(body); } catch {
          return send(res, 502, {
            application: "Vistaar CRM Sheets Bridge",
            status: "invalid_upstream_response"
          });
        }
        if (!upstream.ok || data.success !== true) {
          return send(res, 502, {
            application: "Vistaar CRM Sheets Bridge",
            status: "upstream_error",
            error: data.error || "Apps Script ping failed."
          });
        }
        return send(res, 200, {
          application: "Vistaar CRM Sheets Bridge",
          status: "connected",
          check: "ping_passed"
        });
      } catch (error) {
        return send(res, 502, {
          application: "Vistaar CRM Sheets Bridge",
          status: "upstream_unreachable",
          error: error && error.name === "TimeoutError" ? "Apps Script ping timed out." : "Apps Script connection failed."
        });
      }
    }

    return send(res, configured ? 200 : 503, {
      application: "Vistaar CRM Sheets Bridge",
      status: configured ? "configured" : "awaiting_configuration"
    });
  }

  if (req.method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    return send(res, 405, { success: false, error: "Method not allowed." });
  }

  const endpoint = process.env.VISTAAR_SHEETS_API_URL;
  const secret = process.env.VISTAAR_SHEETS_API_SECRET;

  if (!endpoint || !secret) {
    return send(res, 503, {
      success: false,
      error: "Google Sheets integration is not configured on the server."
    });
  }

  let raw = "";
  try {
    for await (const chunk of req) {
      raw += chunk.toString("utf8");
      if (Buffer.byteLength(raw, "utf8") > MAX_BODY_BYTES) {
        return send(res, 413, { success: false, error: "Request is too large." });
      }
    }

    const input = JSON.parse(raw || "{}");
    const action = String(input.action || "").toLowerCase();
    const collection = String(input.collection || "").toLowerCase();

    if (!ALLOWED_ACTIONS.has(action)) {
      return send(res, 400, { success: false, error: "Unsupported database action." });
    }
    if (action !== "ping" && !ALLOWED_COLLECTIONS.has(collection)) {
      return send(res, 400, { success: false, error: "Invalid database collection." });
    }

    // Never accept a token from the browser. The server injects its private secret.
    const payload = { ...input, action, token: secret };
    delete payload.authToken;
    delete payload.token;

    const upstream = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ ...payload, token: secret }),
      redirect: "follow",
      signal: AbortSignal.timeout(25000)
    });

    const text = await upstream.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      return send(res, 502, {
        success: false,
        error: "The Google Sheets service returned an unreadable response."
      });
    }

    if (!upstream.ok || data.success !== true) {
      return send(res, upstream.ok ? 400 : 502, {
        success: false,
        error: data.error || "Google Sheets request failed."
      });
    }

    return send(res, 200, data);
  } catch (error) {
    const timeout = error && (error.name === "TimeoutError" || error.name === "AbortError");
    return send(res, timeout ? 504 : 400, {
      success: false,
      error: timeout ? "Google Sheets request timed out." : "Invalid request or upstream connection failure."
    });
  }
};
