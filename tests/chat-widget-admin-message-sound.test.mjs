import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const widget = readFileSync(new URL("../public/shared/chat-widget.js", import.meta.url), "utf8");
const audioUnlock = readFileSync(new URL("../public/shared/chat-audio-unlock.js", import.meta.url), "utf8");

function getIncomingAdminMessageHelper() {
  const start = widget.indexOf("function collectNewAdminIncomingChatMessages");
  const end = widget.indexOf("\n  function rememberIncomingAdminMessageIds", start);
  assert.ok(start >= 0 && end > start, "helper de detecção de mensagens administrativas deve existir");
  return new Function(widget.slice(start, end) + "\nreturn collectNewAdminIncomingChatMessages;")();
}

test("o widget das unidades reutiliza o áudio desbloqueado antes do login", () => {
  assert.ok(widget.includes('window.__CHAT_AUDIO_UNLOCKER__||null'));
  assert.ok(widget.includes('incomingAdminSoundGate?incomingAdminSoundGate.audio:new Audio("/chat/assets/spy-alert-ui-sounds.mp3")'));
  assert.ok(widget.includes('incomingAdminSoundGate.requestPlay()'));
});

test("somente mensagens novas enviadas pelo administrador geram alerta", () => {
  const collect = getIncomingAdminMessageHelper();
  const known = new Set(["old-admin", "already-notified"]);
  const incoming = [
    {id:"new-admin",sender_role:"super_admin"},
    {id:"unit-reply",sender_role:"unit"},
    {id:"operator-reply",sender_role:"operator"},
    {id:"old-admin",sender_role:"super_admin"},
    {id:"already-notified",sender_role:"super_admin"}
  ];
  assert.deepEqual(collect(incoming,known).map(message=>message.id),["new-admin"]);
});

test("o histórico inicial é usado como referência e não dispara som retroativo", () => {
  assert.ok(widget.includes("if(incomingAdminMessageBaselineReady){"));
  assert.ok(widget.includes("}else incomingAdminMessageBaselineReady=true;"));
  assert.ok(widget.includes("rememberIncomingAdminMessageIds(incoming);"));
});

test("o monitoramento funciona com o chat fechado e preserva mensagens não lidas", () => {
  assert.ok(widget.includes('new URLSearchParams({conversationId:conversation.id,read:"0"})'));
  assert.ok(widget.includes('params.set("afterAt",incomingAdminMessageCursor.createdAt)'));
  assert.ok(widget.includes('incomingAdminMessagePoll=setInterval(()=>{if(document.visibilityState==="visible"&&!unitRealtimeConnected())checkIncomingAdminMessages();},60000);'));
  assert.ok(widget.includes('window.ChatPush.sync(chatPushButton,chatFront,ensureChatSession)'));
});

test("o som é obrigatório no widget e não possui controle para silenciar", () => {
  assert.ok(audioUnlock.includes('document.addEventListener("click",unlock,{capture:true})'));
  assert.ok(widget.includes("function playIncomingAdminMessageSound()"));
  assert.ok(widget.includes("function handleIncomingAdminSoundUserGesture()"));
  assert.ok(widget.includes('if(!incomingAdminSoundGate){'));
  assert.ok(widget.includes('incomingAdminSoundGate.unlock()'));
  assert.ok(!widget.includes('id="toggleChatSound"'));
  assert.ok(!widget.includes("chatNotificationSoundEnabled"));
  assert.ok(!widget.includes("localStorage.*Sound"));
});

console.log("PASS: áudio obrigatório das mensagens do administrador nos chats destinatários");


test("a unidade prioriza WebSocket/Push e mantém polling apenas como fallback visível", () => {
  assert.ok(widget.includes("if ((chatMaintenanceState && chatMaintenanceState.active) || !isAppSessionActive() || incomingAdminMessageInFlight) return;"));
  assert.ok(widget.includes('incomingAdminMessagePoll=setInterval(()=>{if(document.visibilityState==="visible"&&!unitRealtimeConnected())checkIncomingAdminMessages();},60000);'));
  assert.ok(widget.includes('if(document.visibilityState==="visible"||!window.ChatPush||!window.ChatPush.isEnabled())playIncomingAdminMessageSound();'));
  assert.ok(widget.includes('window.addEventListener("chat-push-message"'));
  assert.ok(!widget.includes("incomingAdminMessagePoll=setInterval(checkIncomingAdminMessages,5000)"));
});

 
test("o chat da unidade agrupa mensagens por dia e atualiza Hoje/Ontem pela janela móvel de sete dias", () => {
  const start = widget.indexOf("function chatMessageDateKey");
  const end = widget.indexOf("\n  function draw(", start);
  assert.ok(start >= 0 && end > start, "helpers de data do widget devem existir");
  const helpers = new Function(widget.slice(start, end) + "\nreturn {chatMessageDateKey,chatMessageDayLabel};")();
  const monday = new Date(2026, 11, 21, 12);
  assert.equal(helpers.chatMessageDayLabel(new Date(2026, 11, 21, 8), monday), "Hoje");
  assert.equal(helpers.chatMessageDayLabel(new Date(2026, 11, 20, 23), monday), "Ontem");
  assert.equal(helpers.chatMessageDayLabel(new Date(2026, 11, 19, 8), monday), "Sábado");
  assert.equal(helpers.chatMessageDayLabel(new Date(2026, 11, 14, 8), monday), "14/12");
  const tuesday = new Date(2026, 11, 22, 12);
  assert.equal(helpers.chatMessageDayLabel(new Date(2026, 11, 21, 8), tuesday), "Ontem");
  assert.equal(helpers.chatMessageDayLabel(new Date(2026, 11, 20, 8), tuesday), "Domingo");
  assert.equal(helpers.chatMessageDayLabel(new Date(2026, 11, 14, 8), tuesday), "14/12");
  assert.ok(widget.includes('separator.className="tc-chat-day-separator"'));
  assert.ok(widget.includes('chatMessageDateKey(new Date())+"|"+messages.map'));
});


test("o desbloqueio é carregado antes do login nas duas rotas das unidades", () => {
  const root = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
  const units = root;
  assert.ok(root.includes('<script src="/shared/chat-audio-unlock.js"></script>'));
  assert.ok(units.includes('<script src="/shared/chat-audio-unlock.js"></script>'));
  assert.ok(root.indexOf('<script src="/shared/chat-audio-unlock.js"></script>') < root.indexOf('function inicializarSistema()'));
  assert.ok(units.indexOf('<script src="/shared/chat-audio-unlock.js"></script>') < units.indexOf('function inicializarSistema()'));
});


test("o desbloqueio de áudio está instalado antes de o login carregar o widget em ambas as rotas", () => {
  const root = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
  const units = root;
  assert.ok(root.includes('<script src="/shared/chat-audio-unlock.js"></script>'));
  assert.ok(units.includes('<script src="/shared/chat-audio-unlock.js"></script>'));
  assert.ok(root.indexOf('<script src="/shared/chat-audio-unlock.js"></script>') < root.indexOf('function inicializarSistema()'));
  assert.ok(units.indexOf('<script src="/shared/chat-audio-unlock.js"></script>') < units.indexOf('function inicializarSistema()'));
});
