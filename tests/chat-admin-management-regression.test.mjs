import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {DatabaseSync} from "node:sqlite";
import worker from "../cloudflare/chat-worker/worker.js";
console.warn=()=>{};console.error=()=>{};
const adminToken="admin-session",unitToken="unit-session",proxyKey="proxy-test-key",now=new Date().toISOString(),future="2999-01-01T00:00:00.000Z",hash=s=>createHash("sha256").update(s).digest("hex");
class DB{
 constructor(){
  this.db=new DatabaseSync(":memory:");this.db.exec("PRAGMA foreign_keys=ON");
  const schema=[
   "CREATE TABLE users(id TEXT PRIMARY KEY,username TEXT,display_name TEXT,role TEXT,unit_code TEXT,active INTEGER,must_change_password INTEGER)",
   "CREATE TABLE units(code TEXT PRIMARY KEY,name TEXT)",
   "CREATE TABLE chat_sessions(id TEXT PRIMARY KEY,user_id TEXT,token_hash TEXT,front TEXT,user_role TEXT,unit_code TEXT,expires_at TEXT,last_seen_at TEXT,created_at TEXT)",
   "CREATE TABLE chat_conversations(id TEXT PRIMARY KEY,user_id TEXT UNIQUE,user_role TEXT,user_name TEXT,unit_code TEXT,created_at TEXT,updated_at TEXT,last_message_at TEXT,last_message_sender_role TEXT)",
   "CREATE TABLE chat_messages(id TEXT PRIMARY KEY,conversation_id TEXT REFERENCES chat_conversations(id) ON DELETE CASCADE,sender_user_id TEXT,sender_role TEXT,sender_name TEXT,message_type TEXT,body TEXT,sticker_id TEXT,created_at TEXT,delivered_at TEXT,read_at TEXT,expires_at TEXT,attachment_mode TEXT DEFAULT 'legacy')",
   "CREATE TABLE chat_admin_conversation_meta(conversation_id TEXT PRIMARY KEY REFERENCES chat_conversations(id) ON DELETE CASCADE,priority TEXT NOT NULL DEFAULT 'normal',status_override TEXT,updated_at TEXT NOT NULL,updated_by TEXT)",
   "CREATE TABLE chat_admin_conversation_resolutions(conversation_id TEXT PRIMARY KEY REFERENCES chat_conversations(id) ON DELETE CASCADE,message_id TEXT NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,resolved_by TEXT NOT NULL,resolved_at TEXT NOT NULL)",
   "CREATE TABLE chat_admin_notes(id TEXT PRIMARY KEY,conversation_id TEXT NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,author_id TEXT NOT NULL,author_name TEXT NOT NULL,body TEXT NOT NULL,created_at TEXT NOT NULL)",
   "CREATE TABLE chat_admin_activity(id TEXT PRIMARY KEY,conversation_id TEXT NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,event_type TEXT NOT NULL,actor_id TEXT NOT NULL,actor_name TEXT NOT NULL,detail_json TEXT,created_at TEXT NOT NULL)",
   "CREATE TABLE chat_admin_quick_replies(id TEXT PRIMARY KEY,title TEXT NOT NULL,body TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL)"
  ];
  schema.forEach(sql=>this.db.exec(sql));
  this.db.prepare("INSERT INTO users VALUES(?,?,?,?,?,?,?)").run("admin","admin","Central Admin","super_admin",null,1,0);
  this.db.prepare("INSERT INTO users VALUES(?,?,?,?,?,?,?)").run("unit-user","unit-user","Unidade A","unit","A",1,0);
  this.db.prepare("INSERT INTO units VALUES(?,?)").run("A","Unidade A");
  this.db.prepare("INSERT INTO chat_sessions VALUES(?,?,?,?,?,?,?,?,?)").run("sa","admin",hash(adminToken),"chat_admin","super_admin",null,future,now,now);
  this.db.prepare("INSERT INTO chat_sessions VALUES(?,?,?,?,?,?,?,?,?)").run("su","unit-user",hash(unitToken),"units","unit","A",future,now,now);
  this.db.prepare("INSERT INTO chat_conversations VALUES(?,?,?,?,?,?,?,?,?)").run("conv-1","unit-user","unit","Unidade A","A",now,now,now,"super_admin");
  const add=this.db.prepare("INSERT INTO chat_messages(id,conversation_id,sender_user_id,sender_role,sender_name,message_type,body,created_at,expires_at) VALUES(?,?,?,?,?,?,?,?,?)");
  add.run("m-old","conv-1","unit-user","unit","Unidade A","text","termo historico singular","2026-12-18T10:00:00.000Z",future);
  add.run("m-last","conv-1","admin","super_admin","Central Admin","text","Resposta recente","2026-12-18T11:00:00.000Z",future);
 }
 prepare(sql){
  let values=[];const db=this;
  const statement={sql,get values(){return values;},bind(...v){values=v;return statement;},async first(){return db.db.prepare(sql).get(...values)||null;},async all(){return{results:db.db.prepare(sql).all(...values)};},async run(){return{meta:{changes:Number(db.db.prepare(sql).run(...values).changes)}};}};
  return statement;
 }
 async batch(items){
  this.db.exec("BEGIN IMMEDIATE");
  try{const results=items.map(statement=>({meta:{changes:Number(this.db.prepare(statement.sql).run(...statement.values).changes)}}));this.db.exec("COMMIT");return results;}
  catch(error){this.db.exec("ROLLBACK");throw error;}
 }
 count(table){return this.db.prepare("SELECT count(*) AS n FROM "+table).get().n;}
 get(sql,...args){return this.db.prepare(sql).get(...args);}
}
const media={async head(){return null;},async get(){return null;},async put(){throw Error("unexpected media upload");},async delete(){throw Error("unexpected media delete");}};
async function call(db,path,{method="GET",body,role="super_admin"}={}){
 const admin=role==="super_admin",token=admin?adminToken:unitToken;
 const headers={"x-chat-proxy-secret":proxyKey,"x-chat-front":admin?"chat_admin":"units",cookie:(admin?"__Host-termo_chat_service_admin=":"__Host-termo_chat_service_unit=")+token};
 const init={method,headers};if(body!==undefined){headers["content-type"]="application/json";init.body=JSON.stringify(body);}
 return worker.fetch(new Request("https://chat.test"+path,init),{DB:db,CHAT_MEDIA:media,CHAT_WORKER_PROXY_SECRET:proxyKey});
}
{
 const db=new DB(),response=await call(db,"/api/chat/admin/management?kind=details&conversationId=conv-1"),payload=await response.json();
 assert.equal(response.status,200);assert.equal(payload.details.unit_name,"Unidade A");assert.equal(payload.details.username,"unit-user");
}
console.log("PASS: admin-only unit details are returned from the authenticated conversation");
{
 const db=new DB(),response=await call(db,"/api/chat/admin/management?kind=note",{method:"POST",body:{conversationId:"conv-1",body:"Unidade precisa retornar o documento"}});
 const payload=await response.json();assert.equal(response.status,200);assert.equal(db.count("chat_admin_notes"),1);assert.equal(db.count("chat_messages"),2);
 assert.equal(payload.note.body,"Unidade precisa retornar o documento");assert.equal(db.get("SELECT event_type FROM chat_admin_activity").event_type,"note_added");
}
console.log("PASS: private notes persist separately and do not create chat messages");
{
 const db=new DB(),response=await call(db,"/api/chat/admin/management",{method:"PATCH",body:{action:"priority",conversationId:"conv-1",priority:"urgent"}});
 assert.equal(response.status,200);assert.equal(db.get("SELECT priority FROM chat_admin_conversation_meta WHERE conversation_id='conv-1'").priority,"urgent");
 const list=await (await call(db,"/api/chat/admin/conversations")).json();assert.equal(list.conversations[0].priority,"urgent");assert.equal(list.overview.priority,1);
}
console.log("PASS: priorities persist and appear in the inbox and overview metrics");
{
 const db=new DB(),response=await call(db,"/api/chat/admin/management",{method:"PATCH",body:{action:"reopen",conversationId:"conv-1"}});
 assert.equal(response.status,200);const list=await (await call(db,"/api/chat/admin/conversations")).json();assert.equal(list.conversations[0].status,"pendente");
 const completed=await (await call(db,"/api/chat/admin/completed-conversations")).json();assert.equal(completed.conversations.length,0);
 const send=await call(db,"/api/chat/messages",{method:"POST",body:{conversationId:"conv-1",type:"text",body:"Retorno enviado pela Central"}});
 assert.equal(send.status,200);assert.equal(db.get("SELECT status_override FROM chat_admin_conversation_meta WHERE conversation_id='conv-1'").status_override,null);
}
console.log("PASS: reopening moves a completed chat to pending; the next admin response clears the override");
{
 const db=new DB(),response=await call(db,"/api/chat/admin/conversations?q=historico%20singular");
 const payload=await response.json();assert.equal(response.status,200);assert.deepEqual(payload.conversations.map(c=>c.id),["conv-1"]);
}
console.log("PASS: full-text search finds terms from older messages, not only the latest preview");
{
 const db=new DB(),create=await call(db,"/api/chat/admin/management?kind=reply",{method:"POST",body:{title:"Documentos",body:"Envie o documento assinado."}});
 const created=await create.json();assert.equal(create.status,200);assert.equal(db.count("chat_admin_quick_replies"),1);
 const update=await call(db,"/api/chat/admin/management",{method:"PATCH",body:{action:"reply",id:created.reply.id,title:"Documento assinado",body:"Anexe o documento assinado."}});
 assert.equal(update.status,200);assert.equal(db.get("SELECT title FROM chat_admin_quick_replies").title,"Documento assinado");
 const remove=await call(db,"/api/chat/admin/management?kind=reply",{method:"DELETE",body:{id:created.reply.id}});assert.equal(remove.status,200);assert.equal(db.count("chat_admin_quick_replies"),0);
}
console.log("PASS: quick replies support creation, editing and deletion");
{
 const db=new DB(),response=await call(db,"/api/chat/admin/management?kind=notes",{role:"unit"});
 assert.equal(response.status,403);assert.equal(db.count("chat_admin_notes"),0);
}
console.log("PASS: management endpoints remain restricted to the authenticated super-admin");
{
 const db=new DB(),response=await call(db,"/api/chat/admin/management?kind=activity&conversationId=conv-1");
 const payload=await response.json();assert.equal(response.status,200);assert.ok(Array.isArray(payload.activity));assert.equal(db.count("chat_messages"),2);
}
console.log("PASS: activity history is read-only and leaves chat messages unchanged");
{
 const db=new DB(),at=new Date().toISOString();
 db.db.prepare("INSERT INTO chat_messages(id,conversation_id,sender_user_id,sender_role,sender_name,message_type,body,created_at,expires_at) VALUES(?,?,?,?,?,?,?,?,?)").run("m-unit-latest","conv-1","unit-user","unit","Unidade A","text","Obrigado, recebido.",at,future);
 db.db.prepare("UPDATE chat_conversations SET updated_at=?,last_message_at=?,last_message_sender_role='unit' WHERE id='conv-1'").run(at,at);
 const response=await call(db,"/api/chat/admin/management",{method:"PATCH",body:{action:"mark_read",conversationId:"conv-1"}});
 const payload=await response.json();assert.equal(response.status,200);assert.equal(payload.status,"respondido");assert.equal(payload.completion_type,"lida");
 assert.equal(db.get("SELECT message_id FROM chat_admin_conversation_resolutions WHERE conversation_id='conv-1'").message_id,"m-unit-latest");
 assert.ok(db.get("SELECT read_at FROM chat_messages WHERE id='m-unit-latest'").read_at);
 const list=await (await call(db,"/api/chat/admin/conversations")).json();assert.equal(list.conversations[0].status,"respondido");assert.equal(list.overview.pending,0);assert.equal(list.overview.answered,1);
 const completed=await (await call(db,"/api/chat/admin/completed-conversations")).json();assert.equal(completed.conversations.length,1);assert.equal(completed.conversations[0].completion_type,"lida");
 const reopened=await call(db,"/api/chat/admin/management",{method:"PATCH",body:{action:"reopen",conversationId:"conv-1"}});assert.equal(reopened.status,200);
 const afterReopen=await (await call(db,"/api/chat/admin/conversations")).json();assert.equal(afterReopen.conversations[0].status,"pendente");
}
console.log("PASS: mark read without replying and reopen");
{
 const db=new DB(),at=new Date().toISOString();
 db.db.prepare("INSERT INTO chat_messages(id,conversation_id,sender_user_id,sender_role,sender_name,message_type,body,created_at,expires_at) VALUES(?,?,?,?,?,?,?,?,?)").run("m-unit-new","conv-1","unit-user","unit","Unidade A","text","Nova mensagem.",at,future);
 db.db.prepare("UPDATE chat_conversations SET updated_at=?,last_message_at=?,last_message_sender_role='unit' WHERE id='conv-1'").run(at,at);
 const list=await (await call(db,"/api/chat/admin/conversations")).json();assert.equal(list.conversations[0].status,"pendente");assert.equal(list.overview.pending,1);
}
console.log("PASS: a new unit message reopens a previously read conversation");
console.log("ALL CHAT ADMIN MANAGEMENT TESTS PASSED");

