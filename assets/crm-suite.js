import { subscribeMember, getMemberState } from "/js/wix/member-store.js";
import { queryItems, insertItem, patchItemFields } from "/js/vistaar/sheets.js";
import { accessToken } from "/js/wix/client.js";

const COL = { projects: "EkdantProjects", contacts: "EkdantContacts", activity: "EkdantActivity", tasks: "EkdantTasks", campaigns: "EkdantCampaigns" };
const STAGES = ["New Lead", "Attempted", "Connected", "Interested", "Proposal Sent", "Negotiation", "Converted / Won", "Lost"];
const OUTCOMES = ["Interested", "Not Interested", "No Answer", "Busy", "Switch Off", "Wrong Number", "Call Back Later", "Meeting Scheduled", "Converted", "Lost"];
const $ = (s, root = document) => root.querySelector(s);
const esc = v => String(v == null ? "" : v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const dateFmt = v => v ? new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(v)) : "—";
const dayStart = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
const state = { member: null, projects: [], contacts: [], activities: [], tasks: [], campaigns: [], view: "overview", query: "", projectId: "", stage: "all", sourceFilter: "all", assigneeFilter: "all", metaAds: { accounts: [], accountId: "", datePreset: "last_30d", campaigns: [], summary: null, loading: false, error: "", warning: "", projectId: "" } };
let mounted = false;

