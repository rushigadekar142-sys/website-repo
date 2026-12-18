/**
 * Browser adapter for Vistaar CRM's Google Sheets API.
 * Wix remains the identity provider; the member access token is sent to the
 * server only for verification and is never sent to Google Apps Script.
 */
import { accessToken } from "../wix/client.js";

const COLLECTIONS = {
  EkdantProjects: "projects",
  EkdantContacts: "contacts",
  EkdantActivity: "activities",
  EkdantTasks: "tasks",
  EkdantCampaigns: "campaigns",
  projects: "projects",
  contacts: "contacts",
  activity: "activities",
  activities: "activities",
  tasks: "tasks",
  campaigns: "campaigns",
  followups: "followups",
  team: "team",
  settings: "settings",
  leads: "leads"
};
function collectionName(value) {
  const name = COLLECTIONS[String(value || "")];
  if (!name) throw new Error("Unknown Vistaar CRM collection: " + value);
  return name;
}
async function requestEnvelope(action, collection, extra = {}) {
  const token = await accessToken();
  const response = await fetch("/api/vistaar-db", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + token
    },
    body: JSON.stringify({ action, collection: collectionName(collection), ...extra })
  });
  let result;
  try { result = await response.json(); }
  catch { throw new Error("Vistaar CRM returned an invalid server response."); }
  if (!response.ok || result.success !== true) throw new Error(result.error || "Vistaar CRM database request failed.");
  return result;
}
async function request(action, collection, extra = {}) {
  return (await requestEnvelope(action, collection, extra)).data;
}
export async function queryItems(collectionId, query = {}) {
  const limit = Math.max(1, Math.min(200, Number(query.limit) || 100));
  const skip = Math.max(0, Number(query.skip) || 0);
  const result = await requestEnvelope("list", collectionId, { limit, offset: skip });
  return {
    items: Array.isArray(result.data) ? result.data : [],
    hasNext: Boolean(result.hasNext),
    total: Number(result.total) || 0
  };
}
export async function getItemById(collectionId, itemId) {
  return request("get", collectionId, { id: itemId });
}
export async function insertItem(collectionId, data) {
  const record = { ...data, _id: data?._id || crypto.randomUUID() };
  const result = await request("upsert", collectionId, { id: record._id, record });
  return { ...record, _id: result?.id || record._id, updated_at: result?.updated_at };
}
export async function updateItem(collectionId, item) {
  if (!item?._id) throw new Error("A record ID is required.");
  const result = await request("upsert", collectionId, { id: item._id, record: item });
  return { ...item, updated_at: result?.updated_at };
}
export async function patchItemFields(collectionId, itemId, fields) {
  const current = await getItemById(collectionId, itemId);
  if (!current) throw new Error("Record not found.");
  const updated = { ...current, ...fields, _id: itemId };
  const result = await request("upsert", collectionId, { id: itemId, record: updated });
  return { ...updated, updated_at: result?.updated_at };
}
export async function removeItem(collectionId, itemId) {
  return request("delete", collectionId, { id: itemId });
}
