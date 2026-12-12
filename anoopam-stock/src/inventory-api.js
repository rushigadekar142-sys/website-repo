let authHeaderProvider = async () => null;

export function configureInventoryAuth(provider) {
  authHeaderProvider = typeof provider === "function"
    ? provider
    : async () => null;
}

const ENDPOINT = "/api/inventory";

async function request(action, data = {}) {
  const authHeader = await authHeaderProvider();
  const response = await fetch(ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(authHeader ? { Authorization: authHeader } : {})
    },
    credentials: "same-origin",
    cache: "no-store",
    body: JSON.stringify({ action, data })
  });

  const result = await response.json();
  if (!response.ok || !result.success) {
    throw new Error(result.error || result.data?.error || "Inventory request failed");
  }
  return result.data;
}

export const inventoryAPI = {
  list: collection => request("collection.list", { collection }),
  create: (collection, record) => request("collection.create", { collection, record }),
  update: (collection, record) => request("collection.update", { collection, record }),
  remove: (collection, id) => request("collection.delete", { collection, id }),
  bulkSave: (collection, records) => request("collection.bulkSave", { collection, records })
};
