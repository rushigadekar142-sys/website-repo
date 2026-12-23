import { subscribeMember,getMemberState } from "/js/wix/member-store.js";
import { queryItems } from "/js/vistaar/sheets.js";
import { accessToken } from "/js/wix/client.js";
const s={member:null,projects:[],projectId:"all",contacts:[],tasks:[],campaigns:[],content:[],appointments:[],sales:[],invoices:[],busy:false,error:""};
const $=x=>document.querySelector(x);
const esc=x=>String(x===undefined||x===null?"":x).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function role(p){const e=String(s.member&&s.member.loginEmail||"").toLowerCase();if(!p||!e)return"none";if(String(p.createdBy||"").toLowerCase()===e)return"owner";const m=(p.memberEmails||[]).find(x=>String(x).split("::")[0].trim().toLowerCase()===e);return m?String(m).split("::")[1]||"viewer":"none";}
async function moduleList(module,projectId){const token=await accessToken(),r=await fetch("/api/socialsense-modules",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},body:JSON.stringify({action:"list",module,projectId,limit:200,offset:0})});const j=await r.json();if(!r.ok||!j.success)throw new Error(j.error||"Dashboard data request failed.");return j.data||[];}
function selectedProjects(){return s.projectId==="all"?s.projects:s.projects.filter(p=>p._id===s.projectId);}
function scoped(arr){const ids=new Set(selectedProjects().map(p=>p._id));return arr.filter(x=>ids.has(x.projectId));}
function monthKey(d){const x=new Date(d);return isNaN(x)? "":x.getFullYear()+"-"+String(x.getMonth()+1).padStart(2,"0");}
function card(label,value,hint){return '<article class="sd-kpi"><small>'+label+'</small><b>'+value+'</b><span>'+hint+'</span></article>';}
function chart(title,items){const max=Math.max(1,...items.map(x=>x.value));return '<section class="sd-panel"><h3>'+title+'</h3><div class="sd-bars">'+items.map(x=>'<div class="sd-bar"><div class="sd-bar-value">'+x.value+'</div><div class="sd-bar-track"><i style="height:'+Math.max(3,x.value/max*100)+'%"></i></div><small>'+esc(x.label)+'</small></div>').join("")+'</div></section>';}
function render(){
 const host=$("#socialsense-dashboard");if(!host)return;
 const projs=selectedProjects(),ids=new Set(projs.map(p=>p._id)),leads=scoped(s.contacts),tasks=scoped(s.tasks),content=s.content,appointments=s.appointments,sales=s.sales,invoices=s.invoices;
 const now=new Date(),month=monthKey(now),start=new Date(now.getFullYear(),now.getMonth(),1);
 const won=sales.filter(x=>(x.data||{}).stage==="Won"),revenue=won.reduce((a,x)=>a+Number((x.data||{}).amount||0),0);
 const openTasks=tasks.filter(x=>!["completed","cancelled"].includes(String(x.status||"").toLowerCase()));
 const pendingContent=content.filter(x=>["client approval","revision requested","internal review"].includes(String((x.data||{}).status||"").toLowerCase()));
 const upcoming=appointments.filter(x=>{const d=new Date((x.data||{}).scheduledAt||0);return !isNaN(d)&&d>=now&& !["Cancelled","Completed","No-show"].includes((x.data||{}).status);});
 const pendingInvoices=invoices.filter(x=>!["paid","cancelled"].includes(String((x.data||{}).status||"").toLowerCase()));
 const monthLeads=leads.filter(x=>monthKey(x._createdDate||x.importedAt||x.createdAt)===month);
 const monthSales=won.filter(x=>monthKey((x.data||{}).saleDate)===month);
 const months=[];for(let i=5;i>=0;i--){const d=new Date(now.getFullYear(),now.getMonth()-i,1);months.push({key:monthKey(d),label:d.toLocaleDateString("en-IN",{month:"short"}),value:leads.filter(x=>monthKey(x._createdDate||x.importedAt||x.createdAt)===monthKey(d)).length});}
 const pendingAmount=pendingInvoices.reduce((a,x)=>a+Number((x.data||{}).amount||0),0);
 const isAgency=projs.some(p=>role(p)==="owner"||role(p)==="editor");
 host.innerHTML='<section class="sd-head"><div><span>SOCIALSENSE · BUSINESS OVERVIEW</span><h1>'+(s.projectId==="all"?"Agency Dashboard":"Client Dashboard")+'</h1><p>Live totals from records in your authorized workspaces. Missing integrations are not replaced with sample data.</p></div><div class="sd-controls"><select id="sd-project"><option value="all" '+(s.projectId==="all"?"selected":"")+'>All accessible workspaces</option>'+s.projects.map(p=>'<option value="'+esc(p._id)+'" '+(p._id===s.projectId?"selected":"")+'>'+esc(p.name||"Workspace")+'</option>').join("")+'</select><button class="sd-btn" id="sd-refresh">Refresh</button></div></section>'+
 (s.error?'<div class="sd-error">'+esc(s.error)+'</div>':'')+
 '<section class="sd-kpis">'+card("Accessible clients",s.projects.length,"Workspaces you can access")+card("Total leads",leads.length,monthLeads.length+" added this month")+card("Converted sales",won.length,"₹"+revenue.toLocaleString("en-IN")+" recorded revenue")+card("Open tasks",openTasks.length,"Across selected workspaces")+card("Content approvals",pendingContent.length,"Awaiting review / revision")+card("Upcoming appointments",upcoming.length,"Scheduled future bookings")+card("Pending invoices",pendingInvoices.length,"₹"+pendingAmount.toLocaleString("en-IN")+" recorded due amount")+card("Completed tasks",tasks.filter(x=>String(x.status||"").toLowerCase()==="completed").length,"Marked complete")+'</section>'+
 '<div class="sd-grid">'+chart("Lead generation · last 6 months",months)+chart("Sales revenue · last 6 months",months.map(m=>({label:m.label,value:won.filter(x=>monthKey((x.data||{}).saleDate)===m.key).reduce((a,x)=>a+Number((x.data||{}).amount||0),0)})))+
 '<section class="sd-panel"><h3>Client and workspace health</h3><div class="sd-list">'+projs.map(p=>'<div><b>'+esc(p.name||"Workspace")+'</b><span>'+esc(role(p))+'</span><small>'+leads.filter(x=>x.projectId===p._id).length+' leads · '+tasks.filter(x=>x.projectId===p._id).length+' tasks</small></div>').join("")+'</div></section>'+
 '<section class="sd-panel"><h3>Integration data availability</h3><div class="sd-integration"><b>Meta Ads</b><span>Use Meta Ads Manager for connected account metrics. Advertising spend is not estimated here.</span></div><div class="sd-integration"><b>Instagram / Facebook</b><span>Connect an eligible Meta business account to retrieve permitted analytics.</span></div><div class="sd-integration"><b>Google Workspace</b><span>Manage OAuth connections in Google Integrations.</span></div></section></div>'+
 '<section class="sd-panel"><h3>Upcoming appointments</h3>'+(upcoming.length?'<div class="sd-list">'+upcoming.slice(0,8).map(x=>'<div><b>'+esc((x.data||{}).title||"Appointment")+'</b><span>'+esc(new Date((x.data||{}).scheduledAt).toLocaleString("en-IN"))+'</span><small>'+esc((x.data||{}).contact||"")+'</small></div>').join("")+'</div>':'<p class="sd-muted">No upcoming appointments recorded.</p>')+'</section>';
}
async function load(){
 s.busy=true;s.error="";render();
 try{
  const [p,c,t,k]=await Promise.all([queryItems("projects",{limit:200,skip:0}),queryItems("contacts",{limit:200,skip:0}),queryItems("tasks",{limit:200,skip:0}),queryItems("campaigns",{limit:200,skip:0})]);
  s.projects=(p.items||[]).filter(x=>role(x)!=="none");s.contacts=c.items||[];s.tasks=t.items||[];s.campaigns=k.items||[];
  if(s.projectId!=="all"&&!s.projects.some(x=>x._id===s.projectId))s.projectId="all";
  const ids=selectedProjects().map(x=>x._id);
  const collected={content:[],appointments:[],sales:[],invoices:[]};
  for(const id of ids){const results=await Promise.all(["content","appointments","sales","invoices"].map(m=>moduleList(m,id).catch(()=>[])));["content","appointments","sales","invoices"].forEach((m,i)=>collected[m].push(...results[i].map(x=>Object.assign({projectId:id},x))));}
  s.content=collected.content;s.appointments=collected.appointments;s.sales=collected.sales;s.invoices=collected.invoices;
 }catch(e){s.error=e.message;}
 finally{s.busy=false;render();}
}
function mount(){
 const nav=document.querySelector(".main-nav"),wrap=document.querySelector(".page-wrap");if(!nav||!wrap||$("#socialsense-dashboard"))return;
 const label=document.createElement("span");label.className="nav-label";label.textContent="DASHBOARDS";nav.appendChild(label);
 const add=(text,view)=>{const b=document.createElement("button");b.className="nav-item";b.textContent=text;b.addEventListener("click",()=>{["crm-page","socialsense-ops","socialsense-tools","socialsense-google","socialsense-ai"].forEach(id=>{const x=$("#"+id);if(x)x.style.display="none";});$("#socialsense-dashboard").style.display="block";s.projectId=view==="agency"?"all":(s.projects[0]?._id||"all");load();});nav.appendChild(b);};
 add("Agency Dashboard","agency");add("Client Dashboard","client");
 const host=document.createElement("div");host.id="socialsense-dashboard";host.style.display="none";wrap.appendChild(host);
 const style=document.createElement("style");style.textContent=".sd-head{display:flex;justify-content:space-between;align-items:end;gap:15px;margin:12px 0 20px}.sd-head span{font-size:10px;letter-spacing:.14em;color:#8655ae;font-weight:800}.sd-head h1{font-size:28px;margin:6px 0}.sd-head p,.sd-muted{color:var(--muted,#777)}.sd-controls{display:flex;gap:8px}.sd-controls select{padding:10px;border:1px solid var(--line,#ddd);border-radius:9px}.sd-btn{padding:10px 14px;border:0;border-radius:9px;background:#342044;color:#fff}.sd-kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin-bottom:14px}.sd-kpi,.sd-panel{padding:16px;border:1px solid var(--line,#e8e4ec);border-radius:13px;background:var(--surface,#fff)}.sd-kpi{display:grid;gap:7px}.sd-kpi small,.sd-kpi span{color:var(--muted,#777);font-size:12px}.sd-kpi b{font-size:22px}.sd-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;margin-bottom:14px}.sd-panel h3{margin:0 0 15px;font-size:15px}.sd-bars{height:175px;display:flex;align-items:end;justify-content:space-around;gap:12px}.sd-bar{height:100%;flex:1;display:flex;flex-direction:column;align-items:center;justify-content:end;gap:6px}.sd-bar-value{font-size:11px}.sd-bar-track{height:120px;width:100%;display:flex;align-items:end;justify-content:center}.sd-bar-track i{display:block;width:55%;border-radius:6px 6px 0 0;background:#8d69aa;min-height:3px}.sd-bar small{font-size:11px;color:var(--muted,#777)}.sd-list{display:grid;gap:9px}.sd-list>div{display:grid;grid-template-columns:1fr auto;gap:4px;padding:9px 0;border-bottom:1px solid var(--line,#eee)}.sd-list small{grid-column:1/-1;color:var(--muted,#777)}.sd-list span{font-size:12px;color:var(--muted,#777)}.sd-integration{display:grid;gap:4px;padding:10px 0;border-bottom:1px solid var(--line,#eee)}.sd-integration span{font-size:12px;color:var(--muted,#777)}.sd-error{padding:12px;border:1px solid #e5baba;color:#a33;border-radius:10px;margin-bottom:12px}@media(max-width:900px){.sd-kpis{grid-template-columns:repeat(2,1fr)}}@media(max-width:650px){.sd-head{align-items:stretch;flex-direction:column}.sd-grid{grid-template-columns:1fr}.sd-kpis{grid-template-columns:1fr}}";
 document.head.appendChild(style);
 host.addEventListener("change",e=>{if(e.target.id==="sd-project"){s.projectId=e.target.value;load();}});
 host.addEventListener("click",e=>{if(e.target.id==="sd-refresh")load();});
 document.addEventListener("click",e=>{if(e.target.closest("[data-crm-view]")){host.style.display="none";$("#crm-page").style.display="block";}});
}
async function onMember(v){if(!v||v.loading||!v.loggedIn||!v.member)return;s.member=v.member;mount();if(!s.projects.length){const p=await queryItems("projects",{limit:200,skip:0}).catch(()=>({items:[]}));s.projects=(p.items||[]).filter(x=>role(x)!=="none");}}
function start(){mount();const v=getMemberState();if(!v.loading)onMember(v);subscribeMember(onMember);}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",start);else start();