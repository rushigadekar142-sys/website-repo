const crypto = require("crypto");

function send(res,status,payload){
  res.statusCode=status;
  res.setHeader("Content-Type","application/json; charset=utf-8");
  res.setHeader("Cache-Control","no-store");
  res.end(JSON.stringify(payload));
}
function fieldMap(fields){
  const out={};
  for(const item of fields||[])if(item&&item.name)out[item.name]=Array.isArray(item.values)?item.values[0]||"":item.value||"";
  return out;
}
function normalizeRows(value){
  if(Array.isArray(value))return value;
  if(Array.isArray(value?.items))return value.items;
  if(Array.isArray(value?.records))return value.records;
  return [];
}
function openToken(value){
  const key=Buffer.from(process.env.META_TOKEN_ENCRYPTION_KEY||"","hex");
  if(key.length!==32)throw new Error("Meta token encryption is not configured.");
  const [iv,tag,data]=String(value||"").split(".");
  if(!iv||!tag||!data)throw new Error("Stored Meta Page token is invalid.");
  const decipher=crypto.createDecipheriv("aes-256-gcm",key,Buffer.from(iv,"base64url"));
  decipher.setAuthTag(Buffer.from(tag,"base64url"));
  return Buffer.concat([decipher.update(Buffer.from(data,"base64url")),decipher.final()]).toString("utf8");
}
async function sheetsCall(payload){
  const endpoint=process.env.VISTAAR_SHEETS_API_URL,token=process.env.VISTAAR_SHEETS_API_SECRET;
  if(!endpoint||!token)throw new Error("Google Sheets is not configured.");
  const response=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"text/plain;charset=utf-8"},body:JSON.stringify({...payload,token}),redirect:"follow",signal:AbortSignal.timeout(25000)});
  const raw=await response.text();let data;
  try{data=JSON.parse(raw)}catch{throw new Error("Google Sheets returned an invalid response.")};
  if(!response.ok||data.success!==true)throw new Error(data.error||"Google Sheets operation failed.");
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
  const appSecret=process.env.META_APP_SECRET;
  if(!appSecret||!process.env.META_TOKEN_ENCRYPTION_KEY)return send(res,503,{success:false,error:"Meta webhook credentials are not configured."});
  try{
    const chunks=[];for await(const chunk of req)chunks.push(Buffer.from(chunk));
    const raw=Buffer.concat(chunks);
    const signature=String(req.headers["x-hub-signature-256"]||"");
    const expected="sha256="+crypto.createHmac("sha256",appSecret).update(raw).digest("hex");
    const a=Buffer.from(signature),b=Buffer.from(expected);
    if(a.length!==b.length||!crypto.timingSafeEqual(a,b))return send(res,401,{success:false,error:"Invalid Meta webhook signature."});
    const body=JSON.parse(raw.toString("utf8")||"{}");
    if(body.object!=="page")return send(res,200,{success:true,ignored:true});
    const connections=normalizeRows(await sheetsCall({action:"list",collection:"settings",limit:2000,offset:0}))
      .filter(x=>x&&x.provider==="facebook"&&x.pageId&&x.projectId&&x.encryptedPageToken);
    const events=[];
    for(const entry of body.entry||[])for(const change of entry.changes||[])if(change.field==="leadgen"&&change.value?.leadgen_id){
      const matches=connections.filter(c=>String(c.pageId)===String(entry.id));
      for(const connection of matches)events.push({value:change.value,pageId:String(entry.id),connection});
    }
    const results=[];
    for(const event of events){
      const {connection,value}=event;
      const leadId=String(value.leadgen_id);
      const pageToken=openToken(connection.encryptedPageToken);
      const graphUrl=new URL("https://graph.facebook.com/"+String(process.env.META_GRAPH_API_VERSION||"v23.0")+"/"+encodeURIComponent(leadId));
      graphUrl.searchParams.set("access_token",pageToken);
      graphUrl.searchParams.set("appsecret_proof",crypto.createHmac("sha256",appSecret).update(String(pageToken)).digest("hex"));
      const leadResponse=await fetch(graphUrl,{signal:AbortSignal.timeout(20000)});
      const leadData=await leadResponse.json();
      if(!leadResponse.ok||leadData.error)throw new Error(leadData.error?.message||"Meta lead retrieval failed.");
      const f=fieldMap(leadData.field_data);
      const fullName=f.full_name||[f.first_name,f.last_name].filter(Boolean).join(" ");
      const project = await sheetsCall({action:"get",collection:"projects",id:String(connection.projectId)});
      const contact={
        _id:"meta_"+leadId+"_"+String(connection.projectId),
        projectId:String(connection.projectId),
        leadId:"META-"+leadId,
        businessName:f.company_name||fullName||"Facebook Lead",
        contactPerson:fullName,
        phone:f.phone_number||f.phone||"",
        whatsapp:f.phone_number||f.phone||"",
        email:f.email||"",
        city:f.city||"",
        area:f.city||"",
        source:"Facebook Lead Ads",
        campaign:f.campaign_name||"",
        status:"New Lead",
        priority:"Normal",
        metaLeadId:leadId,
        metaFormId:String(value.form_id||leadData.form_id||""),
        metaPageId:event.pageId,
        metaAdId:String(value.ad_id||leadData.ad_id||""),
        importedAt:leadData.created_time||new Date().toISOString(),
        doNotContact:false
      };
      if (project?.automationRules?.autoFollow) contact.followUpAt = new Date(Date.now() + 86400000).toISOString();
      await sheetsCall({action:"upsert",collection:"contacts",id:contact._id,record:contact});
      const activity={_id:"meta_activity_"+leadId+"_"+String(connection.projectId),projectId:String(connection.projectId),contactId:contact._id,activityType:"Lead created",actorName:"Meta Lead Ads",happenedAt:new Date().toISOString(),remark:"Imported automatically from "+String(connection.pageName||"Facebook Page")+"."};
      await sheetsCall({action:"upsert",collection:"activities",id:activity._id,record:activity});
      results.push({leadId,projectId:connection.projectId,stored:true});
    }
    return send(res,200,{success:true,received:events.length,stored:results.length,results});
  }catch(error){return send(res,502,{success:false,error:error.message||"Meta webhook processing failed."});}
};
module.exports.config={api:{bodyParser:false}};
