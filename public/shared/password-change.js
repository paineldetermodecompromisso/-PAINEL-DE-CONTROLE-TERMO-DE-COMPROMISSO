(function () {
  const style=document.createElement("style");
  style.textContent="#forcePasswordOverlay{position:fixed;inset:0;z-index:25000;display:none;align-items:center;justify-content:center;padding:24px;background:rgba(8,32,60,.72);backdrop-filter:blur(5px);font-family:Inter,'Segoe UI',sans-serif}#forcePasswordCard{width:min(460px,94vw);background:linear-gradient(145deg,#fff 0%,#f3f8fe 100%);border-radius:20px;padding:30px;box-shadow:0 25px 60px rgba(0,0,0,.3);text-align:left}#forcePasswordCard h2{font-size:19px;color:#12304f;margin:0 0 8px;text-align:center}#forcePasswordCard p{font-size:12px;line-height:1.5;color:#667085;margin:0 0 18px;text-align:center}#forcePasswordCard label{display:block;font-size:11px;font-weight:700;color:#344054;margin:12px 0 6px;text-transform:uppercase}#forcePasswordCard input{width:100%;height:42px;border:1px solid #ccd8e5;border-radius:9px;padding:0 12px;box-sizing:border-box;font-size:14px}#forcePasswordCard button{width:100%;height:44px;margin-top:18px;border:0;border-radius:9px;background:linear-gradient(135deg,#1f6fd0,#0b3a6e);color:white;font-weight:800;cursor:pointer}#forcePasswordError{display:none;margin-top:12px;padding:10px;border-radius:8px;background:#fff0f0;color:#b42318;font-size:12px}#forcePasswordHint{font-size:10px;color:#667085;margin:8px 0 0;text-align:left}.force-password-control{display:flex;align-items:stretch}.force-password-control input{flex:1;min-width:0;border-radius:9px 0 0 9px!important}.force-password-eye{width:48px;border:1px solid #ccd8e5;border-left:0;border-radius:0 9px 9px 0;background:#f8fafc;color:#164875;cursor:pointer;font-size:16px}.force-password-match{display:none;margin-top:6px;color:#b42318;font-size:11px;font-weight:700}.force-password-match.ok{color:#15803d}";
  document.head.appendChild(style);
  const overlay=document.createElement("div");overlay.id="forcePasswordOverlay";
  overlay.innerHTML='<form id="forcePasswordCard" autocomplete="off"><div style="text-align:center;font-size:30px;margin-bottom:10px">🔐</div><h2>ATUALIZAÇÃO OBRIGATÓRIA DE SENHA</h2><p>Por segurança, defina uma senha individual antes de acessar o sistema.</p><label for="forceCurrentPassword">Senha provisória atual</label><div class="force-password-control"><input id="forceCurrentPassword" type="password" autocomplete="current-password" required><button class="force-password-eye" type="button" data-eye="forceCurrentPassword">👁</button></div><label for="forceNewPassword">Nova senha</label><div class="force-password-control"><input id="forceNewPassword" type="password" autocomplete="new-password" minlength="8" required><button class="force-password-eye" type="button" data-eye="forceNewPassword">👁</button></div><label for="forceConfirmPassword">Confirme a nova senha</label><div class="force-password-control"><input id="forceConfirmPassword" type="password" autocomplete="new-password" minlength="8" required><button class="force-password-eye" type="button" data-eye="forceConfirmPassword">👁</button></div><div id="forcePasswordMatch" class="force-password-match" aria-live="polite"></div><div id="forcePasswordHint">Use pelo menos 8 caracteres. Evite reutilizar senhas de outros serviços.</div><div id="forcePasswordError" role="alert"></div><button id="forcePasswordSubmit" type="submit">SALVAR NOVA SENHA</button></form>';
  document.body.appendChild(overlay);let busy=false;
  overlay.querySelectorAll("[data-eye]").forEach(button=>button.addEventListener("click",()=>{
    const input=document.getElementById(button.dataset.eye);
    const show=input.type==="password";
    input.type=show?"text":"password";
    button.textContent=show?"🙈":"👁";
  }));
  function updatePasswordMatch(){
    const next=document.getElementById("forceNewPassword").value;
    const confirm=document.getElementById("forceConfirmPassword").value;
    const box=document.getElementById("forcePasswordMatch");
    if(!next&&!confirm){box.style.display="none";return false;}
    box.style.display="block";
    if(next===confirm){box.textContent="✓ As senhas coincidem.";box.classList.add("ok");return true;}
    box.textContent="As senhas não coincidem.";box.classList.remove("ok");return false;
  }
  document.getElementById("forceNewPassword").addEventListener("input",updatePasswordMatch);
  document.getElementById("forceConfirmPassword").addEventListener("input",updatePasswordMatch);
  window.APP_PASSWORD={requireChange(_user,onComplete){
    overlay.style.display="flex";const form=document.getElementById("forcePasswordCard");
    form.onsubmit=event=>{event.preventDefault();if(busy)return;
      const current=document.getElementById("forceCurrentPassword").value,next=document.getElementById("forceNewPassword").value,confirm=document.getElementById("forceConfirmPassword").value,err=document.getElementById("forcePasswordError"),btn=document.getElementById("forcePasswordSubmit");
      if(next.length<8){err.textContent="A nova senha precisa ter pelo menos 8 caracteres.";err.style.display="block";return;}
      if(next!==confirm){err.textContent="A confirmação não corresponde à nova senha.";err.style.display="block";return;}
      busy=true;btn.disabled=true;btn.textContent="SALVANDO...";err.style.display="none";
      google.script.run.withSuccessHandler(result=>{busy=false;btn.disabled=false;btn.textContent="SALVAR NOVA SENHA";if(result&&result.success){overlay.style.display="none";document.getElementById("forceCurrentPassword").value="";document.getElementById("forceNewPassword").value="";document.getElementById("forceConfirmPassword").value="";if(typeof onComplete==="function")onComplete();}else{err.textContent=result&&result.error?result.error:"Não foi possível atualizar a senha.";err.style.display="block";}}).withFailureHandler(error=>{busy=false;btn.disabled=false;btn.textContent="SALVAR NOVA SENHA";err.textContent=error&&error.message?error.message:"Falha de comunicação.";err.style.display="block";}).changePassword(current,next);
    };
    setTimeout(()=>document.getElementById("forceCurrentPassword").focus(),50);
  }};
})();