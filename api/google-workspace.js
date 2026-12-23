const crypto=require("crypto");
const WIX="https://www.wixapis.com/members/v1/members/my?fieldSet=FULL";
function send(res,s,d){res.statusCode=s;res.setHeader("Content-Type","application/json; charset=utf-8");res.setHeader("Cache-Control","no-store");res.end(JSON.stringify(d));}
function key(){return crypto.createHash("sha256").update(process.env.GOOGLE_TOKEN_ENCRYPTION_KEY||process.env.META_TOKEN_ENCRYPTION_KEY||"").digest();}
function unseal(v){const d=crypto.createDecipheriv("aes-256-gcm",key(),Buffer.from(v.iv,"base64"));d.setAuthTag(Buffer.from(v.tag,"base64"));return JSON.parse(Buffer.concat([d.update(Buffer.from(v.data,"base64")),d.final()]).toString("utf8"));}
function seal(v){const iv=crypto.randomBytes(12),c=crypto.createCipheriv("aes-256-gcm",key(),iv),data=Buffer.concat([c.update(JSON.stringify(v),"utf8"),c.final()]);return {v:1,iv:iv.toString("base64"),tag:c.getAuthTag().toString("base64"),data:data.toString("base64")};}
async function sheets(p){const u=process.env.VISTAAR_SHEETS_API_URL,t=process.env.VISTAAR_SHEETS_API_SECRET;if(!u||!t)throw new Error("Workspace database is not configured.");const r=await fetch(u,{method:"POST",headers:{"Content-Type":"text/plain;charset=utf-8"},body:JSON.stringify({...p,token:t}),redirect:"follow",signal:AbortSignal.timeout(25000)});const j=await r.json();if(!r.ok||j.success!==true)throw new Error(j.error||"Database request failed.");return j.data;}
async function auth(req){const t=String(req.headers.authorization||"").replace(/^Bearer\s+/i,"").trim();if(!t)return null;const r=await fetch(WIX,{headers:{Authorization:t},signal:AbortSignal.timeout(12000)});if(!r.ok)return null;const j=await r.json();return j.member&&j.member.loginEmail?j.member:null;}
async function connection(projectId,provider,email){const p=await sheets({action:"get",collection:"projects",id:projectId});if(!p)throw Object.assign(new Error("Workspace not found."),{status:404});const e=String(email).toLowerCase(),m=(p.memberEmails||[]).find(x=>String(x).split("::")[0].trim().toLowerCase()===e),role=String(p.createdBy||"").toLowerCase()===e?"owner":m?String(m).split("::")[1]||"viewer":"none";if(!["owner","editor","manager","super-admin"].includes(role))throw Object.assign(new Error("Integration access requires owner, manager or super-admin permissions."),{status:403});return await sheets({action:"get",collection:"settings",id:"ss_google_"+projectId+"_"+provider});}
async function saveConnection(r){await sheets({action:"upsert",collection:"settings",id:r._id,record:r});}
async function getToken(projectId,provider,email){
 const c=await connection(projectId,provider,email);if(!c||!c.token)throw Object.assign(new Error(provider+" is not connected to this workspace."),{status:409});
 const t=unseal(c.token);
 if(t.expires_at<Date.now()+120000){
  if(!t.refresh_token)throw Object.assign(new Error("Google access token expired. Disconnect and reconnect "+provider+" to grant offline access."),{status:401});
  const r=await fetch("https://oauth2.googleapis.com/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({client_id:process.env.GOOGLE_CLIENT_ID||"",client_secret:process.env.GOOGLE_CLIENT_SECRET||"",refresh_token:t.refresh_token,grant_type:"refresh_token"}),signal:AbortSignal.timeout(20000)});
  const j=await r.json();if(!r.ok||!j.access_token)throw Object.assign(new Error(j.error_description||"Google token refresh failed. Reconnect the account."),{status:401});
  Object.assign(t,{access_token:j.access_token,expires_at:Date.now()+Number(j.expires_in||3600)*1000});
  c.token=seal(t);c.updatedAt=new Date().toISOString();await saveConnection(c);
 }
 return t.access_token;
}
async function gfetch(url,token,method,body,headers){
 const opts={method:method||"GET",headers:Object.assign({Authorization:"Bearer "+token},headers||{}),signal:AbortSignal.timeout(30000)};
 if(body!==undefined){if(body instanceof FormData)opts.body=body;else{opts.body=JSON.stringify(body);opts.headers["Content-Type"]="application/json";}}
 const r=await fetch(url,opts),txt=await r.text();let j;try{j=txt?JSON.parse(txt):{success:true}}catch(e){j={raw:txt.slice(0,1000)}}
 if(!r.ok)throw Object.assign(new Error(j.error&&j.error.message||j.error_description||j.message||("Google API error "+r.status)),{status:502});
 return j;
}
module.exports=async function(req,res){
 if(req.method!=="POST")return send(res,405,{success:false,error:"Method not allowed."});
 try{
  let raw="";for await(const ch of req){raw+=ch.toString("utf8");if(Buffer.byteLength(raw)>6*1024*1024)return send(res,413,{success:false,error:"Request exceeds 6 MB."});}
  const x=JSON.parse(raw||"{}"),member=await auth(req);if(!member)return send(res,401,{success:false,error:"Sign in again."});
  const projectId=String(x.projectId||""),provider=String(x.provider||""),operation=String(x.operation||"");
  if(!projectId||!["drive","sheets","calendar","gmail","docs","forms","business","youtube"].includes(provider))return send(res,400,{success:false,error:"Choose a valid workspace and Google provider."});
  const token=await getToken(projectId,provider,member.loginEmail);let data;
  if(provider==="drive"){
   if(operation==="list")data=await gfetch("https://www.googleapis.com/drive/v3/files?pageSize=100&orderBy=modifiedTime%20desc&fields=files(id,name,mimeType,webViewLink,modifiedTime,parents),nextPageToken",token);
   else if(operation==="createFolder")data=await gfetch("https://www.googleapis.com/drive/v3/files",token,"POST",{name:String(x.name||"SocialSense Client Files"),mimeType:"application/vnd.google-apps.folder",parents:x.parentId?[x.parentId]:undefined});
   else if(operation==="upload"){if(!x.name||!x.base64)throw new Error("File name and base64 content are required.");const bytes=Buffer.from(String(x.base64).replace(/^data:[^,]+,/,""),"base64");if(bytes.length>5*1024*1024)throw new Error("Drive upload is limited to 5 MB per request.");const boundary="ss_"+crypto.randomBytes(12).toString("hex"),meta=JSON.stringify({name:String(x.name),parents:x.parentId?[x.parentId]:undefined});const body=Buffer.concat([Buffer.from("--"+boundary+"\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n"+meta+"\r\n--"+boundary+"\r\nContent-Type: "+String(x.mimeType||"application/octet-stream")+"\r\nContent-Transfer-Encoding: base64\r\n\r\n"+bytes.toString("base64")+"\r\n--"+boundary+"--")]);data=await gfetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,webViewLink",token,"POST",body,{"Content-Type":"multipart/related; boundary="+boundary});}
   else throw new Error("Unsupported Drive operation.");
  }else if(provider==="sheets"){
   const id=encodeURIComponent(String(x.spreadsheetId||""));if(!id)throw new Error("Spreadsheet ID is required.");
   if(operation==="read")data=await gfetch("https://sheets.googleapis.com/v4/spreadsheets/"+id+"/values/"+encodeURIComponent(String(x.range||"Sheet1!A:Z")),token);
   else if(operation==="append")data=await gfetch("https://sheets.googleapis.com/v4/spreadsheets/"+id+"/values/"+encodeURIComponent(String(x.range||"Sheet1!A:Z"))+":append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS",token,"POST",{values:Array.isArray(x.values)?x.values:[]});
   else if(operation==="metadata")data=await gfetch("https://sheets.googleapis.com/v4/spreadsheets/"+id+"?fields=spreadsheetId,properties,sheets.properties",token);
   else throw new Error("Unsupported Sheets operation.");
  }else if(provider==="calendar"){
   if(operation==="list")data=await gfetch("https://www.googleapis.com/calendar/v3/calendars/primary/events?maxResults=100&singleEvents=true&orderBy=startTime&timeMin="+encodeURIComponent(x.timeMin||new Date().toISOString()),token);
   else if(operation==="create")data=await gfetch("https://www.googleapis.com/calendar/v3/calendars/primary/events",token,"POST",{summary:String(x.summary||"SocialSense appointment"),description:String(x.description||""),start:x.start,end:x.end,attendees:Array.isArray(x.attendees)?x.attendees:undefined});
   else throw new Error("Unsupported Calendar operation.");
  }else if(provider==="gmail"){
   if(operation==="list")data=await gfetch("https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=50&q="+encodeURIComponent(String(x.query||"")),token);
   else if(operation==="draft"){const to=String(x.to||"");if(!to)throw new Error("Recipient email is required.");const mime=["To: "+to,"Subject: "+String(x.subject||""),"Content-Type: text/plain; charset=utf-8","MIME-Version: 1.0","","",String(x.body||"")].join("\r\n");const rawMail=Buffer.from(mime).toString("base64url");data=await gfetch("https://gmail.googleapis.com/gmail/v1/users/me/drafts",token,"POST",{message:{raw:rawMail}});}
   else throw new Error("Unsupported Gmail operation. Only read and draft operations are enabled.");
  }else if(provider==="docs"){
   if(operation==="create")data=await gfetch("https://docs.googleapis.com/v1/documents",token,"POST",{title:String(x.title||"SocialSense document")});
   else throw new Error("Unsupported Docs operation.");
  }else if(provider==="forms"){
   if(operation==="create")data=await gfetch("https://forms.googleapis.com/v1/forms",token,"POST",{info:{title:String(x.title||"SocialSense form")}});
   else throw new Error("Unsupported Forms operation.");
  }else if(provider==="business"){
   if(operation==="accounts")data=await gfetch("https://mybusinessaccountmanagement.googleapis.com/v1/accounts",token);
   else throw new Error("Unsupported Business Profile operation. Account listing requires approved Business Profile API access.");
  }else if(provider==="youtube"){
   if(operation==="channel")data=await gfetch("https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&mine=true",token);
   else if(operation==="videos")data=await gfetch("https://www.googleapis.com/youtube/v3/search?part=snippet&forMine=true&type=video&maxResults=50",token);
   else throw new Error("Unsupported YouTube operation.");
  }
  return send(res,200,{success:true,provider,operation,data});
 }catch(e){return send(res,Number(e.status)||400,{success:false,error:e.message||"Google API operation failed."});}
};