import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../public/chat/index.html", import.meta.url), "utf8");
assert.ok(html.includes('$("closeCompletedConversations").onclick=closeCompletedConversations;'));
assert.ok(html.includes('$("cancelDeleteCompleted").onclick=closeCompletedConfirm;'));
assert.ok(!html.includes('$("completedConversationsModal").addEventListener("click"'));
assert.ok(!html.includes('$("confirmDeleteCompletedModal").addEventListener("click"'));
assert.ok(html.includes('id="completedConversationsModal"'));
assert.ok(html.includes('id="confirmDeleteCompletedModal"'));
console.log("PASS: completed-conversations and confirmation modals do not close on backdrop click");
console.log("PASS: explicit X and No controls remain wired");