async function allItems(collection) {
  const out = [];
  let skip = 0, page;
  do {
    page = await queryItems(collection, { limit: 100, skip });
    out.push(...(page.items || []));
    skip += 100;
  } while (page.hasNext);
  return out;
}
function baseRole(p) {
  const me = String(state.member && state.member.loginEmail || "").toLowerCase();
  if (!p || !me) return "none";
  if (String(p.createdBy || "").toLowerCase() === me) return "owner";
  const share = (p.memberEmails || []).find(x => String(x).split("::")[0].toLowerCase() === me);
  return share ? String(share).split("::")[1] || "viewer" : "none";
}
function role(p) {
  if (/paused|suspended|archived/i.test(String(p?.status || ""))) return "none";
  const r=baseRole(p);
  return ["manager","employee","client-admin","client-staff","super-admin"].includes(r)?"editor":r;
}
function allowedProjects() { return state.projects.filter(p => role(p) !== "none"); }
function leads() {
  const ids = new Set(allowedProjects().map(p => p._id));
  let rows = state.contacts.filter(c => ids.has(c.projectId));
  if (state.projectId) rows = rows.filter(c => c.projectId === state.projectId);
  if (state.query) {
    const q = state.query.toLowerCase();
    rows = rows.filter(c => [c.leadId, c.businessName, c.company, c.contactPerson, c.phone, c.whatsapp, c.email, c.city, c.source, c.campaign, c.assignedTo].some(v => String(v || "").toLowerCase().includes(q)));
  }
  if (state.stage !== "all") rows = rows.filter(c => (c.status || "New Lead") === state.stage);
  if (state.sourceFilter !== "all") rows = rows.filter(c => (c.source || "Unspecified") === state.sourceFilter);
  if (state.assigneeFilter !== "all") rows = rows.filter(c => (c.assignedTo || "Unassigned") === state.assigneeFilter);
  return rows;
}
async function reload() {
  const [projects, contacts, activities, tasks, campaigns] = await Promise.all([allItems(COL.projects), allItems(COL.contacts), allItems(COL.activity), allItems(COL.tasks), allItems(COL.campaigns)]);
  state.projects = projects;
  const ids = new Set(allowedProjects().map(p => p._id));
  state.contacts = contacts.filter(c => ids.has(c.projectId)).map(c => ({ ...c, id: c._id, status: c.status || "New Lead" }));
  state.activities = activities.filter(a => ids.has(a.projectId));
  state.tasks = tasks.filter(t => ids.has(t.projectId));
  state.campaigns = campaigns.filter(c => ids.has(c.projectId));
  render();
}
function toast(message) {
  const stack = $("#toast-stack");
  if (!stack) return;
  const item = document.createElement("div");
  item.className = "toast";
  item.textContent = message;
  stack.append(item);
  setTimeout(() => item.remove(), 3500);
}
function setView(view) {
  state.view = view;
  document.querySelectorAll("[data-crm-view]").forEach(b => b.classList.toggle("crm-active", b.dataset.crmView === view));
  render();
  if (view === "meta-ads") loadMetaAds().catch(err => { state.metaAds.error = err.message; state.metaAds.loading = false; render(); });
}
function head(kicker, title, description, actions) {
  return '<div class="crm-head"><div><span class="eyebrow">' + kicker + '</span><h1>' + title + '</h1><p>' + description + '</p></div><div class="crm-head-actions">' + (actions || "") + '</div></div>';
}
function stat(label, value, hint, view) {
  return '<button class="crm-stat" data-crm-nav="' + view + '"><span>' + label + '</span><b>' + value + '</b><small>' + hint + '</small></button>';
}
function projectSelect() {
  return '<select id="crm-project-filter" class="select-control"><option value="">All projects</option>' + allowedProjects().map(p => '<option value="' + esc(p._id) + '" ' + (state.projectId === p._id ? "selected" : "") + '>' + esc(p.name) + '</option>').join("") + '</select>';
}
function overview() {
  const rows = leads(), today = dayStart(), tomorrow = new Date(today); tomorrow.setDate(tomorrow.getDate() + 1);
  const due = rows.filter(c => c.followUpAt && new Date(c.followUpAt) >= today && new Date(c.followUpAt) < tomorrow);
  const overdue = rows.filter(c => c.followUpAt && new Date(c.followUpAt) < today && !["Converted / Won", "Lost", "Not Interested", "Wrong Number"].includes(c.status));
  const calls = state.activities.filter(a => a.activityType === "Call");
  const count = s => rows.filter(c => c.status === s).length;
  const sourceCounts = {};
  rows.forEach(c => { const k = c.source || "Unspecified"; sourceCounts[k] = (sourceCounts[k] || 0) + 1; });
  const recent = state.activities.slice().sort((a, b) => new Date(b.happenedAt || 0) - new Date(a.happenedAt || 0)).slice(0, 6);
  return head("CRM OVERVIEW", "Vistaar CRM", "Your sales activity, lead pipeline and follow-ups in one workspace.", '<button class="btn btn-secondary" data-crm-nav="pipeline">Open pipeline</button><button class="btn btn-primary" data-crm-action="new-lead">＋ Add lead</button>') +
    '<div class="crm-filter-row">' + projectSelect() + '<span class="crm-muted">' + rows.length + ' leads across ' + allowedProjects().length + ' projects</span></div>' +
    '<div class="crm-stats">' +
    stat("Total Leads", rows.length, "All active records", "leads") +
    stat("New Leads Today", rows.filter(c => new Date(c._createdDate || c.importedAt || 0) >= today && new Date(c._createdDate || c.importedAt || 0) < tomorrow).length, "Received today", "leads") +
    stat("Calls Completed", calls.length, "Logged call attempts", "calls") +
    stat("Interested Leads", count("Interested"), "Potential customers", "pipeline") +
    stat("Follow-ups Today", due.length, "Due today", "due") +
    stat("Overdue Follow-ups", overdue.length, "Require attention", "overdue") +
    stat("Converted Leads", count("Converted / Won"), "Successfully closed", "customers") +
    stat("Lost Leads", count("Lost") + count("Not Interested"), "Unsuccessful prospects", "leads") +
    stat("Open Tasks", state.tasks.filter(t => !["completed", "cancelled"].includes(String(t.status || "").toLowerCase())).length, "Across your projects", "tasks") +
    stat("Campaigns", state.campaigns.length, "Campaign records", "campaigns") +
    '</div><div class="crm-two-col"><section class="panel"><div class="panel-head"><div><div class="panel-title">Lead pipeline</div><div class="panel-sub">Current distribution by stage</div></div><button class="panel-action" data-crm-nav="pipeline">View pipeline →</button></div>' +
    STAGES.map(s => { const n = count(s); return '<div class="crm-bar-row"><span>' + esc(s) + '</span><div class="bar-track"><div class="bar-fill" style="width:' + (n / Math.max(1, rows.length) * 100) + '%"></div></div><b>' + n + '</b></div>'; }).join("") +
    '</section><section class="panel"><div class="panel-head"><div><div class="panel-title">Lead sources</div><div class="panel-sub">Where enquiries are coming from</div></div></div>' +
    Object.entries(sourceCounts).sort((a, b) => b[1] - a[1]).slice(0, 7).map(x => '<div class="crm-metric"><span>' + esc(x[0]) + '</span><b>' + x[1] + '</b></div>').join("") +
    '</section></div><section class="panel"><div class="panel-head"><div><div class="panel-title">Upcoming attention</div><div class="panel-sub">Due and overdue follow-ups</div></div><button class="panel-action" data-crm-nav="due">Open follow-ups →</button></div>' +
    (due.concat(overdue).slice(0, 6).map(c => '<div class="crm-follow-row"><div><b>' + esc(c.businessName || c.contactPerson || "Lead") + '</b><small>' + esc(c.phone || "") + ' · ' + dateFmt(c.followUpAt) + '</small></div><button class="btn btn-secondary" data-crm-action="call" data-id="' + c.id + '">Log call</button></div>').join("") || '<p class="crm-muted">No follow-ups require attention.</p>') +
    '</section><section class="panel"><div class="panel-head"><div><div class="panel-title">Recent activity</div><div class="panel-sub">Latest team updates</div></div></div>' +
    (recent.map(a => '<div class="crm-follow-row"><div><b>' + esc(a.callOutcome || a.newStatus || a.activityType || "Activity") + '</b><small>' + esc(a.actorName || a.actorEmail || "Team member") + ' · ' + dateFmt(a.happenedAt) + '</small></div><span class="crm-muted">' + esc(a.remark || "") + '</span></div>').join("") || '<p class="crm-muted">No activity recorded yet.</p>') + '</section>';
}
function leadTable(rows) {
  return '<div class="crm-table-wrap"><table class="crm-table"><thead><tr><th>Lead ID</th><th>Business / Contact</th><th>Phone</th><th>Source</th><th>Assigned To</th><th>Stage</th><th>Next Follow-up</th><th>Action</th></tr></thead><tbody>' +
    rows.map(c => '<tr><td>' + esc(c.leadId || c.srNo || "—") + '</td><td><button class="crm-link" data-crm-action="detail" data-id="' + c.id + '">' + esc(c.businessName || c.contactPerson || "Unnamed") + '</button><small>' + esc(c.company || c.city || c.category || "") + '</small></td><td><a href="tel:' + esc(c.phone || "") + '">' + esc(c.phone || "—") + '</a></td><td>' + esc(c.source || "—") + '</td><td>' + esc(c.assignedTo || "Unassigned") + '</td><td><span class="status-pill">' + esc(c.status || "New Lead") + '</span></td><td>' + dateFmt(c.followUpAt) + '</td><td><button class="btn btn-secondary" data-crm-action="call" data-id="' + c.id + '">Log call</button></td></tr>').join("") +
    '</tbody></table></div>';
}
function leadList() {
  const rows = leads();
  return head("LEAD MANAGEMENT", "All Leads", "Search and manage the full lead database.", '<button class="btn btn-primary" data-crm-action="new-lead">＋ Add lead</button>') +
    '<div class="crm-filter-row"><input id="crm-search" class="input-control" placeholder="Search name, phone, company, lead ID…" value="' + esc(state.query) + '">' + projectSelect() + '<select id="crm-stage-filter" class="select-control"><option value="all">All stages</option>' + STAGES.map(s => '<option ' + (state.stage === s ? "selected" : "") + '>' + esc(s) + '</option>').join("") + '</select><select id="crm-source-filter" class="select-control"><option value="all">All sources</option>' + [...new Set(state.contacts.map(c=>c.source||"Unspecified"))].map(x=>'<option value="'+esc(x)+'" '+(state.sourceFilter===x?"selected":"")+' >'+esc(x)+'</option>').join("") + '</select><select id="crm-assignee-filter" class="select-control"><option value="all">All assignees</option>' + [...new Set(state.contacts.map(c=>c.assignedTo||"Unassigned"))].map(x=>'<option value="'+esc(x)+'" '+(state.assigneeFilter===x?"selected":"")+' >'+esc(x)+'</option>').join("") + '</select></div>' + leadTable(rows);
}
function pipeline() {
  const rows = leads();
  return head("SALES OPERATIONS", "Lead Pipeline", "Move prospects through the sales process and record every change.", '<button class="btn btn-primary" data-crm-action="new-lead">＋ Add lead</button>') +
    '<div class="crm-filter-row">' + projectSelect() + '</div><div class="crm-board">' +
    STAGES.map(s => '<section class="crm-stage" data-drop-stage="' + esc(s) + '"><header><b>' + esc(s) + '</b><span>' + rows.filter(c => c.status === s).length + '</span></header>' +
      rows.filter(c => c.status === s).map(c => '<article class="crm-lead-card" draggable="true" data-drag-lead="' + c.id + '"><button class="crm-link" data-crm-action="detail" data-id="' + c.id + '">' + esc(c.businessName || c.contactPerson || "Unnamed") + '</button><small>' + esc(c.phone || "No phone") + '</small><div class="crm-card-bottom"><span>' + esc(c.priority || "Normal") + '</span><select class="select-control" data-crm-status="' + c.id + '"><option value="">Move to…</option>' + STAGES.map(x => '<option ' + (x === s ? "disabled" : "") + '>' + esc(x) + '</option>').join("") + '</select></div></article>').join("") + '</section>').join("") + '</div>';
}
function followups(kind) {
  const rows = leads(), today = dayStart(), tomorrow = new Date(today); tomorrow.setDate(tomorrow.getDate() + 1);
  const filtered = rows.filter(c => {
    if (!c.followUpAt) return false;
    const d = new Date(c.followUpAt);
    return kind === "due" ? d >= today && d < tomorrow : kind === "upcoming" ? d >= tomorrow : d < today;
  }).sort((a, b) => new Date(a.followUpAt) - new Date(b.followUpAt));
  const title = kind === "due" ? "Due Today" : kind === "upcoming" ? "Upcoming" : "Overdue";
  return head("FOLLOW-UP MANAGER", title, "Every reminder is attached to its lead and assigned owner.", '<button class="btn btn-secondary" data-crm-nav="due">Due Today</button><button class="btn btn-secondary" data-crm-nav="upcoming">Upcoming</button><button class="btn btn-secondary" data-crm-nav="overdue">Overdue</button>') +
    '<div class="crm-filter-row">' + projectSelect() + '<span class="crm-muted">' + filtered.length + ' follow-ups</span></div>' +
    (filtered.length ? leadTable(filtered) : '<section class="panel crm-empty"><b>No ' + title.toLowerCase() + ' follow-ups</b><p>Scheduled reminders will appear here.</p></section>');
}
function calls() {
  const rows = state.activities.filter(a => a.activityType === "Call").sort((a, b) => new Date(b.happenedAt || 0) - new Date(a.happenedAt || 0));
  return head("CALL MANAGEMENT", "Call History", "A searchable timeline of logged calls and outcomes.", "") +
    '<div class="crm-table-wrap"><table class="crm-table"><thead><tr><th>When</th><th>Lead</th><th>Outcome</th><th>Employee</th><th>Duration</th><th>Notes</th><th>Follow-up</th></tr></thead><tbody>' +
    rows.map(a => { const c = state.contacts.find(x => x.id === a.contactId); return '<tr><td>' + dateFmt(a.happenedAt) + '</td><td>' + esc(c ? c.businessName || c.contactPerson : a.contactId) + '</td><td>' + esc(a.callOutcome || a.newStatus || "—") + '</td><td>' + esc(a.actorName || a.actorEmail || "—") + '</td><td>' + (a.callDurationSeconds || 0) + ' sec</td><td>' + esc(a.remark || "—") + '</td><td>' + dateFmt(a.followUpAt) + '</td></tr>'; }).join("") + '</tbody></table></div>';
}
function reports() {
  const rows = leads(), total = rows.length;
  const count = s => rows.filter(c => c.status === s).length;
  const won = count("Converted / Won"), lost = count("Lost") + count("Not Interested");
  const active = Math.max(0, total - won - lost);
  const conversion = total ? Math.round(won / total * 100) : 0;
  const sourceCounts = {}, stageCounts = {};
  const geoCounts = {};
  rows.forEach(c => {
    const source = String(c.source || "Unspecified").trim() || "Unspecified";
    sourceCounts[source] = (sourceCounts[source] || 0) + 1;
    const stage = c.status || "New Lead";
    stageCounts[stage] = (stageCounts[stage] || 0) + 1;
    const city = String(c.city || c.area || c.location || c.state || "Location not recorded").trim();
    geoCounts[city] = (geoCounts[city] || 0) + 1;
  });
  const allSources = Object.entries(sourceCounts).sort((a,b) => b[1]-a[1]);
  const sourceList = allSources.length > 6 ? [...allSources.slice(0,5), ["Other sources", allSources.slice(5).reduce((n,x)=>n+x[1],0)]] : allSources;
  const sourceColors = ["#0f8b68","#62b991","#9bcfb3","#8ba6d9","#c3a7e8","#e0b56e"];
  let cursor = 0;
  const gradient = sourceList.length ? sourceList.map((x,i) => {
    const from = cursor / Math.max(1,total) * 100; cursor += x[1];
    return sourceColors[i % sourceColors.length] + " " + from + "% " + (cursor / Math.max(1,total) * 100) + "%";
  }).join(",") : "#edf2ef 0% 100%";
  const geoList = Object.entries(geoCounts).sort((a,b) => b[1]-a[1]).slice(0,8);
  const maxGeo = Math.max(1,...geoList.map(x=>x[1]));
  const stageList = STAGES.map(s=>[s,stageCounts[s]||0]).filter(x=>x[1]>0);
  const maxStage = Math.max(1,...stageList.map(x=>x[1]));
  const calls = state.activities.filter(a=>a.activityType==="Call").length;
  const followups = rows.filter(c=>c.followUpAt && new Date(c.followUpAt)>=dayStart()).length;
  const meter = (label,value,sub,percent,color) => '<div class="analytics-meter"><div class="analytics-meter-head"><span>'+label+'</span><b>'+value+'</b></div><div class="analytics-meter-track"><i style="width:'+Math.max(0,Math.min(100,percent))+'%;--meter-color:'+color+'"></i></div><small>'+sub+'</small></div>';
  return head("ANALYTICS & INSIGHTS","Reports & Performance","A live visual breakdown of your current CRM records. Use the project filter to compare individual workspaces.",'<button class="btn btn-secondary" data-crm-action="export">Export CSV</button>') +
    '<div class="crm-filter-row">'+projectSelect()+'<span class="crm-muted">Based on '+total+' visible lead records</span></div>' +
    '<div class="analytics-kpis">' +
      '<article class="analytics-kpi"><span>Total leads</span><b>'+total+'</b><small>Current filtered database</small><div class="analytics-kpi-icon">◎</div></article>' +
      '<article class="analytics-kpi"><span>Converted / won</span><b>'+won+'</b><small>Successfully closed leads</small><div class="analytics-kpi-icon">↗</div></article>' +
      '<article class="analytics-kpi"><span>Call activities</span><b>'+calls+'</b><small>Logged call records</small><div class="analytics-kpi-icon">⌕</div></article>' +
      '<article class="analytics-kpi"><span>Follow-ups due</span><b>'+followups+'</b><small>Today and overdue</small><div class="analytics-kpi-icon">◷</div></article>' +
    '</div>' +
    '<div class="analytics-grid">' +
      '<section class="panel analytics-panel"><div class="panel-head"><div><div class="panel-title">Conversion performance</div><div class="panel-sub">Won leads as a share of all visible leads</div></div><span class="analytics-tag">LIVE</span></div>' +
        '<div class="conversion-layout"><div class="conversion-gauge" style="--gauge-value:'+conversion+'"><div><b>'+conversion+'%</b><small>Conversion</small></div></div><div class="conversion-legend"><div><i class="legend-dot won"></i><span>Converted / won</span><b>'+won+'</b></div><div><i class="legend-dot active"></i><span>In progress</span><b>'+active+'</b></div><div><i class="legend-dot lost"></i><span>Lost / not interested</span><b>'+lost+'</b></div></div></div>' +
        meter("Interested leads",count("Interested"),"Leads currently marked interested",total?count("Interested")/total*100:0,"#70b991") +
      '</section>' +
      '<section class="panel analytics-panel"><div class="panel-head"><div><div class="panel-title">Lead source mix</div><div class="panel-sub">Where your enquiries originate</div></div></div>' +
        '<div class="source-chart-layout"><div class="source-donut" style="background:conic-gradient('+gradient+')"><div><b>'+total+'</b><small>Leads</small></div></div><div class="source-legend">'+(sourceList.map((x,i)=>'<div><i style="background:'+sourceColors[i%sourceColors.length]+'"></i><span>'+esc(x[0])+'</span><b>'+x[1]+'</b></div>').join("")||'<small class="crm-muted">No source data recorded yet.</small>')+'</div></div>' +
      '</section>' +
    '</div>' +
    '<section class="panel analytics-panel"><div class="panel-head"><div><div class="panel-title">Pipeline distribution</div><div class="panel-sub">Lead count and share at each sales stage</div></div><span class="analytics-tag">'+stageList.length+' active stages</span></div>' +
      '<div class="pipeline-chart">'+STAGES.map(s=>{const n=stageCounts[s]||0;return '<div class="pipeline-chart-row"><div class="pipeline-chart-label">'+esc(s)+'</div><div class="pipeline-chart-track"><i style="width:'+(n/maxStage*100)+'%"></i></div><b>'+n+'</b><small>'+(total?Math.round(n/total*100):0)+'%</small></div>';}).join("")+'</div>' +
    '</section>' +
    '<section class="panel analytics-panel"><div class="panel-head"><div><div class="panel-title">Geographical lead distribution</div><div class="panel-sub">Ranked by city, area or available location field in your lead records</div></div><span class="analytics-tag">LOCATION</span></div>' +
      '<div class="geo-grid">'+(geoList.map((x,i)=>'<article class="geo-card"><div class="geo-card-top"><span class="geo-pin">⌖</span><small>#'+(i+1)+'</small></div><b>'+esc(x[0])+'</b><div class="geo-count">'+x[1]+' <span>leads</span></div><div class="geo-track"><i style="width:'+(x[1]/maxGeo*100)+'%"></i></div><small>'+ (total?Math.round(x[1]/total*100):0)+'% of visible leads</small></article>').join("")||'<p class="crm-muted">No geographical data recorded. Add city, area or location values to lead profiles to populate this section.</p>')+'</div>' +
    '</section>' +
    '<section class="panel analytics-panel"><div class="panel-head"><div><div class="panel-title">Performance meters</div><div class="panel-sub">Quick operational indicators from the current CRM data</div></div></div>' +
      meter("Converted leads",won,total+" total leads",total?won/total*100:0,"#16845f") +
      meter("Interested leads",count("Interested"),"Currently interested",total?count("Interested")/total*100:0,"#6eb88f") +
      meter("Lost / not interested",lost,"Closed without conversion",total?lost/total*100:0,"#d68b87") +
    '</section>';
}

