import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const html = readFileSync(new URL("../public/chat/index.html", import.meta.url), "utf8");
const auth = readFileSync(new URL("../public/shared/admin-auth.js", import.meta.url), "utf8");
const audioUnlock = readFileSync(new URL("../public/shared/chat-audio-unlock.js", import.meta.url), "utf8");

function getIncomingMessageHelpers() {
  const start = html.indexOf("function collectNewIncomingChatMessages");
  const end = html.indexOf("\n  function updateChatSoundButton", start);
  assert.ok(start >= 0 && end > start, "helpers de detecção de mensagens recebidas devem existir");
  return new Function(html.slice(start, end) + "\nreturn {collectNewIncomingChatMessages,shouldPlayIncomingSoundForUnreadIncrease};")();
}

test("a faixa original é carregada pelo caminho estático da pasta de áudio do chat", () => {
  assert.ok(html.includes('<script src="/shared/chat-audio-unlock.js"></script>'));
  assert.ok(audioUnlock.includes('new Audio("/chat/assets/spy-alert-ui-sounds.mp3")'));
  assert.ok(audioUnlock.includes('audio.preload="auto"'));
});

test("o controle de som fica imediatamente antes de CONVERSAS e usa campainha animada", () => {
  const sound = html.indexOf('id="toggleChatSound"');
  const conversations = html.indexOf('id="openCompletedConversations"');
  assert.ok(sound >= 0 && conversations > sound);
  assert.ok(html.includes('class="chat-sound-bell"'));
  assert.ok(html.includes('class="chat-sound-slash"'));
  assert.ok(html.includes('#toggleChatSound[aria-pressed="false"] .chat-sound-slash'));
  assert.ok(html.includes('button.style.display="inline-flex"'));
  assert.ok(html.includes('button.setAttribute("aria-label",label)'));
  assert.ok(html.includes('localStorage.setItem(chatSoundPreferenceKey,String(chatNotificationSoundEnabled))'));
});

test("campainha, CONVERSAS e SAIR mantêm a mesma altura no cabeçalho", () => {
  assert.ok(html.includes('flex:0 0 40px;width:40px;min-width:40px;height:40px;min-height:40px'));
  assert.ok(html.includes('#openCompletedConversations,.header .auth-page-actions>.auth-page-logout{height:40px;min-height:40px'));
});

test("o estado sonoro respeita a preferência persistida", () => {
  assert.ok(html.includes('localStorage.getItem(chatSoundPreferenceKey)!=="false"'));
  assert.ok(html.includes('button.setAttribute("aria-pressed",enabled?"true":"false")'));
});

test("somente mensagens novas de unidade ou operador geram alerta na conversa aberta", () => {
  const {collectNewIncomingChatMessages} = getIncomingMessageHelpers();
  const loaded = [{id:"old",sender_role:"unit"}];
  const alerted = new Set(["already-alerted"]);
  const incoming = [
    {id:"new-unit",sender_role:"unit"},
    {id:"new-operator",sender_role:"operator"},
    {id:"admin-reply",sender_role:"super_admin"},
    {id:"old",sender_role:"unit"},
    {id:"already-alerted",sender_role:"operator"}
  ];
  assert.deepEqual(
    collectNewIncomingChatMessages(incoming,loaded,alerted).map(message=>message.id),
    ["new-unit","new-operator"]
  );
});

test("o carregamento inicial do histórico não dispara som para mensagens antigas", () => {
  assert.ok(html.includes('if(incremental){notifyIncomingMessages(d.messages||[]);mergeMessageBatch(d.messages||[],d.statusUpdates||[]);}\n   else loadedMessages=d.messages||[];'));
  assert.ok(html.includes('async function refreshMessages(incremental=true)'));
});

test("o aviso por contagem toca para conversas fora de foco, inclusive se a conversa estava selecionada", () => {
  const {shouldPlayIncomingSoundForUnreadIncrease} = getIncomingMessageHelpers();
  const unit = {id:"conv-1",last_message_sender_role:"unit"};
  const operator = {id:"conv-2",last_message_sender_role:"operator"};
  const admin = {id:"conv-3",last_message_sender_role:"super_admin"};
  assert.equal(shouldPlayIncomingSoundForUnreadIncrease(unit,null,1,2),true);
  assert.equal(shouldPlayIncomingSoundForUnreadIncrease(operator,null,0,1),true);
  assert.equal(shouldPlayIncomingSoundForUnreadIncrease(unit,"conv-1",1,2,true),false);
  assert.equal(shouldPlayIncomingSoundForUnreadIncrease(unit,"conv-1",1,2,false),true);
  assert.equal(shouldPlayIncomingSoundForUnreadIncrease(admin,null,1,2),false);
  assert.equal(shouldPlayIncomingSoundForUnreadIncrease(unit,null,2,2),false);
  assert.equal(shouldPlayIncomingSoundForUnreadIncrease(unit,null,undefined,2),false);
});

test("a Central zera a base de não lidas depois de carregar a conversa como lida", () => {
  const start = html.indexOf("async function refreshMessages");
  const end = html.indexOf("\n async function clearSelection", start);
  assert.ok(start >= 0 && end > start, "a função de atualização de mensagens deve existir");
  assert.ok(html.slice(start,end).includes("previousUnreadCounts.set(id,0)"));
});

test("o alerta considera visibilidade da página e foco da janela antes de suprimir uma conversa selecionada", () => {
  assert.ok(html.includes('document.visibilityState==="visible"&&(typeof document.hasFocus!=="function"||document.hasFocus())'));
});

