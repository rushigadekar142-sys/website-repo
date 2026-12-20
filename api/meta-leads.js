const crypto = require("crypto");
function send(res,status,payload){res.statusCode=status;res.setHeader("Content-Type","application/json; charset=utf-8");res.setHeader("Cache-Control","no-store");res.end(JSON.stringify(payload));}
function fieldMap(fields){const out={};for(const item of fields||[]){if(item&&item.name)out[item.name]=Array.isArray(item.values)?item.values[0]||"":item.value||"";}return out;}
function rawBody(req){if(req.rawBody)return Promise.resolve(Buffer.isBuffer(req.rawBody)?req.rawBody:Buffer.from(req.rawBody));return new Promise((resolve,reject)=>{const chunks=[];req.on("data",c=>chunks.push(Buffer.from(c)));req.on("end",()=>resolve(Buffer.concat(chunks)));req.on("error",reject);});}
async function sheetsCall(payload){
 const endpoint=process.env.VISTAAR_SHEETS_API_URL,token=process.env.VISTAAR_SHEETS_API_SECRET;
 if(!endpoint||!token)throw new Error("Sheets is not configured.");
 const response=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"text/plain;charset=utf-8"},body:JSON.stringify({...payload,token}),redirect:"follow",signal:AbortSignal.timeout(25000)});
 const raw=await response.text();let data;try{data=JSON.parse(raw)}catch{throw new Error("Sheets returned an invalid response.")};
 if(!response.ok||data.success!==true)throw new Error(data.error||"Sheets operation failed.");
 return data.data;
}
module.exports=async function(req,res){
 const url=new URL(req.url||"/","https://vistaar.local");
 if(req.method==="GET"){
  const mode=url.searchParams.get("hub.mode"),verify=url.searchParams.get("hub.verify_token"),challenge=url.searchParams.get("hub.challenge");
  if(!process.env.META_WEBHOOK_VERIFY_TOKEN)return send(res,503,{success:false,error:"Meta webhook verification is not configured."});
  if(mode==="subscribe"&&verify===process.env.META_WEBHOOK_VERIFY_TOKEN){res.statusCode=200;res.setHeader("Content-Type","text/plain");return res.end(String(challenge||""));}
  return send(res,403,{success:false,error:"Meta webhook verification failed."});
 }
 if(req.method!=="POST"){res.setHeader("Allow","GET, POST");return send(res,405,{success:false,error:"Method not allowed."});}
 const appSecret=process.env.META_APP_SECRET,pageToken=process.env.META_PAGE_ACCESS_TOKEN,projectId=process.env.VISTAAR_META_PROJECT_ID,pageId=process.env.META_PAGE_ID;
 if(!appSecret||!pageToken||!projectId||!pageId||!process.env.META_WEBHOOK_VERIFY_TOKEN)return send(res,503,{success:false,error:"Meta Lead Ads credentials are not configured."});
 try{
  const raw=await rawBody(req);
  const signature=String(req.headers["x-hub-signature-256"]||"");
  const expected="sha256="+crypto.createHmac("sha256",appSecret).update(raw).digest("hex");
  const sigA=Buffer.from(signature),sigB=Buffer.from(expected);
  if(sigA.length!==sigB.length||!crypto.timingSafeEqual(sigA,sigB))return send(res,401,{success:false,error:"Invalid Meta webhook signature."});
  const body=JSON.parse(raw.toString("utf8")||"{}");
  if(body.object!=="page")return send(res,200,{success:true,ignored:true});
  const project=await sheetsCall({action:"get",collection:"projects",id:projectId});
  if(!project)return send(res,404,{success:false,error:"Configured Vistaar project was not found."});
  const events=[];
  for(const entry of body.entry||[])for(const change of entry.changes||[])if(change.field==="leadgen"&&change.value?.leadgen_id){
   if(String(entry.id||"")!==String(pageId))return send(res,403,{success:false,error:"Webhook event came from an unconfigured Meta Page."});
   events.push({ ...change.value, pageId: String(entry.id) });
  }
  const results=[];
  for(const event of events){
   const leadId=String(event.leadgen_id);
   const apiVersion=String(process.env.META_GRAPH_API_VERSION||"v23.0");
   const graphUrl=new URL("https://graph.facebook.com/"+apiVersion+"/"+encodeURIComponent(leadId));
   graphUrl.searchParams.set("access_token",pageToken);
   const leadResponse=await fetch(graphUrl,{signal:AbortSignal.timeout(20000)});
   const leadData=await leadResponse.json();
   if(!leadResponse.ok||leadData.error)throw new Error(leadData.error?.message||"Meta lead retrieval failed.");
   const f=fieldMap(leadData.field_data);
   const fullName=f.full_name||[f.first_name,f.last_name].filter(Boolean).join(" ");
   const contact={
    _id:"meta_"+leadId,projectId,leadId:"META-"+leadId,
    businessName:f.company_name||fullName||"Facebook Lead",
    contactPerson:fullName,phone:f.phone_number||f.phone||"",whatsapp:f.phone_number||f.phone||"",
    email:f.email||"",city:f.city||"",area:f.city||"",source:"Facebook Ads",
    campaign:f.campaign_name||"",status:"New Lead",priority:"Normal",
    metaLeadId:leadId,metaFormId:String(event.form_id||leadData.form_id||""),
    metaPageId:String(event.pageId||""),metaAdId:String(event.ad_id||leadData.ad_id||""),
    importedAt:leadData.created_time||new Date().toISOString(),doNotContact:false
   };
   await sheetsCall({action:"upsert",collection:"contacts",id:contact._id,record:contact});
   const activity={_id:"meta_activity_"+leadId,projectId,contactId:contact._id,activityType:"Lead created",actorName:"Meta Lead Ads",happenedAt:new Date().toISOString(),remark:"Imported automatically from Facebook Lead Ads."};
   await sheetsCall({action:"upsert",collection:"activities",id:activity._id,record:activity});
   results.push({leadId,stored:true});
  }
  return send(res,200,{success:true,received:events.length,stored:results.length,results});
 }catch(error){return send(res,502,{success:false,error:error.message||"Meta webhook processing failed."});}
};
module.exports.config = { api: { bodyParser: false } };