function companies(){
 const groups={};
 leads().forEach(c=>{const k=String(c.company||c.businessName||"Unassigned company");(groups[k]||(groups[k]=[])).push(c)});
 return head("ACCOUNT MANAGEMENT","Companies & Accounts","Company groups are derived from existing lead records.",'<button class="btn btn-secondary" data-crm-action="export">Export CSV</button>')+
 '<div class="crm-filter-row">'+projectSelect()+'<span class="crm-muted">'+Object.keys(groups).length+' company groups</span></div>'+
 '<div class="crm-company-grid">'+Object.entries(groups).map(([name,rows])=>'<article class="panel crm-company-card"><h3>'+esc(name)+'</h3><b>'+rows.length+' contacts</b><div class="crm-company-people">'+rows.map(c=>'<button class="crm-link" data-crm-action="detail" data-id="'+c.id+'">'+esc(c.contactPerson||c.businessName)+'</button>').join("")+'</div></article>').join("")+'</div>';
}
function activitiesView(){
 const rows=state.activities.slice().sort((a,b)=>new Date(b.happenedAt||0)-new Date(a.happenedAt||0));
 return head("ENGAGEMENT HISTORY","Activities & Meetings","Timeline for calls, meetings, emails, tasks, status changes and notes.",'<button class="btn btn-primary" data-crm-action="new-activity">＋ Log activity</button>')+
 '<div class="crm-filter-row">'+projectSelect()+'<span class="crm-muted">'+rows.length+' activities</span></div><section class="panel">'+
 rows.map(a=>{const c=state.contacts.find(x=>x.id===a.contactId);return '<article class="crm-activity-item"><div><b>'+esc(a.activityType||"Activity")+' · '+esc(c?(c.businessName||c.contactPerson):"Workspace")+'</b><p>'+esc(a.remark||a.nextAction||a.callOutcome||a.newStatus||"Activity recorded")+'</p><small>'+dateFmt(a.happenedAt)+' · '+esc(a.actorName||a.actorEmail||"Team member")+'</small></div></article>'}).join("")+'</section>';
}
function teamView(){
 return head("TEAM & PERMISSIONS","Team access","Assign Super Admin, Manager, Employee, Client Admin, Client Staff, Editor or Viewer access for this workspace.",'')+'<section class="panel">'+allowedProjects().map(p=>'<article class="crm-team-project"><div><b>'+esc(p.name)+'</b><small>'+esc(role(p))+'</small></div><div>'+(p.memberEmails||[]).map(x=>{const a=String(x).split("::");return '<span class="crm-member-chip">'+esc(a[0])+' · '+esc(a[1]||"viewer")+'</span>'}).join("")+'</div>'+(role(p)==="owner"?'<button class="btn btn-secondary" data-crm-action="manage-access" data-id="'+p._id+'">Manage access</button>':'')+'</article>').join("")+'<div class="crm-security-note"><b>Project access is enforced</b><p>Every CRM API request is authenticated against the Wix member session. The server checks project membership before returning records; Editors and Owners can update records, while only Owners can change project sharing.</p></div></section>';
}
function automationView(){
 const rules=[["autoFollow","Default follow-up for new leads","New lead → next-day follow-up"],["stageLog","Pipeline stage history","Stage changed → activity timeline entry"],["wonLog","Won-deal reporting","Converted / Won → preserve deal value"]];
 const p=state.projects.find(x=>x._id===state.projectId);
 return head("WORKFLOW AUTOMATION","Automation rules","Configure project workflow defaults. Scheduled jobs and outbound messaging require a backend service.",'')+'<div class="crm-filter-row">'+projectSelect()+'</div><section class="panel">'+
 (p&&["owner","editor"].includes(role(p))?rules.map(([k,t,d])=>'<label class="crm-rule-row"><div><b>'+t+'</b><small>'+d+'</small></div><input type="checkbox" data-automation-rule="'+k+'" '+((p.automationRules||{})[k]?"checked":"")+'></label>').join(""):'<p class="crm-muted">Select an editable project to configure rules.</p>')+
 '<p class="crm-muted crm-rule-footnote">Rules are stored on the project; they do not send emails, WhatsApp messages or scheduled notifications by themselves.</p></section>';
}
function newActivityModal(){
 const rows=leads();if(!rows.length){toast("Add a lead first.");return}
 openModal("Log activity",'<form id="crm-activity-form"><div class="crm-form-grid"><label>Related lead *<select name="contactId" required>'+rows.map(c=>'<option value="'+c.id+'">'+esc(c.businessName||c.contactPerson||c.phone)+'</option>').join("")+'</select></label><label>Activity type<select name="activityType"><option>Meeting</option><option>Email</option><option>Task</option><option>Note</option></select></label><label>Date & time<input name="happenedAt" type="datetime-local"></label><label>Next action<input name="nextAction"></label><label class="crm-wide">Notes<textarea name="remark"></textarea></label></div><div class="crm-modal-actions"><button type="button" class="btn btn-secondary" data-crm-action="close">Cancel</button><button class="btn btn-primary">Save activity</button></div></form>');
}
async function saveActivity(form){
 const d=new FormData(form),c=state.contacts.find(x=>x.id===String(d.get("contactId")||""));if(!c)throw Error("Lead not found.");
 if(!["owner","editor"].includes(role(state.projects.find(p=>p._id===c.projectId))))throw Error("No edit access.");
 await insertItem(COL.activity,{projectId:c.projectId,contactId:c.id,activityType:String(d.get("activityType")),happenedAt:d.get("happenedAt")?new Date(d.get("happenedAt")):new Date(),nextAction:String(d.get("nextAction")||""),remark:String(d.get("remark")||""),actorEmail:state.member.loginEmail||"",actorName:state.member.displayName||""});
 closeModal();await reload();toast("Activity saved.");
}
async function saveAutomationRule(k,v){
 const p=state.projects.find(x=>x._id===state.projectId);if(!p||!["owner","editor"].includes(role(p)))throw Error("Choose an editable project.");
 const rules={...(p.automationRules||{}),[k]:v};await patchItemFields(COL.projects,p._id,{automationRules:rules});p.automationRules=rules;toast("Workflow rule saved.");
}
function manageAccess(id){
 const p=state.projects.find(x=>x._id===id);if(!p||role(p)!=="owner")return;
 const members=(p.memberEmails||[]).map(x=>{const a=String(x).split("::");return {email:a[0],role:a[1]||"viewer"}});
 openModal("Manage project access",'<form id="crm-access-form" data-id="'+id+'"><div class="field"><label>Team member email</label><input name="email" type="email" required></div><div class="field"><label>Role</label><select name="accessRole"><option value="super-admin">Super Admin</option><option value="manager">Manager</option><option value="employee">Employee</option><option value="client-admin">Client Admin</option><option value="client-staff">Client Staff</option><option value="editor">Editor</option><option value="viewer">Viewer</option></select></div><div>'+members.map(x=>'<span class="crm-member-chip">'+esc(x.email)+' · '+esc(x.role)+'</span>').join("")+'</div><div class="crm-modal-actions"><button type="button" class="btn btn-secondary" data-crm-action="close">Cancel</button><button class="btn btn-primary">Save access</button></div></form>');
}
async function saveAccess(form){
 const p=state.projects.find(x=>x._id===form.dataset.id);if(!p||role(p)!=="owner")throw Error("Only the owner can change access.");
 const d=new FormData(form),email=String(d.get("email")||"").trim().toLowerCase(),r=String(d.get("accessRole")||"viewer");if(!email)throw Error("Email required.");
 const members=(p.memberEmails||[]).filter(x=>String(x).split("::")[0].toLowerCase()!==email);members.push(email+"::"+r);
 await patchItemFields(COL.projects,p._id,{memberEmails:members});closeModal();await reload();toast("Project access saved.");
}


