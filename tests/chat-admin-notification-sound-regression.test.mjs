import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const html = readFileSync(new URL("../public/chat/index.html", import.meta.url), "utf8");

function getIncomingMessageHelpers() {
  const start = html.indexOf("function collectNewIncomingChatMessages");
  const end = html.indexOf("\\n  function updateChatSoundButton", start);
  assert.ok(start >= 0 && end > start, "helpers de detecção de mensagens recebidas devem existir");
  return new Function(html.slice(start, end) + "\\nreturn {collectNewIncomingChatMessages,shouldPlayIncomingSoundForUnreadIncrease};")();
}

test("a faixa original é carregada pelo caminho estático da pasta de áudio do chat", () => {
  assert.ok(html.includes('new Audio("/chat/assets/spy-alert-ui-sounds.mp3")'));
  assert.ok(html.includes('incomingMessageSound.preload="auto"'));
});

test("o controle do cabeçalho permite ativar e silenciar o alerta e guarda a preferência", () => {
  assert.ok(html.includes('id="toggleChatSound"'));
  assert.ok(html.includes('localStorage.getItem(chatSoundPreferenceKey)!=="false"'));
  assert.ok(html.includes('localStorage.setItem(chatSoundPreferenceKey,String(chatNotificationSoundEnabled))'));
  assert.ok(html.includes('button.textContent=chatNotificationSoundEnabled?"🔊 SOM ATIVO":"🔇 SOM DESATIVADO"'));
  assert.ok(html.includes('button.setAttribute("aria-pressed",chatNotificationSoundEnabled?"true":"false")'));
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

test("o aviso por contagem só toca quando aumenta para conversa não aberta e a última mensagem é recebida", () => {
  const {shouldPlayIncomingSoundForUnreadIncrease} = getIncomingMessageHelpers();
  const unit = {id:"conv-1",last_message_sender_role:"unit"};
  const operator = {id:"conv-2",last_message_sender_role:"operator"};
  const admin = {id:"conv-3",last_message_sender_role:"super_admin"};
  assert.equal(shouldPlayIncomingSoundForUnreadIncrease(unit,null,1,2),true);
  assert.equal(shouldPlayIncomingSoundForUnreadIncrease(operator,null,0,1),true);
  assert.equal(shouldPlayIncomingSoundForUnreadIncrease(unit,"conv-1",1,2),false);
  assert.equal(shouldPlayIncomingSoundForUnreadIncrease(admin,null,1,2),false);
  assert.equal(shouldPlayIncomingSoundForUnreadIncrease(unit,null,2,2),false);
  assert.equal(shouldPlayIncomingSoundForUnreadIncrease(unit,null,undefined,2),false);
});

test("o som só toca com a aba visível, quando habilitado e sem sobrepor a reprodução atual", () => {
  assert.ok(html.includes('if(!chatNotificationSoundEnabled||document.visibilityState!=="visible"||!incomingMessageSound.paused)return;'));
  assert.ok(html.includes('if(playback&&typeof playback.catch==="function")playback.catch(()=>{});'));
  assert.ok(html.includes('document.addEventListener("pointerdown",primeIncomingMessageSound,{once:true,capture:true})'));
  assert.ok(html.includes('document.addEventListener("keydown",primeIncomingMessageSound,{once:true,capture:true})'));
});

console.log("PASS: som de mensagens recebidas na Central do Chat, com deduplicação e controle de silenciar");
