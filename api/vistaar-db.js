/**
 * Vistaar CRM — authenticated Google Sheets data API.
 * Wix remains the identity provider. Every request validates the Wix member
 * access token with Wix before reading or changing CRM records in Sheets.
 */
const COLLECTIONS = new Set(["leads","contacts","projects","tasks","campaigns","activities","followups","team","settings"]);
const WIX_MEMBER_URL = "https://www.wixapis.com/members/v1/members/my?fieldSet=FULL";
const MAX_BODY_BYTES = 1024 * 1024;

function send(res, status, payload) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(payload));
}
function unwrapData(result) {
  if (result && Object.prototype.hasOwnProperty.call(result, "data")) return result.data;
  return result;
}
function normalizeRows(value) {
  if (Array.isArray(value)) return value;
  if (Array.isArray(value?.items)) return value.items;
  if (Array.isArray(value?.records)) return value.records;
  return [];
}
async function sheetsCall(payload) {
  const endpoint = process.env.VISTAAR_SHEETS_API_URL;
  const secret = process.env.VISTAAR_SHEETS_API_SECRET;
  if (!endpoint || !secret) throw new Error("Google Sheets is not configured.");
  const upstream = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ ...payload, token: secret }),
    redirect: "follow",
    signal: AbortSignal.timeout(25000)
  });
  const raw = await upstream.text();
  let result;
  try { result = JSON.parse(raw); }
  catch { throw new Error("Google Sheets returned an invalid response."); }
  if (!upstream.ok || result.success !== true) {
    const error = new Error(result.error || "Google Sheets request failed.");
    error.status = upstream.ok ? 400 : 502;
    throw error;
  }
  return result;
}
async function listAll(collection) {
  const all = [];
  const pageSize = 500;
  for (let offset = 0; offset < 20000; offset += pageSize) {
    const result = await sheetsCall({ action: "list", collection, limit: pageSize, offset });
    const rows = normalizeRows(unwrapData(result));
    all.push(...rows);
    if (rows.length < pageSize) return all;
  }
  throw new Error("Collection exceeds the safe read limit.");
}
async function getRecord(collection, id) {
  try {
    const result = await sheetsCall({ action: "get", collection, id });
    return unwrapData(result) || null;
  } catch (error) {
    if (error.status === 404 || /not found/i.test(error.message)) return null;
    throw error;
  }
}
function roleFor(project, email) {
  const normalized = String(email || "").trim().toLowerCase();
  if (!project || !normalized) return "none";
  if (String(project.createdBy || "").trim().toLowerCase() === normalized) return "owner";
  const shares = Array.isArray(project.memberEmails) ? project.memberEmails : [];
  const entry = shares.find(value => String(value).split("::")[0].trim().toLowerCase() === normalized);
  return entry ? (String(entry).split("::")[1] || "viewer").toLowerCase() : "none";
}
async function authorizeProject(projectId, email, edit = false, collection = "", deleting = false) {
  if (!projectId) {
    const error = new Error("A project is required for this CRM record.");
    error.status = 400;
    throw error;
  }
  const project = await getRecord("projects", projectId);
  const role = roleFor(project, email);
  if (!project || role === "none" || /paused|suspended|archived/i.test(String(project.status || ""))) {
    const error = new Error("You do not have access to this project.");
    error.status = 403;
    throw error;
  }
  const privileged = ["owner","editor","manager","client-admin","super-admin"].includes(role);
  const employeeAccess = role === "employee" && ["contacts","activities","followups","tasks","campaigns"].includes(collection) && !deleting;
  const clientStaffAccess = role === "client-staff" && ["contacts","activities","followups"].includes(collection) && !deleting;
  if (edit && !privileged && !employeeAccess && !clientStaffAccess) {
    const error = new Error("Your workspace role does not permit this change.");
    error.status = 403;
    throw error;
  }
  return { project, role };
}
async function authenticate(req) {
  const header = String(req.headers.authorization || "");
  const token = header.replace(/^Bearer\s+/i, "").trim();
  if (!token) return null;
  const response = await fetch(WIX_MEMBER_URL, {
    method: "GET",
    headers: { Authorization: token },
    signal: AbortSignal.timeout(12000)
  });
  if (!response.ok) return null;
  const data = await response.json();
  const member = data?.member;
  if (!member?.id || !member?.loginEmail) return null;
  if (["PENDING","BLOCKED","REJECTED"].includes(String(member.status || "").toUpperCase())) return null;
  return { id: member.id, email: member.loginEmail };
}
module.exports = async function handler(req, res) {
  if (req.method === "GET") {
    const url = new URL(req.url || "/", "https://vistaar.local");
    if (url.searchParams.get("check") === "1") {
      try {
        await sheetsCall({ action: "ping" });
        return send(res, 200, { application: "Vistaar CRM Sheets API", status: "connected", auth: "Wix member token required for CRM data" });
      } catch (error) {
        return send(res, 502, { application: "Vistaar CRM Sheets API", status: "disconnected", error: error.message });
      }
    }
    return send(res, 200, { application: "Vistaar CRM Sheets API", status: "online" });
  }
  if (req.method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    return send(res, 405, { success: false, error: "Method not allowed." });
  }

  let raw = "";
  try {
    for await (const chunk of req) {
      raw += chunk.toString("utf8");
      if (Buffer.byteLength(raw, "utf8") > MAX_BODY_BYTES) return send(res, 413, { success: false, error: "Request is too large." });
    }
    const input = JSON.parse(raw || "{}");
    const collection = String(input.collection || "").toLowerCase();
    const action = String(input.action || "").toLowerCase();
    if (!COLLECTIONS.has(collection) || !["list","get","upsert","delete"].includes(action)) {
      return send(res, 400, { success: false, error: "Unsupported database operation." });
    }

    const member = await authenticate(req);
    if (!member) return send(res, 401, { success: false, error: "Your Wix member session is invalid or expired. Sign in again." });

    if (action === "list") {
      const rows = await listAll(collection);
      let visible = rows;
      if (collection === "projects") {
        visible = rows.filter(project => roleFor(project, member.email) !== "none");
      } else if (collection !== "settings") {
        const projects = await listAll("projects");
        const allowed = new Set(projects.filter(project => roleFor(project, member.email) !== "none" && !/paused|suspended|archived/i.test(String(project.status || ""))).map(project => project._id));
        visible = rows.filter(record => allowed.has(record.projectId));
      } else {
        visible = [];
      }
      const total = visible.length;
      const limit = Math.max(1, Math.min(200, Number(input.limit) || 100));
      const offset = Math.max(0, Number(input.offset) || 0);
      return send(res, 200, { success: true, data: visible.slice(offset, offset + limit), total, hasNext: offset + limit < total });
    }

    const id = String(input.id || input.record?._id || "");
    if (action === "get" || action === "delete") {
      if (!id) return send(res, 400, { success: false, error: "Record ID is required." });
      const record = await getRecord(collection, id);
      if (!record) return send(res, 404, { success: false, error: "Record not found." });
      if (collection === "projects") {
        const role = roleFor(record, member.email);
        if (role === "none") return send(res, 403, { success: false, error: "You do not have access to this project." });
        if (action === "delete" && role !== "owner") return send(res, 403, { success: false, error: "Only the project owner can delete a project." });
      } else {
        await authorizeProject(record.projectId, member.email, action === "delete", collection, action === "delete");
      }
      if (action === "get") return send(res, 200, { success: true, data: record });
      const result = await sheetsCall({ action: "delete", collection, id });
      return send(res, 200, { success: true, data: unwrapData(result) });
    }

    if (action === "upsert") {
      const record = input.record && typeof input.record === "object" ? { ...input.record } : null;
      if (!record) return send(res, 400, { success: false, error: "A record object is required." });
      const recordId = String(input.id || record._id || "");
      if (collection === "projects") {
        if (recordId) {
          const existing = await getRecord("projects", recordId);
          if (existing && roleFor(existing, member.email) !== "owner") return send(res, 403, { success: false, error: "Only the project owner can change project settings or sharing." });
          if (existing) record.createdBy = existing.createdBy;
          else record.createdBy = member.email;
        } else {
          record.createdBy = member.email;
        }
      } else {
        const existing = recordId ? await getRecord(collection, recordId) : null;
        if (existing && String(existing.projectId || "") !== String(record.projectId || "")) {
          return send(res, 403, { success: false, error: "A CRM record cannot be moved between projects." });
        }
        await authorizeProject(existing?.projectId || record.projectId, member.email, true, collection, false);
      }
      const stableId = recordId || record._id || (typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : "vs_" + Date.now() + "_" + Math.random().toString(36).slice(2));
      record._id = stableId;
      const result = await sheetsCall({ action: "upsert", collection, id: stableId, record });
      return send(res, 200, { success: true, data: unwrapData(result) || record });
    }
    return send(res, 400, { success: false, error: "Unsupported database operation." });
  } catch (error) {
    const status = Number(error.status) || (error.name === "TimeoutError" ? 504 : 400);
    return send(res, status, { success: false, error: error.message || "Database request failed." });
  }
};
