// Vercel serverless function for Anoopam Stock.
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

function getAuthorizationHeader(req) {
  const value = req.headers.authorization || req.headers.Authorization;
  if (!value) return "";
  return String(value).replace(/^Bearer\s+/i, "").trim();
}

async function verifyWixMember(req) {
  const authorization = getAuthorizationHeader(req);
  if (!authorization) {
    const error = new Error("Please sign in with your authorized Wix member account.");
    error.statusCode = 401;
    throw error;
  }

  const response = await fetch(
    "https://www.wixapis.com/members/v1/members/my?fieldsets=FULL",
    {
      method: "GET",
      headers: {
        Authorization: authorization,
        "wix-site-id": "6d70170c-a79e-44b2-a630-df6d969c9207",
        Accept: "application/json"
      },
      cache: "no-store"
    }
  );

  if (!response.ok) {
    const error = new Error("Wix rejected the member access token (HTTP " + response.status + "). Sign out and sign in again. If this continues, verify the Wix OAuth client and site permissions.");
    error.statusCode = 401;
    throw error;
  }

  const payload = await response.json();
  const member = payload.member || {};
  const emails = Array.isArray(member.contact?.emails)
    ? member.contact.emails.map(item => typeof item === "string" ? item : item?.email)
    : [];
  const email = String(member.loginEmail || emails.find(Boolean) || "")
    .trim()
    .toLowerCase();

  const configuredAllowedEmails = String(process.env.INVENTORY_ALLOWED_EMAILS || "")
    .split(",")
    .map(value => value.trim().toLowerCase())
    .filter(Boolean);

  // Explicit site administrators granted full inventory access.
  const additionalAdminEmails = ["admin.anoopam@gmail.com"];
  const allowedEmails = [...new Set([...configuredAllowedEmails, ...additionalAdminEmails])];

  if (!email || !allowedEmails.includes(email)) {
    const error = new Error("This Wix member account is not authorized to access Anoopam Stock.");
    error.statusCode = 403;
    throw error;
  }

  return { memberId: member._id || member.id || null, email };
}

async function postAppsScript(scriptUrl, request) {
  const upstream = await fetch(scriptUrl, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    redirect: "follow",
    cache: "no-store",
    body: JSON.stringify(request)
  });
  const raw = await upstream.text();
  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    const contentType = upstream.headers.get("content-type") || "unknown";
    const finalUrl = (() => {
      try {
        const url = new URL(upstream.url || scriptUrl);
        return url.origin + url.pathname;
      } catch {
        return "unavailable";
      }
    })();
    const preview = raw.slice(0, 350)
      .split(String.fromCharCode(10)).join(" ")
      .split(String.fromCharCode(13)).join(" ")
      .split(String.fromCharCode(9)).join(" ")
      .trim();
    const error = new Error(
      "Google Apps Script response was not JSON. HTTP " +
      upstream.status + "; content-type=" + contentType +
      "; final-url=" + finalUrl +
      "; response=" + (preview || "(empty)")
    );
    error.statusCode = 502;
    throw error;
  }
  if (!upstream.ok || !payload.success) {
    const error = new Error(payload.error || "Google Sheets operation failed.");
    error.statusCode = 502;
    throw error;
  }
  return payload;
}

function getPageRecords(data) {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.records)) return data.records;
  if (Array.isArray(data?.items)) return data.items;
  return null;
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

    const member = await verifyWixMember(req);
    const scriptUrl = process.env.GOOGLE_APPS_SCRIPT_URL;
    const secret = process.env.INVENTORY_API_SECRET;

    if (!scriptUrl || !secret) {
      return res.status(503).json({
        success: false,
        error: "Google Sheets API credentials are not configured in Vercel."
      });
    }

    // The live Apps Script contract keeps the collection.* action names,
    // but expects collection and operation fields at the top level (not nested
    // inside data). This matches the deployed v2.0 endpoint.
    const scriptRequest = {
      token: secret,
      action,
      collection: data.collection
    };

    if (action === "collection.list") {
      Object.assign(scriptRequest, {
        filters: data.filters,
        search: data.search,
        sortBy: data.sortBy,
        descending: data.descending,
        limit: data.limit,
        offset: data.offset
      });
    } else if (action === "collection.create") {
      scriptRequest.record = data.record;
    } else if (action === "collection.update") {
      scriptRequest.id = data.id || data.record?._id;
      scriptRequest.record = data.record;
    } else if (action === "collection.delete") {
      scriptRequest.id = data.id;
    } else if (action === "collection.bulkSave") {
      scriptRequest.records = data.records;
    }

    if (!scriptRequest.collection) {
      return res.status(400).json({
        success: false,
        error: "Inventory request is missing its collection."
      });
    }

    let payload;
    if (action === "collection.list") {
      // Apps Script returns paginated { records, total, page, pageSize, totalPages }.
      // Fetch every page here so the React UI receives the complete collection.
      const pageSize = 500;
      const baseRequest = {
        token: secret,
        action,
        collection: data.collection,
        filters: data.filters,
        search: data.search,
        sortBy: data.sortBy,
        descending: data.descending,
        pageSize,
        page: 1
      };

      const first = await postAppsScript(scriptUrl, baseRequest);
      const firstRecords = getPageRecords(first.data);
      if (!firstRecords) {
        const error = new Error("Google Sheets returned an unexpected list response.");
        error.statusCode = 502;
        throw error;
      }

      const totalPages = Array.isArray(first.data)
        ? 1
        : Math.max(
            1,
            Number(first.data?.totalPages) ||
              Math.ceil(
                Number(first.data?.total || firstRecords.length) /
                Number(first.data?.pageSize || pageSize)
              )
          );

      if (totalPages > 100) {
        const error = new Error("Inventory list exceeds the safe pagination limit.");
        error.statusCode = 502;
        throw error;
      }

      const remainingPages = await Promise.all(
        Array.from({ length: totalPages - 1 }, (_, index) => index + 2)
          .map(async page => {
            const result = await postAppsScript(scriptUrl, {
              ...baseRequest,
              page
            });
            const records = getPageRecords(result.data);
            if (!records) {
              throw new Error("Google Sheets returned an invalid page " + page + ".");
            }
            return records;
          })
      );

      payload = {
        ...first,
        data: firstRecords.concat(...remainingPages)
      };
    } else {
      payload = await postAppsScript(scriptUrl, scriptRequest);
    }

    const responseData = payload.data;

    return res.status(200).json({
      ...payload,
      data: responseData,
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
