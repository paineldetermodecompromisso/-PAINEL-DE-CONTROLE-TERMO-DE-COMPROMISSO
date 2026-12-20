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
const filters=[...html.matchAll(/data-filter="([^"]+)"/g)].map(match=>match[1]);
assert.deepEqual(filters,["pendente","prioridade","respondido","todas"],"filters must be limited to pending, priority, answered and all, in the requested order");
assert.doesNotMatch(html,/data-filter="nao_lidas"|filter==="nao_lidas"/,"unread must not remain a standalone conversation filter");
assert.match(html,/id="overviewUnread"/,"the unread overview counter must remain available");
assert.match(html,/id="reopenConfirmModal"/,"reopening must use the panel confirmation modal");
assert.match(html,/async function confirmReopenSelectedConversation\(\)/,"the custom confirmation must keep the existing reopen action");
assert.doesNotMatch(html,/confirm\("Reabrir esta conversa/,"reopening must not use the browser-native confirm");
assert.match(html,/id="quickReplyTrigger"/,"quick replies must use the custom picker trigger");
assert.match(html,/id="quickReplyMenu"/,"quick replies must render in the custom menu");
assert.match(html,/function toggleQuickReplyMenu\(\)/,"the custom quick-reply menu must be interactive");
assert.match(html,/id="quickReplySelect"[^>]*hidden/,"the native select must remain hidden as internal selection state only");
assert.match(html,/id="closeAdminTools" class="chat-standard-close"/,"the notes close button must use the site close-button style");
assert.match(html,/className="chat-standard-close chat-preview-remove"/,"the attachment remove X must use the site close-button style");
assert.match(html,/.tools #saveQuickReply,.tools #deleteQuickReply/,"quick-reply action buttons must share the standard toolbar button treatment");
assert.match(html,/grid-template-columns:repeat\(4,minmax\(0,1fr\)\)/,"the four conversation filters must fit inside the sidebar container");
console.log("PASS: chat admin features are present and new-message alerts remain silent");
