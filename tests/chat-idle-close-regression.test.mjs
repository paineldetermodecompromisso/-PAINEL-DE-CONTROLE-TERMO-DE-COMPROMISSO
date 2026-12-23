import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const widget = readFileSync(new URL("../public/shared/chat-widget.js", import.meta.url), "utf8");
const admin = readFileSync(new URL("../public/chat/index.html", import.meta.url), "utf8");
const unitPage = readFileSync(new URL("../unidades/index.html", import.meta.url), "utf8");

test("o chat da unidade exibe um minuto e fecha pelo mesmo fluxo do X", () => {
  assert.ok(widget.includes('id="tcChatIdleTimer"'));
  assert.ok(widget.includes("const unitChatIdleTimeoutMs=60000;"));
  assert.ok(widget.includes("startUnitChatIdleTimer();"));
  assert.ok(widget.includes("stopUnitChatIdleTimer();overlay.style.display=\"none\";"));
  assert.ok(widget.includes("unitChatPageIsActive()"));
  assert.ok(widget.includes('if(overlay.style.display==="flex")updateUnitChatIdleTimer();'));
  assert.ok(widget.includes("unitChatIdleDeadline-Date.now()"));
  const expiry = widget.slice(widget.indexOf("function expireUnitChatByInactivity"), widget.indexOf('["mousemove"', widget.indexOf("function expireUnitChatByInactivity")));
  assert.ok(expiry.includes("close();"), "o encerramento automático deve reutilizar o close existente");
  assert.ok(expiry.includes("busy") && expiry.includes("recorder") && expiry.includes("images.length") && expiry.includes("audioBlob") && expiry.includes('$("tcChatAudio").disabled') && expiry.includes('$("tcChatFile").files.length'), "envio e preparação de anexos não podem ser descartados pelo temporizador");
});

test("a Central minimiza a conversa selecionada sem alterar seu status ou prioridade", () => {
  assert.ok(admin.includes('id="conversationIdleTimer"'));
  assert.ok(admin.includes("const conversationIdleDurationMs=60000;"));
  assert.ok(admin.includes("startConversationIdleTimer();draftConversationIds.delete(String(c.id));"));
  assert.ok(admin.includes("clearSelection(true,expectedId,expectedDeadline)"));
  assert.ok(admin.includes('if(selected)renderConversationIdleTimer();'));
  const start = admin.indexOf("async function clearSelection(fromIdle=false");
  const end = admin.indexOf("async function selectConversation(c)", start);
  const close = admin.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.ok(close.indexOf("await saveCurrentDraft();") < close.indexOf("selected=null;"), "rascunhos devem ser salvos antes de minimizar");
  assert.ok(close.includes("stopConversationIdleTimer();"));
  assert.ok(!close.includes("selected.status=") && !close.includes("selected.priority="), "minimizar não pode alterar situação ou prioridade");
  assert.ok(admin.includes('$("closeConversation").onclick=()=>clearSelection();'));
});

test("o contador é local, não acrescenta chamadas ao servidor e respeita a inatividade geral de cinco minutos", () => {
  const unitTimer = widget.slice(widget.indexOf("const unitChatIdleTimeoutMs"), widget.indexOf("function showChatMaintenanceScreen"));
  const adminTimer = admin.slice(admin.indexOf("const conversationIdleDurationMs"), admin.indexOf("function isEmojiOnlyText"));
  assert.ok(!unitTimer.includes("api(") && !unitTimer.includes("fetch("));
  assert.ok(!adminTimer.includes("api(") && !adminTimer.includes("fetch("));
  assert.ok(unitPage.includes("function resetInactivityTimer(){inactivitySeconds=300;"));
  assert.ok(unitPage.includes("function fazerLogoutPorInatividade()"));
});
