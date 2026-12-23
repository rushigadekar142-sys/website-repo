chrome.runtime.onMessage.addListener((message,sender,sendResponse)=>{
 if(message&&message.type==="SS_STORE_TOKEN"&&typeof message.token==="string"){
  chrome.storage.session.set({ssToken:message.token,ssTokenAt:Date.now()}).then(()=>sendResponse({ok:true}));
  return true;
 }
 if(message&&message.type==="SS_CLEAR_TOKEN"){chrome.storage.session.remove(["ssToken","ssTokenAt"]).then(()=>sendResponse({ok:true}));return true;}
});