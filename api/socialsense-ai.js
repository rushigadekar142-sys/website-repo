const WIX="https://www.wixapis.com/members/v1/members/my?fieldSet=FULL";
function send(res,s,d){res.statusCode=s;res.setHeader("Content-Type","application/json; charset=utf-8");res.setHeader("Cache-Control","no-store");res.end(JSON.stringify(d));}
async function sheets(p){const u=process.env.VISTAAR_SHEETS_API_URL,t=process.env.VISTAAR_SHEETS_API_SECRET;if(!u||!t)throw new Error("Workspace database is not configured.");const r=await fetch(u,{method:"POST",headers:{"Content-Type":"text/plain;charset=utf-8"},body:JSON.stringify({...p,token:t}),redirect:"follow",signal:AbortSignal.timeout(25000)});const j=await r.json();if(!r.ok||j.success!==true)throw new Error(j.error||"Database request failed.");return j.data;}
async function user(req){const t=String(req.headers.authorization||"").replace(/^Bearer\s+/i,"").trim();if(!t)return null;const r=await fetch(WIX,{headers:{Authorization:t},signal:AbortSignal.timeout(12000)});if(!r.ok)return null;const j=await r.json();return j.member&&j.member.loginEmail?j.member:null;}
function role(p,email){const e=String(email||"").toLowerCase();if(String(p&&p.createdBy||"").toLowerCase()===e)return"owner";const m=(p&&p.memberEmails||[]).find(x=>String(x).split("::")[0].trim().toLowerCase()===e);return m?String(m).split("::")[1]||"viewer":"none";}
async function list(collection){const all=[];for(let o=0;o<10000;o+=200){const d=await sheets({action:"list",collection,limit:200,offset:o});const a=Array.isArray(d)?d:Array.isArray(d&&d.items)?d.items:[];all.push(...a);if(a.length<200)return all;}return all;}
module.exports=async function(req,res){
 if(req.method!=="POST")return send(res,405,{success:false,error:"Method not allowed."});
 try{
  let raw="";for await(const c of req){raw+=c.toString("utf8");if(Buffer.byteLength(raw)>20000)return send(res,413,{success:false,error:"Request too large."});}
  const input=JSON.parse(raw||"{}"),member=await user(req);if(!member)return send(res,401,{success:false,error:"Sign in again."});
  const projectId=String(input.projectId||""),question=String(input.question||"").trim();
  if(!projectId||!question||question.length>4000)return send(res,400,{success:false,error:"Select a workspace and enter a question (maximum 4,000 characters)."});
  const project=await sheets({action:"get",collection:"projects",id:projectId});if(!project||role(project,member.loginEmail)==="none")return send(res,403,{success:false,error:"Workspace access denied."});
  const apiKey=process.env.OPENAI_API_KEY;if(!apiKey)return send(res,200,{success:false,configured:false,error:"AI is not configured. Add OPENAI_API_KEY to Vercel to enable the AI assistant. No business data was sent to an AI provider."});
  const [leads,tasks,campaigns,settings]=await Promise.all([list("contacts"),list("tasks"),list("campaigns"),list("settings")]);
  const projectLeads=leads.filter(x=>x.projectId===projectId).slice(0,100).map(x=>({name:x.businessName||x.contactPerson||"",status:x.status||"New Lead",source:x.source||"",campaign:x.campaign||"",followUpAt:x.followUpAt||"",expectedValue:x.expectedValue||0,conversionValue:x.conversionValue||0}));
  const projectTasks=tasks.filter(x=>x.projectId===projectId).slice(0,100).map(x=>({title:x.title||"",status:x.status||"",priority:x.priority||"",dueDate:x.dueDate||""}));
  const projectCampaigns=campaigns.filter(x=>x.projectId===projectId).slice(0,50).map(x=>({name:x.name||x.campaignName||"",status:x.status||"",budget:x.budget||"",platform:x.platform||""}));
  const moduleRecords=settings.filter(x=>x&&x.kind==="socialsense_module"&&x.projectId===projectId).slice(0,100).map(x=>({module:x.module,data:x.data||{}}));
  const context={workspace:project.name||"Client workspace",leads:projectLeads,tasks:projectTasks,campaigns:projectCampaigns,workspaceRecords:moduleRecords};
  const prompt="You are the SocialSense marketing operations assistant. Answer only from the supplied workspace data and clearly label any inference or missing data. Never invent metrics, spend, campaign results, payments, approvals or integrations. Respect that this data belongs only to the selected workspace. If data is insufficient, say so. Keep recommendations actionable.\n\nWORKSPACE DATA:\n"+JSON.stringify(context)+"\n\nUSER QUESTION:\n"+question;
  const response=await fetch("https://api.openai.com/v1/chat/completions",{method:"POST",headers:{Authorization:"Bearer "+apiKey,"Content-Type":"application/json"},body:JSON.stringify({model:process.env.OPENAI_MODEL||"gpt-4o-mini",messages:[{role:"system",content:"You are a precise marketing operations analyst. Never fabricate facts."},{role:"user",content:prompt}],temperature:0.2}),signal:AbortSignal.timeout(45000)});
  const result=await response.json();if(!response.ok)return send(res,502,{success:false,error:result.error&&result.error.message||"AI provider request failed."});
  const answer=result.choices&&result.choices[0]&&result.choices[0].message&&result.choices[0].message.content;
  if(!answer)return send(res,502,{success:false,error:"AI provider returned no answer."});
  return send(res,200,{success:true,answer:answer,model:result.model||process.env.OPENAI_MODEL||"gpt-4o-mini"});
 }catch(e){return send(res,e.name==="TimeoutError"?504:400,{success:false,error:e.message||"AI request failed."});}
};