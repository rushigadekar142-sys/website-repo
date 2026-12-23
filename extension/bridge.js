window.addEventListener("message",async event=>{
 if(event.source!==window||event.origin!==location.origin||!event.data||event.data.type!=="SS_REQUEST_TOKEN")return;
 try{
  const client=await import(new URL("/js/wix/client.js",location.origin).href);
  const token=await client.accessToken();
  if(token)window.postMessage({type:"SS_AUTH_TOKEN",token:token},location.origin);
 }catch(error){window.postMessage({type:"SS_AUTH_ERROR",message:"Please sign in to SocialSense first."},location.origin);}
});