test("a Central usa desbloqueio antecipado e mantém alertas pendentes até uma interação válida", () => {
  assert.ok(html.includes('incomingMessageSoundGate.requestPlay()'));
  assert.ok(html.includes('incomingMessageSoundGate.clearPending()'));
  assert.ok(html.includes('incomingMessageSoundPending=true'));
  assert.ok(!html.includes('once:true,capture:true'));
  assert.ok(audioUnlock.includes('document.addEventListener("click",unlock,{capture:true})'));
  assert.ok(audioUnlock.includes('document.addEventListener("keydown",unlock,{capture:true})'));
  assert.ok(audioUnlock.includes('function requestPlay()'));
  assert.ok(audioUnlock.includes('function flushPending()'));
});

test("login da Central mostra confirmação verde e revela o chat com transição suave", () => {
  assert.ok(auth.includes('pathname === "/chat/" || window.location.pathname === "/chat"'));
  assert.ok(auth.includes('function showChatLoginSuccessNotice()'));
  assert.ok(auth.includes('if (showSuccessNotice && isSmoothAuthRoute)'));
  assert.ok(auth.includes('showChatLoginSuccessNotice().then(() => revealAdminDashboard())'));
  assert.ok(auth.includes('html.admin-auth-pending .page, html.admin-auth-revealing .page'));
  assert.ok(auth.includes('function setError(message)'));
});
console.log("PASS: áudio, controle visual, alturas dos botões e feedback/transição do login");


test("a função de confirmação não colide com o parâmetro booleano do callback de autenticação", () => {
  assert.ok(auth.includes("function showChatLoginSuccessNotice()"));
  assert.ok(auth.includes("function authenticated(user, chatSessionReady, showLoginSuccessNotice)"));
  assert.ok(auth.includes("showChatLoginSuccessNotice().then(() => revealAdminDashboard())"));
  assert.equal((auth.match(/function showLoginSuccessNotice/g) || []).length, 0);
});


test("a Central prioriza WebSocket/Push e mantém polling apenas como fallback visível", () => {
  assert.ok(html.includes("if(!adminAuthReady||listPollBusy)return false;"));
  assert.ok(html.includes("if(!selected||messagePollBusy)return;"));
  assert.ok(html.includes('if(!chatNotificationSoundEnabled)return;'));
  assert.ok(html.includes('incomingMessageSoundGate.requestPlay()'));
  assert.ok(html.includes('window.ChatPush.sync(chatPushButton,"chat_admin",renewChatSession)'));
  assert.ok(html.includes('window.addEventListener("chat-push-message"'));
  assert.ok(html.includes('if(document.visibilityState==="visible"||!window.ChatPush||!window.ChatPush.isEnabled())playIncomingMessageSound();'));
  assert.ok(!html.includes("setInterval(()=>loadConversations(),8000)"));
  assert.ok(!html.includes("setInterval(()=>{if(selected)refreshMessages(true);},1500)"));
  assert.ok(!html.includes('if(!selected||document.visibilityState!=="visible"||messagePollBusy)return;'));
  assert.ok(!html.includes('if(!adminAuthReady||document.visibilityState!=="visible"||listPollBusy)return false;'));
});

 
test("a Central agrupa mensagens por dia e atualiza Hoje/Ontem pela janela móvel de sete dias", () => {
  const start = html.indexOf("function chatMessageDateKey");
  const end = html.indexOf("\n function drawMessages", start);
  assert.ok(start >= 0 && end > start, "helpers de data da Central devem existir");
  const helpers = new Function(html.slice(start, end) + "\nreturn {chatMessageDateKey,chatMessageDayLabel};")();
  const monday = new Date(2026, 11, 21, 12);
  assert.equal(helpers.chatMessageDayLabel(new Date(2026, 11, 21, 8), monday), "Hoje");
  assert.equal(helpers.chatMessageDayLabel(new Date(2026, 11, 20, 23), monday), "Ontem");
  assert.equal(helpers.chatMessageDayLabel(new Date(2026, 11, 19, 8), monday), "Sábado");
  assert.equal(helpers.chatMessageDayLabel(new Date(2026, 11, 14, 8), monday), "14/12");
  const tuesday = new Date(2026, 11, 22, 12);
  assert.equal(helpers.chatMessageDayLabel(new Date(2026, 11, 21, 8), tuesday), "Ontem");
  assert.equal(helpers.chatMessageDayLabel(new Date(2026, 11, 20, 8), tuesday), "Domingo");
  assert.equal(helpers.chatMessageDayLabel(new Date(2026, 11, 14, 8), tuesday), "14/12");
  assert.ok(html.includes('separator.className="chat-day-separator"'));
  assert.ok(html.includes('chatMessageDateKey(new Date())+"|"+items.map'));
});

 
test("a seleção de texto é bloqueada na interface da Central, mas liberada no histórico e nos campos editáveis", () => {
  assert.ok(html.includes("body,body *{-webkit-user-select:none;user-select:none}"));
  assert.ok(html.includes("#messages,#messages *{-webkit-user-select:text;user-select:text}"));
  assert.ok(html.includes('input,textarea,select,[contenteditable="true"],[contenteditable=""]{-webkit-user-select:text;user-select:text}'));
  assert.ok(html.includes('id="messages"'));
  assert.ok(html.includes('id="draft"'));
});


test("a Central carrega o desbloqueio compartilhado antes do fluxo de autenticação", () => {
  assert.ok(html.includes('<script src="/shared/chat-audio-unlock.js"></script>'));
  assert.ok(html.includes('if(!incomingMessageSoundGate){'));
  assert.ok(html.includes('document.addEventListener("click",primeIncomingMessageSound,{capture:true})'));
});
