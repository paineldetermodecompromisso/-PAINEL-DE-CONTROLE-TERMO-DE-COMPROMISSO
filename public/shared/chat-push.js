(function(){
  const PUBLIC_KEY="BNrxeLy6rgHPiM-WMuXoIVBYXaeFV4I1ot4JdHOdK1oIAnM_ldv9cbCteOmshLQ5bwEVXU7xaQ47c30s7irECJw";
  let enabled=false;
  function base64UrlToBytes(value){
    const normalized=String(value).replace(/-/g,"+").replace(/_/g,"/");
    const binary=atob(normalized+"=".repeat((4-normalized.length%4)%4));
    return Uint8Array.from(binary,character=>character.charCodeAt(0));
  }
  function render(button,active,working){
    if(!button)return;
    button.setAttribute("aria-pressed",active?"true":"false");
    button.textContent=working?"AGUARDE...":active?"AVISOS ATIVOS":"🔔 ATIVAR AVISOS";
    button.title=active?"Notificações do chat estão ativas neste navegador. Clique para desativar.":"Receba avisos do chat mesmo quando o painel estiver minimizado.";
  }
  async function registration(){
    if(!("serviceWorker" in navigator)||!("PushManager" in window)||!("Notification" in window))throw new Error("Este navegador não oferece suporte a notificações Push.");
    await navigator.serviceWorker.register("/chat-push-sw.js",{scope:"/"});
    await navigator.serviceWorker.ready;
    return navigator.serviceWorker.getRegistration("/");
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
      if(permission!=="granted")throw new Error(permission==="denied"?"As notificações estão bloqueadas nas permissões deste site.":"Permissão de notificação não concedida.");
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
      const reg=await navigator.serviceWorker.getRegistration("/");
      const sub=reg&&await reg.pushManager.getSubscription();
      if(sub){
        await api(front,"DELETE",{endpoint:sub.endpoint},null,ensureSession);
        await sub.unsubscribe();
      }
      enabled=false;render(button,false,false);return true;
    }catch(error){render(button,true,false);throw error;}
  }
  async function sync(button,front,ensureSession){
    try{
      if(!("serviceWorker" in navigator)||!("Notification" in window)){enabled=false;render(button,false,false);return false;}
      const reg=await navigator.serviceWorker.getRegistration("/");
      const sub=reg&&await reg.pushManager.getSubscription();
      if(!sub||Notification.permission!=="granted"){enabled=false;render(button,false,false);return false;}
      const status=await api(front,"GET",undefined,sub.endpoint,ensureSession);
      enabled=status.active===true;render(button,enabled,false);return enabled;
    }catch(_){enabled=false;render(button,false,false);return false;}
  }
  if("serviceWorker" in navigator){
    navigator.serviceWorker.addEventListener("message",event=>{
      if(!event.data||event.data.type!=="CHAT_PUSH_MESSAGE")return;
      window.dispatchEvent(new CustomEvent("chat-push-message",{detail:{payload:event.data.payload||{},ack:event.ports&&event.ports[0]||null}}));
    });
  }
  window.ChatPush={enable,disable,sync,isEnabled:()=>enabled};
})();