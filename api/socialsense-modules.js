const crypto = require("crypto");
const WIX_MEMBER_URL = "https://www.wixapis.com/members/v1/members/my?fieldSet=FULL";
const MODULES = new Set(["content","appointments","sales","invoices","competitors","reviews","files","support","services","notifications","social","proposals","reports","assets","integrations","clientprofiles","employees","audit"]);
function send(res,status,data){res.statusCode=status;res.setHeader("Content-Type","application/json; charset=utf-8");res.setHeader("Cache-Control","no-store");res.end(JSON.stringify(data));}
function rowsOf(v){if(Array.isArray(v))return v;if(Array.isArray(v&&v.items))return v.items;if(Array.isArray(v&&v.records))return v.records;return [];}
async function sheets(payload){
 const url=process.env.VISTAAR_SHEETS_API_URL,secret=process.env.VISTAAR_SHEETS_API_SECRET;
 if(!url||!secret)throw new Error("Google Sheets database is not configured.");
 const r=await fetch(url,{method:"POST",headers:{"Content-Type":"text/plain;charset=utf-8"},body:JSON.stringify(Object.assign({},payload,{token:secret})),redirect:"follow",signal:AbortSignal.timeout(25000)});
 const t=await r.text();let j;try{j=JSON.parse(t)}catch(e){throw new Error("Invalid Google Sheets response.");}
 if(!r.ok||j.success!==true)throw new Error(j.error||"Google Sheets operation failed.");
 return Object.prototype.hasOwnProperty.call(j,"data")?j.data:j;
}
async function allSettings(){
 const all=[];
 for(let offset=0;offset<20000;offset+=500){const d=await sheets({action:"list",collection:"settings",limit:500,offset});const page=rowsOf(d&&d.data!==undefined?d.data:d);all.push.apply(all,page);if(page.length<500)return all;}
 throw new Error("Workspace module data exceeds the safe read limit.");
}
async function member(req){
 const token=String(req.headers.authorization||"").replace(/^Bearer\s+/i,"").trim();if(!token)return null;
 const r=await fetch(WIX_MEMBER_URL,{headers:{Authorization:token},signal:AbortSignal.timeout(12000)});if(!r.ok)return null;
 const d=await r.json(),m=d&&d.member;if(!m||!m.id||!m.loginEmail||["PENDING","BLOCKED","REJECTED"].includes(String(m.status||"").toUpperCase()))return null;
 return {id:m.id,email:m.loginEmail};
}
function role(project,email){
 const e=String(email||"").trim().toLowerCase();if(!project||!e)return "none";
 if(String(project.createdBy||"").trim().toLowerCase()===e)return "owner";
 const a=Array.isArray(project.memberEmails)?project.memberEmails:[];
 const found=a.find(x=>String(x).split("::")[0].trim().toLowerCase()===e);
 return found?(String(found).split("::")[1]||"viewer").toLowerCase():"none";
}
async function writeEvent(projectId,moduleName,data,actor){const now=new Date().toISOString(),id="ss_evt_"+crypto.randomUUID(),record={_id:id,kind:"socialsense_module",module:moduleName,projectId,data,createdAt:now,updatedAt:now,createdBy:actor,updatedBy:actor};await sheets({action:"upsert",collection:"settings",id,record});}
function safeObject(v){
 if(!v||typeof v!=="object"||Array.isArray(v))throw Object.assign(new Error("Record data must be an object."),{status:400});
 const s=JSON.stringify(v);if(s.length>50000)throw Object.assign(new Error("Record exceeds the 50 KB limit."),{status:413});return JSON.parse(s);
}
module.exports=async function(req,res){
 if(req.method!=="POST"){res.setHeader("Allow","POST");return send(res,405,{success:false,error:"Method not allowed."});}
 try{
  let raw="";for await(const chunk of req){raw+=chunk.toString("utf8");if(Buffer.byteLength(raw)>150000)return send(res,413,{success:false,error:"Request too large."});}
  const input=JSON.parse(raw||"{}"),moduleName=String(input.module||"").toLowerCase(),action=String(input.action||"").toLowerCase(),projectId=String(input.projectId||"");
  if(!MODULES.has(moduleName)||!["list","upsert","delete"].includes(action))return send(res,400,{success:false,error:"Unsupported module operation."});
  const who=await member(req);if(!who)return send(res,401,{success:false,error:"Your session expired. Sign in again."});
  if(moduleName==="audit"&&action!=="list")return send(res,403,{success:false,error:"Audit history is read-only."});
  if(!projectId)return send(res,400,{success:false,error:"Select a workspace first."});
  const project=await sheets({action:"get",collection:"projects",id:projectId});
  const access=role(project,who.email);
  if(!project||access==="none"||/paused|suspended|archived/i.test(String(project.status||"")))return send(res,403,{success:false,error:"You do not have access to this workspace."});
  const elevated=["owner","editor","manager","client-admin","super-admin"].includes(access);
  const employee=["employee"].includes(access)&&["content","appointments","assets","support"].includes(moduleName);
  const clientStaff=["client-staff"].includes(access)&&["content","appointments","support","reviews"].includes(moduleName);
  if(action!=="list"&&!elevated&&!employee&&!clientStaff)return send(res,403,{success:false,error:"Your workspace role cannot edit this module."});
  if(action==="delete"&&["employee","client-staff","client-admin"].includes(access))return send(res,403,{success:false,error:"Your role cannot delete workspace records."});
  const all=await allSettings();
  const own=all.filter(x=>x&&x.kind==="socialsense_module"&&x.projectId===projectId&&x.module===moduleName);
  if(action==="list"){
   own.sort((a,b)=>String(b.updatedAt||"").localeCompare(String(a.updatedAt||"")));
   const offset=Math.max(0,Number(input.offset)||0),limit=Math.max(1,Math.min(200,Number(input.limit)||100));
   return send(res,200,{success:true,data:own.slice(offset,offset+limit).map(x=>({id:x._id,data:x.data||{},createdAt:x.createdAt,updatedAt:x.updatedAt,createdBy:x.createdBy,updatedBy:x.updatedBy})),total:own.length,hasNext:offset+limit<own.length,role:access});
  }
  const id=String(input.id||"");
  if(action==="delete"){
   const old=own.find(x=>x._id===id);if(!old)return send(res,404,{success:false,error:"Record not found."});
   await sheets({action:"delete",collection:"settings",id:id});await writeEvent(projectId,"audit",{action:"delete",module:moduleName,recordId:id,actor:who.email,summary:"Deleted "+moduleName+" record."},who.email);return send(res,200,{success:true,deleted:true});
  }
  const data=safeObject(input.data),old=id?own.find(x=>x._id===id):null;
  if(id&&!old)return send(res,404,{success:false,error:"Record not found or access denied."});
  const now=new Date().toISOString(),record={_id:old?old._id:"ss_"+crypto.randomUUID(),kind:"socialsense_module",module:moduleName,projectId:projectId,data:data,createdAt:old?old.createdAt:now,updatedAt:now,createdBy:old?old.createdBy:who.email,updatedBy:who.email};
  await sheets({action:"upsert",collection:"settings",id:record._id,record:record});
  if(moduleName!=="audit"){const event={action:old?"update":"create",module:moduleName,recordId:record._id,actor:who.email,summary:(old?"Updated ":"Created ")+moduleName+" record."};if(moduleName==="content"){event.fromStatus=old&&old.data?old.data.status||"":"";event.toStatus=data.status||"";event.comment=data.approvalComment||data.revision||"";}await writeEvent(projectId,"audit",event,who.email);}
  if(moduleName==="content"&&["client approval","approved","revision requested"].includes(String(data.status||"").toLowerCase())&&(!old||String((old.data||{}).status||"")!==String(data.status||""))){await writeEvent(projectId,"notifications",{title:"Content "+data.status,message:(data.title||"Content item")+" · "+(data.revision||data.caption||"Status changed"),type:"Content Approval",status:"Published",relatedModule:"content",relatedId:record._id},who.email);}
  if(moduleName==="appointments"&&!old){await writeEvent(projectId,"notifications",{title:"Appointment created",message:(data.title||"Appointment")+" · "+(data.scheduledAt||""),type:"Appointment Reminder",status:"Published",relatedModule:"appointments",relatedId:record._id},who.email);}
  if(moduleName==="support"&&!old){await writeEvent(projectId,"notifications",{title:"New support ticket",message:data.title||"Client support request",type:"Announcement",status:"Published",relatedModule:"support",relatedId:record._id},who.email);}
  if(moduleName==="invoices"&&["sent","overdue"].includes(String(data.status||"").toLowerCase())&&(!old||String((old.data||{}).status||"")!==String(data.status||""))){await writeEvent(projectId,"notifications",{title:"Invoice "+data.status,message:(data.invoiceNumber||data.title||"Invoice")+" · ₹"+(data.amount||0),type:"Invoice Reminder",status:"Published",relatedModule:"invoices",relatedId:record._id},who.email);}
  return send(res,200,{success:true,data:{id:record._id,data:data,createdAt:record.createdAt,updatedAt:record.updatedAt,createdBy:record.createdBy}});
 }catch(e){return send(res,Number(e.status)||(e.name==="TimeoutError"?504:400),{success:false,error:e.message||"Module request failed."});}
};