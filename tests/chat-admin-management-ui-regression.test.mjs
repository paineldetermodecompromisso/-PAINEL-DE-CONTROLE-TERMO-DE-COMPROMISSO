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
assert.match(html,/const caption=\$\("draft"\)\.value\.trim\(\);[\s\S]*send\("image",caption,out\)/,"image uploads must send the text entered as the same message caption");
assert.ok(worker.includes("message_type,body,sticker_id")&&worker.includes("textBody || null"),"image messages must persist their caption in the message body");
assert.ok(worker.includes('type === "image" && (keys.length < 1 || keys.length > 3)'),"grouped image messages must keep the existing 1-to-3 attachment validation");
const drawStart=html.indexOf("function drawMessages(items)");
const drawEnd=html.indexOf("async function refreshMessages",drawStart);
assert.ok(drawStart>=0&&drawEnd>drawStart,"message renderer must exist");
const drawSource=html.slice(drawStart,drawEnd);
assert.ok(drawSource.indexOf("(m.attachments||[]).forEach")<drawSource.indexOf("if(m.body&&hasImageAttachments)appendBody(true)"),"image captions must render below the grouped attachments");
assert.match(html,/function isEmojiOnlyText\(value\)/,"single-emoji messages must be detected independently");
assert.match(html,/p\.className=emojiOnly\?"emoji-only":caption\?"media-caption"/,"emoji and image-caption styles must remain separate");
assert.match(html,/\.bubble p\.emoji-only\{[^}]*font-size:36px/,"emoji-only messages must render at a larger size");
assert.match(html,/grid-template-columns:minmax\(355px,390px\)/,"the conversation sidebar must gain desktop width");
assert.match(html,/#periodFilter\{[^}]*appearance:none/,"the period selector must receive the matching custom visual treatment");
assert.match(html,/quick-reply-menu\{position:absolute[^}]*bottom:calc\(100% \+ 5px\)/,"the quick-reply menu must stay anchored close to its selector");
assert.match(html,/function closeZoom\(\)/,"the image viewer must animate its closing transition");
assert.match(html,/lightbox\.addEventListener\("click",event=>\{if\(event\.target===lightbox\)closeZoom\(\);\}\)/,"clicking outside the enlarged image must close the viewer");
assert.doesNotMatch(html,/lightbox\.innerHTML='<button[^>]*modal-close/,"the enlarged-image viewer must not render the X button");
console.log("PASS: chat admin features are present and new-message alerts remain silent");


assert.ok(html.includes('id="quickReplyManageToggle" class="quick-reply-manage-toggle" type="button" disabled aria-expanded="false"'), "model-action expansion must be disabled before selecting a conversation");
assert.ok(html.includes('"quickReplyManageToggle","saveQuickReply","deleteQuickReply"') && html.includes("forEach(id=>$(id).disabled=false)"), "model-action expansion must be enabled only after opening a conversation");
assert.ok(html.includes("manageToggle.disabled=true"), "model-action expansion must be disabled again when leaving a conversation");
assert.ok(html.includes('id="deleteQuickReplyModal"'), "removing a quick reply must use the site custom confirmation modal");
assert.ok(html.includes("function deleteQuickReply()") && html.includes('modal.style.display="flex"'), "the remove action must open the custom modal");
assert.ok(html.includes("async function confirmDeleteQuickReply()"), "the custom modal must retain the authenticated delete action");
const deleteReplyStart=html.indexOf("function deleteQuickReply()");
const deleteReplyEnd=html.indexOf("function mergeMessageBatch(",deleteReplyStart);
assert.ok(deleteReplyStart>=0&&deleteReplyEnd>deleteReplyStart);
assert.doesNotMatch(html.slice(deleteReplyStart,deleteReplyEnd),/confirm\(/, "removing a model must not use the browser-native confirm");
assert.ok(html.includes("indexedDB.open(DRAFT_DATABASE_NAME,DRAFT_DATABASE_VERSION)"), "drafts must persist in browser IndexedDB");
assert.ok(html.includes("async function saveCurrentDraft()"), "the current conversation draft must be persisted");
assert.ok(html.includes("async function restoreDraftForConversation(conversationId)"), "switching back to a conversation must restore its draft");
assert.ok(html.includes("savedImages=images.map("), "temporary image files must be included in persisted drafts");
assert.ok(html.includes("savedAudio=audioBlob?{blob:audioBlob.slice("), "temporary audio recordings must be included in persisted drafts");
assert.ok(html.includes("draftConversationIds.has(String(c.id))"), "the conversation list must identify conversations with unsent drafts");
assert.ok(html.includes('className="chat-draft-badge"'), "the conversation list must show the red draft marker");
assert.ok(html.includes('id="draftStatus" class="composer-draft-status"'), "the message composer must show a draft status marker");
assert.ok(html.includes('$("draft").addEventListener("input",queueDraftSave)'), "typed text and emoji must be persisted as draft content");
assert.ok(html.includes('option.onclick=()=>{select.value=String(reply.id);$("draft").value=reply.body||"";queueDraftSave();'), "selecting a quick-reply template must also update the draft state");
assert.ok(html.includes("function renderPreview()") && html.includes("queueDraftSave();"), "image additions and removals must update the draft");
assert.ok(html.includes('$("audioPreview").style.display="flex";queueDraftSave();'), "a completed audio recording must update the draft");
assert.ok(html.includes("await saveCurrentDraft();closeStickerTray();pauseAudioControls();selected=c;"), "switching conversations must save the previous draft before clearing the composer");
assert.ok(html.includes('className="chat-item-status-stack"'), "the red draft badge must sit below the pending/responded status chip");
assert.ok(html.includes("imagePreparationBusy=false,audioPreparing=false"), "attachment preparation state must be tracked per active conversation");
assert.ok(html.includes("if(busy||imagePreparationBusy||audioPreparing)"), "conversation switching must wait for media preparation to finish");
assert.ok(html.includes('window.addEventListener("pagehide",()=>{if(selected)saveCurrentDraft();})'), "the current draft must be flushed when leaving the page");

const deleteReplyStart=html.indexOf("function deleteQuickReply()");
const deleteReplyEnd=html.indexOf("function mergeMessageBatch(",deleteReplyStart);
assert.ok(deleteReplyStart>=0&&deleteReplyEnd>deleteReplyStart,"the quick-reply delete flow must be declared before message polling setup");
const deleteReplySource=html.slice(deleteReplyStart,deleteReplyEnd);
assert.match(deleteReplySource,/function closeDeleteQuickReplyModal\\(\\)/,"the custom delete-modal close handler must be defined");
assert.match(deleteReplySource,/async function confirmDeleteQuickReply\\(\\)/,"the custom delete-modal confirm handler must be defined");
assert.match(deleteReplySource,/function deleteQuickReply\\(\\)[\\s\\S]*?modal\\.style\\.display="flex"/,"removing a model must open the custom site modal");
assert.doesNotMatch(deleteReplySource,/confirm\\(/,"the remove flow must not call the browser-native confirm");
assert.ok(html.indexOf("function closeDeleteQuickReplyModal()")<html.indexOf('$("cancelDeleteQuickReply").onclick=closeDeleteQuickReplyModal'),"the close handler must exist before it is wired");
assert.ok(html.indexOf("async function confirmDeleteQuickReply()")<html.indexOf('$("confirmDeleteQuickReply").onclick=confirmDeleteQuickReply'),"the confirm handler must exist before it is wired");

console.log("PASS: conversation drafts, quick-reply confirmation, and model-toggle availability are wired");


assert.ok(html.includes("grid-template-columns:clamp(380px,40vw,430px) minmax(0,1fr)"), "the conversation sidebar must gain width so all four filters have comfortable side spacing");
assert.ok(html.includes('id="quickReplyManageToggle" class="quick-reply-manage-toggle" type="button" disabled aria-expanded="false'), "the model-actions toggle must start collapsed");
assert.ok(html.includes('id="quickReplyManageActions" class="quick-reply-manage-actions" aria-hidden="true" inert'), "save and remove model buttons must start hidden from keyboard and assistive technology");
assert.ok(html.includes("function toggleQuickReplyManage()") && html.includes("actions.inert=!expanded;"), "the model-actions toggle must expand and collapse accessibly");
assert.ok(html.includes('$("quickReplyManageToggle").onclick=toggleQuickReplyManage'), "the model-actions toggle must be wired to its state handler");
assert.ok(html.includes("width:235px;max-width:235px;opacity:1;transform:translateX(0);pointer-events:auto"), "model actions must expand smoothly and push the media controls aside");
assert.ok(html.includes("height:37px;min-height:37px;box-sizing:border-box"), "model action buttons and media controls must share the same toolbar height");
