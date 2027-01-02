(function () {
  const EYE_OPEN='<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>';
  const EYE_OFF='<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z"/><path d="m3 3 18 18"/></svg>';
  function passwordRuleStatus(value) {
    const password=String(value||"");
    return {
      length:Array.from(password).length>=8,
      uppercase:/\p{Lu}/u.test(password),
      lowercase:/\p{Ll}/u.test(password),
      number:/\p{Nd}/u.test(password),
      special:/[\p{P}\p{S}]/u.test(password)
    };
  }
  function passwordPolicyError(value) {
    const rules=passwordRuleStatus(value);
    if(!rules.length)return "A nova senha precisa ter no mínimo 8 caracteres.";
    if(!rules.uppercase)return "Inclua pelo menos uma letra maiúscula.";
    if(!rules.lowercase)return "Inclua pelo menos uma letra minúscula.";
    if(!rules.number)return "Inclua pelo menos um número.";
    if(!rules.special)return "Inclua pelo menos um caractere especial, como @, ! ou #.";
    return "";
  }
  
  const style=document.createElement("style");
  style.textContent=`
  #forcePasswordOverlay{position:fixed;inset:0;z-index:25000;display:none;align-items:center;justify-content:center;padding:18px;background:rgba(8,32,60,.78);backdrop-filter:blur(6px);font-family:Inter,'Segoe UI',sans-serif;opacity:0;visibility:hidden;pointer-events:none;transition:opacity .24s ease,visibility 0s linear .24s}#forcePasswordOverlay.is-open{opacity:1;visibility:visible;pointer-events:auto;transition:opacity .24s ease,visibility 0s linear 0s}
  #forcePasswordCard{width:min(460px,94vw);max-height:calc(100dvh - 36px);overflow:auto;background:linear-gradient(145deg,#fff,#f3f8fe);border-radius:20px;padding:clamp(22px,5vw,30px);box-shadow:0 25px 60px rgba(0,0,0,.3);opacity:0;transform:translateY(10px) scale(.985);transition:opacity .24s ease,transform .24s ease}#forcePasswordOverlay.is-open #forcePasswordCard{opacity:1;transform:translateY(0) scale(1)}
  #forcePasswordCard h2{font-size:19px;color:#12304f;margin:0 0 8px;text-align:center}#forcePasswordCard p{font-size:12px;line-height:1.5;color:#667085;margin:0 0 18px;text-align:center}
  #forcePasswordCard label{display:block;font-size:11px;font-weight:800;color:#344054;margin:12px 0 6px;text-transform:uppercase}
  #forcePasswordCard input{width:100%;height:42px;border:1px solid #ccd8e5;border-radius:9px;padding:0 12px;box-sizing:border-box;font-size:14px}
  .force-password-control{display:flex;align-items:stretch}.force-password-control input{flex:1;min-width:0;border-radius:9px 0 0 9px!important}
  .force-password-eye{width:48px;min-width:48px;display:flex;align-items:center;justify-content:center;padding:0;border:1px solid #ccd8e5;border-left:0;border-radius:0 9px 9px 0;background:#f8fafc;color:#164875;cursor:pointer}
  .force-password-eye svg{width:20px;height:20px;display:block}#forcePasswordError{display:none;margin-top:12px;padding:10px;border-radius:8px;background:#fff0f0;color:#b42318;font-size:12px}
  .force-password-rules{display:grid;gap:5px;margin:9px 0 2px;padding:10px 11px;border:1px solid #e0e8f2;border-radius:9px;background:#f7faff}
  .force-password-rules [data-password-rule]{display:flex;align-items:center;gap:7px;color:#77869a;font-size:10px;line-height:1.35}
  .force-password-rules [data-password-rule]::before{content:"○";width:12px;flex:0 0 12px;font-size:12px}
  .force-password-rules [data-password-rule].ok{color:#15803d;font-weight:700}
  .force-password-rules [data-password-rule].ok::before{content:"✓"}
  .force-password-match{display:none;margin-top:6px;color:#b42318;font-size:11px;font-weight:700}.force-password-match.ok{color:#15803d}
  .force-password-actions{display:flex;gap:10px;margin-top:18px}.force-password-actions button{flex:1;height:44px;border:0;border-radius:9px;font-weight:800;cursor:pointer}.force-password-actions button:disabled{opacity:.72;cursor:wait}
  #forcePasswordStatus{display:none;align-items:center;justify-content:center;gap:9px;min-height:18px;margin-top:12px;font-size:12px;line-height:1.4;font-weight:800;text-align:center}#forcePasswordStatus.loading,#forcePasswordStatus.success{display:flex}#forcePasswordStatus.loading{color:#175e9e}#forcePasswordStatus.loading::before{content:"";width:14px;height:14px;flex:0 0 14px;border:2px solid #bfdbfe;border-top-color:#1d70c9;border-radius:50%;animation:forcePasswordSpin .7s linear infinite}#forcePasswordStatus.success{color:#15803d}#forcePasswordStatus.success::before{content:"✓";font-size:17px;font-weight:900}@keyframes forcePasswordSpin{to{transform:rotate(360deg)}}
  @media(prefers-reduced-motion:reduce){#forcePasswordOverlay,#forcePasswordCard{transition:none!important}#forcePasswordStatus.loading::before{animation:none!important;border-top-color:#bfdbfe}}
  #forcePasswordSubmit{background:linear-gradient(135deg,#1f6fd0,#0b3a6e);color:#fff}.forcePasswordExit{background:#e7eef8;color:#164875}
  #passwordSelfServiceStack{display:flex;flex-direction:column;align-items:stretch;gap:7px;min-width:max-content}
  #passwordSelfService{position:static;display:inline-flex;align-items:center;justify-content:center;width:100%;min-height:42px;padding:0 14px;border:1px solid #c7d4e2;border-radius:10px;background:linear-gradient(180deg,#fff,#edf4f9);color:#17466b;font:800 11px Inter,sans-serif;box-shadow:0 3px 9px rgba(18,55,82,.10);cursor:pointer;white-space:nowrap}
  #passwordSelfService:hover{background:#e4eef8;box-shadow:0 5px 13px rgba(18,55,82,.16)}
  #passwordSelfService:focus-visible{outline:3px solid rgba(31,111,208,.35);outline-offset:2px}
  `;
  document.head.appendChild(style);
  const overlay=document.createElement("div");overlay.id="forcePasswordOverlay";
  overlay.innerHTML='<form id="forcePasswordCard" autocomplete="off"><div style="text-align:center;font-size:30px;margin-bottom:10px">🔐</div><h2 id="forcePasswordTitle">ATUALIZAÇÃO OBRIGATÓRIA DE SENHA</h2><p id="forcePasswordDescription">Defina uma senha individual antes de acessar o sistema.</p><div id="forceCurrentWrap"><label for="forceCurrentPassword">Senha atual</label><div class="force-password-control"><input id="forceCurrentPassword" type="password" autocomplete="current-password"><button class="force-password-eye" type="button" data-eye="forceCurrentPassword" aria-label="Mostrar senha">'+EYE_OFF+'</button></div></div><label for="forceNewPassword">Nova senha</label><div class="force-password-control"><input id="forceNewPassword" type="password" autocomplete="new-password" minlength="8" required><button class="force-password-eye" type="button" data-eye="forceNewPassword" aria-label="Mostrar senha">'+EYE_OFF+'</button></div><label for="forceConfirmPassword">Confirme a nova senha</label><div class="force-password-control"><input id="forceConfirmPassword" type="password" autocomplete="new-password" minlength="8" required><button class="force-password-eye" type="button" data-eye="forceConfirmPassword" aria-label="Mostrar senha">'+EYE_OFF+'</button></div><div id="forcePasswordMatch" class="force-password-match" aria-live="polite"></div><div id="forcePasswordRules" class="force-password-rules" aria-label="Requisitos da nova senha" aria-live="polite"><div data-password-rule="length">Mínimo de 8 caracteres</div><div data-password-rule="uppercase">Pelo menos uma letra maiúscula</div><div data-password-rule="lowercase">Pelo menos uma letra minúscula</div><div data-password-rule="number">Pelo menos um número</div><div data-password-rule="special">Pelo menos um caractere especial (ex.: @, !, #)</div></div><div id="forcePasswordError" role="alert"></div><div class="force-password-actions"><button class="forcePasswordExit" id="forcePasswordExit" type="button">SAIR</button><button id="forcePasswordSubmit" type="submit">CONFIRMAR</button></div><div id="forcePasswordStatus" role="status" aria-live="polite"></div></form>';
  document.body.appendChild(overlay);
  let busy=false,forced=false,afterSave=null,successTimer=null,transitionTimer=null;
  const byId=id=>document.getElementById(id);
  overlay.querySelectorAll("[data-eye]").forEach(button=>button.addEventListener("click",()=>{
    const input=byId(button.dataset.eye),show=input.type==="password";input.type=show?"text":"password";button.innerHTML=show?EYE_OPEN:EYE_OFF;button.setAttribute("aria-label",show?"Ocultar senha":"Mostrar senha");
  }));
  function updatePasswordRules(){const rules=passwordRuleStatus(byId("forceNewPassword").value);overlay.querySelectorAll("[data-password-rule]").forEach(item=>item.classList.toggle("ok",!!rules[item.dataset.passwordRule]));return Object.values(rules).every(Boolean);}
  function match(){updatePasswordRules();const a=byId("forceNewPassword").value,b=byId("forceConfirmPassword").value,box=byId("forcePasswordMatch");if(!a&&!b){box.style.display="none";return;}box.style.display="block";if(a===b){box.textContent="✓ As senhas coincidem.";box.classList.add("ok");}else{box.textContent="As senhas não coincidem.";box.classList.remove("ok");}}
  byId("forceNewPassword").addEventListener("input",match);byId("forceConfirmPassword").addEventListener("input",match);
  function clearStatus(){const status=byId("forcePasswordStatus");status.classList.remove("loading","success");status.textContent="";}
  function setStatus(state,message){const status=byId("forcePasswordStatus");status.classList.remove("loading","success");status.textContent=message;status.classList.add(state);}
  function hide(onClosed){
    if(successTimer){clearTimeout(successTimer);successTimer=null;}
    if(transitionTimer){clearTimeout(transitionTimer);transitionTimer=null;}
    overlay.classList.remove("is-open");
    transitionTimer=setTimeout(()=>{
      transitionTimer=null;overlay.style.display="none";busy=false;afterSave=null;
      byId("forceCurrentPassword").value="";byId("forceNewPassword").value="";byId("forceConfirmPassword").value="";
      byId("forcePasswordError").style.display="none";byId("forcePasswordMatch").style.display="none";clearStatus();
      byId("forcePasswordSubmit").disabled=false;byId("forcePasswordSubmit").textContent="CONFIRMAR";
      byId("forcePasswordExit").disabled=false;byId("forcePasswordExit").textContent=forced?"SAIR":"CANCELAR";
      if(typeof onClosed==="function")onClosed();
    },260);
  }
  async function logout(){
    const btn=byId("forcePasswordExit");
    const isMasterUnit=!!(window.APP_AUTH_USER&&window.APP_AUTH_USER.masterUnitSession);
    const configuredFront=window.APP_CONFIG&&window.APP_CONFIG.front;
    const front=isMasterUnit?"master_unit":
      (["units","admin","chat_admin"].includes(configuredFront)?configuredFront:(window.APP_CHAT_ADMIN_ONLY?"chat_admin":"units"));
    const route=front==="chat_admin"?"/chat/":front==="admin"?"/admin/":"/login/";
    const destination=window.APP_PATHS&&typeof window.APP_PATHS.route==="function"
      ?window.APP_PATHS.route(route)
      :route;
    const shouldLogoutChat=!isMasterUnit&&(front==="units"||front==="chat_admin"||
      (front==="admin"&&window.APP_AUTH_USER&&window.APP_AUTH_USER.role==="super_admin"));
    const chatFront=front==="admin"?"chat_admin":front;
    btn.disabled=true;btn.textContent="SAINDO...";
    byId("forcePasswordError").style.display="none";
    try{
      if(!window.APP_SESSION||typeof window.APP_SESSION.logoutApplication!=="function"){
        throw new Error("O serviço de encerramento de sessão não foi carregado.");
      }
      if(shouldLogoutChat&&typeof window.APP_SESSION.logoutChat==="function"){
        await window.APP_SESSION.logoutChat(chatFront);
      }
      await window.APP_SESSION.logoutApplication(front);
      window.location.replace(destination);
    }catch(error){
      btn.disabled=false;btn.textContent="SAIR";
      byId("forcePasswordError").textContent=error&&error.message?error.message:"Não foi possível encerrar a sessão. Tente novamente."; 
      byId("forcePasswordError").style.display="block";
    }
  }
  byId("forcePasswordExit").addEventListener("click",()=>{if(forced)logout();else hide();});
  byId("forcePasswordCard").addEventListener("submit",event=>{
    event.preventDefault();if(busy)return;
    const current=forced?"":byId("forceCurrentPassword").value,next=byId("forceNewPassword").value,confirm=byId("forceConfirmPassword").value,err=byId("forcePasswordError"),btn=byId("forcePasswordSubmit"),cancel=byId("forcePasswordExit");
    if(!forced&&!current){err.textContent="Informe sua senha atual.";err.style.display="block";return;}
    if(!forced&&next===current){err.textContent="A nova senha deve ser diferente da senha atual.";err.style.display="block";return;}
    const policyError=passwordPolicyError(next);if(policyError){err.textContent=policyError;err.style.display="block";return;}
    if(next!==confirm){err.textContent="A confirmação não corresponde à nova senha.";err.style.display="block";return;}
    busy=true;btn.disabled=true;btn.textContent="SALVANDO...";cancel.disabled=true;err.style.display="none";
    setStatus("loading","Alteração sendo realizada...");
    google.script.run.withSuccessHandler(result=>{
      if(result&&result.success){
        btn.textContent="CONCLUÍDO";
        setStatus("success","Senha alterada com sucesso.");
        const onComplete=afterSave;afterSave=null;
        successTimer=setTimeout(()=>{
          successTimer=null;
          // Prepare the authenticated destination while this mandatory-password
          // overlay still covers the login screen.
          if(typeof onComplete==="function"){
            try{onComplete();}catch(error){console.error("[AUTH] Falha ao concluir a troca obrigatória de senha:",error);}
          }
          hide();
        },2000);
      }else{
        busy=false;btn.disabled=false;btn.textContent="CONFIRMAR";cancel.disabled=false;clearStatus();
        err.textContent=result&&result.error?result.error:"Não foi possível atualizar a senha.";err.style.display="block";
      }
    }).withFailureHandler(error=>{
      busy=false;btn.disabled=false;btn.textContent="CONFIRMAR";cancel.disabled=false;clearStatus();
      err.textContent=error&&error.message?error.message:"Falha de comunicação.";err.style.display="block";
    }).changePassword(current,next);
  });
  function open(isForced,onComplete){
    if(successTimer){clearTimeout(successTimer);successTimer=null;}
    if(transitionTimer){clearTimeout(transitionTimer);transitionTimer=null;}
    busy=false;forced=!!isForced;afterSave=onComplete||null;
    byId("forceCurrentPassword").value="";byId("forceNewPassword").value="";byId("forceConfirmPassword").value="";
    byId("forcePasswordTitle").textContent=forced?"ATUALIZAÇÃO OBRIGATÓRIA DE SENHA":"ALTERAR MINHA SENHA";
    byId("forcePasswordDescription").textContent=forced?"Você precisa criar uma nova senha para continuar utilizando o sistema.":"Informe sua senha atual e escolha uma nova senha.";
    byId("forceCurrentWrap").style.display=forced?"none":"block";
    byId("forcePasswordExit").disabled=false;byId("forcePasswordExit").textContent=forced?"SAIR":"CANCELAR";
    byId("forcePasswordSubmit").disabled=false;byId("forcePasswordSubmit").textContent="CONFIRMAR";
    byId("forcePasswordError").style.display="none";byId("forcePasswordMatch").style.display="none";clearStatus();updatePasswordRules();
    overlay.style.display="flex";
    const reveal=()=>overlay.classList.add("is-open");
    if(typeof requestAnimationFrame==="function")requestAnimationFrame(reveal);else setTimeout(reveal,0);
    setTimeout(()=>byId(forced?"forceNewPassword":"forceCurrentPassword").focus(),50);
  }
  function attachSelfService(){
    if(window.APP_AUTH_USER&&window.APP_AUTH_USER.masterUnitSession){
      const button=byId("passwordSelfService");if(button)button.remove();
      return false;
    }
    const logout=byId("btnSair")||document.querySelector(".auth-nav-logout")||document.querySelector(".auth-page-logout");
    if(!logout||!logout.parentElement)return false;
    let stack=byId("passwordSelfServiceStack");
    if(!stack){stack=document.createElement("div");stack.id="passwordSelfServiceStack";}
    const currentParent=logout.parentElement;
    const hostParent=currentParent===stack?stack.parentElement:currentParent;
    if(!hostParent)return false;
    if(stack.parentElement!==hostParent)hostParent.insertBefore(stack,currentParent===hostParent?logout:null);
    let btn=byId("passwordSelfService");
    if(!btn){
      btn=document.createElement("button");btn.id="passwordSelfService";btn.type="button";
      btn.textContent="🔒 ALTERAR SENHA";btn.addEventListener("click",()=>open(false));
    }
    // Nas barras superiores, "Alterar senha" vem antes e "Sair" permanece na extremidade.
    if(btn.parentElement!==stack)stack.appendChild(btn);
    if(logout.parentElement!==stack||stack.lastElementChild!==logout)stack.appendChild(logout);
    return true;
  }
  window.APP_PASSWORD={requireChange(_user,onComplete){open(true,onComplete);},openChange(_user,onComplete){open(false,onComplete);},attachSelfService};
})();