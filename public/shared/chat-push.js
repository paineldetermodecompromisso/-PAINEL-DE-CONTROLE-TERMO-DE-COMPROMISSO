(function(){
  const PUBLIC_KEY="BNrxeLy6rgHPiM-WMuXoIVBYXaeFV4I1ot4JdHOdK1oIAnM_ldv9cbCteOmshLQ5bwEVXU7xaQ47c30s7irECJw";
  const pushScriptElement=document.currentScript||Array.from(document.scripts).find(script=>/(?:^|\/)shared\/chat-push\.js(?:[?#]|$)/.test(script.src||""));
  const pushScriptPath=pushScriptElement?new URL(pushScriptElement.src,location.href).pathname:"";
  function resolveAppBasePath(pagePath,scriptPath){
    const routeMatch=String(pagePath||"/").match(/^(.*\/termo-compromisso)(?:\/|$)/);
    if(routeMatch)return routeMatch[1]+"/";
    const scriptMatch=String(scriptPath||"").match(/^(.*\/)shared\/chat-push\.js$/);
    return scriptMatch?scriptMatch[1]:"/";
  }
  const appBasePath=resolveAppBasePath(location.pathname,pushScriptPath);
  const serviceWorkerScope=new URL(appBasePath,location.origin).pathname;
  const serviceWorkerUrl=new URL("chat-push-sw.js",new URL(serviceWorkerScope,location.origin)).href;
  let enabled=false,syncContext=null,syncPromise=null,permissionWatchersBound=false;
  function base64UrlToBytes(value){
    const normalized=String(value).replace(/-/g,"+").replace(/_/g,"/");
    const binary=atob(normalized+"=".repeat((4-normalized.length%4)%4));
    return Uint8Array.from(binary,character=>character.charCodeAt(0));
  }
  function render(button,active,working){
    if(!button)return;
    const permission="Notification" in window?Notification.permission:"default";
    button.setAttribute("aria-pressed",active?"true":"false");
    button.textContent=working?"AGUARDE...":active?"AVISOS ATIVOS":"🔔 ATIVAR AVISOS";
    button.title=active
      ?"Notificações do chat estão ativas neste navegador. Clique para desativar."
      :permission==="denied"
        ?"As notificações estão bloqueadas para este site. Altere a permissão do navegador para ativá-las."
        :"Receba avisos do chat mesmo quando o painel estiver minimizado.";
  }
  async function waitForActiveRegistration(reg){
    if(reg.active)return reg;
    const worker=reg.installing||reg.waiting;
    if(!worker)return reg;
    await new Promise((resolve,reject)=>{
      const finish=error=>{
        worker.removeEventListener("statechange",check);
        if(error)reject(error);else resolve();
      };
      const check=()=>{
        if(worker.state==="activated")finish();
        else if(worker.state==="redundant")finish(new Error("Não foi possível ativar o serviço de notificações deste site."));
      };
      worker.addEventListener("statechange",check);check();
    });
    return reg;
  }
  async function registration(){
    if(!("serviceWorker" in navigator)||!("PushManager" in window)||!("Notification" in window))throw new Error("Este navegador não oferece suporte a notificações Push.");
    const reg=await navigator.serviceWorker.register(serviceWorkerUrl,{scope:serviceWorkerScope});
    return waitForActiveRegistration(reg);
  }
  async function api(front,method,body,endpoint,ensureSession){
    if(typeof ensureSession==="function")await ensureSession();
    const url="/api/chat/push-subscription"+(endpoint?"?endpoint="+encodeURIComponent(endpoint):"");
    const options={method,credentials:"same-origin",cache:"no-store",headers:{"x-chat-front":front}};
    if(body!==undefined){options.headers["content-type"]="application/json";options.body=JSON.stringify(body);}
    const response=await fetch(url,options);
    const data=await response.json().catch(()=>({}));
    if(!response.ok||data.success===false)throw new Error(data.error||"Não foi possível salvar as notificações.");
    return data;
  }
  async function enable(front,button,ensureSession){
    render(button,false,true);
    try{
      if(!("Notification" in window))throw new Error("Este navegador não oferece suporte a notificações.");
      const permissionPromise=Notification.permission==="granted"?Promise.resolve("granted"):Notification.requestPermission();
      const permission=await permissionPromise;
      if(permission!=="granted")throw new Error(permission==="denied"?"As notificações estão bloqueadas para este site. Altere a permissão do navegador para Permitir e tente novamente.":"Permissão de notificação não concedida.");
      const reg=await registration();
      let sub=await reg.pushManager.getSubscription();
      if(!sub)sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:base64UrlToBytes(PUBLIC_KEY)});
      await api(front,"POST",{subscription:sub.toJSON()},null,ensureSession);
      enabled=true;render(button,true,false);return true;
    }catch(error){enabled=false;render(button,false,false);throw error;}
  }
  async function disable(front,button,ensureSession){
    render(button,true,true);
    try{
      const reg=await navigator.serviceWorker.getRegistration(serviceWorkerScope);
      const sub=reg&&await reg.pushManager.getSubscription();
      if(sub){
        await api(front,"DELETE",{endpoint:sub.endpoint},null,ensureSession);
        await sub.unsubscribe();
      }
      enabled=false;render(button,false,false);return true;
    }catch(error){render(button,true,false);throw error;}
  }
  function reconcileBrowserPermission(){
    const context=syncContext;
    if(!context||!("Notification" in window))return;
    if(Notification.permission!=="granted"){
      enabled=false;render(context.button,false,false);return;
    }
    void sync(context.button,context.front,context.ensureSession);
  }
  function bindPermissionWatchers(){
    if(permissionWatchersBound)return;
    permissionWatchersBound=true;
    window.addEventListener("focus",reconcileBrowserPermission);
    document.addEventListener("visibilitychange",()=>{
      if(document.visibilityState==="visible")reconcileBrowserPermission();
    });
    if(navigator.permissions&&typeof navigator.permissions.query==="function"){
      navigator.permissions.query({name:"notifications"}).then(status=>{
        if(typeof status.addEventListener==="function")status.addEventListener("change",reconcileBrowserPermission);
        else status.onchange=reconcileBrowserPermission;
      }).catch(()=>{});
    }
  }
  async function sync(button,front,ensureSession){
    syncContext={button,front,ensureSession};
    bindPermissionWatchers();
    if(syncPromise)return syncPromise;
    syncPromise=(async()=>{
      const context=syncContext;
      try{
        if(!("serviceWorker" in navigator)||!("Notification" in window)){enabled=false;render(context.button,false,false);return false;}
        if(Notification.permission!=="granted"){enabled=false;render(context.button,false,false);return false;}
        const reg=await navigator.serviceWorker.getRegistration(serviceWorkerScope);
        const sub=reg&&await reg.pushManager.getSubscription();
        if(!sub){enabled=false;render(context.button,false,false);return false;}
        const status=await api(context.front,"GET",undefined,sub.endpoint,context.ensureSession);
        enabled=status.active===true&&Notification.permission==="granted";
        render(context.button,enabled,false);return enabled;
      }catch(_){enabled=false;render(context.button,false,false);return false;}
    })();
    try{return await syncPromise;}finally{syncPromise=null;}
  }
  if("serviceWorker" in navigator){
    navigator.serviceWorker.addEventListener("message",event=>{
      if(!event.data||event.data.type!=="CHAT_PUSH_MESSAGE")return;
      window.dispatchEvent(new CustomEvent("chat-push-message",{detail:{payload:event.data.payload||{},ack:event.ports&&event.ports[0]||null}}));
    });
  }
  window.ChatPush={enable,disable,sync,isEnabled:()=>enabled&&("Notification" in window)&&Notification.permission==="granted",appBasePath};
})();