const { chatCookieHeader } = require("../../cookies");
module.exports = async function handler(req,res){
 const methods=['GET','POST','PATCH','DELETE'];
 if(!methods.includes(req.method)){res.setHeader('Allow',methods.join(', '));return res.status(405).json({success:false,error:'Metodo nao permitido.'});}
 const workerUrl=process.env.CF_CHAT_WORKER_URL;
 const proxySecret=process.env.CHAT_DESTINATION_PROXY_SECRET;
 if(!workerUrl||!proxySecret)return res.status(503).json({success:false,error:'Chat worker nao configurado.'});
 const base=workerUrl.endsWith('/')?workerUrl.slice(0,-1):workerUrl;
 const headers={['x-chat-proxy-'+'secret']:proxySecret,'cache-control':'no-store','x-chat-front':'chat_admin'};
 const cookie=chatCookieHeader(req,"chat_admin");if(cookie)headers.cookie=cookie;
 if(req.headers['user-agent'])headers['user-agent']=req.headers['user-agent'];
 const query=String(req.url||'').split('?')[1]||'';
 let body;
 if(req.method!=='GET'){body=req.body===undefined?{}:req.body;headers['content-type']=req.headers['content-type']||'application/json';}
 try{
  const upstream=await fetch(base+'/api/chat/admin/management'+(query?'?'+query:''),{method:req.method,headers,...(body!==undefined?{body:typeof body==='string'?body:JSON.stringify(body)}:{})});
  const raw=await upstream.text();
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Content-Type',upstream.headers.get('content-type')||'application/json; charset=utf-8');
  return res.status(upstream.status).send(raw);
 }catch(error){
  console.error('Chat admin management proxy failure:',JSON.stringify({code:'CHAT_ADMIN_MANAGEMENT_PROXY_FAILED',method:req.method}));
  return res.status(502).json({success:false,error:'Chat worker communication failed.'});
 }
};
