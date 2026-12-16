import React, { useEffect, useMemo, useState } from "react";
import { inventoryAPI, configureInventoryAuth } from "./inventory-api.js";
import { createClient, OAuthStrategy, EMPTY_TOKENS } from "@wix/sdk";
import logoBase64 from "./logo.webp.b64?raw";

const logoSrc = `data:image/webp;base64,${logoBase64.trim()}`;

const CLIENT_ID = import.meta.env.VITE_WIX_CLIENT_ID;
const SITE_ID = "6d70170c-a79e-44b2-a630-df6d969c9207";
const STORE_KEY = "anoopam-stock-wix-session";
const OAUTH_KEY = "anoopam-stock-wix-oauth";
function readTokens() {
  try { return JSON.parse(localStorage.getItem(STORE_KEY) || "null") || EMPTY_TOKENS; }
  catch { return EMPTY_TOKENS; }
}
const client = CLIENT_ID ? createClient({
  auth: OAuthStrategy({ clientId: CLIENT_ID, siteId: SITE_ID, tokens: readTokens() })
}) : null;

if (client) {
  configureInventoryAuth(async () => {
    const result = await client.auth.getAuthHeaders();
    return result?.headers?.Authorization ||
      result?.headers?.authorization ||
      null;
  });
}
const COLLECTIONS = ["Products", "Categories", "Suppliers", "StockBatches", "StockMovements", "StockImportAudit"];
const money = n => n===undefined||n===null||n===""?"—":new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR",maximumFractionDigits:2}).format(Number(n)||0);
const date = v => v ? new Date(v).toLocaleDateString("en-IN",{day:"2-digit",month:"short",year:"numeric"}) : "—";
const dateTime = v => v ? new Date(v).toLocaleString("en-IN",{day:"2-digit",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit",hour12:true}) : "—";
const localDateString = d => { const x=d instanceof Date?d:new Date(d); return !isNaN(x)?[x.getFullYear(),String(x.getMonth()+1).padStart(2,"0"),String(x.getDate()).padStart(2,"0")].join("-"):""; };
const localDateTimeValue = v => { const d=v?new Date(v):new Date(); return isNaN(d)?"":new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16); };
const today = () => localDateString(new Date());
const esc = s => String(s ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
async function all(collection) { return inventoryAPI.list(collection); }
async function insert(collection,data) { return inventoryAPI.create(collection,data); }
async function patch(collection,item,changes) { return inventoryAPI.update(collection,{...item,...changes}); }
async function remove(collection,id) { return inventoryAPI.remove(collection,id); }
function App(){
 useEffect(()=>{
  let icon=document.querySelector('link[rel~="icon"]');
  if(!icon){icon=document.createElement("link");icon.rel="icon";document.head.appendChild(icon);}
  icon.href=logoSrc;icon.type="image/webp";
  document.title="Anoopam Stock | Inventory Control";
 },[]);
 const [signed,setSigned]=useState(!!client?.auth.loggedIn());
 const [showIntro,setShowIntro]=useState(true),[introKey,setIntroKey]=useState(0);
 const playIntro=()=>{setIntroKey(k=>k+1);setShowIntro(true);};
 useEffect(()=>{if(!showIntro)return;const timer=setTimeout(()=>setShowIntro(false),4800);return()=>clearTimeout(timer);},[showIntro,introKey]);
 const [authMode,setAuthMode]=useState("login"),[email,setEmail]=useState(""),[password,setPassword]=useState(""),[authError,setAuthError]=useState(""),[busy,setBusy]=useState(false);
 const [tab,setTab]=useState("Overview"),[loading,setLoading]=useState(false),[error,setError]=useState("");
 const [products,setProducts]=useState([]),[categories,setCategories]=useState([]),[suppliers,setSuppliers]=useState([]),[batches,setBatches]=useState([]),[moves,setMoves]=useState([]),[importAudits,setImportAudits]=useState([]);
 const [search,setSearch]=useState(""),[sort,setSort]=useState("name"),[filter,setFilter]=useState("all"),[categoryFilter,setCategoryFilter]=useState("all"),[movementTypeFilter,setMovementTypeFilter]=useState("all");
 const [reportSearch,setReportSearch]=useState(""),[reportCategory,setReportCategory]=useState("all"),[reportStockStatus,setReportStockStatus]=useState("all"),[reportRecordStatus,setReportRecordStatus]=useState("all");const [reportMode,setReportMode]=useState("inventory"),[reportFrom,setReportFrom]=useState(""),[reportTo,setReportTo]=useState(""),[reportMovementType,setReportMovementType]=useState("all");
 const [modal,setModal]=useState(""),[form,setForm]=useState({});
 const [notice,setNotice]=useState("");
 const [systemErrors,setSystemErrors]=useState(()=>{try{return JSON.parse(localStorage.getItem("anoopam-stock-error-log-v1")||"[]");}catch{return [];}});
 const [isOnline,setIsOnline]=useState(typeof navigator==="undefined"?true:navigator.onLine);
 const [presenceUsers,setPresenceUsers]=useState([]),[presenceEnabled,setPresenceEnabled]=useState(false),[presenceOpen,setPresenceOpen]=useState(false);
 const [presenceSessionId]=useState(()=>{try{return crypto.randomUUID();}catch{return "tab-"+Date.now()+"-"+Math.random().toString(36).slice(2);}});
 const [importFile,setImportFile]=useState(null),[importStatus,setImportStatus]=useState(""),[importSummary,setImportSummary]=useState(null);
 const load=async()=>{setLoading(true);setError("");try{const vals=await Promise.all(COLLECTIONS.map(all));setProducts(vals[0]);setCategories(vals[1]);setSuppliers(vals[2]);setBatches(vals[3]);setMoves(vals[4]);setImportAudits(vals[5]);}catch(e){setError(e?.message||String(e));}finally{setLoading(false);}};
 useEffect(()=>{if(signed)load();},[signed]);
 useEffect(()=>{
  if(!signed||!client)return;
  let stopped=false,serviceAvailable=true;
  const request=async(action)=>{
   const auth=await client.auth.getAuthHeaders();
   const token=auth?.headers?.Authorization||auth?.headers?.authorization;
   if(!token)throw new Error("Member session unavailable");
   const response=await fetch("/api/presence",{method:"POST",headers:{"Content-Type":"application/json","Authorization":token},body:JSON.stringify({action,sessionId:presenceSessionId}),cache:"no-store"});
   const payload=await response.json();
   if(!response.ok||!payload.success)throw new Error(payload.error||"Presence service unavailable");
   return payload;
  };
  const refresh=async(action="list")=>{
   if(!serviceAvailable)return;
   try{const result=await request(action);if(stopped)return;serviceAvailable=!!result.enabled;setPresenceEnabled(serviceAvailable);setPresenceUsers(Array.isArray(result.users)?result.users:[]);}
   catch{serviceAvailable=false;if(!stopped){setPresenceEnabled(false);setPresenceUsers([]);}}
  };
  const heartbeat=()=>refresh("heartbeat");
  heartbeat();
  const beatTimer=setInterval(heartbeat,25000);
  const listTimer=setInterval(()=>refresh("list"),15000);
  const leave=async()=>{try{await request("leave");}catch{}};
  const onPageHide=()=>{leave();};
  window.addEventListener("pagehide",onPageHide);
  return()=>{stopped=true;clearInterval(beatTimer);clearInterval(listTimer);window.removeEventListener("pagehide",onPageHide);leave();};
 },[signed,presenceSessionId]);
 useEffect(()=>{const refresh=()=>{try{setSystemErrors(JSON.parse(localStorage.getItem("anoopam-stock-error-log-v1")||"[]"));}catch{setSystemErrors([]);}};const online=()=>setIsOnline(true),offline=()=>setIsOnline(false);const onError=e=>{try{const list=JSON.parse(localStorage.getItem("anoopam-stock-error-log-v1")||"[]");list.unshift({id:String(Date.now()),time:new Date().toISOString(),action:"website",message:String(e.message||"Unexpected website error").slice(0,500),online:navigator.onLine});localStorage.setItem("anoopam-stock-error-log-v1",JSON.stringify(list.slice(0,50)));}catch{}refresh();};const rejection=e=>onError({message:e.reason?.message||e.reason||"Unhandled asynchronous error"});window.addEventListener("online",online);window.addEventListener("offline",offline);window.addEventListener("error",onError);window.addEventListener("unhandledrejection",rejection);const poll=setInterval(refresh,3000);return()=>{window.removeEventListener("online",online);window.removeEventListener("offline",offline);window.removeEventListener("error",onError);window.removeEventListener("unhandledrejection",rejection);clearInterval(poll);};},[]);
 useEffect(()=>{
  if(!client || !window.location.hash || !/(^|[&#])(code|error)=/.test(window.location.hash)) return;
  const finishGoogleLogin=async()=>{
   setBusy(true);setAuthError("");
   try{
    const oauthData=JSON.parse(localStorage.getItem(OAUTH_KEY)||"null");
    if(!oauthData) throw new Error("Google sign-in session expired. Please try again.");
    const returned=client.auth.parseFromUrl();
    if(returned.error) throw new Error(returned.errorDescription||returned.error);
    if(!returned.code||!returned.state) throw new Error("Wix did not return a valid sign-in code.");
    const tokens=await client.auth.getMemberTokens(returned.code,returned.state,oauthData);
    client.auth.setTokens(tokens);
    localStorage.setItem(STORE_KEY,JSON.stringify(tokens));
    localStorage.removeItem(OAUTH_KEY);
    window.history.replaceState({},document.title,window.location.pathname+window.location.search);
    setSigned(true);playIntro();
   }catch(e){
    localStorage.removeItem(OAUTH_KEY);
    setAuthError(e?.message||"Google sign-in could not be completed.");
    window.history.replaceState({},document.title,window.location.pathname+window.location.search);
   }finally{setBusy(false);}
  };
  finishGoogleLogin();
 },[]);
 const productName=id=>products.find(p=>p._id===id)?.name||"Unknown product";
 const supplierName=id=>suppliers.find(p=>p._id===id)?.name||"—";
 const movementQty=(batchId)=>moves.filter(m=>m.batchId===batchId&&m.sourceEntryValid!==false).reduce((n,m)=>n+(m.movementType==="IN"||m.movementType==="ADJUSTMENT_IN"?Number(m.quantity)||0:-(Number(m.quantity)||0)),0);
 const batchRows=useMemo(()=>batches.map(b=>({...b,onHand:movementQty(b._id)+(Number(b.openingQty)||0)})),[batches,moves]);
 const stockByProduct=useMemo(()=>products.map(p=>{const bs=batchRows.filter(b=>b.productId===p._id);const usable=bs.filter(b=>(!b.expiryDate||b.expiryDate>=today())&&!p.isIssueRestricted);return {...p,stock:usable.reduce((n,b)=>n+b.onHand,0),total:bs.reduce((n,b)=>n+b.onHand,0),batches:bs};}),[products,batchRows]);
 const sourceProducts=products.filter(p=>p.sourceImportId==="AAYPL-STOCK-20261212-V1");
 const sourceCodeCounts=sourceProducts.reduce((a,p)=>{const k=String(p.sourceItemCode||"").toUpperCase();a[k]=(a[k]||0)+1;return a;},{});
 const sourceAudit={products:sourceProducts.length,missingOpenings:sourceProducts.filter(p=>p.sourceOpeningBalance===undefined||p.sourceOpeningBalance===null).length,closingMismatches:sourceProducts.filter(p=>/closing columns differ/i.test(p.importVerification||"")).length,duplicateCodes:Object.values(sourceCodeCounts).filter(n=>n>1).length,unitReview:sourceProducts.filter(p=>/verify/i.test(p.unit||"")).length,negativeClosings:sourceProducts.filter(p=>Number(p.sourceClosingAtImport)<0).length,restricted:sourceProducts.filter(p=>p.isIssueRestricted).length,validDailyEntries:moves.filter(m=>m.sourceMovementId&&m.sourceEntryValid!==false).length,invalidDailyEntries:moves.filter(m=>m.sourceMovementId&&m.sourceEntryValid===false).length};
 const categorySummary=categories.map(cat=>{const items=stockByProduct.filter(p=>p.categoryId===cat._id);const units=Object.entries(items.reduce((a,p)=>{if(Number(p.total)>0){const k=p.unit||"Unspecified";a[k]=(a[k]||0)+Number(p.total);}return a;},{})).map(([unit,qty])=>unit+": "+qty.toLocaleString("en-IN")).join(" · ");const usableUnits=Object.entries(items.reduce((a,p)=>{if(Number(p.stock)>0){const k=p.unit||"Unspecified";a[k]=(a[k]||0)+Number(p.stock);}return a;},{})).map(([unit,qty])=>unit+": "+qty.toLocaleString("en-IN")).join(" · ");return {id:cat._id,name:cat.name,items:items.length,units:units||"—",usableUnits:usableUnits||"—",restricted:items.filter(p=>p.isIssueRestricted).length};});
 const sourceFlagged=sourceProducts.filter(p=>p.isIssueRestricted||/closing columns differ|verify item identity|opening missing/i.test(p.importVerification||"")).slice(0,60);
 const lowStock=stockByProduct.filter(p=>Number(p.reorderLevel)>0&&p.stock<=Number(p.reorderLevel));
 const expired=batchRows.filter(b=>b.expiryDate&&b.expiryDate<today()&&b.onHand>0);
 const expiring=batchRows.filter(b=>b.expiryDate&&b.expiryDate>=today()&&b.expiryDate<=new Date(Date.now()+90*86400000).toISOString().slice(0,10)&&b.onHand>0);
 const inventoryValue=stockByProduct.some(p=>p.stock>0&&(p.purchaseRate===undefined||p.purchaseRate===null))?null:stockByProduct.reduce((n,p)=>n+p.stock*(Number(p.purchaseRate)||0),0);
 const filteredProducts=useMemo(()=>{let a=[...stockByProduct];if(search)a=a.filter(p=>[p.name,p.sku,p.sourceItemCode,p.sourceCategory,p.genericName,p.manufacturer].join(" ").toLowerCase().includes(search.toLowerCase()));if(filter==="low")a=a.filter(p=>Number(p.reorderLevel)>0&&p.stock<=Number(p.reorderLevel));if(filter==="in")a=a.filter(p=>p.stock>0);if(categoryFilter!=="all")a=a.filter(p=>p.categoryId===categoryFilter);a.sort((x,y)=>sort==="stock"?x.stock-y.stock:sort==="value"?(y.stock*(y.purchaseRate||0))-(x.stock*(x.purchaseRate||0)):String(x.name||"").localeCompare(String(y.name||"")));return a;},[stockByProduct,search,sort,filter,categoryFilter]);
 const reportRows=useMemo(()=>{const q=reportSearch.trim().toLowerCase();return stockByProduct.filter(p=>{const category=categories.find(x=>x._id===p.categoryId)?.name||p.sourceCategory||"";const searchable=Object.entries(p).filter(([,v])=>v===null||["string","number","boolean"].includes(typeof v)).map(([k,v])=>k+" "+String(v??"")).concat([category]).join(" ").toLowerCase();if(q&&!searchable.includes(q))return false;if(reportCategory!=="all"&&p.categoryId!==reportCategory)return false;if(reportStockStatus==="in"&&p.stock<=0)return false;if(reportStockStatus==="zero"&&p.stock!==0)return false;if(reportStockStatus==="low"&&!(Number(p.reorderLevel)>0&&p.stock<=Number(p.reorderLevel)))return false;if(reportStockStatus==="restricted"&&!p.isIssueRestricted)return false;if(reportRecordStatus==="active"&&!p.isActive)return false;if(reportRecordStatus==="inactive"&&p.isActive)return false;return true;});},[stockByProduct,categories,reportSearch,reportCategory,reportStockStatus,reportRecordStatus]);
 const reportMovementRows=useMemo(()=>{const q=reportSearch.trim().toLowerCase();return moves.filter(m=>{const p=products.find(x=>x._id===m.productId);const category=categories.find(x=>x._id===p?.categoryId)?.name||p?.sourceCategory||"";const d=m.movementDate?new Date(m.movementDate):null;const day=d&&!isNaN(d)?localDateString(d):"";const type=String(m.movementType||"").toUpperCase();if(reportFrom&&(!day||day<reportFrom))return false;if(reportTo&&(!day||day>reportTo))return false;if(reportCategory!=="all"&&p?.categoryId!==reportCategory)return false;if(reportMovementType!=="all"&&!(reportMovementType==="ADJUSTMENT"?type.includes("ADJUSTMENT"):type===reportMovementType))return false;const hay=[p?.name,p?.sku,p?.sourceItemCode,p?.genericName,p?.manufacturer,category,m.referenceNo,m.notes,m.movementType,m.quantity].join(" ").toLowerCase();return !q||hay.includes(q);}).sort((a,b)=>new Date(b.movementDate||0)-new Date(a.movementDate||0));},[moves,products,categories,reportSearch,reportCategory,reportFrom,reportTo,reportMovementType]);
 const reportExportRows=()=>reportMode==="movements"?reportMovementRows.map(m=>{const p=products.find(x=>x._id===m.productId);return {Date:dateTime(m.movementDate),Created:dateTime(m.createdAt),LastEdited:dateTime(m.lastEditedAt||m.updatedAt),Product:p?.name||"",SKU:p?.sku||"", "Item code":p?.sourceItemCode||"",Category:categories.find(x=>x._id===p?.categoryId)?.name||p?.sourceCategory||"",Type:m.movementType||"",Quantity:m.quantity??0,Reference:m.referenceNo||"",Notes:m.notes||""};}):reportRows.map(p=>({Product:p.name||"",SKU:p.sku||"", "Source item code":p.sourceItemCode||"",Category:categories.find(x=>x._id===p.categoryId)?.name||p.sourceCategory||"", "Generic name":p.genericName||"",Manufacturer:p.manufacturer||"",Unit:p.unit||"", "Usable stock":p.stock??0,"Total on hand":p.total??0,"Reorder level":p.reorderLevel??0,"Purchase rate":p.purchaseRate??"","Selling rate":p.sellingRate??"",MRP:p.mrp??"",GST:p.gstPercent??"",Status:p.isIssueRestricted?"Restricted":p.stock>0?"In stock":"No usable stock", "Active":p.isActive?"Yes":"No", "Verification note":p.importVerification||""}));
 const reportCsvExport=()=>{const rows=reportExportRows();if(!rows.length){setNotice("No report rows match the selected search and filters.");return;}const headers=Object.keys(rows[0]);const csv="\uFEFF"+[headers,...rows.map(r=>headers.map(h=>r[h]))].map(r=>r.map(v=>'"'+String(v??"").replace(/"/g,'""')+'"').join(",")).join("\r\n");const a=document.createElement("a");const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8;"}));a.href=url;a.download="anoopam-stock-filtered-report.csv";a.click();URL.revokeObjectURL(url);};
 const reportExcelExport=async()=>{const rows=reportExportRows();if(!rows.length){setNotice("No report rows match the selected search and filters.");return;}try{const XLSX=await import("xlsx");const ws=XLSX.utils.json_to_sheet(rows);const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,"Inventory Report");XLSX.writeFile(wb,"anoopam-stock-filtered-report.xlsx");}catch(e){setError("Excel export failed: "+(e?.message||String(e)));}};
 const movementProductResults=useMemo(()=>{const q=search.trim().toLowerCase();if(!q)return [];return stockByProduct.filter(p=>[p.name,p.sku,p.sourceItemCode,p.sourceCategory,p.genericName,p.manufacturer,categories.find(c=>c._id===p.categoryId)?.name].filter(Boolean).join(" ").toLowerCase().includes(q)).slice(0,20);},[search,stockByProduct,categories]);
 const startLogin=async e=>{e.preventDefault();setBusy(true);setAuthError("");try{if(!client)throw new Error("Wix client is not configured. Add VITE_WIX_CLIENT_ID in Vercel.");const result=authMode==="login"?await client.auth.login({email,password}):await client.auth.register({email,password});if(result.loginState==="SUCCESS"&&result.data?.sessionToken){const tokens=await client.auth.getMemberTokensForDirectLogin(result.data.sessionToken);client.auth.setTokens(tokens);localStorage.setItem(STORE_KEY,JSON.stringify(tokens));setSigned(true);playIntro();}else if(result.loginState==="EMAIL_VERIFICATION_REQUIRED")setAuthError("Check your email for the verification code, then complete verification to sign in.");else if(result.loginState==="OWNER_APPROVAL_REQUIRED")setAuthError("Your account is awaiting site owner approval.");else setAuthError(result.error||result.errorCode||"Unable to sign in. Check your email and password.");}catch(e){setAuthError(e?.message||String(e));}finally{setBusy(false);}};
 const startGoogleLogin=async()=>{setBusy(true);setAuthError("");try{if(!client)throw new Error("Wix client is not configured. Add VITE_WIX_CLIENT_ID in Vercel.");const callbackUri=window.location.origin+"/";const oauthData=client.auth.generateOAuthData(callbackUri,window.location.href);localStorage.setItem(OAUTH_KEY,JSON.stringify(oauthData));const {authUrl}=await client.auth.getAuthUrl(oauthData,{idp:"google"});window.location.assign(authUrl);}catch(e){localStorage.removeItem(OAUTH_KEY);setAuthError(e?.message||"Unable to start Google sign-in.");setBusy(false);}};

 const importWorkbook=async()=>{
  if(!importFile) return;
  setBusy(true);setError("");setNotice("");setImportSummary(null);setImportStatus("Reading workbook…");
  try{
   const XLSX=await import("xlsx");
   const book=XLSX.read(await importFile.arrayBuffer(),{type:"array",cellDates:true});
   const master=book.Sheets["Stock Master"],daily=book.Sheets["Daily Entry"],start=book.Sheets["Start Here"];
   if(!master||!daily) throw new Error("This workbook must contain the Stock Master and Daily Entry sheets.");
   const masterRows=XLSX.utils.sheet_to_json(master,{header:1,raw:true,defval:null});
   const dailyRows=XLSX.utils.sheet_to_json(daily,{header:1,raw:true,defval:null});
   const dateText=v=>{if(v instanceof Date&&!isNaN(v))return v.toISOString().slice(0,10);if(typeof v==="number"){const q=XLSX.SSF.parse_date_code(v);return q?new Date(Date.UTC(q.y,q.m-1,q.d)).toISOString().slice(0,10):"";}const d=new Date(v);return v&&!isNaN(d)?d.toISOString().slice(0,10):"";};
   const startRows=start?XLSX.utils.sheet_to_json(start,{header:1,raw:true,defval:null}):[];
   const openingDate=dateText(startRows?.[2]?.[1])||"2026-11-24";
   const reportDate=dateText(startRows?.[3]?.[1])||today();
   const sourceRows=masterRows.slice(4).map((r,i)=>({r,row:i+5})).filter(x=>x.r?.[0]!==null&&x.r?.[0]!==undefined&&String(x.r[0]).trim());
   if(!sourceRows.length) throw new Error("No inventory rows were found under Stock Master.");
   const codeCounts={};sourceRows.forEach(x=>{const k=String(x.r[0]).trim().toUpperCase();codeCounts[k]=(codeCounts[k]||0)+1;});
   const cats=[...new Set(sourceRows.map(x=>String(x.r[1]||"").trim()).filter(Boolean))];
   const catId=(i)=>"a11ce002-0000-4000-8000-"+String(i+1).padStart(12,"0");
   const productId=(row)=>"a11ce001-0000-4000-8000-"+String(row).padStart(12,"0");
   const batchId=(row)=>"a11ce003-0000-4000-8000-"+String(row).padStart(12,"0");
   const movementId=(row)=>"a11ce004-0000-4000-8000-"+String(row).padStart(12,"0");
   const catIds=new Map(cats.map((x,i)=>[x,catId(i)]));
   const categoriesData=cats.map((name,i)=>({_id:catId(i),name,description:"Imported from AAYPL_Stock_Control.xlsx. Original grouping retained.",sortOrder:i+1,isActive:true}));
   const productRows=sourceRows.map(({r,row})=>{
    const code=String(r[0]).trim(),category=String(r[1]||"").trim(),rawName=String(r[2]||"").trim(),unit=String(r[3]||"").trim();
    const verification=String(r[8]||"");
    const opening=typeof r[5]==="number"&&Number.isFinite(r[5])?r[5]:null;
    const earlier=typeof r[6]==="number"&&Number.isFinite(r[6])?r[6]:null;
    const openingOnDate=typeof r[9]==="number"&&Number.isFinite(r[9])?r[9]:null;
    const dailyIn=typeof r[10]==="number"&&Number.isFinite(r[10])?r[10]:null;
    const dailyOut=typeof r[11]==="number"&&Number.isFinite(r[11])?r[11]:null;
    const closing=typeof r[12]==="number"&&Number.isFinite(r[12])?r[12]:null;
    const alert=String(r[13]||"");
    const statusCategory=["no use","discontinued/deleted","old unused chemicals","third party stock","wip - large stock"].includes(category.toLowerCase());
    const restricted=statusCategory||opening===null||(closing!==null&&closing<0)||/do not issue|opening missing|verify item identity|source qty|closing columns differ/i.test(verification)||/verify/i.test(unit)||/negative|count needed|check unit|invalid date/i.test(alert);
    const item={_id:productId(row),name:rawName||("Unnamed item ("+code+")"),sku:codeCounts[code.toUpperCase()]>1?code+"-ROW"+row:code,categoryId:catIds.get(category)||"",manufacturer:"",genericName:"",unit:unit||"VERIFY",reorderLevel:0,isActive:!["no use","discontinued/deleted","old unused chemicals"].includes(category.toLowerCase()),sourceItemCode:code,sourceCategory:category,sourceSpecId:String(r[4]||""),sourceSheetRow:String(r[7]||""),sourceMasterRow:row,importVerification:verification,sourceImportId:"AAYPL-STOCK-20261212-V1",isIssueRestricted:restricted,sourceOpeningDate:new Date(openingDate+"T00:00:00"),sourceReportDate:new Date(reportDate+"T00:00:00"),sourceAlert:alert};
    if(opening!==null)item.sourceOpeningBalance=opening;
    if(earlier!==null)item.sourceEarlierClosing=earlier;
    if(openingOnDate!==null)item.sourceOpeningOnDate=openingOnDate;
    if(dailyIn!==null)item.sourceDailyIn=dailyIn;
    if(dailyOut!==null)item.sourceDailyOut=dailyOut;
    if(closing!==null)item.sourceClosingAtImport=closing;
    if(!rawName)item.importVerification=(verification?verification+"; ":"")+"Missing material name in source";
    return {row,code,item,opening};
   });
   const dailyEntries=dailyRows.slice(4).map((r,i)=>({r,row:i+5})).filter(x=>x.r?.[0]!==null&&x.r?.[0]!==undefined&&x.r?.[1]);
   const existing=(await all("Products")).filter(p=>p.sourceImportId==="AAYPL-STOCK-20261212-V1");
   if(existing.length&&!confirm("This workbook import already exists. Re-importing will update its imported records. Continue?")){setImportStatus("Import cancelled.");return;}
   if(!confirm("Import "+productRows.length+" stock-master records, "+cats.length+" categories, "+productRows.filter(x=>x.opening!==null).length+" opening-stock batches and "+dailyEntries.length+" daily movements into Google Sheets? Items with missing/uncertain balances will be marked restricted.")){setImportStatus("Import cancelled.");return;}
   const saveChunks=async(collection,items,label)=>{
    let inserted=0,updated=0,errors=[];
    for(let i=0;i<items.length;i+=100){
     setImportStatus(label+" "+Math.min(i+100,items.length)+" / "+items.length+"…");
     const result=await inventoryAPI.bulkSave(collection,items.slice(i,i+100));
     inserted+=result.inserted||0;updated+=result.updated||0;
     if(result.errors?.length)errors.push(...result.errors);
    }
    if(errors.length)throw new Error(label+" completed with "+errors.length+" row errors. First error: "+errors[0].message);
    return {inserted,updated};
   };
   setImportStatus("Importing categories…");const catResult=await saveChunks("Categories",categoriesData,"Categories");
   setImportStatus("Importing products…");const prodResult=await saveChunks("Products",productRows.map(x=>x.item),"Products");
   const batches=productRows.filter(x=>x.opening!==null).map(x=>({_id:batchId(x.row),productId:productId(x.row),batchNumber:"OPENING-"+openingDate,openingQty:x.opening,sourceImportId:"AAYPL-STOCK-20261212-V1",sourceOpeningDate:new Date(openingDate+"T00:00:00"),sourceSheetRow:x.row}));
   setImportStatus("Importing opening stock…");const batchResult=await saveChunks("StockBatches",batches,"Opening batches");
   const codeMap=new Map();productRows.forEach(x=>{const k=x.code.toUpperCase();if(!codeMap.has(k))codeMap.set(k,[]);codeMap.get(k).push(x);});
   const movements=[],unmatched=[];
   dailyEntries.forEach(({r,row})=>{
    const code=String(r[1]).trim().toUpperCase(),matches=codeMap.get(code)||[];
    if(matches.length!==1){unmatched.push({row,code,reason:matches.length?"Duplicate source code":"No matching stock master item"});return;}
    const item=matches[0],qin=Number(r[4])||0,qout=Number(r[5])||0,check=String(r[8]||"");
    const oneDirection=(qin>0&&qout===0)||(qout>0&&qin===0);
    const entryDate=dateText(r[0]);
    const sourceEntryValid=check==="OK"&&oneDirection&&!!entryDate&&entryDate>=openingDate&&entryDate<=reportDate;
    if(!oneDirection)unmatched.push({row,code,reason:"Entry must contain exactly one positive IN or OUT quantity"});
    const movement={_id:movementId(row),productId:productId(item.row),movementType:qin>0?"IN":"OUT",quantity:qin>0?qin:qout,referenceNo:String(r[6]||("Excel Daily Entry row "+row)),movementDate:new Date(entryDate+"T00:00:00"),notes:String(r[7]||"Imported from Daily Entry"),sourceMovementId:"AAYPL-STOCK-20261212-V1-ROW"+row,sourceSheetRow:row,sourceEntryCheck:check,sourceEntryValid};
    if(item.opening!==null)movement.batchId=batchId(item.row);
    movements.push(movement);
   });
   setImportStatus("Importing daily stock movements…");const moveResult=await saveChunks("StockMovements",movements,"Movements");
   const instructionText=startRows.slice(9,20).filter(row=>row?.[0]).map(row=>String(row[0])+": "+String(row[1]||"")).join("\n");
   const categoryIndexText=startRows.slice(21).filter(row=>row?.some(v=>v!==null&&v!==undefined&&v!=="")).map(row=>row.filter(v=>v!==null&&v!==undefined&&v!=="").join(" | ")).join("\n");
   const invalidDailyEntries=movements.filter(m=>m.sourceEntryValid===false).length;
   const auditRecord={_id:"a11ce005-0000-4000-8000-000000000001",importId:"AAYPL-STOCK-20261212-V1",workbookName:importFile.name,openingDate:new Date(openingDate+"T00:00:00"),reportDate:new Date(reportDate+"T00:00:00"),declaredStockRecords:Number(startRows?.[6]?.[0])||1154,declaredCategories:Number(startRows?.[6]?.[2])||28,dailyEntryCapacity:Number(startRows?.[6]?.[4])||10000,actualMasterRecords:productRows.length,actualCategories:cats.length,validDailyEntries:movements.length-invalidDailyEntries,invalidDailyEntries,sourceInstructions:instructionText,categoryReportIndex:categoryIndexText,reconciliationNotes:"Workbook-declared records/categories differ from actual Stock Master rows/categories. Source rows and validation notes retained; only Daily Entry rows with exact Entry check = OK are included in live stock balances.",importedAt:new Date()};
   setImportStatus("Saving workbook setup and report index…");const auditResult=await saveChunks("StockImportAudit",[auditRecord],"Workbook audit");
   const duplicates=Object.values(codeCounts).filter(n=>n>1).length;
   const missing=productRows.filter(x=>x.opening===null).length;
   const closingMismatches=productRows.filter(x=>/closing columns differ/i.test(x.item.importVerification)).length;
   const unitReview=productRows.filter(x=>/verify/i.test(x.item.unit)).length;
   const unusedRestricted=productRows.filter(x=>["no use","discontinued/deleted","old unused chemicals"].includes(x.item.sourceCategory.toLowerCase())).length;
   const negative=productRows.filter(x=>x.item.sourceClosingAtImport<0).length;
   const summary={products:productRows.length,categories:cats.length,batches:batches.length,movements:movements.length,invalidDailyEntries,missingOpenings:missing,closingMismatches,unitReview,unusedRestricted,duplicateCodes:duplicates,negativeClosings:negative,unmatchedMovements:unmatched.length,declaredCount:Number(startRows?.[6]?.[0])||1154,declaredCategories:Number(startRows?.[6]?.[2])||28,openingDate,reportDate,categoryResult,prodResult,batchResult,moveResult,auditResult,unmatched};
   setImportSummary(summary);setImportStatus("Import finished. Reloading live inventory…");await load();setNotice("Workbook imported. Review source-verification flags before issuing restricted items.");setImportStatus("Import complete.");
  }catch(e){setError(e?.message||String(e));setImportStatus("Import stopped. Correct the issue and retry; stable import IDs prevent duplicate records.");}
  finally{setBusy(false);}
 };
 const signOut=async()=>{try{await client.auth.logout();}catch{}localStorage.removeItem(STORE_KEY);location.reload();};
 const open=(kind,data={})=>{const defaults=["stockin","stockout","adjust"].includes(kind)?{movementDate:localDateTimeValue(),...data}:data;setForm(defaults);setModal(kind);setNotice("");};
 const editMovement=m=>open("movement",{...m,movementDate:localDateTimeValue(m.movementDate),originalQuantity:m.quantity});
 const save=async e=>{e.preventDefault();setBusy(true);setError("");try{
  if(modal==="movement"){const movementDate=new Date(form.movementDate);const quantity=Number(form.quantity);if(!form.productId)throw new Error("Select a product.");if(isNaN(movementDate))throw new Error("Enter a valid movement date and time.");if(!Number.isFinite(quantity)||quantity<=0)throw new Error("Quantity must be greater than zero.");const batch=batchRows.find(b=>b._id===form.batchId);if(form.movementType?.includes("OUT")&&batch&&quantity>batch.onHand+Number(form.originalQuantity||0))throw new Error("Edited quantity would make this batch stock negative.");await patch("StockMovements",form,{productId:form.productId,batchId:form.batchId||"",movementType:form.movementType,quantity,referenceNo:form.referenceNo||"",movementDate,notes:form.notes||"",lastEditedAt:new Date().toISOString(),editCount:Number(form.editCount||0)+1});}
  if(modal==="product"){const data={name:form.name.trim(),sku:form.sku||"",categoryId:form.categoryId||"",manufacturer:form.manufacturer||"",genericName:form.genericName||"",unit:form.unit||"pcs",hsnCode:form.hsnCode||"",gstPercent:Number(form.gstPercent)||0,mrp:Number(form.mrp)||0,purchaseRate:Number(form.purchaseRate)||0,sellingRate:Number(form.sellingRate)||0,reorderLevel:Number(form.reorderLevel)||0,isActive:true};if(form._id)await patch("Products",form,data);else await insert("Products",data);}
  if(modal==="category"){await insert("Categories",{name:form.name.trim(),description:form.description||"",sortOrder:categories.length+1,isActive:true});}
  if(modal==="supplier"){const data={name:form.name.trim(),phone:form.phone||"",email:form.email||"",gstin:form.gstin||"",address:form.address||"",notes:form.notes||"",isActive:true};if(form._id)await patch("Suppliers",form,data);else await insert("Suppliers",data);}
  if(modal==="stockin"){const q=Number(form.quantity);if(!q||q<=0)throw new Error("Enter a quantity greater than zero.");const batch=await insert("StockBatches",{productId:form.productId,batchNumber:form.batchNumber||"—",...(form.expiryDate?{expiryDate:new Date(form.expiryDate+"T00:00:00")}:{}),openingQty:0,purchaseRate:Number(form.purchaseRate)||0,mrp:Number(form.mrp)||0,supplierId:form.supplierId||""});await insert("StockMovements",{productId:form.productId,batchId:batch._id,movementType:"IN",quantity:q,unitCost:Number(form.purchaseRate)||0,referenceNo:form.referenceNo||"",movementDate:new Date(form.movementDate||Date.now()),notes:form.notes||"Stock received"});}
  if(modal==="stockout"){let qty=Number(form.quantity);if(!qty||qty<=0)throw new Error("Enter a quantity greater than zero.");const available=batchRows.filter(b=>b.productId===form.productId&&(!b.expiryDate||b.expiryDate>=today())&&b.onHand>0&&!products.find(p=>p._id===b.productId)?.isIssueRestricted).sort((a,b)=>String(a.expiryDate||"9999").localeCompare(String(b.expiryDate||"9999")));const total=available.reduce((n,b)=>n+b.onHand,0);if(qty>total)throw new Error("Insufficient usable stock. Available: "+total);for(const b of available){if(qty<=0)break;const take=Math.min(qty,b.onHand);await insert("StockMovements",{productId:form.productId,batchId:b._id,movementType:"OUT",quantity:take,unitCost:Number(b.purchaseRate)||0,referenceNo:form.referenceNo||"",movementDate:new Date(form.movementDate||Date.now()),notes:form.notes||"Stock issued"});qty-=take;}}
  if(modal==="adjust"){const qty=Number(form.quantity);if(!qty||qty<=0)throw new Error("Enter an adjustment quantity greater than zero.");const batch=batchRows.find(b=>b._id===form.batchId);if(!batch)throw new Error("Select a batch.");const positive=form.direction==="IN";if(!positive&&qty>batch.onHand)throw new Error("Adjustment cannot reduce stock below zero.");await insert("StockMovements",{productId:batch.productId,batchId:batch._id,movementType:positive?"ADJUSTMENT_IN":"ADJUSTMENT_OUT",quantity:qty,unitCost:Number(batch.purchaseRate)||0,referenceNo:form.referenceNo||"",movementDate:new Date(form.movementDate||Date.now()),notes:form.notes||"Stock adjustment"});}
  setModal("");await load();setNotice("Saved successfully.");
 }catch(e){setError(e?.message||String(e));}finally{setBusy(false);}};
 const csvExport=()=>{const rows=[["Product","SKU","Category","Unit","Stock","Reorder Level","Purchase Rate","Selling Rate"],...stockByProduct.map(p=>[p.name,p.sku,categories.find(c=>c._id===p.categoryId)?.name||"",p.unit,p.stock,p.reorderLevel,p.purchaseRate,p.sellingRate])];const csv=rows.map(r=>r.map(v=>'"'+String(v??"").replace(/"/g,'""')+'"').join(",")).join("\n");const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([csv],{type:"text/csv"}));a.download="anoopam-stock-inventory.csv";a.click();URL.revokeObjectURL(a.href);};
 if(!signed)return <><main className="login-shell"><div className="login-card"><div className="brand-mark"><img src={logoSrc} alt="Anoopam Stock logo" /></div><p className="eyebrow">ANOOPAM AYURVEDIC PHARMACY</p><h1>{authMode==="login"?"Welcome back":"Create staff account"}</h1><p className="muted">Secure inventory access for your team.</p><button type="button" className="google-button" onClick={startGoogleLogin} disabled={busy}><span className="google-g">G</span>{busy?"Connecting…":"Continue with Google"}</button><div className="login-divider"><span>OR CONTINUE WITH EMAIL</span></div><form onSubmit={startLogin}><label>Email address<input type="email" value={email} onChange={e=>setEmail(e.target.value)} required placeholder="name@company.com"/></label><label>Password<input type="password" value={password} onChange={e=>setPassword(e.target.value)} required minLength="6" placeholder="Enter password"/></label>{authError&&<div className="error">{authError}</div>}<button className="primary full" disabled={busy}>{busy?"Please wait…":authMode==="login"?"Sign in":"Create account"}</button></form><button className="text-button" onClick={()=>{setAuthMode(authMode==="login"?"register":"login");setAuthError("");}}>{authMode==="login"?"New staff member? Create an account":"Already registered? Sign in"}</button><p className="tiny muted">Authentication is managed by Wix Members.</p></div></main>{showIntro&&<SplashIntro key={introKey} />}</>;
 return <><div className="app-shell"><aside className="sidebar"><div className="brand"><div className="brand-mark small"><img src={logoSrc} alt="Anoopam Stock logo" /></div><div><b>Anoopam Stock</b><small>INVENTORY CONTROL</small></div></div><div className="nav-label">WORKSPACE</div>{["Overview","Products","Stock batches","Stock movements","Categories","Suppliers","Reports","Import & Audit","System Health"].map((t,i)=><button key={t} className={"nav-item "+(tab===t?"active":"")} onClick={()=>setTab(t)}><span className="nav-icon">{["◫","▦","▤","↕","◈","♧","▥","⇧","♥"][i]}</span>{t}</button>)}<div className="side-bottom"><div className="status-dot"/> Google Sheets database connected<div className="tiny">Signed in as {email}</div><button className="logout" onClick={signOut}>↪ Sign out</button></div></aside>
 <main className="main"><header className="topbar"><div><span className="eyebrow">INVENTORY MANAGEMENT</span><h2>{tab}</h2></div><div className="top-actions">{presenceEnabled&&<div className="presence-wrap"><button type="button" className="presence-chip" onClick={()=>setPresenceOpen(v=>!v)} aria-expanded={presenceOpen}><span className="presence-live-dot"/><b>{presenceUsers.length}</b><span>online</span></button>{presenceOpen&&<div className="presence-popover"><b>Live on website</b>{presenceUsers.length?presenceUsers.map((u,i)=><div className="presence-person" key={u.memberId||u.email||i}><span className="presence-live-dot"/><span>{u.email}</span></div>):<small>No other active members</small>}</div>}</div>}<span className="today">{date(new Date())}</span><button className="primary" onClick={()=>open("stockin")}>＋ Stock in</button></div></header>
 {error&&<div className="error banner">{error}</div>}{notice&&<div className="success banner">{notice}</div>}{loading&&<div className="loading">Loading live inventory…</div>}
 {tab==="Overview"&&<><div className="welcome"><div><span className="eyebrow light">STOCK OVERVIEW</span><h1>Good inventory starts with clarity.</h1><p>Track quantities, batches and expiry from one workspace.</p></div><div className="welcome-art">✳</div></div><div className="stats"><Stat label="Active products" value={products.filter(p=>p.isActive).length} sub="Current active product records" icon="▦"/><Stat label="Usable stock units" value={stockByProduct.reduce((n,p)=>n+p.stock,0).toLocaleString("en-IN")} sub="Excludes expired batches" icon="◫"/><Stat label="Stock value" value={money(inventoryValue)} sub="At purchase rate" icon="₹"/><Stat label="Low stock alerts" value={lowStock.length} sub="At or below reorder level" icon="!" alert={lowStock.length>0}/></div><div className="grid-two"><section className="panel"><div className="panel-head"><div><h3>Low stock</h3><p>Products that need replenishment</p></div><button className="link" onClick={()=>{setTab("Products");setFilter("low");}}>View all →</button></div><ProductTable rows={lowStock.slice(0,6)} categories={categories} compact/></section><section className="panel"><div className="panel-head"><div><h3>Expiry watch</h3><p>Expiring within 90 days</p></div><button className="link" onClick={()=>setTab("Reports")}>View report →</button></div>{expiring.length?expiring.slice(0,6).map(b=><div className="expiry-row" key={b._id}><div><b>{productName(b.productId)}</b><small>Batch {b.batchNumber||"—"}</small></div><div className="right"><b>{b.onHand} units</b><small>{date(b.expiryDate)}</small></div></div>):<Empty text="No batches expiring in the next 90 days."/>}</section></div><section className="panel"><div className="panel-head"><div><h3>Recent stock movements</h3><p>Latest inventory activity</p></div><button className="link" onClick={()=>setTab("Stock movements")}>All movements →</button></div><MovementTable rows={[...moves].sort((a,b)=>new Date(b.movementDate)-new Date(a.movementDate)).slice(0,7)} productName={productName} onEdit={editMovement}/></section></>}ate } from "react";
import { inventoryAPI, configureInventoryAuth } from "./inventory-api.js";
import { createClient, OAuthStrategy, EMPTY_TOKENS } from "@wix/sdk";
import logoBase64 from "./logo.webp.b64?raw";

const logoSrc = `data:image/webp;base64,${logoBase64.trim()}`;

const CLIENT_ID = import.meta.env.VITE_WIX_CLIENT_ID;
const SITE_ID = "6d70170c-a79e-44b2-a630-df6d969c9207";
const STORE_KEY = "anoopam-stock-wix-session";
const OAUTH_KEY = "anoopam-stock-wix-oauth";
function readTokens() {
  try { return JSON.parse(localStorage.getItem(STORE_KEY) || "null") || EMPTY_TOKENS; }
  catch { return EMPTY_TOKENS; }
}
const client = CLIENT_ID ? createClient({
  auth: OAuthStrategy({ clientId: CLIENT_ID, siteId: SITE_ID, tokens: readTokens() })
}) : null;

if (client) {
  configureInventoryAuth(async () => {
    const result = await client.auth.getAuthHeaders();
    return result?.headers?.Authorization ||
      result?.headers?.authorization ||
      null;
  });
}
const COLLECTIONS = ["Products", "Categories", "Suppliers", "StockBatches", "StockMovements", "StockImportAudit"];
const money = n => n===undefined||n===null||n===""?"—":new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR",maximumFractionDigits:2}).format(Number(n)||0);
const date = v => v ? new Date(v).toLocaleDateString("en-IN",{day:"2-digit",month:"short",year:"numeric"}) : "—";
const dateTime = v => v ? new Date(v).toLocaleString("en-IN",{day:"2-digit",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit",hour12:true}) : "—";
const localDateString = d => { const x=d instanceof Date?d:new Date(d); return !isNaN(x)?[x.getFullYear(),String(x.getMonth()+1).padStart(2,"0"),String(x.getDate()).padStart(2,"0")].join("-"):""; };
const localDateTimeValue = v => { const d=v?new Date(v):new Date(); return isNaN(d)?"":new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16); };
const today = () => localDateString(new Date());
const esc = s => String(s ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
async function all(collection) { return inventoryAPI.list(collection); }
async function insert(collection,data) { return inventoryAPI.create(collection,data); }
async function patch(collection,item,changes) { return inventoryAPI.update(collection,{...item,...changes}); }
async function remove(collection,id) { return inventoryAPI.remove(collection,id); }
function App(){
 useEffect(()=>{
  let icon=document.querySelector('link[rel~="icon"]');
  if(!icon){icon=document.createElement("link");icon.rel="icon";document.head.appendChild(icon);}
  icon.href=logoSrc;icon.type="image/webp";
  document.title="Anoopam Stock | Inventory Control";
 },[]);
 const [signed,setSigned]=useState(!!client?.auth.loggedIn());
 const [showIntro,setShowIntro]=useState(true),[introKey,setIntroKey]=useState(0);
 const playIntro=()=>{setIntroKey(k=>k+1);setShowIntro(true);};
 useEffect(()=>{if(!showIntro)return;const timer=setTimeout(()=>setShowIntro(false),4800);return()=>clearTimeout(timer);},[showIntro,introKey]);
 const [authMode,setAuthMode]=useState("login"),[email,setEmail]=useState(""),[password,setPassword]=useState(""),[authError,setAuthError]=useState(""),[busy,setBusy]=useState(false);
 const [tab,setTab]=useState("Overview"),[loading,setLoading]=useState(false),[error,setError]=useState("");
 const [products,setProducts]=useState([]),[categories,setCategories]=useState([]),[suppliers,setSuppliers]=useState([]),[batches,setBatches]=useState([]),[moves,setMoves]=useState([]),[importAudits,setImportAudits]=useState([]);
 const [search,setSearch]=useState(""),[sort,setSort]=useState("name"),[filter,setFilter]=useState("all"),[categoryFilter,setCategoryFilter]=useState("all"),[movementTypeFilter,setMovementTypeFilter]=useState("all");
 const [reportSearch,setReportSearch]=useState(""),[reportCategory,setReportCategory]=useState("all"),[reportStockStatus,setReportStockStatus]=useState("all"),[reportRecordStatus,setReportRecordStatus]=useState("all");const [reportMode,setReportMode]=useState("inventory"),[reportFrom,setReportFrom]=useState(""),[reportTo,setReportTo]=useState(""),[reportMovementType,setReportMovementType]=useState("all");
 const [modal,setModal]=useState(""),[form,setForm]=useState({});
 const [notice,setNotice]=useState("");
 const [systemErrors,setSystemErrors]=useState(()=>{try{return JSON.parse(localStorage.getItem("anoopam-stock-error-log-v1")||"[]");}catch{return [];}});
 const [isOnline,setIsOnline]=useState(typeof navigator==="undefined"?true:navigator.onLine);
 const [presenceUsers,setPresenceUsers]=useState([]),[presenceEnabled,setPresenceEnabled]=useState(false),[presenceOpen,setPresenceOpen]=useState(false);
 const [presenceSessionId]=useState(()=>{try{return crypto.randomUUID();}catch{return "tab-"+Date.now()+"-"+Math.random().toString(36).slice(2);}});
 const [importFile,setImportFile]=useState(null),[importStatus,setImportStatus]=useState(""),[importSummary,setImportSummary]=useState(null);
 const load=async()=>{setLoading(true);setError("");try{const vals=await Promise.all(COLLECTIONS.map(all));setProducts(vals[0]);setCategories(vals[1]);setSuppliers(vals[2]);setBatches(vals[3]);setMoves(vals[4]);setImportAudits(vals[5]);}catch(e){setError(e?.message||String(e));}finally{setLoading(false);}};
 useEffect(()=>{if(signed)load();},[signed]);
 useEffect(()=>{
  if(!signed||!client)return;
  let stopped=false,serviceAvailable=true;
  const request=async(action)=>{
   const auth=await client.auth.getAuthHeaders();
   const token=auth?.headers?.Authorization||auth?.headers?.authorization;
   if(!token)throw new Error("Member session unavailable");
   const response=await fetch("/api/presence",{method:"POST",headers:{"Content-Type":"application/json","Authorization":token},body:JSON.stringify({action,sessionId:presenceSessionId}),cache:"no-store"});
   const payload=await response.json();
   if(!response.ok||!payload.success)throw new Error(payload.error||"Presence service unavailable");
   return payload;
  };
  const refresh=async(action="list")=>{
   if(!serviceAvailable)return;
   try{const result=await request(action);if(stopped)return;serviceAvailable=!!result.enabled;setPresenceEnabled(serviceAvailable);setPresenceUsers(Array.isArray(result.users)?result.users:[]);}
   catch{serviceAvailable=false;if(!stopped){setPresenceEnabled(false);setPresenceUsers([]);}}
  };
  const heartbeat=()=>refresh("heartbeat");
  heartbeat();
  const beatTimer=setInterval(heartbeat,25000);
  const listTimer=setInterval(()=>refresh("list"),15000);
  const leave=async()=>{try{await request("leave");}catch{}};
  const onPageHide=()=>{leave();};
  window.addEventListener("pagehide",onPageHide);
  return()=>{stopped=true;clearInterval(beatTimer);clearInterval(listTimer);window.removeEventListener("pagehide",onPageHide);leave();};
 },[signed,presenceSessionId]);
 useEffect(()=>{const refresh=()=>{try{setSystemErrors(JSON.parse(localStorage.getItem("anoopam-stock-error-log-v1")||"[]"));}catch{setSystemErrors([]);}};const online=()=>setIsOnline(true),offline=()=>setIsOnline(false);const onError=e=>{try{const list=JSON.parse(localStorage.getItem("anoopam-stock-error-log-v1")||"[]");list.unshift({id:String(Date.now()),time:new Date().toISOString(),action:"website",message:String(e.message||"Unexpected website error").slice(0,500),online:navigator.onLine});localStorage.setItem("anoopam-stock-error-log-v1",JSON.stringify(list.slice(0,50)));}catch{}refresh();};const rejection=e=>onError({message:e.reason?.message||e.reason||"Unhandled asynchronous error"});window.addEventListener("online",online);window.addEventListener("offline",offline);window.addEventListener("error",onError);window.addEventListener("unhandledrejection",rejection);const poll=setInterval(refresh,3000);return()=>{window.removeEventListener("online",online);window.removeEventListener("offline",offline);window.removeEventListener("error",onError);window.removeEventListener("unhandledrejection",rejection);clearInterval(poll);};},[]);
 useEffect(()=>{
  if(!client || !window.location.hash || !/(^|[&#])(code|error)=/.test(window.location.hash)) return;
  const finishGoogleLogin=async()=>{
   setBusy(true);setAuthError("");
   try{
    const oauthData=JSON.parse(localStorage.getItem(OAUTH_KEY)||"null");
    if(!oauthData) throw new Error("Google sign-in session expired. Please try again.");
    const returned=client.auth.parseFromUrl();
    if(returned.error) throw new Error(returned.errorDescription||returned.error);
    if(!returned.code||!returned.state) throw new Error("Wix did not return a valid sign-in code.");
    const tokens=await client.auth.getMemberTokens(returned.code,returned.state,oauthData);
    client.auth.setTokens(tokens);
    localStorage.setItem(STORE_KEY,JSON.stringify(tokens));
    localStorage.removeItem(OAUTH_KEY);
    window.history.replaceState({},document.title,window.location.pathname+window.location.search);
    setSigned(true);playIntro();
   }catch(e){
    localStorage.removeItem(OAUTH_KEY);
    setAuthError(e?.message||"Google sign-in could not be completed.");
    window.history.replaceState({},document.title,window.location.pathname+window.location.search);
   }finally{setBusy(false);}
  };
  finishGoogleLogin();
 },[]);
 const productName=id=>products.find(p=>p._id===id)?.name||"Unknown product";
 const supplierName=id=>suppliers.find(p=>p._id===id)?.name||"—";
 const movementQty=(batchId)=>moves.filter(m=>m.batchId===batchId&&m.sourceEntryValid!==false).reduce((n,m)=>n+(m.movementType==="IN"||m.movementType==="ADJUSTMENT_IN"?Number(m.quantity)||0:-(Number(m.quantity)||0)),0);
 const batchRows=useMemo(()=>batches.map(b=>({...b,onHand:movementQty(b._id)+(Number(b.openingQty)||0)})),[batches,moves]);
 const stockByProduct=useMemo(()=>products.map(p=>{const bs=batchRows.filter(b=>b.productId===p._id);const usable=bs.filter(b=>(!b.expiryDate||b.expiryDate>=today())&&!p.isIssueRestricted);return {...p,stock:usable.reduce((n,b)=>n+b.onHand,0),total:bs.reduce((n,b)=>n+b.onHand,0),batches:bs};}),[products,batchRows]);
 const sourceProducts=products.filter(p=>p.sourceImportId==="AAYPL-STOCK-20261212-V1");
 const sourceCodeCounts=sourceProducts.reduce((a,p)=>{const k=String(p.sourceItemCode||"").toUpperCase();a[k]=(a[k]||0)+1;return a;},{});
 const sourceAudit={products:sourceProducts.length,missingOpenings:sourceProducts.filter(p=>p.sourceOpeningBalance===undefined||p.sourceOpeningBalance===null).length,closingMismatches:sourceProducts.filter(p=>/closing columns differ/i.test(p.importVerification||"")).length,duplicateCodes:Object.values(sourceCodeCounts).filter(n=>n>1).length,unitReview:sourceProducts.filter(p=>/verify/i.test(p.unit||"")).length,negativeClosings:sourceProducts.filter(p=>Number(p.sourceClosingAtImport)<0).length,restricted:sourceProducts.filter(p=>p.isIssueRestricted).length,validDailyEntries:moves.filter(m=>m.sourceMovementId&&m.sourceEntryValid!==false).length,invalidDailyEntries:moves.filter(m=>m.sourceMovementId&&m.sourceEntryValid===false).length};
 const categorySummary=categories.map(cat=>{const items=stockByProduct.filter(p=>p.categoryId===cat._id);const units=Object.entries(items.reduce((a,p)=>{if(Number(p.total)>0){const k=p.unit||"Unspecified";a[k]=(a[k]||0)+Number(p.total);}return a;},{})).map(([unit,qty])=>unit+": "+qty.toLocaleString("en-IN")).join(" · ");const usableUnits=Object.entries(items.reduce((a,p)=>{if(Number(p.stock)>0){const k=p.unit||"Unspecified";a[k]=(a[k]||0)+Number(p.stock);}return a;},{})).map(([unit,qty])=>unit+": "+qty.toLocaleString("en-IN")).join(" · ");return {id:cat._id,name:cat.name,items:items.length,units:units||"—",usableUnits:usableUnits||"—",restricted:items.filter(p=>p.isIssueRestricted).length};});
 const sourceFlagged=sourceProducts.filter(p=>p.isIssueRestricted||/closing columns differ|verify item identity|opening missing/i.test(p.importVerification||"")).slice(0,60);
 const lowStock=stockByProduct.filter(p=>Number(p.reorderLevel)>0&&p.stock<=Number(p.reorderLevel));
 const expired=batchRows.filter(b=>b.expiryDate&&b.expiryDate<today()&&b.onHand>0);
 const expiring=batchRows.filter(b=>b.expiryDate&&b.expiryDate>=today()&&b.expiryDate<=new Date(Date.now()+90*86400000).toISOString().slice(0,10)&&b.onHand>0);
 const inventoryValue=stockByProduct.some(p=>p.stock>0&&(p.purchaseRate===undefined||p.purchaseRate===null))?null:stockByProduct.reduce((n,p)=>n+p.stock*(Number(p.purchaseRate)||0),0);
 const filteredProducts=useMemo(()=>{let a=[...stockByProduct];if(search)a=a.filter(p=>[p.name,p.sku,p.sourceItemCode,p.sourceCategory,p.genericName,p.manufacturer].join(" ").toLowerCase().includes(search.toLowerCase()));if(filter==="low")a=a.filter(p=>Number(p.reorderLevel)>0&&p.stock<=Number(p.reorderLevel));if(filter==="in")a=a.filter(p=>p.stock>0);if(categoryFilter!=="all")a=a.filter(p=>p.categoryId===categoryFilter);a.sort((x,y)=>sort==="stock"?x.stock-y.stock:sort==="value"?(y.stock*(y.purchaseRate||0))-(x.stock*(x.purchaseRate||0)):String(x.name||"").localeCompare(String(y.name||"")));return a;},[stockByProduct,search,sort,filter,categoryFilter]);
 const reportRows=useMemo(()=>{const q=reportSearch.trim().toLowerCase();return stockByProduct.filter(p=>{const category=categories.find(x=>x._id===p.categoryId)?.name||p.sourceCategory||"";const searchable=Object.entries(p).filter(([,v])=>v===null||["string","number","boolean"].includes(typeof v)).map(([k,v])=>k+" "+String(v??"")).concat([category]).join(" ").toLowerCase();if(q&&!searchable.includes(q))return false;if(reportCategory!=="all"&&p.categoryId!==reportCategory)return false;if(reportStockStatus==="in"&&p.stock<=0)return false;if(reportStockStatus==="zero"&&p.stock!==0)return false;if(reportStockStatus==="low"&&!(Number(p.reorderLevel)>0&&p.stock<=Number(p.reorderLevel)))return false;if(reportStockStatus==="restricted"&&!p.isIssueRestricted)return false;if(reportRecordStatus==="active"&&!p.isActive)return false;if(reportRecordStatus==="inactive"&&p.isActive)return false;return true;});},[stockByProduct,categories,reportSearch,reportCategory,reportStockStatus,reportRecordStatus]);
 const reportMovementRows=useMemo(()=>{const q=reportSearch.trim().toLowerCase();return moves.filter(m=>{const p=products.find(x=>x._id===m.productId);const category=categories.find(x=>x._id===p?.categoryId)?.name||p?.sourceCategory||"";const d=m.movementDate?new Date(m.movementDate):null;const day=d&&!isNaN(d)?localDateString(d):"";const type=String(m.movementType||"").toUpperCase();if(reportFrom&&(!day||day<reportFrom))return false;if(reportTo&&(!day||day>reportTo))return false;if(reportCategory!=="all"&&p?.categoryId!==reportCategory)return false;if(reportMovementType!=="all"&&!(reportMovementType==="ADJUSTMENT"?type.includes("ADJUSTMENT"):type===reportMovementType))return false;const hay=[p?.name,p?.sku,p?.sourceItemCode,p?.genericName,p?.manufacturer,category,m.referenceNo,m.notes,m.movementType,m.quantity].join(" ").toLowerCase();return !q||hay.includes(q);}).sort((a,b)=>new Date(b.movementDate||0)-new Date(a.movementDate||0));},[moves,products,categories,reportSearch,reportCategory,reportFrom,reportTo,reportMovementType]);
 const reportExportRows=()=>reportMode==="movements"?reportMovementRows.map(m=>{const p=products.find(x=>x._id===m.productId);return {Date:dateTime(m.movementDate),Created:dateTime(m.createdAt),LastEdited:dateTime(m.lastEditedAt||m.updatedAt),Product:p?.name||"",SKU:p?.sku||"", "Item code":p?.sourceItemCode||"",Category:categories.find(x=>x._id===p?.categoryId)?.name||p?.sourceCategory||"",Type:m.movementType||"",Quantity:m.quantity??0,Reference:m.referenceNo||"",Notes:m.notes||""};}):reportRows.map(p=>({Product:p.name||"",SKU:p.sku||"", "Source item code":p.sourceItemCode||"",Category:categories.find(x=>x._id===p.categoryId)?.name||p.sourceCategory||"", "Generic name":p.genericName||"",Manufacturer:p.manufacturer||"",Unit:p.unit||"", "Usable stock":p.stock??0,"Total on hand":p.total??0,"Reorder level":p.reorderLevel??0,"Purchase rate":p.purchaseRate??"","Selling rate":p.sellingRate??"",MRP:p.mrp??"",GST:p.gstPercent??"",Status:p.isIssueRestricted?"Restricted":p.stock>0?"In stock":"No usable stock", "Active":p.isActive?"Yes":"No", "Verification note":p.importVerification||""}));
 const reportCsvExport=()=>{const rows=reportExportRows();if(!rows.length){setNotice("No report rows match the selected search and filters.");return;}const headers=Object.keys(rows[0]);const csv="\uFEFF"+[headers,...rows.map(r=>headers.map(h=>r[h]))].map(r=>r.map(v=>'"'+String(v??"").replace(/"/g,'""')+'"').join(",")).join("\r\n");const a=document.createElement("a");const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8;"}));a.href=url;a.download="anoopam-stock-filtered-report.csv";a.click();URL.revokeObjectURL(url);};
 const reportExcelExport=async()=>{const rows=reportExportRows();if(!rows.length){setNotice("No report rows match the selected search and filters.");return;}try{const XLSX=await import("xlsx");const ws=XLSX.utils.json_to_sheet(rows);const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,"Inventory Report");XLSX.writeFile(wb,"anoopam-stock-filtered-report.xlsx");}catch(e){setError("Excel export failed: "+(e?.message||String(e)));}};
 const movementProductResults=useMemo(()=>{const q=search.trim().toLowerCase();if(!q)return [];return stockByProduct.filter(p=>[p.name,p.sku,p.sourceItemCode,p.sourceCategory,p.genericName,p.manufacturer,categories.find(c=>c._id===p.categoryId)?.name].filter(Boolean).join(" ").toLowerCase().includes(q)).slice(0,20);},[search,stockByProduct,categories]);
 const startLogin=async e=>{e.preventDefault();setBusy(true);setAuthError("");try{if(!client)throw new Error("Wix client is not configured. Add VITE_WIX_CLIENT_ID in Vercel.");const result=authMode==="login"?await client.auth.login({email,password}):await client.auth.register({email,password});if(result.loginState==="SUCCESS"&&result.data?.sessionToken){const tokens=await client.auth.getMemberTokensForDirectLogin(result.data.sessionToken);client.auth.setTokens(tokens);localStorage.setItem(STORE_KEY,JSON.stringify(tokens));setSigned(true);playIntro();}else if(result.loginState==="EMAIL_VERIFICATION_REQUIRED")setAuthError("Check your email for the verification code, then complete verification to sign in.");else if(result.loginState==="OWNER_APPROVAL_REQUIRED")setAuthError("Your account is awaiting site owner approval.");else setAuthError(result.error||result.errorCode||"Unable to sign in. Check your email and password.");}catch(e){setAuthError(e?.message||String(e));}finally{setBusy(false);}};
 const startGoogleLogin=async()=>{setBusy(true);setAuthError("");try{if(!client)throw new Error("Wix client is not configured. Add VITE_WIX_CLIENT_ID in Vercel.");const callbackUri=window.location.origin+"/";const oauthData=client.auth.generateOAuthData(callbackUri,window.location.href);localStorage.setItem(OAUTH_KEY,JSON.stringify(oauthData));const {authUrl}=await client.auth.getAuthUrl(oauthData,{idp:"google"});window.location.assign(authUrl);}catch(e){localStorage.removeItem(OAUTH_KEY);setAuthError(e?.message||"Unable to start Google sign-in.");setBusy(false);}};

 const importWorkbook=async()=>{
  if(!importFile) return;
  setBusy(true);setError("");setNotice("");setImportSummary(null);setImportStatus("Reading workbook…");
  try{
   const XLSX=await import("xlsx");
   const book=XLSX.read(await importFile.arrayBuffer(),{type:"array",cellDates:true});
   const master=book.Sheets["Stock Master"],daily=book.Sheets["Daily Entry"],start=book.Sheets["Start Here"];
   if(!master||!daily) throw new Error("This workbook must contain the Stock Master and Daily Entry sheets.");
   const masterRows=XLSX.utils.sheet_to_json(master,{header:1,raw:true,defval:null});
   const dailyRows=XLSX.utils.sheet_to_json(daily,{header:1,raw:true,defval:null});
   const dateText=v=>{if(v instanceof Date&&!isNaN(v))return v.toISOString().slice(0,10);if(typeof v==="number"){const q=XLSX.SSF.parse_date_code(v);return q?new Date(Date.UTC(q.y,q.m-1,q.d)).toISOString().slice(0,10):"";}const d=new Date(v);return v&&!isNaN(d)?d.toISOString().slice(0,10):"";};
   const startRows=start?XLSX.utils.sheet_to_json(start,{header:1,raw:true,defval:null}):[];
   const openingDate=dateText(startRows?.[2]?.[1])||"2026-11-24";
   const reportDate=dateText(startRows?.[3]?.[1])||today();
   const sourceRows=masterRows.slice(4).map((r,i)=>({r,row:i+5})).filter(x=>x.r?.[0]!==null&&x.r?.[0]!==undefined&&String(x.r[0]).trim());
   if(!sourceRows.length) throw new Error("No inventory rows were found under Stock Master.");
   const codeCounts={};sourceRows.forEach(x=>{const k=String(x.r[0]).trim().toUpperCase();codeCounts[k]=(codeCounts[k]||0)+1;});
   const cats=[...new Set(sourceRows.map(x=>String(x.r[1]||"").trim()).filter(Boolean))];
   const catId=(i)=>"a11ce002-0000-4000-8000-"+String(i+1).padStart(12,"0");
   const productId=(row)=>"a11ce001-0000-4000-8000-"+String(row).padStart(12,"0");
   const batchId=(row)=>"a11ce003-0000-4000-8000-"+String(row).padStart(12,"0");
   const movementId=(row)=>"a11ce004-0000-4000-8000-"+String(row).padStart(12,"0");
   const catIds=new Map(cats.map((x,i)=>[x,catId(i)]));
   const categoriesData=cats.map((name,i)=>({_id:catId(i),name,description:"Imported from AAYPL_Stock_Control.xlsx. Original grouping retained.",sortOrder:i+1,isActive:true}));
   const productRows=sourceRows.map(({r,row})=>{
    const code=String(r[0]).trim(),category=String(r[1]||"").trim(),rawName=String(r[2]||"").trim(),unit=String(r[3]||"").trim();
    const verification=String(r[8]||"");
    const opening=typeof r[5]==="number"&&Number.isFinite(r[5])?r[5]:null;
    const earlier=typeof r[6]==="number"&&Number.isFinite(r[6])?r[6]:null;
    const openingOnDate=typeof r[9]==="number"&&Number.isFinite(r[9])?r[9]:null;
    const dailyIn=typeof r[10]==="number"&&Number.isFinite(r[10])?r[10]:null;
    const dailyOut=typeof r[11]==="number"&&Number.isFinite(r[11])?r[11]:null;
    const closing=typeof r[12]==="number"&&Number.isFinite(r[12])?r[12]:null;
    const alert=String(r[13]||"");
    const statusCategory=["no use","discontinued/deleted","old unused chemicals","third party stock","wip - large stock"].includes(category.toLowerCase());
    const restricted=statusCategory||opening===null||(closing!==null&&closing<0)||/do not issue|opening missing|verify item identity|source qty|closing columns differ/i.test(verification)||/verify/i.test(unit)||/negative|count needed|check unit|invalid date/i.test(alert);
    const item={_id:productId(row),name:rawName||("Unnamed item ("+code+")"),sku:codeCounts[code.toUpperCase()]>1?code+"-ROW"+row:code,categoryId:catIds.get(category)||"",manufacturer:"",genericName:"",unit:unit||"VERIFY",reorderLevel:0,isActive:!["no use","discontinued/deleted","old unused chemicals"].includes(category.toLowerCase()),sourceItemCode:code,sourceCategory:category,sourceSpecId:String(r[4]||""),sourceSheetRow:String(r[7]||""),sourceMasterRow:row,importVerification:verification,sourceImportId:"AAYPL-STOCK-20261212-V1",isIssueRestricted:restricted,sourceOpeningDate:new Date(openingDate+"T00:00:00"),sourceReportDate:new Date(reportDate+"T00:00:00"),sourceAlert:alert};
    if(opening!==null)item.sourceOpeningBalance=opening;
    if(earlier!==null)item.sourceEarlierClosing=earlier;
    if(openingOnDate!==null)item.sourceOpeningOnDate=openingOnDate;
    if(dailyIn!==null)item.sourceDailyIn=dailyIn;
    if(dailyOut!==null)item.sourceDailyOut=dailyOut;
    if(closing!==null)item.sourceClosingAtImport=closing;
    if(!rawName)item.importVerification=(verification?verification+"; ":"")+"Missing material name in source";
    return {row,code,item,opening};
   });
   const dailyEntries=dailyRows.slice(4).map((r,i)=>({r,row:i+5})).filter(x=>x.r?.[0]!==null&&x.r?.[0]!==undefined&&x.r?.[1]);
   const existing=(await all("Products")).filter(p=>p.sourceImportId==="AAYPL-STOCK-20261212-V1");
   if(existing.length&&!confirm("This workbook import already exists. Re-importing will update its imported records. Continue?")){setImportStatus("Import cancelled.");return;}
   if(!confirm("Import "+productRows.length+" stock-master records, "+cats.length+" categories, "+productRows.filter(x=>x.opening!==null).length+" opening-stock batches and "+dailyEntries.length+" daily movements into Google Sheets? Items with missing/uncertain balances will be marked restricted.")){setImportStatus("Import cancelled.");return;}
   const saveChunks=async(collection,items,label)=>{
    let inserted=0,updated=0,errors=[];
    for(let i=0;i<items.length;i+=100){
     setImportStatus(label+" "+Math.min(i+100,items.length)+" / "+items.length+"…");
     const result=await inventoryAPI.bulkSave(collection,items.slice(i,i+100));
     inserted+=result.inserted||0;updated+=result.updated||0;
     if(result.errors?.length)errors.push(...result.errors);
    }
    if(errors.length)throw new Error(label+" completed with "+errors.length+" row errors. First error: "+errors[0].message);
    return {inserted,updated};
   };
   setImportStatus("Importing categories…");const catResult=await saveChunks("Categories",categoriesData,"Categories");
   setImportStatus("Importing products…");const prodResult=await saveChunks("Products",productRows.map(x=>x.item),"Products");
   const batches=productRows.filter(x=>x.opening!==null).map(x=>({_id:batchId(x.row),productId:productId(x.row),batchNumber:"OPENING-"+openingDate,openingQty:x.opening,sourceImportId:"AAYPL-STOCK-20261212-V1",sourceOpeningDate:new Date(openingDate+"T00:00:00"),sourceSheetRow:x.row}));
   setImportStatus("Importing opening stock…");const batchResult=await saveChunks("StockBatches",batches,"Opening batches");
   const codeMap=new Map();productRows.forEach(x=>{const k=x.code.toUpperCase();if(!codeMap.has(k))codeMap.set(k,[]);codeMap.get(k).push(x);});
   const movements=[],unmatched=[];
   dailyEntries.forEach(({r,row})=>{
    const code=String(r[1]).trim().toUpperCase(),matches=codeMap.get(code)||[];
    if(matches.length!==1){unmatched.push({row,code,reason:matches.length?"Duplicate source code":"No matching stock master item"});return;}
    const item=matches[0],qin=Number(r[4])||0,qout=Number(r[5])||0,check=String(r[8]||"");
    const oneDirection=(qin>0&&qout===0)||(qout>0&&qin===0);
    const entryDate=dateText(r[0]);
    const sourceEntryValid=check==="OK"&&oneDirection&&!!entryDate&&entryDate>=openingDate&&entryDate<=reportDate;
    if(!oneDirection)unmatched.push({row,code,reason:"Entry must contain exactly one positive IN or OUT quantity"});
    const movement={_id:movementId(row),productId:productId(item.row),movementType:qin>0?"IN":"OUT",quantity:qin>0?qin:qout,referenceNo:String(r[6]||("Excel Daily Entry row "+row)),movementDate:new Date(entryDate+"T00:00:00"),notes:String(r[7]||"Imported from Daily Entry"),sourceMovementId:"AAYPL-STOCK-20261212-V1-ROW"+row,sourceSheetRow:row,sourceEntryCheck:check,sourceEntryValid};
    if(item.opening!==null)movement.batchId=batchId(item.row);
    movements.push(movement);
   });
   setImportStatus("Importing daily stock movements…");const moveResult=await saveChunks("StockMovements",movements,"Movements");
   const instructionText=startRows.slice(9,20).filter(row=>row?.[0]).map(row=>String(row[0])+": "+String(row[1]||"")).join("\n");
   const categoryIndexText=startRows.slice(21).filter(row=>row?.some(v=>v!==null&&v!==undefined&&v!=="")).map(row=>row.filter(v=>v!==null&&v!==undefined&&v!=="").join(" | ")).join("\n");
   const invalidDailyEntries=movements.filter(m=>m.sourceEntryValid===false).length;
   const auditRecord={_id:"a11ce005-0000-4000-8000-000000000001",importId:"AAYPL-STOCK-20261212-V1",workbookName:importFile.name,openingDate:new Date(openingDate+"T00:00:00"),reportDate:new Date(reportDate+"T00:00:00"),declaredStockRecords:Number(startRows?.[6]?.[0])||1154,declaredCategories:Number(startRows?.[6]?.[2])||28,dailyEntryCapacity:Number(startRows?.[6]?.[4])||10000,actualMasterRecords:productRows.length,actualCategories:cats.length,validDailyEntries:movements.length-invalidDailyEntries,invalidDailyEntries,sourceInstructions:instructionText,categoryReportIndex:categoryIndexText,reconciliationNotes:"Workbook-declared records/categories differ from actual Stock Master rows/categories. Source rows and validation notes retained; only Daily Entry rows with exact Entry check = OK are included in live stock balances.",importedAt:new Date()};
   setImportStatus("Saving workbook setup and report index…");const auditResult=await saveChunks("StockImportAudit",[auditRecord],"Workbook audit");
   const duplicates=Object.values(codeCounts).filter(n=>n>1).length;
   const missing=productRows.filter(x=>x.opening===null).length;
   const closingMismatches=productRows.filter(x=>/closing columns differ/i.test(x.item.importVerification)).length;
   const unitReview=productRows.filter(x=>/verify/i.test(x.item.unit)).length;
   const unusedRestricted=productRows.filter(x=>["no use","discontinued/deleted","old unused chemicals"].includes(x.item.sourceCategory.toLowerCase())).length;
   const negative=productRows.filter(x=>x.item.sourceClosingAtImport<0).length;
   const summary={products:productRows.length,categories:cats.length,batches:batches.length,movements:movements.length,invalidDailyEntries,missingOpenings:missing,closingMismatches,unitReview,unusedRestricted,duplicateCodes:duplicates,negativeClosings:negative,unmatchedMovements:unmatched.length,declaredCount:Number(startRows?.[6]?.[0])||1154,declaredCategories:Number(startRows?.[6]?.[2])||28,openingDate,reportDate,categoryResult,prodResult,batchResult,moveResult,auditResult,unmatched};
   setImportSummary(summary);setImportStatus("Import finished. Reloading live inventory…");await load();setNotice("Workbook imported. Review source-verification flags before issuing restricted items.");setImportStatus("Import complete.");
  }catch(e){setError(e?.message||String(e));setImportStatus("Import stopped. Correct the issue and retry; stable import IDs prevent duplicate records.");}
  finally{setBusy(false);}
 };
 const signOut=async()=>{try{await client.auth.logout();}catch{}localStorage.removeItem(STORE_KEY);location.reload();};
 const open=(kind,data={})=>{const defaults=["stockin","stockout","adjust"].includes(kind)?{movementDate:localDateTimeValue(),...data}:data;setForm(defaults);setModal(kind);setNotice("");};
 const editMovement=m=>open("movement",{...m,movementDate:localDateTimeValue(m.movementDate),originalQuantity:m.quantity});
 const save=async e=>{e.preventDefault();setBusy(true);setError("");try{
  if(modal==="movement"){const movementDate=new Date(form.movementDate);const quantity=Number(form.quantity);if(!form.productId)throw new Error("Select a product.");if(isNaN(movementDate))throw new Error("Enter a valid movement date and time.");if(!Number.isFinite(quantity)||quantity<=0)throw new Error("Quantity must be greater than zero.");const batch=batchRows.find(b=>b._id===form.batchId);if(form.movementType?.includes("OUT")&&batch&&quantity>batch.onHand+Number(form.originalQuantity||0))throw new Error("Edited quantity would make this batch stock negative.");await patch("StockMovements",form,{productId:form.productId,batchId:form.batchId||"",movementType:form.movementType,quantity,referenceNo:form.referenceNo||"",movementDate,notes:form.notes||"",lastEditedAt:new Date().toISOString(),editCount:Number(form.editCount||0)+1});}
  if(modal==="product"){const data={name:form.name.trim(),sku:form.sku||"",categoryId:form.categoryId||"",manufacturer:form.manufacturer||"",genericName:form.genericName||"",unit:form.unit||"pcs",hsnCode:form.hsnCode||"",gstPercent:Number(form.gstPercent)||0,mrp:Number(form.mrp)||0,purchaseRate:Number(form.purchaseRate)||0,sellingRate:Number(form.sellingRate)||0,reorderLevel:Number(form.reorderLevel)||0,isActive:true};if(form._id)await patch("Products",form,data);else await insert("Products",data);}
  if(modal==="category"){await insert("Categories",{name:form.name.trim(),description:form.description||"",sortOrder:categories.length+1,isActive:true});}
  if(modal==="supplier"){const data={name:form.name.trim(),phone:form.phone||"",email:form.email||"",gstin:form.gstin||"",address:form.address||"",notes:form.notes||"",isActive:true};if(form._id)await patch("Suppliers",form,data);else await insert("Suppliers",data);}
  if(modal==="stockin"){const q=Number(form.quantity);if(!q||q<=0)throw new Error("Enter a quantity greater than zero.");const batch=await insert("StockBatches",{productId:form.productId,batchNumber:form.batchNumber||"—",...(form.expiryDate?{expiryDate:new Date(form.expiryDate+"T00:00:00")}:{}),openingQty:0,purchaseRate:Number(form.purchaseRate)||0,mrp:Number(form.mrp)||0,supplierId:form.supplierId||""});await insert("StockMovements",{productId:form.productId,batchId:batch._id,movementType:"IN",quantity:q,unitCost:Number(form.purchaseRate)||0,referenceNo:form.referenceNo||"",movementDate:new Date(form.movementDate||Date.now()),notes:form.notes||"Stock received"});}
  if(modal==="stockout"){let qty=Number(form.quantity);if(!qty||qty<=0)throw new Error("Enter a quantity greater than zero.");const available=batchRows.filter(b=>b.productId===form.productId&&(!b.expiryDate||b.expiryDate>=today())&&b.onHand>0&&!products.find(p=>p._id===b.productId)?.isIssueRestricted).sort((a,b)=>String(a.expiryDate||"9999").localeCompare(String(b.expiryDate||"9999")));const total=available.reduce((n,b)=>n+b.onHand,0);if(qty>total)throw new Error("Insufficient usable stock. Available: "+total);for(const b of available){if(qty<=0)break;const take=Math.min(qty,b.onHand);await insert("StockMovements",{productId:form.productId,batchId:b._id,movementType:"OUT",quantity:take,unitCost:Number(b.purchaseRate)||0,referenceNo:form.referenceNo||"",movementDate:new Date(form.movementDate||Date.now()),notes:form.notes||"Stock issued"});qty-=take;}}
  if(modal==="adjust"){const qty=Number(form.quantity);if(!qty||qty<=0)throw new Error("Enter an adjustment quantity greater than zero.");const batch=batchRows.find(b=>b._id===form.batchId);if(!batch)throw new Error("Select a batch.");const positive=form.direction==="IN";if(!positive&&qty>batch.onHand)throw new Error("Adjustment cannot reduce stock below zero.");await insert("StockMovements",{productId:batch.productId,batchId:batch._id,movementType:positive?"ADJUSTMENT_IN":"ADJUSTMENT_OUT",quantity:qty,unitCost:Number(batch.purchaseRate)||0,referenceNo:form.referenceNo||"",movementDate:new Date(form.movementDate||Date.now()),notes:form.notes||"Stock adjustment"});}
  setModal("");await load();setNotice("Saved successfully.");
 }catch(e){setError(e?.message||String(e));}finally{setBusy(false);}};
 const csvExport=()=>{const rows=[["Product","SKU","Category","Unit","Stock","Reorder Level","Purchase Rate","Selling Rate"],...stockByProduct.map(p=>[p.name,p.sku,categories.find(c=>c._id===p.categoryId)?.name||"",p.unit,p.stock,p.reorderLevel,p.purchaseRate,p.sellingRate])];const csv=rows.map(r=>r.map(v=>'"'+String(v??"").replace(/"/g,'""')+'"').join(",")).join("\n");const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([csv],{type:"text/csv"}));a.download="anoopam-stock-inventory.csv";a.click();URL.revokeObjectURL(a.href);};
 if(!signed)return <><main className="login-shell"><div className="login-card"><div className="brand-mark"><img src={logoSrc} alt="Anoopam Stock logo" /></div><p className="eyebrow">ANOOPAM AYURVEDIC PHARMACY</p><h1>{authMode==="login"?"Welcome back":"Create staff account"}</h1><p className="muted">Secure inventory access for your team.</p><button type="button" className="google-button" onClick={startGoogleLogin} disabled={busy}><span className="google-g">G</span>{busy?"Connecting…":"Continue with Google"}</button><div className="login-divider"><span>OR CONTINUE WITH EMAIL</span></div><form onSubmit={startLogin}><label>Email address<input type="email" value={email} onChange={e=>setEmail(e.target.value)} required placeholder="name@company.com"/></label><label>Password<input type="password" value={password} onChange={e=>setPassword(e.target.value)} required minLength="6" placeholder="Enter password"/></label>{authError&&<div className="error">{authError}</div>}<button className="primary full" disabled={busy}>{busy?"Please wait…":authMode==="login"?"Sign in":"Create account"}</button></form><button className="text-button" onClick={()=>{setAuthMode(authMode==="login"?"register":"login");setAuthError("");}}>{authMode==="login"?"New staff member? Create an account":"Already registered? Sign in"}</button><p className="tiny muted">Authentication is managed by Wix Members.</p></div></main>{showIntro&&<SplashIntro key={introKey} />}</>;
 return <><div className="app-shell"><aside className="sidebar"><div className="brand"><div className="brand-mark small"><img src={logoSrc} alt="Anoopam Stock logo" /></div><div><b>Anoopam Stock</b><small>INVENTORY CONTROL</small></div></div><div className="nav-label">WORKSPACE</div>{["Overview","Products","Stock batches","Stock movements","Categories","Suppliers","Reports","Import & Audit","System Health"].map((t,i)=><button key={t} className={"nav-item "+(tab===t?"active":"")} onClick={()=>setTab(t)}><span className="nav-icon">{["◫","▦","▤","↕","◈","♧","▥","⇧","♥"][i]}</span>{t}</button>)}<div className="side-bottom"><div className="status-dot"/> Google Sheets database connected<div className="tiny">Signed in as {email}</div><button className="logout" onClick={signOut}>↪ Sign out</button></div></aside>
 <main className="main"><header className="topbar"><div><span className="eyebrow">INVENTORY MANAGEMENT</span><h2>{tab}</h2></div><div className="top-actions">{presenceEnabled&&<div className="presence-wrap"><button type="button" className="presence-chip" onClick={()=>setPresenceOpen(v=>!v)} aria-expanded={presenceOpen}><span className="presence-live-dot"/><b>{presenceUsers.length}</b><span>online</span></button>{presenceOpen&&<div className="presence-popover"><b>Live on website</b>{presenceUsers.length?presenceUsers.map((u,i)=><div className="presence-person" key={u.memberId||u.email||i}><span className="presence-live-dot"/><span>{u.email}</span></div>):<small>No other active members</small>}</div>}</div>}<span className="today">{date(new Date())}</span><button className="primary" onClick={()=>open("stockin")}>＋ Stock in</button></div></header>
 {error&&<div className="error banner">{error}</div>}{notice&&<div className="success banner">{notice}</div>}{loading&&<div className="loading">Loading live inventory…</div>}
 {tab==="Overview"&&<><div className="welcome"><div><span className="eyebrow light">STOCK OVERVIEW</span><h1>Good inventory starts with clarity.</h1><p>Track quantities, batches and expiry from one workspace.</p></div><div className="welcome-art">✳</div></div><div className="stats"><Stat label="Active products" value={products.filter(p=>p.isActive).length} sub="Current active product records" icon="▦"/><Stat label="Usable stock units" value={stockByProduct.reduce((n,p)=>n+p.stock,0).toLocaleString("en-IN")} sub="Excludes expired batches" icon="◫"/><Stat label="Stock value" value={money(inventoryValue)} sub="At purchase rate" icon="₹"/><Stat label="Low stock alerts" value={lowStock.length} sub="At or below reorder level" icon="!" alert={lowStock.length>0}/></div><div className="grid-two"><section className="panel"><div className="panel-head"><div><h3>Low stock</h3><p>Products that need replenishment</p></div><button className="link" onClick={()=>{setTab("Products");setFilter("low");}}>View all →</button></div><ProductTable rows={lowStock.slice(0,6)} categories={categories} compact/></section><section className="panel"><div className="panel-head"><div><h3>Expiry watch</h3><p>Expiring within 90 days</p></div><button className="link" onClick={()=>setTab("Reports")}>View report →</button></div>{expiring.length?expiring.slice(0,6).map(b=><div className="expiry-row" key={b._id}><div><b>{productName(b.productId)}</b><small>Batch {b.batchNumber||"—"}</small></div><div className="right"><b>{b.onHand} units</b><small>{date(b.expiryDate)}</small></div></div>):<Empty text="No batches expiring in the next 90 days."/>}</section></div><section className="panel"><div className="panel-head"><div><h3>Recent stock movements</h3><p>Latest inventory activity</p></div><button className="link" onClick={()=>setTab("Stock movements")}>All movements →</button></div><MovementTable rows={[...moves].sort((a,b)=>new Date(b.movementDate)-new Date(a.movementDate)).slice(0,7)} 