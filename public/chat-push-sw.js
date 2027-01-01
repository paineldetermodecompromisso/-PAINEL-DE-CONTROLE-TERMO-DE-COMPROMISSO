const CHAT_URLS={
  chat_admin:new URL("chat/",self.registration.scope).pathname,
  units:new URL("unidades/",self.registration.scope).pathname
};
self.addEventListener("install",event=>event.waitUntil(self.skipWaiting()));
self.addEventListener("activate",event=>event.waitUntil(self.clients.claim()));
self.addEventListener("push",event=>{
  event.waitUntil((async()=>{
    let payload={};
    try{payload=event.data?event.data.json():{};}catch(_){}
    if(payload.type!=="CHAT_NEW_MESSAGE"||!["chat_admin","units"].includes(payload.front))return;
    const expectedPath=CHAT_URLS[payload.front];
    const windows=await self.clients.matchAll({type:"window",includeUncontrolled:true});
    const visible=windows.filter(client=>{
      try{
        const url=new URL(client.url);
        return url.origin===self.location.origin&&url.pathname.startsWith(expectedPath)&&client.visibilityState==="visible";
      }catch(_){return false;}
    });
    for(const client of visible){
      const handled=await new Promise(resolve=>{
        const channel=new MessageChannel();let settled=false;
        const finish=value=>{if(settled)return;settled=true;clearTimeout(timer);try{channel.port1.close();}catch(_){}resolve(value);};
        const timer=setTimeout(()=>finish(false),900);
        channel.port1.onmessage=message=>finish(!!(message.data&&message.data.handled===true));
        try{client.postMessage({type:"CHAT_PUSH_MESSAGE",payload},[channel.port2]);}
        catch(_){finish(false);}
      });
      if(handled)return;
    }
    await self.registration.showNotification(payload.title||"Nova mensagem no chat",{
      body:payload.body||"Você recebeu uma nova mensagem. Abra o chat para visualizar.",
      tag:"chat-message-"+String(payload.messageId||Date.now()),
      renotify:false,
      data:{url:expectedPath,messageId:payload.messageId||null}
    });
  })());
});
self.addEventListener("notificationclick",event=>{
  event.notification.close();
  event.waitUntil((async()=>{
    const path=event.notification.data&&event.notification.data.url;
    const target=new URL(path||"unidades/",self.registration.scope).href;
    const windows=await self.clients.matchAll({type:"window",includeUncontrolled:true});
    for(const client of windows){
      try{
        if(new URL(client.url).origin===self.location.origin){
          await client.navigate(target);return await client.focus();
        }
      }catch(_){}
    }
    return self.clients.openWindow(target);
  })());
});