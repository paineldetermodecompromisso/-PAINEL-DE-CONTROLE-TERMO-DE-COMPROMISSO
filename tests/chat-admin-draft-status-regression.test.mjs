import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const html=readFileSync(new URL("../public/chat/index.html",import.meta.url),"utf8");
function section(startMarker,endMarker){
 const start=html.indexOf(startMarker);
 const end=html.indexOf(endMarker,start);
 assert.ok(start>=0&&end>start,"missing source section "+startMarker);
 return html.slice(start,end);
}

const renderStatus=section("function renderDraftStatus()","function queueDraftSave()");
assert.match(renderStatus,/status\.hidden=true/,"the composer must not show a draft marker while a conversation is open");

const queue=section("function queueDraftSave()","async function saveCurrentDraft()");
assert.match(queue,/setTimeout\(\(\)=>\{draftSaveTimer=null;saveCurrentDraft\(\);\},260\)/,"autosave must continue while the user composes");
assert.doesNotMatch(queue,/draftConversationIds\.(?:add|delete)|drawList\(\)|renderDraftStatus\(\)/,"typing must not classify or display an active draft");

const save=section("async function saveCurrentDraft()","function markCurrentDraftAsDetached()");
assert.match(save,/draftStoreRequest\("put"/,"the active composer must continue persisting its content");
assert.match(save,/draftStoreRequest\("delete"/,"empty or successfully sent composers must clear persisted drafts");
assert.doesNotMatch(save,/draftConversationIds\.(?:add|delete)|drawList\(\)|renderDraftStatus\(\)/,"autosave must not control the draft badge");

const detached=section("function markCurrentDraftAsDetached()","async function loadDraftIndex()");
assert.match(detached,/if\(hasCurrentDraft\(\)\)draftConversationIds\.add\(conversationId\)/,"leaving a conversation with content must create its draft marker");
assert.match(detached,/else draftConversationIds\.delete\(conversationId\)/,"leaving an empty conversation must remove its draft marker");

const restore=section("async function restoreDraftForConversation(conversationId)","function drawList()");
assert.match(restore,/draftConversationIds\.delete\(String\(conversationId\)\)/,"restoring a conversation must suppress its draft marker while it is active");

const list=section("function drawList()","function completedEscape(v)");
assert.match(list,/draftConversationIds\.has\(String\(c\.id\)\)&&\(!selected\|\|String\(selected\.id\)!==String\(c\.id\)\)/,"the active conversation must never show the list draft badge");

const close=section("async function clearSelection()","async function selectConversation(c)");
assert.ok(close.indexOf("await saveCurrentDraft();markCurrentDraftAsDetached()")>=0 && close.indexOf("markCurrentDraftAsDetached()")<close.indexOf("selected=null"),"closing a conversation must persist and then mark its unsent content");

const select=section("async function selectConversation(c)","async function send(type,body,attachments,stickerId)");
assert.match(select,/await saveCurrentDraft\(\);markCurrentDraftAsDetached\(\)/,"switching conversations must finalize the conversation being left");
assert.match(select,/selected=c;draftConversationIds\.delete\(String\(c\.id\)\)/,"the newly opened conversation must stop showing as a draft");

assert.match(html,/window\.addEventListener\("pagehide",\(\)=>\{if\(selected\)saveCurrentDraft\(\);\}\)/,"page exit must still flush the active draft to IndexedDB");

console.log("PASS: draft badge is shown only after leaving a conversation; autosave and restore remain enabled");
