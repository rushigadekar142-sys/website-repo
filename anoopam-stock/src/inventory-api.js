let authHeaderProvider = async () => null;
export function configureInventoryAuth(provider) { authHeaderProvider = typeof provider === "function" ? provider : async () => null; }
const ENDPOINT = "/api/inventory";
const ERROR_LOG_KEY = "anoopam-stock-error-log-v1";
function recordClientError(action, error) {
  try {
    const existing = JSON.parse(localStorage.getItem(ERROR_LOG_KEY) || "[]");
    existing.unshift({id:String(Date.now())+"-"+Math.random().toString(36).slice(2,8),time:new Date().toISOString(),action,message:String(error?.message||error||"Unknown error").slice(0,500),online:typeof navigator==="undefined"?true:navigator.onLine});
    localStorage.setItem(ERROR_LOG_KEY,JSON.stringify(existing.slice(0,50)));
    if (typeof window !== "undefined") window.dispatchEvent(new Event("anoopam:error-log-updated"));
  } catch {}
}
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function request(action, data = {}) {
  const readOnly = action === "collection.list";
  const attempts = readOnly ? 3 : 1;
  let lastError;
  for (let attempt=0;attempt<attempts;attempt++) {
    try {
      const authHeader=await authHeaderProvider();
      const controller=new AbortController();
      const timeout=setTimeout(()=>controller.abort(),25000);
      let response;
      try { response=await fetch(ENDPOINT,{method:"POST",headers:{"Content-Type":"application/json",...(authHeader?{Authorization:authHeader}:{})},credentials:"same-origin",cache:"no-store",signal:controller.signal,body:JSON.stringify({action,data})}); }
      catch(error) { if(error?.name==="AbortError"){const timeoutError=new Error("Inventory request timed out after 25 seconds. The server may still have processed the write; verify the record before retrying.");timeoutError.name="TimeoutError";throw timeoutError;} throw error; }
      finally { clearTimeout(timeout); }
      let result;
      try { result=await response.json(); } catch { throw new Error("Inventory server returned an unreadable response (HTTP "+response.status+")."); }
      if(!response.ok||!result.success){const error=new Error(result.error||result.data?.error||"Inventory request failed");error.status=response.status;throw error;}
      return result.data;
    } catch(error) {
      lastError=error;
      const status=Number(error?.status||0),retryable=!status||status>=500||status===408||status===429;
      if(!readOnly||!retryable||attempt===attempts-1)break;
      await wait(attempt===0?500:1200);
    }
  }
  recordClientError(action,lastError);
  throw lastError||new Error("Inventory request failed");
}
export const inventoryAPI = {
  list: collection => request("collection.list",{collection}),
  create: (collection,record) => request("collection.create",{collection,record}),
  update: (collection,record) => request("collection.update",{collection,record}),
  remove: (collection,id) => request("collection.delete",{collection,id}),
  bulkSave: (collection,records) => request("collection.bulkSave",{collection,records})
};