function tasksView() {
  const rows = state.tasks.filter(t => !state.projectId || t.projectId === state.projectId).sort((a,b) => new Date(a.dueAt || 8640000000000000) - new Date(b.dueAt || 8640000000000000));
  return head("WORK MANAGEMENT", "Tasks", "Assign work, set due dates and track completion across your projects.", '<button class="btn btn-primary" data-crm-action="new-task">＋ Add task</button>') +
    '<div class="crm-filter-row">' + projectSelect() + '<span class="crm-muted">' + rows.filter(t => !["completed","cancelled"].includes(String(t.status || "").toLowerCase())).length + ' open · ' + rows.length + ' total</span></div>' +
    (rows.length ? '<div class="crm-table-wrap"><table class="crm-table"><thead><tr><th>TASK</th><th>PROJECT</th><th>ASSIGNED TO</th><th>PRIORITY</th><th>DUE DATE</th><th>STATUS</th></tr></thead><tbody>' +
      rows.map(t => { const p = state.projects.find(x => x._id === t.projectId); const c = state.contacts.find(x => x.id === t.relatedContactId); return '<tr><td><b>' + esc(t.title || "Untitled task") + '</b><small>' + esc(t.description || (c ? "Lead: " + (c.businessName || c.contactPerson || c.phone) : t.taskType || "")) + '</small></td><td>' + esc(p?.name || "—") + '</td><td>' + esc(t.assignedTo || "Unassigned") + '</td><td>' + esc(t.priority || "Normal") + '</td><td>' + dateFmt(t.dueAt) + '</td><td><select class="select-control" data-task-status="' + esc(t._id) + '"><option value="Open" ' + ((t.status || "Open") === "Open" ? "selected" : "") + '>Open</option><option value="In Progress" ' + (t.status === "In Progress" ? "selected" : "") + '>In Progress</option><option value="Completed" ' + (t.status === "Completed" ? "selected" : "") + '>Completed</option><option value="Cancelled" ' + (t.status === "Cancelled" ? "selected" : "") + '>Cancelled</option></select></td></tr>'; }).join("") +
      '</tbody></table></div>' : '<section class="panel crm-empty"><b>No tasks yet</b><p>Create a task and assign it to a team member.</p><button class="btn btn-primary" data-crm-action="new-task">＋ Add task</button></section>');
}
function campaignsView() {
  const rows = state.campaigns.filter(c => !state.projectId || c.projectId === state.projectId).sort((a,b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
  const totalBudget = rows.reduce((n,c) => n + Number(c.budget || 0), 0);
  const totalSpent = rows.reduce((n,c) => n + Number(c.spent || 0), 0);
  const totalLeads = rows.reduce((n,c) => n + Number(c.leadsGenerated || 0), 0);
  return head("CAMPAIGN MANAGEMENT", "Campaigns", "Track marketing campaigns, budgets, spend and lead outcomes.", '<button class="btn btn-primary" data-crm-action="new-campaign">＋ Add campaign</button>') +
    '<div class="crm-filter-row">' + projectSelect() + '<span class="crm-muted">' + rows.length + ' campaigns · ₹' + totalBudget.toLocaleString("en-IN") + ' planned budget · ₹' + totalSpent.toLocaleString("en-IN") + ' spent · ' + totalLeads + ' leads</span></div>' +
    (rows.length ? '<div class="crm-table-wrap"><table class="crm-table"><thead><tr><th>CAMPAIGN</th><th>PROJECT</th><th>PLATFORM</th><th>STATUS</th><th>BUDGET</th><th>SPENT</th><th>LEADS</th><th>CONVERSIONS</th></tr></thead><tbody>' +
      rows.map(c => { const p = state.projects.find(x => x._id === c.projectId); return '<tr><td><b>' + esc(c.name || "Untitled campaign") + '</b><small>' + esc(c.objective || c.description || c.type || "") + '</small></td><td>' + esc(p?.name || "—") + '</td><td>' + esc(c.platform || "—") + '</td><td><span class="status-pill">' + esc(c.status || "Planned") + '</span></td><td>₹' + Number(c.budget || 0).toLocaleString("en-IN") + '</td><td>₹' + Number(c.spent || 0).toLocaleString("en-IN") + '</td><td>' + Number(c.leadsGenerated || 0) + '</td><td>' + Number(c.conversions || 0) + '</td></tr>'; }).join("") +
      '</tbody></table></div>' : '<section class="panel crm-empty"><b>No campaigns yet</b><p>Add a campaign to track spend and results.</p><button class="btn btn-primary" data-crm-action="new-campaign">＋ Add campaign</button></section>');
}


function workspacesView() {
  const rows = state.projects.filter(p => baseRole(p) !== "none").slice().sort((a,b) => new Date(b.createdAt || b._createdDate || 0) - new Date(a.createdAt || a._createdDate || 0));
  return head("CLIENT & PROJECT ADMIN", "Workspaces", "Each Vistaar project is a separate working space with its own leads, tasks, campaigns and team access.", '<button class="btn btn-primary" data-crm-action="new-workspace">＋ Create workspace</button>') +
    '<div class="crm-filter-row"><span class="crm-muted">' + rows.length + ' workspaces available to this account</span></div>' +
    (rows.length ? '<div class="crm-table-wrap"><table class="crm-table"><thead><tr><th>WORKSPACE</th><th>YOUR ROLE</th><th>LEADS</th><th>TASKS</th><th>CAMPAIGNS</th><th>STATUS</th><th>ACTION</th></tr></thead><tbody>' +
      rows.map(p => { const own = baseRole(p) === "owner"; const contacts = state.contacts.filter(c => c.projectId === p._id).length; const tasks = state.tasks.filter(t => t.projectId === p._id).length; const campaigns = state.campaigns.filter(c => c.projectId === p._id).length; return '<tr><td><b>' + esc(p.name || "Untitled workspace") + '</b><small>' + esc(p.description || "Client workspace") + '</small></td><td>' + esc(baseRole(p)) + '</td><td>' + contacts + '</td><td>' + tasks + '</td><td>' + campaigns + '</td><td><span class="status-pill">' + esc(p.status || "Active") + '</span></td><td><button class="btn btn-secondary" data-crm-action="open-workspace" data-id="' + p._id + '">Open</button> ' + (own ? '<button class="btn btn-secondary" data-crm-action="toggle-workspace" data-id="' + p._id + '">' + (/paused|suspended|archived/i.test(p.status || "") ? "Reactivate" : "Pause") + '</button>' : '') + '</td></tr>'; }).join("") +
      '</tbody></table></div>' : '<section class="panel crm-empty"><b>No workspaces yet</b><p>Create a workspace for a client or project.</p><button class="btn btn-primary" data-crm-action="new-workspace">＋ Create workspace</button></section>');
}
function newWorkspaceModal() {
  openModal("Create client workspace", '<form id="crm-workspace-form"><div class="crm-form-grid"><label>Workspace name *<input name="name" required></label><label>Status<select name="status"><option>Active</option><option>Paused</option></select></label><label class="crm-wide">Description<textarea name="description" placeholder="Client, business or project details"></textarea></label></div><div class="crm-modal-actions"><button type="button" class="btn btn-secondary" data-crm-action="close">Cancel</button><button class="btn btn-primary">Create workspace</button></div></form>');
}
async function saveWorkspace(form) {
  const d = new FormData(form), name = String(d.get("name") || "").trim();
  if (!name) throw Error("Workspace name is required.");
  const saved = await insertItem(COL.projects, { name, description: String(d.get("description") || "").trim(), createdBy: state.member.loginEmail || "", memberEmails: [], memberRoles: {}, status: String(d.get("status") || "Active"), createdAt: new Date() });
  if (!saved?._id) throw Error("Wix did not confirm that the workspace was saved.");
  closeModal(); await reload(); toast("Workspace created successfully.");
}
async function toggleWorkspace(id) {
  const p = state.projects.find(x => x._id === id);
  if (!p || baseRole(p) !== "owner") throw Error("Only the workspace owner can change its status.");
  const paused = /paused|suspended|archived/i.test(p.status || "");
  const status = paused ? "Active" : "Paused";
  await patchItemFields(COL.projects, id, { status });
  await insertItem(COL.activity, { projectId: id, contactId: "", activityType: "Workspace status", happenedAt: new Date(), actorEmail: state.member.loginEmail || "", actorName: state.member.displayName || "", remark: p.name + " → " + status });
  await reload(); toast("Workspace " + status.toLowerCase() + ".");
}

function money(value, currency) {
  const amount = Number(value || 0);
  try { return new Intl.NumberFormat("en-IN", { style: "currency", currency: currency || "INR", maximumFractionDigits: 2 }).format(amount); }
  catch (_) { return amount.toLocaleString("en-IN", { maximumFractionDigits: 2 }); }
}
function compact(value) { return Number(value || 0).toLocaleString("en-IN"); }
function campaignInsight(campaign) {
  const raw = campaign && campaign.insights && campaign.insights.data;
  return Array.isArray(raw) && raw.length ? raw[0] : {};
}
function metaAdsView() {
  const m = state.metaAds, project = state.projects.find(p => p._id === m.projectId);
  const accounts = m.accounts || [], selected = accounts.find(a => a.id === m.accountId);
  const campaigns = m.campaigns || [];
  const insights = campaigns.map(campaignInsight);
  const sum = key => insights.reduce((n, x) => n + Number(x[key] || 0), 0);
  const currency = selected?.currency || "INR";
  const aggregate = m.summary || {};
  const spend = Number(aggregate.spend ?? sum("spend"));
  const impressions = Number(aggregate.impressions ?? sum("impressions"));
  // Account-level reach is deduplicated by Meta. Summing campaign reach double-counts people.
  const reach = Number(aggregate.reach ?? 0);
  const clicks = Number(aggregate.clicks ?? sum("clicks"));
  const cpm = Number(aggregate.cpm ?? (impressions ? spend / impressions * 1000 : 0));
  const ctr = Number(aggregate.ctr ?? (impressions ? clicks / impressions * 100 : 0));
  const projectOptions = allowedProjects().map(p => '<option value="' + esc(p._id) + '" ' + (p._id === m.projectId ? "selected" : "") + '>' + esc(p.name || "Untitled project") + '</option>').join("");
  const accountOptions = accounts.map(a => '<option value="' + esc(a.id) + '" ' + (a.id === m.accountId ? "selected" : "") + '>' + esc(a.name || a.id) + ' · ' + esc(a.id) + '</option>').join("");
  const dateOptions = [["today","Today"],["yesterday","Yesterday"],["last_7d","Last 7 days"],["last_14d","Last 14 days"],["last_30d","Last 30 days"],["this_month","This month"],["last_month","Last month"]].map(x => '<option value="' + x[0] + '" ' + (m.datePreset === x[0] ? "selected" : "") + '>' + x[1] + '</option>').join("");
  const rows = campaigns.map(c => {
    const i = campaignInsight(c), actions = Array.isArray(i.actions) ? i.actions : [];
    const results = actions.reduce((n, a) => n + Number(a.value || 0), 0);
    return '<tr><td><b>' + esc(c.name || "Untitled campaign") + '</b><small>' + esc(c.id || "") + '</small></td><td>' + esc(c.objective || "—") + '</td><td><span class="status-pill">' + esc(c.effective_status || c.status || "—") + '</span></td><td>' + money(i.spend, currency) + '</td><td>' + compact(i.impressions) + '</td><td>' + compact(i.reach) + '</td><td>' + (i.cpm ? money(i.cpm, currency) : "—") + '</td><td>' + (i.ctr ? Number(i.ctr).toFixed(2) + "%" : "—") + '</td><td>' + compact(i.clicks) + '</td><td>' + (results ? compact(results) : "—") + '</td></tr>';
  }).join("");
  return head("META MARKETING API", "Meta Ads Manager", "Campaign delivery and performance insights from your connected Meta Ad Account.", '<button class="btn btn-secondary" data-crm-action="meta-connect">Connect / Reconnect Meta</button><button class="btn btn-primary" data-crm-action="meta-refresh" ' + (m.loading ? "disabled" : "") + '>↻ Refresh insights</button>') +
    '<div class="crm-filter-row"><select id="meta-project-select" class="select-control">' + projectOptions + '</select><select id="meta-account-select" class="select-control" ' + (!accounts.length ? "disabled" : "") + '><option value="">Choose Ad Account</option>' + accountOptions + '</select><select id="meta-date-select" class="select-control">' + dateOptions + '</select><span class="crm-muted">' + (selected ? esc(selected.timezoneName || "") : "") + '</span></div>' +
    (m.error ? '<div class="notice">' + esc(m.error) + '</div>' : "") + (m.warning ? '<div class="notice">' + esc(m.warning) + '</div>' : "") +
    (m.loading ? '<section class="panel meta-empty">Loading Meta Ads insights…</section>' :
      !accounts.length ? '<section class="panel meta-empty"><b>No Ad Account connected to this project</b><p>Use Connect / Reconnect Meta above, sign in with the Facebook profile that has access to the Ad Account, and approve the ads_read permission.</p></section>' :
      !selected ? '<section class="panel meta-empty">Select an Ad Account to view campaigns.</section>' :
      '<div class="crm-stats meta-ads-stats">' +
      '<div class="crm-stat"><span>Amount Spent</span><b>' + money(spend,currency) + '</b><small>' + esc(selected.name) + '</small></div>' +
      '<div class="crm-stat"><span>Impressions</span><b>' + compact(impressions) + '</b><small>Ad views</small></div>' +
      '<div class="crm-stat"><span>Reach</span><b>' + compact(reach) + '</b><small>Unique accounts reached</small></div>' +
      '<div class="crm-stat"><span>Clicks</span><b>' + compact(clicks) + '</b><small>All clicks reported by Meta</small></div>' +
      '<div class="crm-stat"><span>Average CPM</span><b>' + money(cpm,currency) + '</b><small>Per 1,000 impressions</small></div>' +
      '<div class="crm-stat"><span>Overall CTR</span><b>' + ctr.toFixed(2) + '%</b><small>Clicks ÷ impressions</small></div>' +
      '</div><section class="panel meta-ads-table-panel"><div class="panel-head"><div><div class="panel-title">Campaign performance</div><div class="panel-sub">' + campaigns.length + ' campaigns · ' + esc(m.datePreset.replace(/_/g," ")) + '</div></div></div>' +
      (rows ? '<div class="crm-table-wrap"><table class="crm-table meta-ads-table"><thead><tr><th>Campaign</th><th>Objective</th><th>Delivery</th><th>Spend</th><th>Impressions</th><th>Reach</th><th>CPM</th><th>CTR</th><th>Clicks</th><th>Actions</th></tr></thead><tbody>' + rows + '</tbody></table></div>' : '<div class="meta-empty">No campaigns were returned for this date range.</div>') + '</section>');
}
async function loadMetaAds() {
  const m = state.metaAds;
  const readable = allowedProjects();
  if (!readable.length) { m.error = "Create a project or ask its owner to share one with you."; m.accounts = []; m.campaigns = []; render(); return; }
  if (!m.projectId || !readable.some(p => p._id === m.projectId)) m.projectId = (readable.find(p => p._id === state.projectId) || readable[0])._id;
  m.loading = true; m.error = ""; m.warning = ""; render();
  try {
    const token = await accessToken();
    const response = await fetch("/api/meta-ads?action=accounts&projectId=" + encodeURIComponent(m.projectId), { headers: { Authorization: "Bearer " + token } });
    const data = await response.json();
    if (!response.ok || !data.success) throw new Error(data.error || "Could not load connected Ad Accounts.");
    m.accounts = Array.isArray(data.accounts) ? data.accounts : [];
    if (!m.accounts.some(a => a.id === m.accountId)) m.accountId = m.accounts[0]?.id || "";
    if (m.accountId) await loadMetaCampaigns(token);
    else m.campaigns = [];
  } catch (error) { m.error = error.message || "Meta Ads could not be loaded."; }
  finally { m.loading = false; render(); }
}
async function loadMetaCampaigns(existingToken) {
  const m = state.metaAds;
  if (!m.accountId) { m.campaigns = []; return; }
  const token = existingToken || await accessToken();
  const query = new URLSearchParams({ projectId: m.projectId, accountId: m.accountId, datePreset: m.datePreset });
  const response = await fetch("/api/meta-ads?" + query.toString(), { headers: { Authorization: "Bearer " + token } });
  const data = await response.json();
  if (!response.ok || !data.success) throw new Error(data.error || "Meta campaigns could not be loaded.");
  m.campaigns = Array.isArray(data.campaigns) ? data.campaigns : [];
  m.summary = data.summary && typeof data.summary === "object" ? data.summary : null;
  m.warning = Array.isArray(data.warnings) ? data.warnings.join(" ") : "";
  m.error = "";
}
function render() {
  const host = $("#crm-page");
  if (!host) return;
  host.innerHTML = state.view === "overview" ? overview() :
    state.view === "workspaces" ? workspacesView() :
    state.view === "tasks" ? tasksView() :
    state.view === "campaigns" ? campaignsView() :
    state.view === "meta-ads" ? metaAdsView() :
    state.view === "pipeline" ? pipeline() :
    state.view === "due" || state.view === "upcoming" || state.view === "overdue" ? followups(state.view) :
    state.view === "calls" ? calls() :
    state.view === "companies" ? companies() :
    state.view === "activities" ? activitiesView() :
    state.view === "automation" ? automationView() :
    state.view === "team" ? teamView() :
    state.view === "reports" ? reports() : leadList();
  host.querySelectorAll(".crm-stats,.crm-two-col,.crm-table-wrap,.crm-board,.panel").forEach(el => el.classList.add("crm-reveal"));
  const reveal = host.querySelectorAll(".crm-reveal");
  if ("IntersectionObserver" in window) {
    const observer = new IntersectionObserver(entries => entries.forEach(entry => { if (entry.isIntersecting) { entry.target.classList.add("is-visible"); observer.unobserve(entry.target); } }), {threshold:0.08});
    reveal.forEach(el => observer.observe(el));
  } else reveal.forEach(el => el.classList.add("is-visible"));
}

function newTaskModal() {
  const editable = allowedProjects().filter(p => ["owner","editor"].includes(role(p)));
  if (!editable.length) { toast("No editable project is available."); return; }
  const defaultProjectId = editable.some(p => p._id === state.projectId) ? state.projectId : editable[0]._id;
  const contacts = state.contacts.filter(c => c.projectId === defaultProjectId);
  openModal("Create task", '<form id="crm-task-form"><div class="crm-form-grid">' +
    '<label>Project *<select name="projectId" required>' + editable.map(p => '<option value="' + p._id + '" ' + (defaultProjectId === p._id ? "selected" : "") + '>' + esc(p.name) + '</option>').join("") + '</select></label>' +
    '<label>Task title *<input name="title" required></label><label>Task type<select name="taskType"><option>General</option><option>Call</option><option>Meeting</option><option>Follow-up</option><option>Delivery</option><option>Internal</option></select></label>' +
    '<label>Assigned to<input name="assignedTo" value="' + esc(state.member.loginEmail || "") + '" placeholder="Team member email"></label><label>Priority<select name="priority"><option>Normal</option><option>High</option><option>Urgent</option><option>Low</option></select></label>' +
    '<label>Due date & time<input name="dueAt" type="datetime-local"></label><label>Related lead<select name="relatedContactId"><option value="">No linked lead</option>' + contacts.map(c => '<option value="' + c.id + '">' + esc(c.businessName || c.contactPerson || c.phone) + '</option>').join("") + '</select></label>' +
    '<label class="crm-wide">Description<textarea name="description"></textarea></label></div><div class="crm-modal-actions"><button type="button" class="btn btn-secondary" data-crm-action="close">Cancel</button><button class="btn btn-primary">Save task</button></div></form>');
}
function newCampaignModal() {
  const editable = allowedProjects().filter(p => ["owner","editor"].includes(role(p)));
  if (!editable.length) { toast("No editable project is available."); return; }
  const defaultProjectId = editable.some(p => p._id === state.projectId) ? state.projectId : editable[0]._id;
  openModal("Create campaign", '<form id="crm-campaign-form"><div class="crm-form-grid">' +
    '<label>Project *<select name="projectId" required>' + editable.map(p => '<option value="' + p._id + '" ' + (defaultProjectId === p._id ? "selected" : "") + '>' + esc(p.name) + '</option>').join("") + '</select></label>' +
    '<label>Campaign name *<input name="name" required></label><label>Campaign type<select name="type"><option>Lead Generation</option><option>Brand Awareness</option><option>Traffic</option><option>Engagement</option><option>Retargeting</option><option>Other</option></select></label>' +
    '<label>Platform<select name="platform"><option>Meta Ads</option><option>Facebook</option><option>Instagram</option><option>Google Ads</option><option>Website</option><option>Offline</option><option>Other</option></select></label>' +
    '<label>Objective<input name="objective" placeholder="e.g. WhatsApp enquiries"></label><label>Status<select name="status"><option>Planned</option><option>Active</option><option>Paused</option><option>Completed</option></select></label>' +
    '<label>Budget (₹)<input name="budget" type="number" min="0" step="0.01" value="0"></label><label>Spent (₹)<input name="spent" type="number" min="0" step="0.01" value="0"></label>' +
    '<label>Start date<input name="startDate" type="date"></label><label>End date<input name="endDate" type="date"></label><label>Leads generated<input name="leadsGenerated" type="number" min="0" value="0"></label><label>Conversions<input name="conversions" type="number" min="0" value="0"></label>' +
    '<label class="crm-wide">Notes<textarea name="description"></textarea></label></div><div class="crm-modal-actions"><button type="button" class="btn btn-secondary" data-crm-action="close">Cancel</button><button class="btn btn-primary">Save campaign</button></div></form>');
}
async function saveTask(form) {
  const d = new FormData(form), projectId = String(d.get("projectId") || ""), project = state.projects.find(p => p._id === projectId);
  if (!project || !["owner","editor"].includes(role(project))) throw Error("You do not have edit access to this project.");
  const title = String(d.get("title") || "").trim(); if (!title) throw Error("Task title is required.");
  const due = d.get("dueAt") ? new Date(d.get("dueAt")) : null;
  const saved = await insertItem(COL.tasks, { projectId, title, description: String(d.get("description") || "").trim(), taskType: String(d.get("taskType") || "General"), status: "Open", priority: String(d.get("priority") || "Normal"), assignedTo: String(d.get("assignedTo") || "").trim(), dueAt: due || undefined, relatedContactId: String(d.get("relatedContactId") || ""), createdBy: state.member.loginEmail || "", createdAt: new Date() });
  await insertItem(COL.activity, { projectId, contactId: String(d.get("relatedContactId") || ""), activityType: "Task created", happenedAt: new Date(), actorEmail: state.member.loginEmail || "", actorName: state.member.displayName || "", remark: "Task: " + title });
  closeModal(); await reload(); toast("Task created successfully.");
}
async function saveCampaign(form) {
  const d = new FormData(form), projectId = String(d.get("projectId") || ""), project = state.projects.find(p => p._id === projectId);
  if (!project || !["owner","editor"].includes(role(project))) throw Error("You do not have edit access to this project.");
  const name = String(d.get("name") || "").trim(); if (!name) throw Error("Campaign name is required.");
  const number = key => Math.max(0, Number(d.get(key) || 0));
  const saved = await insertItem(COL.campaigns, { projectId, name, type: String(d.get("type") || "Lead Generation"), platform: String(d.get("platform") || ""), objective: String(d.get("objective") || "").trim(), status: String(d.get("status") || "Planned"), budget: number("budget"), spent: number("spent"), startDate: d.get("startDate") ? new Date(d.get("startDate")) : undefined, endDate: d.get("endDate") ? new Date(d.get("endDate")) : undefined, leadsGenerated: number("leadsGenerated"), conversions: number("conversions"), description: String(d.get("description") || "").trim(), createdBy: state.member.loginEmail || "", createdAt: new Date() });
  await insertItem(COL.activity, { projectId, contactId: "", activityType: "Campaign created", happenedAt: new Date(), actorEmail: state.member.loginEmail || "", actorName: state.member.displayName || "", remark: "Campaign: " + name });
  closeModal(); await reload(); toast("Campaign created successfully.");
}
async function updateTaskStatus(id, status) {
  const task = state.tasks.find(t => t._id === id); if (!task) return;
  const project = state.projects.find(p => p._id === task.projectId);
  if (!project || !["owner","editor"].includes(role(project))) throw Error("You do not have edit access to this project.");
  await patchItemFields(COL.tasks, id, { status, completedAt: status === "Completed" ? new Date() : null });
  await insertItem(COL.activity, { projectId: task.projectId, contactId: task.relatedContactId || "", activityType: "Task status", happenedAt: new Date(), actorEmail: state.member.loginEmail || "", actorName: state.member.displayName || "", remark: task.title + " → " + status });
  await reload(); toast("Task status updated.");
}

function openModal(title, content) {
  $("#crm-modal-title").textContent = title;
  $("#crm-modal-content").innerHTML = content;
  $("#crm-modal").classList.add("open");
}
function closeModal() { $("#crm-modal").classList.remove("open"); }
function newLeadModal() {
  const editable = allowedProjects().filter(p => ["owner", "editor"].includes(role(p)));
  if (!editable.length) { toast("No editable project is available for this account."); return; }
  openModal("Create lead", '<form id="crm-lead-form"><div class="crm-form-grid">' +
    '<label>Project *<select name="projectId" required>' + editable.map(p => '<option value="' + p._id + '">' + esc(p.name) + '</option>').join("") + '</select></label>' +
    '<label>Business / Full name *<input name="businessName" required></label><label>Contact person<input name="contactPerson"></label>' +
    '<label>Mobile number *<input name="phone" required></label><label>WhatsApp number<input name="whatsapp"></label>' +
    '<label>Email<input name="email" type="email"></label><label>Company<input name="company"></label><label>City<input name="city"></label>' +
    '<label>Lead source<select name="source"><option>Manual</option><option>Instagram</option><option>Facebook Ads</option><option>Google</option><option>Website</option><option>Referral</option></select></label>' +
    '<label>Campaign<input name="campaign"></label><label>Interested in<input name="category"></label><label>Industry<input name="industry"></label><label>Website<input name="website" type="url"></label><label>Tags<input name="tags" placeholder="Hot, premium, referral"></label><label>Custom field 1<input name="customField1"></label><label>Custom field 2<input name="customField2"></label><label>Assigned to<input name="assignedTo" placeholder="Employee email or name"></label>' +
    '<label>Priority<select name="priority"><option>Normal</option><option>High</option><option>Low</option></select></label><label>Lead stage<select name="status">' + STAGES.map(s => '<option>' + s + '</option>').join("") + '</select></label>' +
    '<label>Next follow-up<input name="followUpAt" type="datetime-local"></label><label>Deal value (₹)<input name="dealValue" type="number" min="0"></label>' +
    '<label class="crm-wide">Address<input name="address"></label><label class="crm-wide">Notes<textarea name="remark"></textarea></label></div>' +
    '<div class="crm-modal-actions"><button type="button" class="btn btn-secondary" data-crm-action="close">Cancel</button><button class="btn btn-primary">Save lead</button></div></form>');
}
function callModal(id) {
  const c = state.contacts.find(x => x.id === id);
  if (!c) return;
  openModal("Log call · " + (c.businessName || c.contactPerson || "Lead"), '<form id="crm-call-form" data-id="' + id + '"><div class="crm-form-grid">' +
    '<label>Call outcome *<select name="outcome" required><option value="">Select outcome</option>' + OUTCOMES.map(o => '<option>' + o + '</option>').join("") + '</select></label>' +
    '<label>Duration (seconds)<input name="duration" type="number" min="0"></label><label>Next follow-up date & time<input name="followUpAt" type="datetime-local"></label>' +
    '<label>Next action<input name="nextAction" placeholder="Send quotation / call again"></label><label class="crm-wide">Discussion notes<textarea name="notes"></textarea></label></div>' +
    '<div class="crm-modal-actions"><button type="button" class="btn btn-secondary" data-crm-action="close">Cancel</button><button class="btn btn-primary">Save call</button></div></form>');
}
function detailModal(id) {
  const c = state.contacts.find(x => x.id === id);
  if (!c) return;
  const wa = String(c.whatsapp || c.phone || "").replace(/\D/g, "");
  const activity = state.activities.filter(a => a.contactId === id).sort((a, b) => new Date(b.happenedAt || 0) - new Date(a.happenedAt || 0)).slice(0, 12);
  openModal(c.businessName || c.contactPerson || "Lead profile", '<div class="crm-detail-grid">' +
    [["Lead ID", c.leadId || c.srNo || id], ["Status", c.status], ["Phone", c.phone], ["WhatsApp", c.whatsapp || c.phone], ["Email", c.email], ["Company", c.company], ["City", c.city || c.area], ["Source", c.source], ["Campaign", c.campaign], ["Assigned to", c.assignedTo], ["Priority", c.priority], ["Follow-up", dateFmt(c.followUpAt)], ["Deal value", c.dealValue ? "₹" + c.dealValue : "—"], ["Payment status", c.paymentStatus], ["Industry", c.industry], ["Website", c.website], ["Tags", c.tags], ["Custom field 1", c.customField1], ["Custom field 2", c.customField2]].map(x => '<div><small>' + x[0] + '</small><b>' + esc(x[1] || "—") + '</b></div>').join("") + '</div>' +
    '<div class="crm-modal-actions"><a class="btn btn-secondary" href="tel:' + esc(c.phone || "") + '">Call</a>' + (c.email ? '<a class="btn btn-secondary" href="mailto:' + esc(c.email) + '">Email</a>' : "") + (c.website ? '<a class="btn btn-secondary" target="_blank" rel="noopener" href="' + esc(c.website) + '">Website</a>' : "") + (wa ? '<a class="btn btn-secondary" target="_blank" rel="noopener" href="https://wa.me/' + wa + '">WhatsApp</a>' : "") + '<button class="btn btn-primary" data-crm-action="call" data-id="' + id + '">＋ Log call</button></div>' +
    '<section class="crm-history"><b>Activity timeline</b>' + (activity.map(a => '<div><b>' + esc(a.callOutcome || a.newStatus || a.activityType) + '</b><small>' + dateFmt(a.happenedAt) + ' · ' + esc(a.remark || "") + '</small></div>').join("") || '<p>No activity yet.</p>') + '</section>');
}
function statusForOutcome(outcome) {
  return ({ "Interested": "Interested", "Not Interested": "Not Interested", "No Answer": "Not Picked", "Busy": "Not Picked", "Switch Off": "Not Picked", "Wrong Number": "Wrong Number", "Call Back Later": "Attempted", "Meeting Scheduled": "Connected", "Converted": "Converted / Won", "Lost": "Lost" })[outcome] || "Attempted";
}
async function saveLead(form) {
  const fd = new FormData(form), projectId = String(fd.get("projectId") || "");
  if (!["owner", "editor"].includes(role(state.projects.find(p => p._id === projectId)))) throw new Error("You do not have edit access to this project.");
  const phone = String(fd.get("phone") || "").trim();
  if (!phone) throw new Error("A phone number is required.");
  const normalized = phone.replace(/\D/g, "");
  if (state.contacts.some(c => String(c.phone || "").replace(/\D/g, "") === normalized && c.projectId === projectId)) throw new Error("This phone number already exists in this project.");
  const payload = {
    projectId, leadId: "EKD-" + String(Date.now()).slice(-7),
    businessName: String(fd.get("businessName") || "").trim(),
    contactPerson: String(fd.get("contactPerson") || "").trim(),
    phone, whatsapp: String(fd.get("whatsapp") || "").trim(),
    email: String(fd.get("email") || "").trim(),
    company: String(fd.get("company") || "").trim(),
    city: String(fd.get("city") || "").trim(),
    source: String(fd.get("source") || "Manual"),
    campaign: String(fd.get("campaign") || "").trim(),
    category: String(fd.get("category") || "").trim(),
    industry: String(fd.get("industry") || "").trim(), website: String(fd.get("website") || "").trim(), tags: String(fd.get("tags") || "").trim(), customField1: String(fd.get("customField1") || "").trim(), customField2: String(fd.get("customField2") || "").trim(),
    assignedTo: String(fd.get("assignedTo") || state.member.loginEmail || ""),
    priority: String(fd.get("priority") || "Normal"),
    status: String(fd.get("status") || "New Lead"),
    followUpAt: fd.get("followUpAt") ? new Date(fd.get("followUpAt")) : ((state.projects.find(p=>p._id===projectId)?.automationRules||{}).autoFollow ? new Date(Date.now()+86400000) : undefined),
    dealValue: Number(fd.get("dealValue") || 0),
    address: String(fd.get("address") || "").trim(),
    remark: String(fd.get("remark") || "").trim(),
    statusChangedAt: new Date(), importedAt: new Date(), doNotContact: false
  };
  const saved = await insertItem(COL.contacts, payload);
  await insertItem(COL.activity, { projectId, contactId: saved._id, activityType: "Lead created", oldStatus: "", newStatus: payload.status, actorEmail: state.member.loginEmail || "", actorName: state.member.displayName || "", happenedAt: new Date(), remark: "Lead added manually" });
  closeModal(); await reload(); toast("Lead created successfully.");
}
async function saveCall(form) {
  const c = state.contacts.find(x => x.id === form.dataset.id);
  if (!c) throw new Error("Lead not found.");
  if (!["owner", "editor"].includes(role(state.projects.find(p => p._id === c.projectId)))) throw new Error("You do not have edit access to this project.");
  const fd = new FormData(form), outcome = String(fd.get("outcome") || ""), at = new Date(), status = statusForOutcome(outcome);
  const next = fd.get("followUpAt") ? new Date(fd.get("followUpAt")) : null;
  const notes = String(fd.get("notes") || "").trim(), action = String(fd.get("nextAction") || "").trim();
  const history = (c.statusHistory || []).concat([{ from: c.status, to: status, at: at.toISOString(), by: state.member.loginEmail || "" }]);
  const patch = { lastCalledAt: at, lastCallOutcome: outcome, status, statusChangedAt: at, statusHistory: history, nextAction: action };
  if (next) { patch.followUpAt = next; patch.nextFollowUpReason = action || "Follow-up scheduled"; }
  if (notes) patch.remark = [c.remark, notes].filter(Boolean).join("\n");
  await patchItemFields(COL.contacts, c.id, patch);
  await insertItem(COL.activity, { projectId: c.projectId, contactId: c.id, activityType: "Call", callOutcome: outcome, oldStatus: c.status || "New Lead", newStatus: status, actorEmail: state.member.loginEmail || "", actorName: state.member.displayName || "", happenedAt: at, callDurationSeconds: Number(fd.get("duration") || 0), followUpAt: next || undefined, nextAction: action, remark: notes });
  closeModal(); await reload(); toast("Call saved: " + outcome);
}
async function moveStage(id, next) {
  const c = state.contacts.find(x => x.id === id);
  if (!c || !next) return;
  if (!["owner", "editor"].includes(role(state.projects.find(p => p._id === c.projectId)))) { toast("You do not have edit access."); return; }
  const at = new Date(), history = (c.statusHistory || []).concat([{ from: c.status, to: next, at: at.toISOString(), by: state.member.loginEmail || "" }]);
  const project = state.projects.find(p => p._id === c.projectId), rules = project?.automationRules || {};
  await patchItemFields(COL.contacts, id, { status: next, statusChangedAt: at, statusHistory: history });
  const activityWrites = [];
  if (rules.stageLog) activityWrites.push(insertItem(COL.activity, { projectId: c.projectId, contactId: id, activityType: "Status change", oldStatus: c.status || "New Lead", newStatus: next, actorEmail: state.member.loginEmail || "", actorName: state.member.displayName || "", happenedAt: at }));
  if (next === "Converted / Won" && rules.wonLog) activityWrites.push(insertItem(COL.activity, { projectId: c.projectId, contactId: id, activityType: "Deal won", newStatus: next, dealValue: Number(c.dealValue || 0), actorEmail: state.member.loginEmail || "", actorName: state.member.displayName || "", happenedAt: at, remark: "Won-deal automation recorded this conversion." }));
  if (activityWrites.length) await Promise.all(activityWrites);
  await reload(); toast("Lead moved to " + next);
}
function exportCsv() {
  const keys = ["leadId", "businessName", "contactPerson", "phone", "whatsapp", "email", "company", "city", "source", "campaign", "assignedTo", "status", "priority", "followUpAt", "dealValue"];
  const csv = [keys.join(","), ...leads().map(c => keys.map(k => '"' + String(c[k] == null ? "" : c[k]).replace(/"/g, '""') + '"').join(","))].join("\r\n");
  const url = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a"); a.href = url; a.download = "vistaar-leads.csv"; a.click(); URL.revokeObjectURL(url);
}
function click(e) {
  const b = e.target.closest("[data-crm-action]");
  if (b) {
    const a = b.dataset.crmAction;
    if (a === "new-lead") newLeadModal();
    if (a === "new-workspace") newWorkspaceModal();
    if (a === "open-workspace") { state.projectId=b.dataset.id; setView("leads"); }
    if (a === "toggle-workspace") toggleWorkspace(b.dataset.id).catch(err=>toast("Workspace update failed: "+err.message));
    if (a === "new-task") newTaskModal();
    if (a === "new-campaign") newCampaignModal();
    if (a === "new-activity") newActivityModal();
    if (a === "manage-access") manageAccess(b.dataset.id);
    if (a === "call") callModal(b.dataset.id);
    if (a === "detail") detailModal(b.dataset.id);
    if (a === "close") closeModal();
    if (a === "export") exportCsv();
    if (a === "meta-refresh") loadMetaAds().catch(err => { state.metaAds.error = err.message; state.metaAds.loading = false; render(); });
    if (a === "meta-connect") { const connect = $("#connect-meta-btn"); if (connect) connect.click(); }
  }
  const nav = e.target.closest("[data-crm-nav]");
  if (nav) setView(nav.dataset.crmNav);
}
async function submit(e) {
  if (e.target.id === "crm-lead-form") {
    e.preventDefault(); const button = e.target.querySelector('button[type="submit"]');
    if (button) { button.disabled = true; button.textContent = "Saving…"; }
    try { await saveLead(e.target); } catch (err) { if (button) { button.disabled = false; button.textContent = "Save lead"; } toast("Lead not saved: " + err.message); }
  }
  if (e.target.id === "crm-activity-form") { e.preventDefault(); try { await saveActivity(e.target); } catch(err) { toast("Activity not saved: "+err.message); } }
  if (e.target.id === "crm-workspace-form") { e.preventDefault(); const b=e.target.querySelector("button[type=submit]"); if(b){b.disabled=true;b.textContent="Creating…"} try{await saveWorkspace(e.target)}catch(err){if(b){b.disabled=false;b.textContent="Create workspace"}toast("Workspace not created: "+err.message)} }
  if (e.target.id === "crm-task-form") { e.preventDefault(); const b=e.target.querySelector("button[type=submit]"); if(b){b.disabled=true;b.textContent="Saving…"} try{await saveTask(e.target)}catch(err){if(b){b.disabled=false;b.textContent="Save task"}toast("Task not saved: "+err.message)} }
  if (e.target.id === "crm-campaign-form") { e.preventDefault(); const b=e.target.querySelector("button[type=submit]"); if(b){b.disabled=true;b.textContent="Saving…"} try{await saveCampaign(e.target)}catch(err){if(b){b.disabled=false;b.textContent="Save campaign"}toast("Campaign not saved: "+err.message)} }
  if (e.target.id === "crm-access-form") { e.preventDefault(); try { await saveAccess(e.target); } catch(err) { toast("Access not saved: "+err.message); } }
  if (e.target.id === "crm-call-form") {
    e.preventDefault(); const button = e.target.querySelector('button[type="submit"]');
    if (button) { button.disabled = true; button.textContent = "Saving…"; }
    try { await saveCall(e.target); } catch (err) { if (button) { button.disabled = false; button.textContent = "Save call"; } toast("Call not saved: " + err.message); }
  }
}
function change(e) {
  if (e.target.id === "meta-project-select") { state.metaAds.projectId = e.target.value; state.metaAds.accountId = ""; loadMetaAds(); return; }
  if (e.target.id === "meta-account-select") { state.metaAds.accountId = e.target.value; state.metaAds.loading = true; render(); loadMetaCampaigns().then(() => { state.metaAds.loading = false; render(); }).catch(err => { state.metaAds.loading = false; state.metaAds.error = err.message; render(); }); return; }
  if (e.target.id === "meta-date-select") { state.metaAds.datePreset = e.target.value; state.metaAds.loading = true; render(); loadMetaCampaigns().then(() => { state.metaAds.loading = false; render(); }).catch(err => { state.metaAds.loading = false; state.metaAds.error = err.message; render(); }); return; }
  if (e.target.id === "crm-project-filter") { state.projectId = e.target.value; render(); }
  if (e.target.id === "crm-stage-filter") { state.stage = e.target.value || "all"; render(); }
  if (e.target.id === "crm-source-filter") { state.sourceFilter = e.target.value || "all"; render(); }
  if (e.target.id === "crm-assignee-filter") { state.assigneeFilter = e.target.value || "all"; render(); }
  if (e.target.matches("[data-automation-rule]")) saveAutomationRule(e.target.dataset.automationRule,e.target.checked).catch(err=>{e.target.checked=!e.target.checked;toast(err.message)});
  if (e.target.matches("[data-task-status]")) { const id=e.target.dataset.taskStatus, status=e.target.value; updateTaskStatus(id,status).catch(err=>toast("Task update failed: "+err.message)); }
  if (e.target.matches("[data-crm-status]")) { const id = e.target.dataset.crmStatus, next = e.target.value; e.target.value = ""; if (next) moveStage(id, next).catch(err => toast(err.message)); }
}
function input(e) {
  if (e.target.id === "crm-search") { const pos = e.target.selectionStart; state.query = e.target.value; render(); const box = $("#crm-search"); if (box) { box.focus(); box.setSelectionRange(pos, pos); } }
}
function mount() {
  if (mounted) return; mounted = true;
  const legacyPage = $("#page-content");
  if (legacyPage) legacyPage.style.display = "none";
  const crmPage = document.createElement("div"); crmPage.id = "crm-page";
  const pageWrap = document.querySelector(".page-wrap");
  if (pageWrap) pageWrap.append(crmPage);
  const nav = $(".main-nav");
  if (nav) {
    nav.querySelectorAll(":scope > .nav-item, :scope > .nav-label").forEach(el => { el.style.display = "none"; });
    const group = document.createElement("span"); group.className = "nav-label"; group.textContent = "VISTAAR CRM";
    nav.append(group);
    [["overview", "CRM Overview"], ["workspaces", "Workspaces"], ["leads", "All Leads"], ["pipeline", "Deal Pipeline"], ["companies", "Companies"], ["tasks", "Tasks"], ["campaigns", "Campaigns"], ["meta-ads", "Meta Ads Manager"], ["due", "Due Today"], ["upcoming", "Upcoming"], ["overdue", "Overdue"], ["calls", "Call History"], ["activities", "Activities"], ["automation", "Automation"], ["team", "Team & Access"], ["reports", "CRM Reports"]].forEach(x => {
      const button = document.createElement("button"); button.className = "nav-item crm-nav-item"; button.dataset.crmView = x[0]; button.textContent = x[1]; button.addEventListener("click", () => setView(x[0])); nav.append(button);
    });
  }
  const modal = document.createElement("div"); modal.id = "crm-modal"; modal.className = "crm-modal-backdrop";
  modal.innerHTML = '<section class="crm-modal"><header><div><span class="eyebrow">VISTAAR CRM</span><h2 id="crm-modal-title">CRM</h2></div><button class="icon-btn" data-crm-action="close">×</button></header><div id="crm-modal-content"></div></section>';
  document.body.append(modal);
  modal.addEventListener("click", e => { if (e.target === modal) closeModal(); });
  
  $("#crm-page").addEventListener("dragstart",e=>{const c=e.target.closest("[data-drag-lead]");if(c)e.dataTransfer.setData("text/plain",c.dataset.dragLead)});
  $("#crm-page").addEventListener("dragover",e=>{if(e.target.closest("[data-drop-stage]"))e.preventDefault()});
  $("#crm-page").addEventListener("drop",e=>{const lane=e.target.closest("[data-drop-stage]");if(!lane)return;e.preventDefault();const id=e.dataTransfer.getData("text/plain");if(id)moveStage(id,lane.dataset.dropStage).catch(err=>toast(err.message))});

  $("#crm-page").addEventListener("click", click);
  $("#crm-page").addEventListener("change", change);
  $("#crm-page").addEventListener("input", input);
  $("#crm-page").addEventListener("submit", submit);
  $("#crm-modal-content").addEventListener("click", click);
  $("#crm-modal-content").addEventListener("submit", submit);
  $("#crm-modal-content").addEventListener("change", change);
  $("#export-btn").addEventListener("click", exportCsv);
  document.addEventListener("keydown", e => { if (e.key === "Escape") closeModal(); });
}
function onMember(s) {
  if (!s || s.loading || !s.loggedIn || !s.member) return;
  state.member = s.member;
  if (!mounted && $("#page-content")) mount();
  state.view = "overview";
  document.querySelectorAll("[data-crm-view]").forEach(b => b.classList.toggle("crm-active", b.dataset.crmView === "overview"));
  reload().catch(err => toast("CRM data could not load: " + err.message));
}
function start() {
  if (!$("#app")) return;
  mount();
  subscribeMember(onMember);
  const current = getMemberState();
  if (!current.loading) onMember(current);
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
else start();
