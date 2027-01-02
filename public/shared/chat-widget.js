(function(){
  const initialUser=window.APP_AUTH_USER;
  if(window.__CHAT_WIDGET_LOADED || location.pathname.startsWith("/chat/")) return;
  if(!initialUser || !["unit","operator"].includes(initialUser.role) || !initialUser.unitCode) return;
  window.__CHAT_WIDGET_LOADED=true;
  const style=document.createElement("style");style.textContent="\n#tcChatLaunch{display:inline-flex;align-items:center;justify-content:center;gap:9px;min-height:38px;padding:0 17px;border:1px solid #c5d8e8;border-radius:10px;background:linear-gradient(135deg,#f8fcff 0%,#e7f2fb 100%);color:#17466b;font:800 11px/1 Inter,'Segoe UI',sans-serif;letter-spacing:.35px;text-transform:uppercase;white-space:nowrap;cursor:pointer;box-shadow:0 3px 10px rgba(16,55,88,.12),inset 0 1px 0 #fff;transition:transform .18s,box-shadow .18s,border-color .18s}\n#tcChatLaunch:before{content:\"\";width:8px;height:8px;border-radius:50%;background:#16a675;box-shadow:0 0 0 4px rgba(22,166,117,.12)}\n#tcChatLaunch:hover{transform:translateY(-1px);border-color:#7ca9ca;box-shadow:0 6px 15px rgba(16,55,88,.18),inset 0 1px 0 #fff}\n#tcChatLaunch:active{transform:translateY(0)}\n.btn-group #tcChatLaunch{margin-right:8px}\n#tcChatOverlay{position:fixed;inset:0;z-index:30000;background:rgba(8,18,32,.62);backdrop-filter:blur(4px);display:none;align-items:center;justify-content:center;padding:18px}\n#tcChatPanel{width:min(780px,96vw);height:min(800px,93vh);background:#f3f7fb;border:1px solid rgba(255,255,255,.65);border-radius:20px;box-shadow:0 28px 90px rgba(0,0,0,.4);display:flex;flex-direction:column;overflow:hidden;font-family:Inter,'Segoe UI',sans-serif}\n#tcChatHead{display:flex;align-items:center;justify-content:space-between;padding:17px 20px;background:linear-gradient(120deg,#123a5d,#1d6387);color:#fff}\n.tc-chat-head-actions{display:flex;align-items:center;gap:8px}\n#tcChatEnablePush{min-height:34px;padding:0 10px;border:1px solid rgba(255,255,255,.35);border-radius:9px;background:rgba(255,255,255,.12);color:#fff;font-size:10px;font-weight:800;cursor:pointer}\n#tcChatEnablePush:disabled{opacity:.6;cursor:wait}\n#tcChatEnablePush[aria-pressed=\"true\"]{background:#d6f5e8;color:#145c42;border-color:#d6f5e8}\n#tcChatHead strong{font-size:15px;letter-spacing:.35px}#tcChatHead small{display:block;font-size:11px;opacity:.82;margin-top:4px}\n#tcChatClose{width:34px;height:34px;border:1px solid rgba(255,255,255,.25);border-radius:10px;background:rgba(255,255,255,.1);color:#fff;font-size:25px;line-height:1;cursor:pointer}\n#tcChatMessages{flex:1;overflow:auto;padding:20px;display:flex;flex-direction:column;gap:11px}\n.tc-chat-day-separator{align-self:center;display:inline-flex;align-items:center;justify-content:center;max-width:calc(100% - 28px);margin:2px auto;padding:5px 12px;border:1px solid #dce5ec;border-radius:8px;background:#e7edf2;color:#5c6b79;font-size:10px;font-weight:700;line-height:1.2;text-align:center;flex:0 0 auto}\n.tc-chat-row{display:flex;flex-direction:column;max-width:82%;align-self:flex-start}.tc-chat-row.mine{align-self:flex-end}\n.tc-chat-name{font-size:10px;font-weight:800;color:#526477;margin:0 8px 4px}\n.tc-chat-bubble{background:#fff;border:1px solid #e1e7ee;border-radius:14px 14px 14px 4px;padding:10px 12px;color:#172b40;box-shadow:0 2px 6px rgba(0,0,0,.045);overflow-wrap:anywhere}\n.tc-chat-row.mine .tc-chat-bubble{background:#e1f3fc;border-color:#c5e5f4;border-radius:14px 14px 4px 14px}\n.tc-chat-meta{font-size:10px;color:#708093;text-align:right;margin-top:6px}.tc-chat-tick{font-weight:900;color:#718294;margin-left:5px}.tc-chat-tick.delivered{color:#718294}.tc-chat-tick.read{color:#168bd2}\n.tc-chat-media{display:block;max-width:min(270px,65vw);max-height:270px;border-radius:10px;margin:4px 0;cursor:zoom-in}.tc-chat-audio-control{display:flex;align-items:center;gap:10px;min-width:150px;padding:7px 10px;border:1px solid #d7e1ea;border-radius:11px;background:#f7fafc;color:#27445e}.tc-chat-audio-control button{width:34px;height:34px;border:0;border-radius:50%;background:#176b94;color:#fff;font-weight:900;cursor:pointer}.tc-chat-audio-control span{font-size:11px;font-weight:700}.tc-chat-sticker{font-size:48px;line-height:1.2}\n#tcChatComposer{background:#fff;border-top:1px solid #dce4ed;padding:12px;display:flex;flex-direction:column;gap:9px}\n#tcChatDraft{width:100%;min-height:48px;max-height:120px;resize:vertical;border:1px solid #d2dce7;border-radius:11px;padding:11px 12px;font:14px Inter,'Segoe UI',sans-serif;outline:none}\n#tcChatDraft:focus{border-color:#5b9bc0;box-shadow:0 0 0 3px rgba(47,128,176,.1)}\n.tc-chat-tools{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.tc-chat-tools button{border:1px solid #d4dee9;background:#f7f9fc;color:#24425d;border-radius:9px;padding:9px 12px;font-size:12px;font-weight:700;cursor:pointer}\n.tc-chat-tools button.primary{background:linear-gradient(135deg,#176b94,#12496f);color:white;border-color:#176b94;margin-left:auto;padding-inline:20px}.tc-chat-tools button:disabled{opacity:.5;cursor:not-allowed}\n#tcChatStickerTray{display:none;gap:8px;flex-wrap:wrap;padding:7px;background:#f4f7fa;border-radius:10px}#tcChatStickerTray button{font-size:25px;border:0;background:#e8eff5;border-radius:9px;padding:5px 8px;cursor:pointer}\n#tcChatNotice{font-size:11px;color:#a23d32;min-height:14px}\n#tcChatPreview{display:none;gap:9px;align-items:center;flex-wrap:wrap;padding:8px;background:#f4f8fb;border:1px solid #e1e9f0;border-radius:11px}\n.tc-chat-thumb{position:relative;width:76px;height:76px}.tc-chat-thumb img{width:100%;height:100%;object-fit:cover;border-radius:8px;cursor:zoom-in}.tc-chat-thumb button{position:absolute;top:-6px;right:-6px;width:22px;height:22px;border:0;border-radius:50%;background:#b42318;color:#fff;font-weight:800;cursor:pointer}\n#tcChatAudioPreview{display:none;align-items:center;gap:10px;flex-wrap:wrap;padding:9px 11px;background:#f4f8fb;border:1px solid #e1e9f0;border-radius:11px}\n#tcChatAudioPreview audio{flex:1;min-width:180px;max-width:340px;height:34px}#tcChatAudioPreview button{border:1px solid #d4dee9;background:#fff;border-radius:8px;padding:8px 10px;font-size:11px;font-weight:700;cursor:pointer}\n#tcChatWave{height:36px;display:flex;align-items:center;gap:3px;flex:1;min-width:160px;overflow:hidden}#tcChatWave span{display:block;width:4px;height:8px;border-radius:4px;background:#2797bd;transform:scaleY(.25);transform-origin:center;transition:transform .07s}\n#tcChatLightbox{position:fixed;inset:0;z-index:31000;background:rgba(3,12,22,.88);display:none;align-items:center;justify-content:center;padding:24px}#tcChatLightbox img{max-width:92vw;max-height:88vh;object-fit:contain;border-radius:10px}\n#tcChatLightbox .modal-close{position:absolute;top:18px;right:20px;width:40px;height:40px;border:1px solid rgba(255,255,255,.42);border-radius:10px;background:rgba(255,255,255,.13);color:#fff;font-size:0;cursor:pointer;transition:transform .2s ease,background .2s ease,border-color .2s ease}\n#tcChatLightbox .modal-close svg{width:19px;height:19px;display:block;stroke:currentColor;stroke-width:2.2;stroke-linecap:round;fill:none}\n#tcChatLightbox .modal-close:hover{transform:scale(1.1);transform-origin:center;background:rgba(255,255,255,.25);border-color:rgba(255,255,255,.72);box-shadow:0 4px 10px rgba(255,255,255,.12)}\n@media(prefers-reduced-motion:reduce){#tcChatLightbox .modal-close{transition:none}#tcChatLightbox .modal-close:hover{transform:scale(1.1);box-shadow:0 4px 10px rgba(255,255,255,.12)}}\n@media(max-width:600px){#tcChatLaunch{min-height:35px;padding:0 11px;font-size:10px}.btn-group #tcChatLaunch{margin-right:5px}#tcChatOverlay{padding:0}#tcChatPanel{width:100vw;height:100dvh;border-radius:0}.tc-chat-row{max-width:90%}#tcChatMessages{padding:13px}#tcChatComposer{padding:9px}}\n";style.textContent += "#tcChatLightbox .modal-close{top:16px;right:16px;border-radius:10px;transform:none;transform-origin:center;transition:transform .18s ease,background-color .18s ease,border-color .18s ease,color .18s ease,box-shadow .18s ease}#tcChatLightbox .modal-close:hover{transform:scale(1.1);background:rgba(255,255,255,.30);border-color:rgba(255,255,255,.78);box-shadow:0 4px 12px rgba(255,255,255,.16)}@media(prefers-reduced-motion:reduce){#tcChatLightbox .modal-close{transition:none}#tcChatLightbox .modal-close:hover{transform:none!important}}";
  style.textContent += "#tcChatLaunch:before{display:none!important;content:none!important}#tcChatLaunch{min-height:44px;padding:0 16px;border:1px solid #c4d9e9;border-radius:12px;background:linear-gradient(135deg,#fff,#e9f4fb);color:#17466b;font-weight:800;box-shadow:0 5px 16px rgba(16,55,88,.15);z-index:8}#tcChatLaunch .tc-chat-icon{font-size:17px;line-height:1;display:inline-flex;align-items:center;justify-content:center}#tcChatLaunch .tc-chat-unread-badge{display:none;min-width:21px;height:21px;padding:0 6px;align-items:center;justify-content:center;border-radius:99px;background:#d7192d;color:#fff;font-size:11px;font-weight:900}#tcChatLaunch.has-unread{border-color:#d7192d;background:linear-gradient(135deg,#fff5f5,#ffe4e7);color:#a41424;animation:tcChatLaunchRedPulse .72s infinite;box-shadow:0 5px 18px rgba(215,25,45,.24)}@keyframes tcChatLaunchRedPulse{0%,100%{transform:translateX(0);box-shadow:0 5px 14px rgba(215,25,45,.2),0 0 0 0 rgba(215,25,45,.28)}25%{transform:translateX(-1px)}50%{transform:translateX(1px);box-shadow:0 5px 18px rgba(215,25,45,.3),0 0 0 8px rgba(215,25,45,0)}75%{transform:translateX(-1px)}}#tcChatLaunch.has-unread .tc-chat-live-dot{background:#d7192d;box-shadow:0 0 0 4px rgba(215,25,45,.16);animation:tcChatRedPulse .72s infinite}#tcChatLaunch.has-unread .tc-chat-unread-badge{animation:tcChatRedPulse .72s infinite}#tcChatLaunch.has-unread .tc-chat-unread-badge{display:inline-flex}.tc-chat-header-host{position:relative!important;min-height:285px!important;padding-bottom:62px!important}.tc-chat-tools button{border:1px solid #c9d9e7;background:linear-gradient(180deg,#fff,#edf4f9);color:#234762;border-radius:10px;padding:10px 13px;font-weight:800;box-shadow:0 3px 9px rgba(18,55,82,.09);transition:transform .18s,box-shadow .18s}.tc-chat-tools button:hover:not(:disabled){transform:translateY(-2px);box-shadow:0 7px 15px rgba(18,55,82,.15)}.tc-chat-tools button.recording{background:linear-gradient(135deg,#c51f31,#8f1525);color:#fff;border-color:#b91c2c}#tcChatRecording{display:none;flex-direction:column;gap:7px;padding:10px 12px;background:linear-gradient(135deg,#fff5f5,#fff);border:1px solid #f0c4c8;border-radius:12px}.tc-chat-recording-head{display:flex;align-items:center;gap:8px;color:#a51f2c;font-size:11px;font-weight:900}.tc-chat-rec-dot{width:8px;height:8px;border-radius:50%;background:#e02432;animation:tcChatRedPulse .8s infinite}#tcChatLiveWave{width:100%;height:64px;display:flex;align-items:center;justify-content:space-between;gap:3px;overflow:hidden}#tcChatLiveWave span{display:block;flex:1;min-width:2px;max-width:6px;height:20px;border-radius:6px;background:linear-gradient(180deg,#f36a76,#bb1e30);transform:scaleY(.12);transform-origin:center;transition:transform .055s linear}#tcChatAudioPreview audio{min-width:190px;height:38px}.tc-chat-header-host{padding-bottom:62px!important}@media(max-width:600px){.tc-chat-header-host{min-height:300px!important;padding-bottom:62px!important}}#tcChatLaunch:before{display:none!important;content:none!important}.tc-chat-live-dot{display:inline-block;width:9px;height:9px;flex:0 0 9px;border-radius:50%;background:#18a66f;box-shadow:0 0 0 4px rgba(24,166,111,.13);animation:tcChatGreenPulse 1.8s ease-in-out infinite}@keyframes tcChatGreenPulse{0%,100%{transform:scale(1);box-shadow:0 0 0 3px rgba(24,166,111,.12),0 0 0 0 rgba(24,166,111,.28)}50%{transform:scale(1.14);box-shadow:0 0 0 4px rgba(24,166,111,.16),0 0 0 8px rgba(24,166,111,0)}}@media(prefers-reduced-motion:reduce){.tc-chat-live-dot{animation:none!important}}";
style.textContent += ".tc-chat-bubble.emoji-only{padding:9px 13px}.tc-chat-bubble .tc-chat-body.emoji-only{display:block;margin:0;font-size:36px;line-height:1.18;letter-spacing:.5px;text-align:center;white-space:pre-wrap}@media(prefers-reduced-motion:reduce){.tc-chat-bubble .tc-chat-body.emoji-only{font-size:32px}}";
  style.textContent += "#tcChatIdleTimer{display:flex;align-items:center;gap:9px;padding:7px 20px;background:#eaf2f8;border-bottom:1px solid #dbe5ee;color:#587084;font-size:10px;font-weight:800}#tcChatIdleTimer[hidden]{display:none!important}#tcChatIdleTimer strong{font-size:13px;color:#174e70;font-variant-numeric:tabular-nums}#tcChatIdleTimer small{margin-left:auto;color:#71869a;font-size:9px;font-weight:600;text-align:right}@media(max-width:480px){#tcChatIdleTimer{padding:7px 12px;gap:7px}#tcChatIdleTimer small{font-size:8px}}";
  style.textContent += "\n#tcChatPushConfirm{position:fixed;inset:0;z-index:31000;display:none;align-items:center;justify-content:center;padding:20px;background:rgba(4,16,28,.62);backdrop-filter:blur(5px)}\n#tcChatPushConfirm.is-open{display:flex}\n#tcChatPushConfirm .tc-chat-push-card{width:min(450px,95vw);padding:25px 24px 20px;border:1px solid #d8e4ed;border-radius:20px;background:linear-gradient(160deg,#fff 0%,#f2f7fb 100%);box-shadow:0 24px 70px rgba(0,0,0,.32);font-family:Inter,Segoe UI,Arial,sans-serif;text-align:center;color:#1b344a}\n#tcChatPushConfirm .tc-chat-push-icon{width:54px;height:54px;margin:0 auto 13px;border-radius:16px;display:grid;place-items:center;background:linear-gradient(135deg,#e7f3fb,#d7e9f6);color:#17618b;font-size:26px}\n#tcChatPushConfirm h2{margin:0 0 10px;font-size:19px;font-weight:900;letter-spacing:.1px}\n#tcChatPushConfirm p{margin:0 0 11px;color:#52687b;font-size:13px;line-height:1.55}\n#tcChatPushConfirm .tc-chat-push-hint{padding:10px 12px;border:1px solid #d9e6ef;border-radius:11px;background:#f5f9fc;color:#38566f;font-size:12px}\n#tcChatPushConfirm .tc-chat-push-feedback{margin:11px 0 0;padding:9px 11px;border:1px solid #f0c6c6;border-radius:10px;background:#fff4f4;color:#a32631;font-size:11px;line-height:1.45;text-align:left}\n#tcChatPushConfirm .tc-chat-push-feedback[hidden]{display:none}\n#tcChatPushConfirm .tc-chat-push-actions{display:flex;justify-content:center;gap:10px;margin-top:18px}\n#tcChatPushConfirm .tc-chat-push-actions button{min-height:40px;padding:0 16px;border:1px solid #cbd9e4;border-radius:10px;background:#fff;color:#34516a;font-size:11px;font-weight:800;cursor:pointer;transition:transform .18s,box-shadow .18s}\n#tcChatPushConfirm .tc-chat-push-actions button.primary{border-color:#176b94;background:linear-gradient(135deg,#176b94,#12496f);color:#fff;box-shadow:0 4px 12px rgba(23,107,148,.2)}\n#tcChatPushConfirm .tc-chat-push-actions button:hover:not(:disabled){transform:translateY(-1px);box-shadow:0 6px 14px rgba(18,55,82,.15)}\n#tcChatPushConfirm .tc-chat-push-actions button:disabled{opacity:.6;cursor:wait}\n@media(max-width:480px){#tcChatPushConfirm{padding:14px}#tcChatPushConfirm .tc-chat-push-card{padding:22px 17px 18px}#tcChatPushConfirm .tc-chat-push-actions{flex-direction:column-reverse}#tcChatPushConfirm .tc-chat-push-actions button{width:100%}}";
  document.head.appendChild(style);
  const launch=document.createElement("button");launch.id="tcChatLaunch";launch.type="button";
  launch.innerHTML='<span class="tc-chat-live-dot" aria-hidden="true"></span><span class="tc-chat-launch-label">'+(window.APP_AUTH_USER&&window.APP_AUTH_USER.role==="super_admin"?"CENTRAL DO CHAT":"CHAT COM O ADMINISTRADOR")+'</span><span class="tc-chat-unread-badge" aria-live="polite"></span>';
  launch.setAttribute("aria-label","Abrir chat com o administrador");
  const header=document.querySelector(".header");
  const toolbar=document.querySelector(".top-bar-info-bloco")||document.querySelector(".auth-page-actions")||document.querySelector(".header-actions");
  if(header&&(header.querySelector("#btnSair")||header.querySelector(".btn-group"))){
    header.classList.add("tc-chat-header-host");header.appendChild(launch);
    launch.style.position="absolute";launch.style.right="18px";launch.style.bottom="12px";
  }else if(toolbar){toolbar.appendChild(launch);}
  else{launch.style.position="fixed";launch.style.right="20px";launch.style.bottom="20px";document.body.appendChild(launch);}
  const overlay=document.createElement("div");overlay.id="tcChatOverlay";
  overlay.innerHTML='<section id="tcChatPanel" role="dialog" aria-modal="true" aria-label="Chat com administrador"><header id="tcChatHead"><div><strong>CHAT COM O ADMINISTRADOR</strong><small>Atendimento centralizado · Yuri Cruz</small></div><div class="tc-chat-head-actions"><button id="tcChatEnablePush" type="button" aria-pressed="false" title="Ativar notificações mesmo com o painel minimizado">🔔 ATIVAR AVISOS</button><button id="tcChatClose" aria-label="Fechar chat" type="button">×</button></div></header><div id="tcChatIdleTimer" hidden><span>FECHA POR INATIVIDADE EM</span><strong id="tcChatIdleCountdown">01:00</strong><small>Interaja com a página para reiniciar</small></div><div id="tcChatMessages"></div><footer id="tcChatComposer"><div id="tcChatStickerTray"></div><div id="tcChatPreview"></div><div id="tcChatRecording"><div class="tc-chat-recording-head"><span class="tc-chat-rec-dot"></span>GRAVANDO ÁUDIO — NÍVEL DO MICROFONE</div><div id="tcChatLiveWave"></div></div><div id="tcChatAudioPreview"><audio id="tcChatAudioPlayer" controls preload="metadata"></audio><button id="tcChatAudioSend" type="button">Enviar áudio</button><button id="tcChatAudioDiscard" type="button">Descartar</button></div><textarea id="tcChatDraft" maxlength="5000" placeholder="Digite sua mensagem..."></textarea><div class="tc-chat-tools"><button id="tcChatStickers" type="button">☺ Figurinhas</button><button id="tcChatImages" type="button">▧ Imagens</button><button id="tcChatAudio" type="button">● Gravar áudio</button><button id="tcChatSend" class="primary" type="button">Enviar</button><input id="tcChatFile" type="file" accept="image/*" multiple hidden></div><div id="tcChatNotice"></div></footer></section>';
  document.body.appendChild(overlay);
  const pushConfirm=document.createElement("div");
  pushConfirm.id="tcChatPushConfirm";
  pushConfirm.setAttribute("role","dialog");pushConfirm.setAttribute("aria-modal","true");pushConfirm.setAttribute("aria-labelledby","tcChatPushConfirmTitle");pushConfirm.setAttribute("aria-hidden","true");
  pushConfirm.innerHTML='<section class="tc-chat-push-card"><div class="tc-chat-push-icon" aria-hidden="true">🔔</div><h2 id="tcChatPushConfirmTitle">Ativar avisos do chat?</h2><p>Receba notificações de novas mensagens enviadas pelo administrador <strong>Yuri Cruz</strong>, mesmo quando o painel estiver minimizado.</p><p class="tc-chat-push-hint">Ao continuar, o navegador exibirá um pedido de permissão. Quando aparecer, clique em <strong>Permitir</strong> para autorizar os avisos.</p><p id="tcChatPushFeedback" class="tc-chat-push-feedback" role="status" aria-live="polite" hidden></p><div class="tc-chat-push-actions"><button id="tcChatPushCancel" type="button">Agora não</button><button id="tcChatPushConfirmButton" class="primary" type="button">OK, CONTINUAR</button></div></section>';
  document.body.appendChild(pushConfirm);
  const lightbox=document.createElement("div");lightbox.id="tcChatLightbox";lightbox.innerHTML='<button type="button" class="modal-close" data-close-tone="surface" aria-label="Fechar imagem" title="Fechar imagem"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6L6 18"></path></svg></button><img alt="Pré-visualização da imagem">';document.body.appendChild(lightbox);
  const $=id=>document.getElementById(id),chatFront="units";
  let chatSessionReady=false,chatSessionPromise=null,chatSessionRenewTimer=null;
  let chatMaintenanceState=null,chatMaintenanceScreen=null,chatMaintenanceResetTimer=null;
  const unitChatIdleTimeoutMs=60000;
  let unitChatIdleDeadline=0,unitChatIdleTimer=null,unitChatIdleClosing=false;
  function unitChatPageIsActive(){
    return document.visibilityState==="visible"&&(typeof document.hasFocus!=="function"||document.hasFocus());
  }
  function stopUnitChatIdleTimer(){
    if(unitChatIdleTimer){clearInterval(unitChatIdleTimer);unitChatIdleTimer=null;}
    unitChatIdleDeadline=0;
    const timerElement=$("tcChatIdleTimer");
    if(timerElement)timerElement.hidden=true;
  }
  function updateUnitChatIdleTimer(){
    if(overlay.style.display!=="flex"){stopUnitChatIdleTimer();return;}
    const display=$("tcChatIdleCountdown");
    if(!display)return;
    const remaining=Math.max(0,unitChatIdleDeadline-Date.now());
    const seconds=Math.max(0,Math.ceil(remaining/1000));
    display.textContent=String(Math.floor(seconds/60)).padStart(2,"0")+":"+String(seconds%60).padStart(2,"0");
    if(remaining<=0&&!unitChatIdleClosing)expireUnitChatByInactivity();
  }
  function resetUnitChatIdleTimer(){
    if(overlay.style.display!=="flex"||!unitChatPageIsActive())return;
    unitChatIdleDeadline=Date.now()+unitChatIdleTimeoutMs;
    updateUnitChatIdleTimer();
  }
  function startUnitChatIdleTimer(){
    if(unitChatIdleTimer)clearInterval(unitChatIdleTimer);
    unitChatIdleClosing=false;
    unitChatIdleDeadline=Date.now()+unitChatIdleTimeoutMs;
    const timerElement=$("tcChatIdleTimer");
    if(timerElement)timerElement.hidden=false;
    updateUnitChatIdleTimer();
    unitChatIdleTimer=setInterval(updateUnitChatIdleTimer,1000);
  }
  function expireUnitChatByInactivity(){
    if(unitChatIdleClosing||overlay.style.display!=="flex"||Date.now()<unitChatIdleDeadline)return;
    if(busy||(recorder&&recorder.state==="recording")||$("tcChatAudio").disabled||$("tcChatFile").files.length||images.length||audioBlob){
      unitChatIdleDeadline=Date.now()+unitChatIdleTimeoutMs;
      updateUnitChatIdleTimer();
      return;
    }
    unitChatIdleClosing=true;
    close();
  }
  ["mousemove","pointerdown","keydown","touchstart","touchmove","wheel","scroll","input","change"].forEach(type=>{
    document.addEventListener(type,resetUnitChatIdleTimer,{capture:true,passive:true});
  });
  function showChatMaintenanceScreen(state){
    chatMaintenanceState=state||{active:true};
    overlay.style.display="flex";
    if(chatMaintenanceScreen)return;
    const panel=$("tcChatPanel");panel.style.position="relative";
    const screen=document.createElement("div");
    screen.id="tcChatMaintenanceScreen";
    screen.setAttribute("role","alert");
    screen.style.cssText="position:absolute;inset:0;z-index:40;display:flex;align-items:center;justify-content:center;padding:20px;background:linear-gradient(145deg,#102f4a,#1b5275);font-family:Inter,'Segoe UI',sans-serif;";
    screen.innerHTML='<section style="width:min(520px,100%);padding:28px 24px;border:1px solid #ffffff40;border-radius:19px;background:#fff;box-shadow:0 24px 70px #061a2c66;text-align:center"><div style="width:50px;height:50px;margin:0 auto 15px;display:grid;place-items:center;border-radius:16px;background:#fff3df;color:#a45b0c;font-size:25px;font-weight:900">!</div><small style="color:#55748c;font-size:9px;font-weight:900;letter-spacing:1.35px">ATENDIMENTO</small><h2 style="margin:9px 0 11px;color:#173d5a;font-size:22px;line-height:1.25">Atendimento temporariamente indisponível</h2><p style="margin:0 auto 17px;max-width:420px;color:#5e7182;font-size:12px;line-height:1.65">O serviço está passando por uma manutenção automática. Ele deverá retornar após a próxima renovação diária. Enquanto isso, você pode continuar usando normalmente o Painel Termo de Compromisso.</p><p id="tcChatMaintenanceReturn" style="margin:0 0 20px;color:#315d79;font-size:11px;font-weight:800;line-height:1.5"></p><button id="tcChatMaintenanceClose" type="button" style="min-height:41px;padding:0 18px;border:0;border-radius:9px;background:#195d83;color:#fff;font-size:10px;font-weight:900;letter-spacing:.3px;cursor:pointer">VOLTAR AO PAINEL</button></section>';
    const resetAt=chatMaintenanceState.resetAt?new Date(chatMaintenanceState.resetAt):null;
    $("tcChatMaintenanceReturn").textContent=resetAt&&Number.isFinite(resetAt.getTime())
      ?"Previsão de retorno: "+new Intl.DateTimeFormat("pt-BR",{timeZone:"America/Fortaleza",dateStyle:"short",timeStyle:"short"}).format(resetAt)+" (horário de Fortaleza)."
      :"A equipe está trabalhando para restabelecer o atendimento.";
    $("tcChatMaintenanceClose").addEventListener("click",()=>{overlay.style.display="none";});
    panel.appendChild(screen);chatMaintenanceScreen=screen;
    const resetTimestamp=chatMaintenanceState.resetAt?Date.parse(chatMaintenanceState.resetAt):NaN;
    if(Number.isFinite(resetTimestamp)){
      if(chatMaintenanceResetTimer)clearTimeout(chatMaintenanceResetTimer);
      chatMaintenanceResetTimer=setTimeout(async()=>{
        chatMaintenanceState=null;
        try{
          await bootstrapChatSession();
          if(chatMaintenanceState&&chatMaintenanceState.active)return;
          screen.remove();chatMaintenanceScreen=null;
          panel.style.position="";
          if(overlay.style.display==="flex"){
            overlay.style.display="none";
            await open();
          }
        }catch(error){
          if(error&&error.code==="CHAT_MAINTENANCE"){
            chatMaintenanceState=error.maintenance||{active:true};
            return;
          }
          if(overlay.style.display==="flex")notice(error&&error.message||"O atendimento ainda está indisponível.");
        }
      },Math.min(2147480000,Math.max(0,resetTimestamp-Date.now()+1500)));
    }
  }
  async function checkChatMaintenanceStatus(){
    if(chatMaintenanceState&&chatMaintenanceState.active)return true;
    try{
      await bootstrapChatSession();
      return !!(chatMaintenanceState&&chatMaintenanceState.active);
    }catch(error){
      if(error&&error.code==="CHAT_MAINTENANCE"){
        chatMaintenanceState=error.maintenance||{active:true};
        return true;
      }
      throw error;
    }
  }
  let webmDurationFixerPromise=null,audioPreparationToken=0,recordingStartedAt=0,recordingEndedAt=0;
  function ensureWebmDurationFixer(){
    if(typeof window.ysFixWebmDuration==="function")return Promise.resolve(true);
    if(webmDurationFixerPromise)return webmDurationFixerPromise;
    webmDurationFixerPromise=new Promise(resolve=>{
      const script=document.createElement("script");script.src="/shared/fix-webm-duration.js";script.async=true;
      script.onload=()=>resolve(typeof window.ysFixWebmDuration==="function");
      script.onerror=()=>resolve(false);document.head.appendChild(script);
    }).finally(()=>{webmDurationFixerPromise=null;});
    return webmDurationFixerPromise;
  }
  async function normalizeRecordedAudio(blob,durationMs){
    if(!blob||!blob.type.toLowerCase().includes("webm")||!Number.isFinite(durationMs)||durationMs<=0)return blob;
    try{
      if(!await ensureWebmDurationFixer())return blob;
      const fixed=await window.ysFixWebmDuration(blob,durationMs,{logger:false});
      return fixed instanceof Blob&&fixed.size>=blob.size?fixed:blob;
    }catch(error){console.warn("Não foi possível completar os metadados de duração do áudio; usando o arquivo original.",error);return blob;}
  }
  async function bootstrapChatSession(){
    if(!chatSessionPromise){
      chatSessionPromise=fetch("/api/chat/auth",{method:"GET",credentials:"same-origin",cache:"no-store",headers:{"x-app-front":chatFront}})
        .then(async response=>{
          const data=await response.json().catch(()=>({}));
          const expected=window.APP_AUTH_USER;
          const actual=data.user;
          if(!response.ok||!data.success||!actual){
            if(data.code==="CHAT_MAINTENANCE")chatMaintenanceState=data.maintenance||{active:true};
            const error=new Error(data.error||"Não foi possível autenticar o chat.");error.code=data.code||"CHAT_AUTH_FAILED";error.maintenance=data.maintenance;throw error;
          }
          if(String(actual.id)!==String(expected.id)||actual.role!==expected.role||String(actual.unitCode||"")!==String(expected.unitCode||"")){
            throw new Error("A identidade do chat não corresponde à unidade autenticada. O painel de tarefas permanece conectado.");
          }
          chatSessionReady=true;
          if(!chatSessionRenewTimer){chatSessionRenewTimer=setInterval(()=>{if(document.visibilityState!=="hidden")bootstrapChatSession().catch(()=>{chatSessionReady=false;});},240000);document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible"&&chatSessionReady)bootstrapChatSession().catch(()=>{chatSessionReady=false;});});}
          return data;
        })
        .finally(()=>{chatSessionPromise=null;});
    }
    return chatSessionPromise;
  }
  async function ensureChatSession(){if(!chatSessionReady)await bootstrapChatSession();}
  const api=async(path,opts={})=>{
    await ensureChatSession();
    const run=()=>fetch(path,{credentials:"same-origin",cache:"no-store",...opts,headers:{"x-chat-front":chatFront,...(opts.headers||{})}});
    let response=await run();
    if(response.status===401){
      chatSessionReady=false;
      await bootstrapChatSession();
      response=await run();
    }
    const data=await response.json().catch(()=>({}));
    if(!response.ok||data.success===false){
      const error=new Error(data.error||"Falha no chat.");
      error.code=data.code||"CHAT_REQUEST_FAILED";
      error.status=response.status;
      if(error.code==="CHAT_MAINTENANCE"){
        chatMaintenanceState=data.maintenance||{active:true};
        if(overlay.style.display==="flex")showChatMaintenanceScreen(chatMaintenanceState);
        error.maintenance=chatMaintenanceState;
      }
      throw error;
    }
    return data;
  };
  let conversation=null,conversationChecked=false,conversationCreatedForPendingSend=false,poll=null,unreadPoll=null,unreadInFlight=false,incomingAdminMessagePoll=null,incomingAdminMessageInFlight=false,incomingAdminMessageBaselineReady=false,incomingAdminMessageCursor=null,incomingAdminMessageIds=new Set(),incomingAdminSoundUnlocked=false,incomingAdminSoundPending=false,recorder=null,stream=null,analyser=null,audioContext=null,sourceNode=null,animFrame=0,chunks=[],busy=false,images=[],audioBlob=null,audioUrl=null,known=new Set(),cancelRecording=false,loadedMessages=[],messageCursor=null,statusCursor="",messagesInFlight=false,unreadCount=0,realtimeSocket=null,realtimeConnecting=false,realtimeReconnectTimer=null,realtimeReconnectDelay=2000;const audioControls=new Map();let lastDrawSignature="";const incomingAdminSoundGate=window.__CHAT_AUDIO_UNLOCKER__||null;const incomingAdminMessageSound=incomingAdminSoundGate?incomingAdminSoundGate.audio:new Audio("/chat/assets/spy-alert-ui-sounds.mp3");incomingAdminMessageSound.preload="auto";incomingAdminMessageSound.volume=.85;
  const stickers=["🙂","😀","😃","😄","😁","😆","😂","🤣","😊","😉","😍","🥰","😘","😎","🤔","😐","😴","😭","😡","😮","🥳","🤗","🙏","👏","👍","👎","🤝","💪","❤️","🧡","💛","💚","💙","💜","🖤","💯","🔥","✨","🎉","🎊","✅","☑️","❗","⚠️","📌","📄","📷","💬","👋","🙌","🤞","👌","🫡","💐","🌹","☀️","🌟","🚀","🛡️","🏛️","📢","🔔"];
  for(let i=0;i<48;i++){const bar=document.createElement("span");$("tcChatLiveWave").appendChild(bar);}
  stickers.forEach(s=>{const b=document.createElement("button");b.type="button";b.textContent=s;b.setAttribute("aria-label","Inserir "+s);b.addEventListener("click",()=>insertSticker(s));$("tcChatStickerTray").appendChild(b);});
  function notice(t){$("tcChatNotice").textContent=t||"";}
  function insertSticker(emoji){const field=$("tcChatDraft");const start=Number.isInteger(field.selectionStart)?field.selectionStart:field.value.length;const end=Number.isInteger(field.selectionEnd)?field.selectionEnd:start;field.value=field.value.slice(0,start)+emoji+field.value.slice(end);const cursor=start+emoji.length;$("tcChatStickerTray").style.display="none";field.focus();field.setSelectionRange(cursor,cursor);field.dispatchEvent(new Event("input",{bubbles:true}));}
  function makeAudioControl(url){if(audioControls.has(url))return audioControls.get(url);const box=document.createElement("div");box.className="tc-chat-audio-control";const btn=document.createElement("button");btn.type="button";btn.textContent="▶";btn.setAttribute("aria-label","Reproduzir áudio");const time=document.createElement("span");time.textContent="Áudio";const audio=new Audio(url);audio.preload="metadata";const fmt=n=>{if(!Number.isFinite(n))return "0:00";return Math.floor(n/60)+":"+String(Math.floor(n%60)).padStart(2,"0");};const sync=()=>{btn.textContent=audio.paused?"▶":"Ⅱ";btn.setAttribute("aria-label",audio.paused?"Reproduzir áudio":"Pausar áudio");time.textContent=fmt(audio.currentTime)+" / "+fmt(audio.duration);};btn.addEventListener("click",()=>{if(audio.paused)audio.play().catch(()=>{time.textContent="Não foi possível reproduzir";});else audio.pause();});audio.addEventListener("loadedmetadata",sync);audio.addEventListener("durationchange",sync);audio.addEventListener("loadeddata",sync);audio.addEventListener("timeupdate",sync);audio.addEventListener("play",sync);audio.addEventListener("pause",sync);audio.addEventListener("ended",sync);box.append(btn,time);const control={element:box,audio};audioControls.set(url,control);return control;}
  function imageZoom(url){$("tcChatLightbox").querySelector("img").src=url;$("tcChatLightbox").style.display="flex";}
  function closeZoom(){$("tcChatLightbox").style.display="none";$("tcChatLightbox").querySelector("img").src="";}
  $("tcChatLightbox").querySelector("button").addEventListener("click",closeZoom);
  function tick(m){if(m.read_at||m.delivered_at)return "✓✓";return "✓";}
  function keepChatAtLatest(area,images,shouldStick){
    if(!area||!shouldStick)return;
    let active=true;
    const removeInteractionListeners=()=>{
      area.removeEventListener("wheel",stopFollowing);
      area.removeEventListener("touchstart",stopFollowing);
    };
    const stopFollowing=()=>{active=false;removeInteractionListeners();};
    const follow=()=>{if(active)area.scrollTop=area.scrollHeight;};
    area.addEventListener("wheel",stopFollowing,{once:true,passive:true});
    area.addEventListener("touchstart",stopFollowing,{once:true,passive:true});
    const pending=(images||[]).filter(image=>!image.complete);
    let remaining=pending.length;
    const imageSettled=()=>{
      if(remaining>0)remaining--;
      if(remaining===0){follow();removeInteractionListeners();}
    };
    pending.forEach(image=>{
      image.addEventListener("load",imageSettled,{once:true});
      image.addEventListener("error",imageSettled,{once:true});
    });
    follow();
    requestAnimationFrame(()=>requestAnimationFrame(()=>{
      follow();
      if(remaining===0)removeInteractionListeners();
    }));
  }
  function chatMessageDateKey(value){
  const date=new Date(value||"");
  if(!Number.isFinite(date.getTime()))return "";
  return [date.getFullYear(),String(date.getMonth()+1).padStart(2,"0"),String(date.getDate()).padStart(2,"0")].join("-");
 }
 function chatMessageDayLabel(value,now=new Date()){
  const date=new Date(value||""),current=new Date(now);
  if(!Number.isFinite(date.getTime())||!Number.isFinite(current.getTime()))return "";
  const dayMs=86400000,utcDay=d=>Date.UTC(d.getFullYear(),d.getMonth(),d.getDate());
  const difference=Math.round((utcDay(current)-utcDay(date))/dayMs);
  if(difference===0)return "Hoje";
  if(difference===1)return "Ontem";
  if(difference>=0&&difference<7){
   return ["Domingo","Segunda-feira","Terça-feira","Quarta-feira","Quinta-feira","Sexta-feira","Sábado"][date.getDay()];
  }
  const options={day:"2-digit",month:"2-digit"};
  if(date.getFullYear()!==current.getFullYear())options.year="numeric";
  return date.toLocaleDateString("pt-BR",options);
 }
 function isEmojiOnlyText(value){const text=String(value||"").trim();return !!text&&/^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|\p{Emoji_Modifier}|\uFE0F|\u200D|\u20E3|\s|[0-9#*])+$/u.test(text)&&/[\p{Extended_Pictographic}\p{Regional_Indicator}\u20E3]/u.test(text);}
 function draw(messages){const signature=chatMessageDateKey(new Date())+"|"+messages.map(m=>m.id+":"+(m.delivered_at||"")+":"+(m.read_at||"")).join("|");if(signature===lastDrawSignature)return;lastDrawSignature=signature;const area=$("tcChatMessages"),atBottom=area.scrollHeight-area.scrollTop-area.clientHeight<80,shouldStickToBottom=atBottom||!known.size,imagesToFollow=[];area.innerHTML="";let previousDayKey="";
    for(const m of messages){const dayKey=chatMessageDateKey(m.created_at);if(dayKey&&dayKey!==previousDayKey){const separator=document.createElement("div");separator.className="tc-chat-day-separator";separator.textContent=chatMessageDayLabel(m.created_at);area.appendChild(separator);previousDayKey=dayKey;}const mine=m.sender_role!=="super_admin",row=document.createElement("div");row.className="tc-chat-row"+(mine?" mine":"");const name=document.createElement("div");name.className="tc-chat-name";name.textContent=m.sender_name||(m.sender_role==="super_admin"?"Yuri Cruz — Administrador Geral":"Unidade");row.appendChild(name);const bubble=document.createElement("div");bubble.className="tc-chat-bubble";
      if(m.message_type==="sticker"){const st=document.createElement("div");st.className="tc-chat-sticker";st.textContent=stickers[Number(m.sticker_id)]||"🙂";bubble.appendChild(st);}
      const hasImageAttachments=(m.attachments||[]).some(a=>String(a.mime_type||"").startsWith("image/"));const emojiOnly=!hasImageAttachments&&isEmojiOnlyText(m.body);
      if(m.body){const p=document.createElement("div");p.className="tc-chat-body"+(emojiOnly?" emoji-only":"");p.textContent=m.body;if(emojiOnly)bubble.classList.add("emoji-only");bubble.appendChild(p);}
      (m.attachments||[]).forEach(a=>{const url="/api/chat/media/"+a.id+"?front="+chatFront;if(a.mime_type.startsWith("image/")){const im=document.createElement("img");im.className="tc-chat-media";im.alt="Imagem anexada";im.addEventListener("click",()=>imageZoom(url));imagesToFollow.push(im);im.src=url;bubble.appendChild(im);}else if(a.mime_type.startsWith("audio/")){bubble.appendChild(makeAudioControl(url).element);}});
      const meta=document.createElement("div");meta.className="tc-chat-meta";meta.textContent=new Date(m.created_at).toLocaleString("pt-BR",{hour:"2-digit",minute:"2-digit",day:"2-digit",month:"2-digit"});if(mine){const t=document.createElement("span");t.className="tc-chat-tick"+(m.read_at?" read":m.delivered_at?" delivered":"");t.textContent=tick(m);meta.appendChild(t);}bubble.appendChild(meta);row.appendChild(bubble);area.appendChild(row);}
    keepChatAtLatest(area,imagesToFollow,shouldStickToBottom);known=new Set(messages.map(m=>m.id));}
  async function ensureConversation(create=false){
    if(conversation&&conversation.id)return conversation;
    if(conversationChecked&&!create)return null;
    const d=await api("/api/chat/conversation",create?{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({})}:{});
    conversation=d.conversation&&d.conversation.id?d.conversation:null;
    conversationChecked=true;
    if(create&&conversation)conversationCreatedForPendingSend=true;
    if(create&&!conversation)throw new Error("Não foi possível iniciar a conversa. Atualize a página e tente novamente.");
    return conversation;
  }
  async function discardPendingConversation(){
    if(!conversationCreatedForPendingSend||!conversation||!conversation.id)return false;
    try{
      const d=await api("/api/chat/conversation",{method:"DELETE",headers:{"content-type":"application/json"},body:JSON.stringify({})});
      conversationCreatedForPendingSend=false;
      if(d&&d.discarded){
        conversation=null;conversationChecked=false;loadedMessages=[];messageCursor=null;statusCursor="";known.clear();lastDrawSignature="";
        if(overlay.style.display==="flex")draw([]);
      }
      return !!(d&&d.discarded);
    }catch(_){return false;}
  }
  function resetDeletedConversation(conversationId){
    if(!conversation||String(conversation.id)!==String(conversationId))return false;
    conversation=null;conversationChecked=true;conversationCreatedForPendingSend=false;
    loadedMessages=[];messageCursor=null;statusCursor="";known.clear();lastDrawSignature="";
    incomingAdminMessageCursor=null;incomingAdminMessageIds.clear();incomingAdminMessageBaselineReady=false;
    setUnreadBadge(0);
    if(overlay.style.display==="flex"){
      draw([]);
      notice("Esta conversa foi excluída pela Central. O histórico foi removido. Envie uma nova mensagem para iniciar outro atendimento.");
    }
    return true;
  }
  function isAppSessionActive(){const main=document.getElementById("mainContent");return !!main&&getComputedStyle(main).display!=="none"&&localStorage.getItem("sistemaLogado")==="true";}
  function setUnreadBadge(value){const count=Math.max(0,Number(value)||0);unreadCount=count;const badge=launch.querySelector(".tc-chat-unread-badge");badge.textContent=count>99?"99+":String(count);launch.classList.toggle("has-unread",count>0);launch.setAttribute("aria-label",count>0?"Abrir chat — "+count+" mensagem(ns) não lida(s)":"Abrir chat com o administrador");}
  function collectNewAdminIncomingChatMessages(incoming,notifiedIds){
    const knownIds=new Set(Array.from(notifiedIds||[],id=>String(id)));
    return (incoming||[]).filter(message=>message&&message.id!=null&&message.sender_role==="super_admin"&&!knownIds.has(String(message.id)));
  }
  function rememberIncomingAdminMessageIds(messages){
    for(const message of messages||[]){
      if(message&&message.id!=null)incomingAdminMessageIds.add(String(message.id));
    }
    while(incomingAdminMessageIds.size>500){
      const oldest=incomingAdminMessageIds.values().next().value;
      incomingAdminMessageIds.delete(oldest);
    }
  }
  function playIncomingAdminMessageSound(){
    if(incomingAdminSoundGate){incomingAdminSoundGate.requestPlay();return;}
    if(!incomingAdminSoundUnlocked){incomingAdminSoundPending=true;return;}
    if(!incomingAdminMessageSound.paused)return;
    try{
      incomingAdminMessageSound.currentTime=0;
      const playback=incomingAdminMessageSound.play();
      if(playback&&typeof playback.catch==="function")playback.catch(error=>{incomingAdminSoundPending=true;if(error&&error.name==="NotAllowedError")incomingAdminSoundUnlocked=false;});
    }catch(error){incomingAdminSoundPending=true;if(error&&error.name==="NotAllowedError")incomingAdminSoundUnlocked=false;}
  }
  function unlockIncomingAdminMessageSound(){
    if(incomingAdminSoundGate){incomingAdminSoundGate.unlock();return;}
    if(incomingAdminSoundUnlocked)return;
    const previousVolume=incomingAdminMessageSound.volume;
    incomingAdminMessageSound.volume=0;
    const finish=()=>{
      incomingAdminMessageSound.pause();incomingAdminMessageSound.currentTime=0;incomingAdminMessageSound.volume=previousVolume;
      incomingAdminSoundUnlocked=true;
      if(incomingAdminSoundPending){incomingAdminSoundPending=false;playIncomingAdminMessageSound();}
    };
    let playback;
    try{playback=incomingAdminMessageSound.play();}
    catch(_){incomingAdminMessageSound.volume=previousVolume;return;}
    if(playback&&typeof playback.then==="function")playback.then(finish).catch(()=>{incomingAdminMessageSound.volume=previousVolume;});
    else finish();
  }
  function handleIncomingAdminSoundUserGesture(){
    if(incomingAdminSoundGate){incomingAdminSoundGate.unlock();return;}
    if(!incomingAdminSoundUnlocked){unlockIncomingAdminMessageSound();return;}
    if(incomingAdminSoundPending){incomingAdminSoundPending=false;playIncomingAdminMessageSound();}
  }
  async function checkIncomingAdminMessages(){
    if ((chatMaintenanceState && chatMaintenanceState.active) || !isAppSessionActive() || incomingAdminMessageInFlight) return;
    incomingAdminMessageInFlight = true;
    const markRead = overlay.style.display === "flex";
    try {
      const existing = await ensureConversation(false);
      if (!existing) { conversationChecked = false; return; }
      const params = new URLSearchParams({ conversationId: conversation.id, read: markRead ? "1" : "0" });
      if (incomingAdminMessageCursor) {
        params.set("afterAt", incomingAdminMessageCursor.createdAt);
        params.set("afterId", incomingAdminMessageCursor.id || "");
      }
      const data = await api("/api/chat/messages?" + params.toString());
      const incoming = Array.isArray(data.messages) ? data.messages : [];
      const fresh = incomingAdminMessageBaselineReady
        ? collectNewAdminIncomingChatMessages(incoming, incomingAdminMessageIds)
        : [];
      if (fresh.length) {
        if(document.visibilityState==="visible"||!window.ChatPush||!window.ChatPush.isEnabled())playIncomingAdminMessageSound();
        if (!markRead) setUnreadBadge(unreadCount + fresh.length);
      } else {
        incomingAdminMessageBaselineReady = true;
      }
      rememberIncomingAdminMessageIds(incoming);
      if (data.messageCursor) incomingAdminMessageCursor = data.messageCursor;
      else if (incoming.length) {
        const last = incoming[incoming.length - 1];
        if (last && last.created_at && last.id != null) {
          incomingAdminMessageCursor = { createdAt: last.created_at, id: last.id };
        }
      }
      if (markRead) {
        mergeMessageBatch(incoming, data.statusUpdates || []);
        draw(loadedMessages);
        setUnreadBadge(0);
      }
    } catch (_) {
    } finally {
      incomingAdminMessageInFlight = false;
    }
  }
  function unitRealtimeConnected() {
    return !!realtimeSocket && realtimeSocket.readyState === WebSocket.OPEN;
  }
  function scheduleUnitRealtimeReconnect() {
    if (!isAppSessionActive() || (chatMaintenanceState && chatMaintenanceState.active) ||
        document.visibilityState !== "visible" || realtimeReconnectTimer) return;
    const delay = realtimeReconnectDelay;
    realtimeReconnectDelay = Math.min(30000, Math.round(realtimeReconnectDelay * 1.8));
    realtimeReconnectTimer = setTimeout(() => {
      realtimeReconnectTimer = null;
      connectUnitRealtime();
    }, delay);
  }
  async function connectUnitRealtime() {
    if (!isAppSessionActive() || (chatMaintenanceState && chatMaintenanceState.active) ||
        document.visibilityState !== "visible" || realtimeConnecting ||
        (realtimeSocket && (realtimeSocket.readyState === WebSocket.CONNECTING || realtimeSocket.readyState === WebSocket.OPEN))) return;
    realtimeConnecting = true;
    try {
      const ticketData = await api("/api/chat/realtime-ticket", { method: "POST" });
      if (!ticketData.url || !ticketData.ticket) throw new Error("Ticket do canal em tempo real inválido.");
      const socket = new WebSocket(ticketData.url);
      realtimeSocket = socket;
      socket.addEventListener("open", () => {
        realtimeReconnectDelay = 2000;
        try { socket.send(JSON.stringify({ type: "authenticate", ticket: ticketData.ticket })); }
        catch (_) { socket.close(); }
      });
      socket.addEventListener("message", event => {
        let payload;
        try { payload = JSON.parse(String(event.data || "")); } catch (_) { return; }
        if (payload.type === "connected") {
          realtimeReconnectDelay = 2000;
          if (overlay.style.display === "flex") refresh(true, true).catch(error => notice(error.message));
          checkIncomingAdminMessages();
          return;
        }
        if (payload.type === "conversation_deleted" && payload.conversationId) {
          resetDeletedConversation(payload.conversationId);
          return;
        }
        if (payload.type === "new_message" && payload.conversationId) {
          if (conversation && String(conversation.id) !== String(payload.conversationId)) return;
          checkIncomingAdminMessages();
          return;
        }
        if (payload.type === "message_status" && overlay.style.display === "flex" &&
            conversation && String(conversation.id) === String(payload.conversationId)) {
          refresh(true, true).catch(error => notice(error.message));
        }
      });
      socket.addEventListener("close", () => {
        if (realtimeSocket === socket) realtimeSocket = null;
        scheduleUnitRealtimeReconnect();
      });
      socket.addEventListener("error", () => { try { socket.close(); } catch (_) {} });
    } catch (_) {
      scheduleUnitRealtimeReconnect();
    } finally {
      realtimeConnecting = false;
    }
  }
  async function updateUnread(){if((chatMaintenanceState&&chatMaintenanceState.active)||document.visibilityState!=="visible"||!isAppSessionActive()||unreadInFlight)return;unreadInFlight=true;try{const d=await api("/api/chat/unread");setUnreadBadge(d.unreadCount);}catch(_){}finally{unreadInFlight=false;}}
  function mergeMessageBatch(incoming,statusUpdates){
    const byId=new Map(loadedMessages.map(message=>[message.id,message]));
    for(const message of incoming||[]){
      const existing=byId.get(message.id);
      if(existing)Object.assign(existing,message);
      else{loadedMessages.push(message);byId.set(message.id,message);}
    }
    for(const status of statusUpdates||[]){
      const message=byId.get(status.id);
      if(message){message.delivered_at=status.delivered_at;message.read_at=status.read_at;}
    }
    loadedMessages.sort((a,b)=>String(a.created_at).localeCompare(String(b.created_at))||String(a.id).localeCompare(String(b.id)));
    if(loadedMessages.length>200)loadedMessages.splice(0,loadedMessages.length-200);
  }
  async function refresh(markRead,incremental=false){
    if((chatMaintenanceState&&chatMaintenanceState.active)||messagesInFlight)return;
    messagesInFlight=true;
    try{
      const existing=await ensureConversation(false);
      if(!existing){loadedMessages=[];messageCursor=null;statusCursor="";known.clear();lastDrawSignature="";draw([]);return;}
      const params=new URLSearchParams({conversationId:conversation.id,read:markRead?"1":"0"});
      if(incremental&&messageCursor){params.set("afterAt",messageCursor.createdAt);params.set("afterId",messageCursor.id||"");}
      if(incremental&&statusCursor)params.set("statusAfter",statusCursor);
      const d=await api("/api/chat/messages?"+params.toString());
      if(incremental)mergeMessageBatch(d.messages||[],d.statusUpdates||[]);
      else loadedMessages=d.messages||[];
      if(d.messageCursor)messageCursor=d.messageCursor;
      if(d.statusCursor)statusCursor=d.statusCursor;
      draw(loadedMessages);
      if(markRead)setUnreadBadge(0);
    }catch(error){
      if(error.code==="CHAT_CONVERSATION_NOT_FOUND"&&conversation){resetDeletedConversation(conversation.id);return;}
      throw error;
    }finally{messagesInFlight=false;}
  }
async function open(){
    if(overlay.style.display==="flex")return;
    overlay.style.display="flex";
    startUnitChatIdleTimer();
    try{
      if(await checkChatMaintenanceStatus()){showChatMaintenanceScreen(chatMaintenanceState);return;}
      notice("Carregando conversa...");
      conversationChecked=false;
      const existing=await ensureConversation(false);known.clear();lastDrawSignature="";loadedMessages=[];messageCursor=null;statusCursor="";
      if(existing){await refresh(true,false);notice("");}
      else{draw([]);notice("Envie uma mensagem para iniciar o atendimento com Yuri Cruz.");}
      if(poll)clearInterval(poll);
      poll=setInterval(()=>{if(document.visibilityState==="visible"&&overlay.style.display==="flex"&&!unitRealtimeConnected())refresh(true,true).catch(e=>notice(e.message));},15000);
      $("tcChatDraft").focus();
    }catch(e){
      if(e.code==="CHAT_MAINTENANCE"){showChatMaintenanceScreen(e.maintenance||chatMaintenanceState||{active:true});return;}
      notice(e.message);
    }
  }
  function close(){
    stopUnitChatIdleTimer();overlay.style.display="none";if(poll)clearInterval(poll);poll=null;
    clearAudio();clearImages();for(const control of audioControls.values()){control.audio.pause();try{control.audio.currentTime=0;}catch(_){}}
    loadedMessages=[];messageCursor=null;statusCursor="";updateUnread();
  }
  async function send(type,body,attachments,stickerId){if(busy)return false;if(type==="text"&&!String(body||"").trim())return false;busy=true;notice("Enviando...");let persisted=false;try{await ensureConversation(true);await api("/api/chat/messages",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({type,body,attachments,stickerId})});persisted=true;conversationCreatedForPendingSend=false;$("tcChatDraft").value="";notice("Mensagem enviada.");try{await refresh(true,true);notice("");}catch(_){notice("Mensagem enviada, mas a atualização da conversa falhou. Recarregue para conferir.");}return true;}catch(e){if(!persisted)await discardPendingConversation();notice(persisted?"Mensagem enviada, mas houve falha ao atualizar a conversa.":e.message);return persisted;}finally{busy=false;}}
  async function compressImage(file){if(!file.type.startsWith("image/"))throw new Error("Selecione apenas imagens.");const bmp=await createImageBitmap(file),scale=Math.min(1,1800/Math.max(bmp.width,bmp.height)),canvas=document.createElement("canvas");canvas.width=Math.round(bmp.width*scale);canvas.height=Math.round(bmp.height*scale);canvas.getContext("2d").drawImage(bmp,0,0,canvas.width,canvas.height);bmp.close();const blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/jpeg",.78));if(!blob)throw new Error("Não foi possível preparar a imagem.");return new File([blob],file.name.replace(/\.[^.]+$/,"")+".jpg",{type:"image/jpeg"});}
  async function upload(file){
    const type=file.type.startsWith("image/")?"image":file.type.startsWith("audio/")?"audio":"";
    if(!type)throw new Error("Formato de arquivo não permitido.");
    try{
      await ensureConversation(true);
      const ticket=await api("/api/chat/upload-ticket",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({
        conversationId:conversation.id,type,mimeType:file.type.split(";")[0],filename:file.name||"anexo",size:file.size
      })});
      const response=await fetch(ticket.uploadUrl,{method:"PUT",headers:{"content-type":file.type.split(";")[0]},body:file});
      const result=await response.json().catch(()=>({}));
      if(!response.ok||!result.success){
        if(result.code==="CHAT_MAINTENANCE"){
          chatMaintenanceState={active:true,resetAt:result.maintenance&&result.maintenance.resetAt||null};
          if(overlay.style.display==="flex")showChatMaintenanceScreen(chatMaintenanceState);
          const maintenanceError=new Error("O atendimento está temporariamente indisponível.");
          maintenanceError.code="CHAT_MAINTENANCE";maintenanceError.maintenance=chatMaintenanceState;
          throw maintenanceError;
        }
        throw new Error(result.error||"Falha no envio direto para o armazenamento do chat.");
      }
      return ticket.file;
    }catch(error){
      if(conversationCreatedForPendingSend)await discardPendingConversation();
      throw error;
    }
  }
  function renderImages(){const box=$("tcChatPreview");box.innerHTML="";box.style.display=images.length?"flex":"none";images.forEach((item,index)=>{const wrap=document.createElement("div");wrap.className="tc-chat-thumb";const im=document.createElement("img");im.src=item.url;im.alt="Imagem selecionada";im.addEventListener("click",()=>imageZoom(item.url));const rm=document.createElement("button");rm.type="button";rm.textContent="×";rm.setAttribute("aria-label","Remover imagem");rm.addEventListener("click",()=>{URL.revokeObjectURL(item.url);images.splice(index,1);renderImages();});wrap.append(im,rm);box.appendChild(wrap);});}
  function clearImages(){images.forEach(x=>URL.revokeObjectURL(x.url));images=[];renderImages();}
  $("tcChatSend").addEventListener("click",async()=>{const v=$("tcChatDraft").value.trim();if(images.length){if(busy)return;busy=true;try{notice("Enviando imagens...");const files=[];for(const item of images)files.push(await upload(item.file));busy=false;const sent=await send("image","",files);if(sent)clearImages();}catch(e){notice(e.message);busy=false;}}else if(v)send("text",v,[]);});
  $("tcChatDraft").addEventListener("keydown",e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();$("tcChatSend").click();}});
  $("tcChatStickers").addEventListener("click",()=>{$("tcChatStickerTray").style.display=$("tcChatStickerTray").style.display==="flex"?"none":"flex";});
  $("tcChatImages").addEventListener("click",()=>{$("tcChatFile").click();});
  $("tcChatFile").addEventListener("change",async e=>{try{const selected=Array.from(e.target.files||[]);if(images.length+selected.length>3)throw new Error("É possível enviar no máximo 3 imagens por mensagem.");for(const f of selected){const file=await compressImage(f);images.push({file,url:URL.createObjectURL(file)});}renderImages();notice(images.length+" imagem(ns) pronta(s) para envio.");}catch(err){notice(err.message);}finally{e.target.value="";}});
  function resetWave(){for(const bar of $("tcChatLiveWave").children)bar.style.transform="scaleY(.12)";}
  function stopWave(){if(animFrame)cancelAnimationFrame(animFrame);animFrame=0;if(sourceNode){try{sourceNode.disconnect();}catch(_){}sourceNode=null;}if(stream)stream.getTracks().forEach(t=>t.stop());stream=null;analyser=null;if(audioContext){const ctx=audioContext;audioContext=null;ctx.close().catch(()=>{});}resetWave();}
  function animateWave(){if(!analyser)return;const data=new Float32Array(analyser.fftSize);analyser.getFloatTimeDomainData(data);const bars=$("tcChatLiveWave").children;for(let i=0;i<bars.length;i++){const start=Math.floor(i*data.length/bars.length),end=Math.max(start+1,Math.floor((i+1)*data.length/bars.length));let sum=0,peak=0;for(let j=start;j<end;j++){const sample=data[j]||0,value=Math.abs(sample);sum+=sample*sample;if(value>peak)peak=value;}const rms=Math.sqrt(sum/(end-start));const level=Math.min(1,Math.max(rms*40,peak*14));const boosted=Math.pow(level,.62);bars[i].style.transform="scaleY("+(0.16+boosted*2.7)+")";}animFrame=requestAnimationFrame(animateWave);}
  function clearAudio(){audioPreparationToken++;if(recorder&&recorder.state==="recording"){cancelRecording=true;try{recorder.stop();}catch(_){}}stopWave();if(audioUrl)URL.revokeObjectURL(audioUrl);audioUrl=null;audioBlob=null;$("tcChatAudioPlayer").pause();$("tcChatAudioPlayer").removeAttribute("src");$("tcChatAudioPlayer").load();$("tcChatAudioPreview").style.display="none";$("tcChatRecording").style.display="none";$("tcChatAudio").classList.remove("recording");$("tcChatAudio").textContent="● Gravar áudio";}
  $("tcChatAudio").addEventListener("click",async()=>{
    if(recorder&&recorder.state==="recording"){ $("tcChatAudio").disabled=true;try{recordingEndedAt=performance.now();recorder.stop();notice("Finalizando gravação...");}catch(e){stopWave();notice("Não foi possível finalizar a gravação.");}return; }
    clearAudio();cancelRecording=false;
    try{
      if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder)throw new Error("Gravação de áudio não disponível neste navegador.");
      stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
      const AudioCtx=window.AudioContext||window.webkitAudioContext;
      if(AudioCtx){audioContext=new AudioCtx();await audioContext.resume();sourceNode=audioContext.createMediaStreamSource(stream);analyser=audioContext.createAnalyser();analyser.fftSize=512;analyser.smoothingTimeConstant=.35;sourceNode.connect(analyser);}
      const mime=["audio/webm;codecs=opus","audio/webm","audio/mp4"].find(t=>MediaRecorder.isTypeSupported?.(t));
      recorder=mime?new MediaRecorder(stream,{mimeType:mime}):new MediaRecorder(stream);chunks=[];
      recorder.ondataavailable=e=>{if(e.data&&e.data.size)chunks.push(e.data);};
      recorder.onerror=()=>{stopWave();$("tcChatRecording").style.display="none";$("tcChatAudio").disabled=false;notice("Falha durante a gravação.");};
      recorder.onstop=async()=>{
        const stoppedAt=recordingEndedAt||performance.now();
        const durationMs=recordingStartedAt?Math.max(0,stoppedAt-recordingStartedAt):0;
        const mimeType=recorder.mimeType||"audio/webm";
        const originalBlob=new Blob(chunks,{type:mimeType});
        stopWave();$("tcChatRecording").style.display="none";$("tcChatAudio").classList.remove("recording");
        if(cancelRecording){cancelRecording=false;$("tcChatAudio").textContent="● Gravar áudio";return;}
        if(!originalBlob.size){$("tcChatAudio").textContent="● Gravar áudio";notice("A gravação ficou vazia. Verifique o microfone e tente novamente.");return;}
        const preparationToken=++audioPreparationToken;
        $("tcChatAudio").disabled=true;$("tcChatAudio").textContent="Preparando áudio...";notice("Preparando a duração do áudio...");
        try{
          const preparedBlob=await normalizeRecordedAudio(originalBlob,durationMs);
          if(preparationToken!==audioPreparationToken)return;
          audioBlob=preparedBlob;audioUrl=URL.createObjectURL(audioBlob);$("tcChatAudioPlayer").src=audioUrl;$("tcChatAudioPlayer").load();
          $("tcChatAudioPreview").style.display="flex";notice("Gravação pronta. A duração já deve aparecer antes da reprodução.");
        }catch(error){
          if(preparationToken!==audioPreparationToken)return;
          audioBlob=originalBlob;audioUrl=URL.createObjectURL(audioBlob);$("tcChatAudioPlayer").src=audioUrl;$("tcChatAudioPlayer").load();
          $("tcChatAudioPreview").style.display="flex";notice("Gravação pronta. O navegador calculará a duração ao carregar o áudio.");
        }finally{
          if(preparationToken===audioPreparationToken){recordingStartedAt=0;recordingEndedAt=0;$("tcChatAudio").disabled=false;$("tcChatAudio").textContent="● Gravar áudio";}
        }
      };
      $("tcChatRecording").style.display="flex";$("tcChatAudio").classList.add("recording");$("tcChatAudio").textContent="■ Parar gravação";notice("Gravando áudio...");recordingStartedAt=performance.now();recordingEndedAt=0;recorder.start(200);animateWave();
    }catch(e){stopWave();$("tcChatRecording").style.display="none";$("tcChatAudio").classList.remove("recording");$("tcChatAudio").textContent="● Gravar áudio";notice(e.message||"Permita o acesso ao microfone para gravar áudio.");}
  });
  $("tcChatAudioSend").addEventListener("click",async()=>{if(!audioBlob)return;try{const ext=(audioBlob.type.split("/")[1]||"webm").split(";")[0],file=new File([audioBlob],"mensagem."+ext,{type:audioBlob.type||"audio/webm"}),item=await upload(file);const sent=await send("audio","",[item]);if(sent)clearAudio();}catch(e){notice(e.message);}});
  $("tcChatAudioDiscard").addEventListener("click",clearAudio);
  $("tcChatClose").addEventListener("click",close);
  launch.addEventListener("click",open);
  if(!incomingAdminSoundGate){
    document.addEventListener("click",handleIncomingAdminSoundUserGesture,{capture:true});
    document.addEventListener("keydown",handleIncomingAdminSoundUserGesture,{capture:true});
  }
  document.addEventListener("visibilitychange",()=>{
    if(document.visibilityState!=="visible")return;
    if(overlay.style.display==="flex")updateUnitChatIdleTimer();
    if(incomingAdminSoundGate)incomingAdminSoundGate.flushPending();
    else if(incomingAdminSoundPending&&incomingAdminSoundUnlocked){incomingAdminSoundPending=false;playIncomingAdminMessageSound();}
    connectUnitRealtime();
    checkIncomingAdminMessages();
  });
  window.addEventListener("pagehide",()=>{
    if(realtimeReconnectTimer){clearTimeout(realtimeReconnectTimer);realtimeReconnectTimer=null;}
    if(realtimeSocket){const socket=realtimeSocket;realtimeSocket=null;try{socket.close(1000,"Chat encerrado");}catch(_){}}
  });
  window.addEventListener("pageshow",()=>{if(document.visibilityState==="visible")connectUnitRealtime();});
  const chatPushButton=$("tcChatEnablePush");
  if(chatPushButton&&window.ChatPush){
    const pushFeedback=$("tcChatPushFeedback"),pushConfirmButton=$("tcChatPushConfirmButton");
    const openPushConfirmation=()=>{
      if(pushFeedback){pushFeedback.hidden=true;pushFeedback.textContent="";}
      pushConfirm.classList.add("is-open");pushConfirm.setAttribute("aria-hidden","false");
      if(pushConfirmButton)pushConfirmButton.focus();
    };
    const closePushConfirmation=()=>{
      pushConfirm.classList.remove("is-open");pushConfirm.setAttribute("aria-hidden","true");
      if(pushFeedback){pushFeedback.hidden=true;pushFeedback.textContent="";}
      chatPushButton.focus();
    };
    $("tcChatPushCancel").addEventListener("click",closePushConfirmation);
    pushConfirmButton.addEventListener("click",async()=>{
      if(pushConfirmButton.disabled)return;
      pushConfirmButton.disabled=true;pushConfirmButton.textContent="AGUARDE...";
      if(pushFeedback){pushFeedback.hidden=true;pushFeedback.textContent="";}
      try{
        await window.ChatPush.enable(chatFront,chatPushButton,ensureChatSession);
        closePushConfirmation();
      }catch(error){
        const blocked=window.Notification&&Notification.permission==="denied";
        const message=blocked
          ?"As notificações estão bloqueadas para este site. Abra as permissões do site ao lado do endereço do navegador, altere Notificações para Permitir e tente novamente."
          :(error&&error.message)||"Não foi possível ativar os avisos. Confira a permissão do navegador e tente novamente.";
        if(pushFeedback){pushFeedback.textContent=message;pushFeedback.hidden=false;}
        chatPushButton.title=message;
      }finally{
        pushConfirmButton.disabled=false;pushConfirmButton.textContent="OK, CONTINUAR";
      }
    });
    chatPushButton.addEventListener("click",async()=>{
      chatPushButton.disabled=true;
      try{
        if(window.ChatPush.isEnabled())await window.ChatPush.disable(chatFront,chatPushButton,ensureChatSession);
        else openPushConfirmation();
      }catch(error){
        chatPushButton.title=error&&error.message||"Não foi possível alterar as notificações.";
      }finally{chatPushButton.disabled=false;}
    });
    window.ChatPush.sync(chatPushButton,chatFront,ensureChatSession);
  }
  window.addEventListener("chat-push-message",async event=>{
    const detail=event.detail||{},payload=detail.payload||{};
    if(payload.type!=="CHAT_NEW_MESSAGE"||payload.front!=="units")return;
    if(!incomingAdminMessageIds.has(String(payload.messageId||"")))await checkIncomingAdminMessages();
    try{detail.ack&&detail.ack.postMessage({handled:true});}catch(_){}
  });

  updateUnread();
  checkIncomingAdminMessages();
  connectUnitRealtime();
  incomingAdminMessagePoll=setInterval(()=>{
    if(document.visibilityState==="visible"&&!unitRealtimeConnected())checkIncomingAdminMessages();
  },60000);
  unreadPoll=setInterval(()=>{
    if(document.visibilityState!=="visible")return;
    if(!isAppSessionActive()){if(overlay.style.display==="flex")close();else if(poll){clearInterval(poll);poll=null;}return;}
    if(overlay.style.display!=="flex"&&!unitRealtimeConnected())updateUnread();
  },60000);
})();