const script=document.createElement("script");
script.src=chrome.runtime.getURL("bridge.js");
script.onload=()=>script.remove();
(document.head||document.documentElement).appendChild(script);
window.addEventListener("message",event=>{
 if(event.source!==window||event.origin!==location.origin||!event.data||event.data.type!=="SS_AUTH_TOKEN")return;
 chrome.runtime.sendMessage({type:"SS_STORE_TOKEN",token:event.data.token});
});
chrome.runtime.onMessage.addListener((message,sender,sendResponse)=>{
 if(message&&message.type==="SS_REQUEST_AUTH"){
  window.postMessage({type:"SS_REQUEST_TOKEN"},location.origin);
  sendResponse({ok:true});
 }
});