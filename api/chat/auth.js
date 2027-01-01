const crypto = require("crypto");
const { chatCookieHeader, applicationCookieHeader, resolveChatFront } = require("./cookies");
module.exports = async function handler(req, res) {
  if (req.method !== "GET") { res.setHeader("Allow", "GET"); return res.status(405).json({ success:false,error:"Método não permitido.",code:"CHAT_AUTH_METHOD_NOT_ALLOWED" }); }
  const sourceUrl=process.env.CF_CHAT_IDENTITY_SOURCE_URL,sourceSecret=process.env.CHAT_WORKER_PROXY_SECRET;
  const workerUrl=process.env.CF_CHAT_WORKER_URL,destinationSecret=process.env.CHAT_DESTINATION_PROXY_SECRET,identitySecret=process.env.CHAT_IDENTITY_TOKEN_SECRET;
  const front=resolveChatFront(req);
  if(!["units","chat_admin"].includes(front))return res.status(400).json({success:false,error:"Área do chat inválida.",code:"CHAT_FRONT_INVALID"});
  if(!sourceUrl||!sourceSecret||!workerUrl||!destinationSecret||!identitySecret)return res.status(503).json({success:false,error:"A ponte segura entre as contas do chat ainda não foi configurada.",code:"CHAT_SERVICE_NOT_CONFIGURED"});
  try {
    const sourceHeaders={"content-type":"application/json","x-chat-proxy-secret":sourceSecret,"x-app-front":front};
    const appCookie=applicationCookieHeader(req,front);if(appCookie)sourceHeaders.cookie=appCookie;
    const source=await fetch(sourceUrl.replace(/\/$/,"")+"/api/chat/identity",{method:"POST",headers:sourceHeaders,body:"{}"});
    const identity=await source.json().catch(()=>({}));
    if(source.status===401&&["APP_SESSION_COOKIE_MISSING","APP_SESSION_NOT_FOUND"].includes(identity.code)){
      res.setHeader("Cache-Control","no-store");return res.status(200).json({success:false,authenticated:false,error:identity.error,code:identity.code});
    }
    if(!source.ok||!identity.success||!identity.user)return res.status(source.status||502).json(identity);
    const u=identity.user,issuedAt=Math.floor(Date.now()/1000);
    const claims={purpose:"chat-identity",front,userId:String(u.id),username:String(u.username),displayName:String(u.displayName||u.username),role:String(u.role),unitCode:u.unitCode||null,unitName:u.unitName||null,mustChangePassword:!!u.mustChangePassword,issuedAt,expiresAt:issuedAt+300};
    const encoded=Buffer.from(JSON.stringify(claims)).toString("base64url");
    const signature=crypto.createHmac("sha256",identitySecret).update(encoded).digest("base64url");
    const headers={"content-type":"application/json","x-chat-proxy-secret":destinationSecret,"x-chat-identity-token":encoded+"."+signature,"x-app-front":front};
    const cookie=chatCookieHeader(req,front);if(cookie)headers.cookie=cookie;
    const maintenanceUrl=workerUrl.replace(/\/$/,"")+"/api/chat/maintenance-status";
    const respondMaintenance=async()=>{
      const statusResponse=await fetch(maintenanceUrl,{method:"GET",headers});
      const statusData=await statusResponse.json().catch(()=>({}));
      if(statusResponse.status!==503||statusData.code!=="CHAT_MAINTENANCE")return false;
      if(!(front==="chat_admin"&&u.role==="super_admin")){
        const maintenance=statusData.maintenance||{};
        statusData.error="O atendimento está temporariamente indisponível.";
        statusData.maintenance={active:true,resetAt:maintenance.resetAt||null};
      }
      res.setHeader("Cache-Control","no-store");
      res.setHeader("Content-Type",statusResponse.headers.get("content-type")||"application/json; charset=utf-8");
      res.status(503).send(JSON.stringify(statusData));
      return true;
    };
    if(await respondMaintenance())return;
    const target=await fetch(workerUrl.replace(/\/$/,"")+"/api/chat/session",{method:"POST",headers,body:"{}"});
    let raw=await target.text();
    const setCookie=target.headers.get("set-cookie");
    if(setCookie)res.setHeader("Set-Cookie",setCookie);
    if(target.status===503){
      let payload=null;try{payload=raw?JSON.parse(raw):null;}catch{}
      if(payload&&payload.code==="CHAT_MAINTENANCE"){
        if(await respondMaintenance())return;
        if(!(front==="chat_admin"&&u.role==="super_admin")){
          const maintenance=payload.maintenance||{};
          payload.error="O atendimento está temporariamente indisponível.";
          payload.maintenance={active:true,resetAt:maintenance.resetAt||null};
          raw=JSON.stringify(payload);
        }
      }
    }
    res.setHeader("Cache-Control","no-store");res.setHeader("Content-Type",target.headers.get("content-type")||"application/json; charset=utf-8");
    return res.status(target.status).send(raw);
  } catch(error) {
    console.error("Chat identity bridge failure:",JSON.stringify({code:"CHAT_IDENTITY_BRIDGE_FAILED",front}));
    return res.status(502).json({success:false,error:"Não foi possível autenticar o chat entre as duas contas.",code:"CHAT_IDENTITY_BRIDGE_FAILED"});
  }
};
