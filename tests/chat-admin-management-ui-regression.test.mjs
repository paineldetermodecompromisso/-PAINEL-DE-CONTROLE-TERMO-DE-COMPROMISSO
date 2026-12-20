import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const html=readFileSync(new URL("../public/chat/index.html",import.meta.url),"utf8");
const worker=readFileSync(new URL("../cloudflare/chat-worker/worker.js",import.meta.url),"utf8");
for(const id of ["overviewTotal","overviewPending","overviewAnswered","overviewUnread","overviewPriority","silentAlert","periodFilter","prioritySelect","reopenConversation","openAdminTools","adminNotesList","adminActivityList","quickReplySelect","saveQuickReply","deleteQuickReply"]){
 assert.match(html,new RegExp('id="'+id+'"'),"missing UI element "+id);
}
for(const route of ["/api/chat/admin/management?kind=details","/api/chat/admin/management?kind=notes","/api/chat/admin/management?kind=activity","/api/chat/admin/management?kind=replies"]){
 assert.ok(html.includes(route),"missing management call "+route);
}
assert.match(worker,/searched\.conversation_id=c\.id AND searched\.body LIKE/,"search must include the full message history");
assert.match(worker,/status_override='pending'/,"reopen must persist an administrative pending override");
assert.match(worker,/chat_admin_notes/,"internal notes must use their own table");
assert.match(worker,/chat_admin_activity/,"administrative actions must be audited");
const alertStart=html.indexOf("function showSilentAlert(");
const alertEnd=html.indexOf("function timeWaiting(",alertStart);
assert.ok(alertStart>=0&&alertEnd>alertStart,"visual-only notification handler must exist");
assert.ok(!html.slice(alertStart,alertEnd).includes(".play(")&&!html.slice(alertStart,alertEnd).includes("new Audio"),"visual alert must not play a sound");
assert.match(html,/showSilentAlert/,"new messages must produce a visual-only alert");
console.log("PASS: chat admin features are present and new-message alerts remain silent");
