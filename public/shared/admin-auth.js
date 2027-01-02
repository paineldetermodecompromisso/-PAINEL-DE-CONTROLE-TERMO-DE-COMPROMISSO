(function () {
  // Evita mostrar o dashboard antes de confirmar a sessão administrativa.
  document.documentElement.classList.add("admin-auth-pending");
  const EYE_OPEN = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>';
  const EYE_OFF = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z"/><path d="m3 3 18 18"/></svg>';
  const style = document.createElement("style");
  style.textContent =
    "#adminAuthOverlay{position:fixed;inset:0;z-index:20000;display:none;align-items:center;justify-content:center;padding:24px;background:linear-gradient(135deg,#1c4774 0%,#597ba6 55%,#1b3e66 100%);font-family:Inter,'Segoe UI',sans-serif}" +
    "#adminAuthCard{width:min(440px,94vw);background:#fff;border-radius:18px;padding:34px;box-shadow:0 22px 60px rgba(0,0,0,.28);text-align:center}" +
    "#adminAuthCard h1{font-size:22px;color:#183657;margin:0 0 8px;font-weight:800}" +
    "#adminAuthCard p{color:#667085;font-size:13px;line-height:1.5;margin:0 0 24px}" +
    "#adminAuthCard label{display:block;text-align:left;font-size:11px;font-weight:700;color:#344054;margin:14px 0 6px;text-transform:uppercase}" +
    "#adminAuthCard input,#adminAuthCard select{width:100%;height:44px;border:1px solid #d0d5dd;border-radius:9px;padding:0 12px;font-size:14px;box-sizing:border-box;background:#fff;color:#1d2939}" +
    "#adminAuthSubmit{width:100%;height:46px;margin-top:22px;border:0;border-radius:9px;background:linear-gradient(135deg,#1f6fd0 0%,#0b3a6e 100%);color:#fff;font-weight:800;font-size:14px;cursor:pointer}" +
    "#adminAuthError{display:none;position:relative;margin-top:14px;padding:13px 14px 13px 42px;border:1px solid #fca5a5;border-radius:11px;background:linear-gradient(135deg,#fff1f2 0%,#fee2e2 100%);color:#991b1b;box-shadow:0 8px 20px rgba(185,28,28,.13);font-size:12px;font-weight:800;line-height:1.45;text-align:left;opacity:0;transform:translateY(8px);transition:opacity .42s ease,transform .48s cubic-bezier(.16,1,.3,1)}" +
    "#adminAuthError:before{content:'!';position:absolute;left:13px;top:50%;display:grid;place-items:center;width:21px;height:21px;border-radius:50%;background:#dc2626;color:#fff;font-size:14px;font-weight:900;line-height:1;transform:translateY(-50%)}" +
    "#adminAuthError.visivel{opacity:1;transform:translateY(0)}#adminAuthError.saindo{opacity:0;transform:translateY(-5px);pointer-events:none}" +
    "#adminAuthFoot{margin-top:20px!important;margin-bottom:0!important;font-size:10px!important}" +
    "#adminAuthBack{display:inline-flex;align-items:center;justify-content:center;gap:10px;width:100%;min-height:46px;margin-top:12px;padding:0 18px;box-sizing:border-box;border:1px solid rgba(255,255,255,.24);border-radius:11px;background:linear-gradient(135deg,#2c72bf 0%,#164f8a 48%,#10365f 100%);color:#fff;font-family:inherit;font-size:13px;font-weight:800;letter-spacing:.55px;line-height:1;cursor:pointer;box-shadow:0 7px 16px rgba(16,54,95,.22),inset 0 1px 0 rgba(255,255,255,.2);transition:transform .18s ease,box-shadow .18s ease,filter .18s ease}" +
    "#adminAuthBack svg{width:17px;height:17px;flex:0 0 17px;display:block;transition:transform .18s ease}" +
    "#adminAuthBack:hover{filter:brightness(1.09);transform:translateY(-1px);box-shadow:0 10px 20px rgba(16,54,95,.28),inset 0 1px 0 rgba(255,255,255,.24)}" +
    "#adminAuthBack:hover svg{transform:translateX(-2px)}" +
    "#adminAuthBack:active{transform:translateY(0);filter:brightness(.97);box-shadow:0 3px 8px rgba(16,54,95,.2)}" +
    "#adminAuthBack:focus-visible{outline:3px solid rgba(59,130,246,.35);outline-offset:3px}" +
    "@media(prefers-reduced-motion:reduce){#adminAuthBack,#adminAuthBack svg{transition:none}}" +
    ".auth-nav-button{display:none;align-items:center;justify-content:center;gap:6px;padding:7px 14px;border:1px solid rgba(255,255,255,.3);border-radius:10px;background:rgba(255,255,255,.12);color:#fff;font-family:Inter,'Segoe UI',sans-serif;font-size:11px;font-weight:800;letter-spacing:.2px;white-space:nowrap;text-transform:uppercase;cursor:pointer;transition:background .2s ease,transform .2s ease,box-shadow .2s ease}" +
    ".auth-nav-button:hover{background:rgba(255,255,255,.24);transform:translateY(-1px)}" +
    ".auth-nav-users{background:rgba(37,99,235,.28);border-color:rgba(191,219,254,.55)}" +
    ".auth-nav-users:hover{background:rgba(37,99,235,.48)}" +
    ".auth-nav-logout,.auth-page-logout{min-height:40px;padding:0 17px;border:1px solid #fecaca;border-radius:11px;background:linear-gradient(135deg,#ef4444 0%,#b91c1c 100%);color:#fff!important;font-weight:850;letter-spacing:.4px;box-shadow:0 5px 14px rgba(185,28,28,.2),inset 0 1px 0 rgba(255,255,255,.18);transition:transform .2s ease,box-shadow .2s ease,filter .2s ease}" +
    ".auth-nav-logout:hover,.auth-page-logout:hover{background:linear-gradient(135deg,#f05252 0%,#c52222 100%);color:#fff!important;transform:translateY(-1px);box-shadow:0 8px 18px rgba(185,28,28,.27)}" +
    ".auth-nav-logout:active,.auth-page-logout:active{transform:translateY(0);filter:brightness(.96)}" +
    ".auth-nav-logout:focus-visible,.auth-page-logout:focus-visible{outline:3px solid rgba(239,68,68,.3);outline-offset:3px}" +
    ".auth-page-actions{display:flex;align-items:center;justify-content:flex-end;gap:8px;margin-left:auto;flex-wrap:wrap}" +
    ".auth-page-logout{margin:0}" +
    "@media(prefers-reduced-motion:reduce){.auth-nav-logout,.auth-page-logout{transition:none}}" +
    "#adminAuthCard .admin-password-control{display:flex;align-items:stretch;gap:0}" +
    "#adminAuthCard .admin-password-control input{flex:1;min-width:0;border-radius:9px 0 0 9px}" +
    "#adminAuthCard .admin-password-eye{width:46px;display:flex;align-items:center;justify-content:center;padding:0;border:1px solid #d0d5dd;border-left:0;border-radius:0 9px 9px 0;background:#f8fafc;color:#164875;cursor:pointer}" +
    "#adminAuthCard .admin-password-eye svg{width:20px;height:20px;display:block}" +
    "@media(max-width:700px){.top-bar-info-bloco .auth-nav-button{padding:7px 10px;font-size:10px}.top-bar-info-bloco{justify-content:center}.auth-page-actions{width:100%;margin-left:0;justify-content:flex-start}}";
  style.textContent += "#adminAuthCard{width:min(470px,94vw);max-height:calc(100dvh - 32px);overflow:auto;padding:clamp(24px,5vw,38px);border:1px solid rgba(255,255,255,.65);box-shadow:0 28px 80px rgba(3,22,43,.38)}#adminAuthOverlay{padding:16px;overflow-y:auto}#adminAuthCard .admin-auth-brand{width:auto;height:auto;max-width:96px;max-height:96px;aspect-ratio:auto;object-fit:contain;object-position:center;margin:0 auto 16px;border-radius:22px;display:block;object-fit:contain;user-select:none;-webkit-user-select:none;-webkit-user-drag:none;pointer-events:none;filter:drop-shadow(0 4px 8px rgba(3,22,43,.16))}#adminAuthCard .admin-auth-remember{display:flex;gap:10px;margin:7px 0 12px;text-align:left}#adminAuthCard .admin-auth-profile-note{margin:8px 0 12px!important;text-align:left;color:#667085!important;font-size:11px!important;line-height:1.4!important}#adminAuthCard .admin-auth-remember label{display:flex;align-items:center;gap:9px;margin:0;text-transform:none;font-size:12px;letter-spacing:0;cursor:pointer}#adminAuthCard .admin-auth-remember input{width:16px;height:16px;accent-color:#1f6fd0;margin:0;padding:0}#adminAuthCard #adminAuthSubmit{transition:transform .2s,box-shadow .2s}#adminAuthCard #adminAuthSubmit:hover{transform:translateY(-1px);box-shadow:0 8px 18px rgba(11,58,110,.24)}@media(max-width:520px){#adminAuthOverlay{align-items:flex-start;padding:12px}#adminAuthCard{width:100%;margin:auto 0;border-radius:16px;padding:24px 20px}#adminAuthCard h1{font-size:19px}#adminAuthCard p{font-size:12px;margin-bottom:18px}}";
  style.textContent += "html.admin-auth-pending body>*:not(#adminAuthOverlay):not(#forcePasswordOverlay){visibility:hidden!important}";
  style.textContent += "#adminAuthCard .admin-auth-fixed-profile{width:100%;min-height:44px;display:flex;align-items:center;justify-content:center;box-sizing:border-box;margin:14px 0 0;padding:11px 12px;border:1px solid #d0d5dd;border-radius:9px;background:#f8fafc;color:#183657;text-align:center;font-size:13px;font-weight:800;letter-spacing:.25px}";
  style.textContent += [
    ".admin-idle-timer{display:inline-flex;align-items:center;justify-content:center;gap:7px;min-height:38px;padding:0 12px;border:1px solid #c7d8eb;border-radius:10px;background:linear-gradient(135deg,#edf5ff,#dceafb);color:#164875;font:800 10px/1 Inter,'Segoe UI',sans-serif;white-space:nowrap;box-sizing:border-box}",
    ".admin-idle-timer__icon{font-size:16px;line-height:1}",
    ".admin-idle-timer__label{font-size:9px;letter-spacing:.45px;text-transform:uppercase}",
    ".admin-idle-timer__value{min-width:42px;font-size:13px;font-variant-numeric:tabular-nums;text-align:center}",
    ".top-bar-info-bloco .admin-idle-timer{min-height:40px;border-color:rgba(255,255,255,.25);background:rgba(255,255,255,.14);color:#fff}",
    ".admin-idle-timer.is-warning{border-color:#f2c078;background:#fff4df;color:#9a4c08}",
    ".top-bar-info-bloco .admin-idle-timer.is-warning{border-color:rgba(255,204,128,.75);background:rgba(180,83,9,.28);color:#fff4df}",
    ".admin-idle-timer.is-expired{border-color:#fca5a5;background:#fff0f0;color:#b42318}",
    "@media(max-width:700px){.admin-idle-timer{min-height:36px;padding:0 9px;gap:5px}.admin-idle-timer__label{font-size:8px}}"
  ].join("");
  document.head.appendChild(style);

  const isSmoothAuthRoute = window.location.pathname === "/admin/" || window.location.pathname === "/admin" || window.location.pathname === "/chat/" || window.location.pathname === "/chat";
  if (isSmoothAuthRoute) {
    const dashboardEntryStyle = document.createElement("style");
    dashboardEntryStyle.textContent = [
      ".page { opacity: 1; transform: translate3d(0,0,0) scale(1); filter: blur(0);",
      "  transition: opacity 1.65s cubic-bezier(.22,1,.36,1), transform 1.8s cubic-bezier(.22,1,.36,1), filter 1.65s cubic-bezier(.22,1,.36,1);",
      "  will-change: opacity, transform, filter;",
      "}",
      "html.admin-auth-pending .page, html.admin-auth-revealing .page {",
      "  opacity: 0; transform: translate3d(0,28px,0) scale(.99); filter: blur(6px);",
      "}",
      "#adminAuthOverlay { opacity: 1; transform: translateY(0); transition: opacity 1.25s ease, transform 1.25s ease; }",
      "#adminAuthOverlay.admin-auth-closing { opacity: 0; transform: translateY(-6px); pointer-events: none; }",
      "#adminAuthSuccessNotice { display: flex; align-items: center; justify-content: center; gap: 10px;",
      "  width: 100%; margin: 14px 0 0; padding: 14px 16px; box-sizing: border-box;",
      "  border: 1px solid #4ade80; border-radius: 12px; background: linear-gradient(135deg,#f0fdf4 0%,#dcfce7 100%); color: #166534;",
      "  box-shadow: 0 9px 24px rgba(21,128,61,.17); font: 800 13px/1.45 Inter, 'Segoe UI', sans-serif; text-align: center;",
      "  opacity: 0; transform: translateY(8px); transition: opacity .42s ease, transform .45s cubic-bezier(.16,1,.3,1);",
      "}",
      "#adminAuthSuccessNotice.visivel { opacity: 1; transform: translateY(0); }",
      "#adminAuthSuccessNotice.saindo { opacity: 0; transform: translateY(-5px); }",
      "#adminAuthError, #adminAuthSuccessNotice { will-change: opacity, transform; }",
      "@media (prefers-reduced-motion: reduce) { #adminAuthError, #adminAuthSuccessNotice { transition: none !important; will-change: auto; } }",
      "#adminAuthSuccessNotice .admin-auth-success-icon { display: grid; place-items: center; flex: 0 0 22px;",
      "  width: 22px; height: 22px; border-radius: 50%; background: #15803d; color: #fff; font-size: 14px; line-height: 1;",
      "}",
      "@media (max-width: 520px) { #adminAuthSuccessNotice { padding: 11px 12px; font-size: 11px; } }",
      "@media (prefers-reduced-motion: reduce) { .page, #adminAuthOverlay, #adminAuthSuccessNotice { transition: none !important; } .page { will-change: auto; } }"
    ].join("\n");
    document.head.appendChild(dashboardEntryStyle);
  }

  function showChatLoginSuccessNotice() {
    if (!isSmoothAuthRoute) return Promise.resolve();
    const card = document.getElementById("adminAuthCard");
    if (!card) return Promise.resolve();

    let notice = document.getElementById("adminAuthSuccessNotice");
    if (!notice) {
      notice = document.createElement("div");
      notice.id = "adminAuthSuccessNotice";
      notice.setAttribute("role", "status");
      notice.setAttribute("aria-live", "polite");
      notice.setAttribute("aria-atomic", "true");

      const icon = document.createElement("span");
      icon.className = "admin-auth-success-icon";
      icon.setAttribute("aria-hidden", "true");
      icon.textContent = "✓";

      const message = document.createElement("span");
      message.textContent = "Acesso confirmado com sucesso!";
      notice.append(icon, message);

      const footer = card.querySelector("#adminAuthFoot");
      if (footer && footer.parentNode) footer.parentNode.insertBefore(notice, footer);
      else card.appendChild(notice);
    }

    notice.classList.remove("saindo");
    return new Promise(resolve => {
      window.requestAnimationFrame(() => {
        notice.classList.add("visivel");
        window.setTimeout(() => {
          notice.classList.add("saindo");
          window.setTimeout(() => {
            notice.classList.remove("visivel", "saindo");
            notice.remove();
            resolve();
          }, 450);
        }, 2000);
      });
    });
  }

  function revealAdminDashboard(immediate = false) {
    if (!isSmoothAuthRoute) {
      document.documentElement.classList.remove("admin-auth-pending");
      overlay.style.display = "none";
      return;
    }

    const root = document.documentElement;
    if (immediate) {
      // The mandatory password dialog still covers this layer.
      root.classList.remove("admin-auth-pending", "admin-auth-revealing");
      overlay.classList.remove("admin-auth-closing");
      overlay.style.display = "none";
      return;
    }

    const closeLoginScreen = overlay.style.display === "flex";
    root.classList.add("admin-auth-revealing");

    window.requestAnimationFrame(() => {
      root.classList.remove("admin-auth-pending");
      window.requestAnimationFrame(() => {
        root.classList.remove("admin-auth-revealing");
        if (closeLoginScreen) {
          overlay.classList.add("admin-auth-closing");
          window.setTimeout(() => {
            overlay.style.display = "none";
            overlay.classList.remove("admin-auth-closing");
          }, 1300);
        }
      });
    });
  }

  const overlay = document.createElement("div");
  overlay.id = "adminAuthOverlay";
  overlay.innerHTML = '<form id="adminAuthCard" autocomplete="off"><img class="admin-auth-brand" src="https://logo-seap.vercel.app/logo.png" alt="Brasão do Sistema Penitenciário do Maranhão" draggable="false"><h1>CONTROLE GERAL</h1><p>Acesso restrito aos perfis autorizados do Controle Geral.</p><label for="adminAuthAccount">PERFIL / UNIDADE</label><select id="adminAuthAccount" required disabled><option value="">Carregando perfis disponíveis...</option></select><p id="adminAuthProfileRememberNote" class="admin-auth-profile-note">O último perfil selecionado será lembrado neste dispositivo.</p><label for="adminAuthPassword">Senha</label><div class="admin-password-control"><input id="adminAuthPassword" type="password" autocomplete="off" required><button class="admin-password-eye" type="button" id="toggleAdminPassword" aria-label="Mostrar senha" aria-pressed="false"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z"/><path d="m3 3 18 18"/></svg></button></div><div class="admin-auth-remember"><label><input type="checkbox" id="adminRememberPassword"> <span>Salvar senha neste dispositivo</span></label></div><button id="adminAuthSubmit" type="submit">ACESSAR PAINEL</button><button id="adminAuthBack" type="button"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5"/><path d="m12 19-7-7 7-7"/></svg><span>VOLTAR</span></button><div id="adminAuthError" role="alert"></div><p id="adminAuthFoot">SEAP · MARANHÃO · SESSÃO SEGURA</p></form>';
  document.body.appendChild(overlay);
  if (window.APP_CHAT_ADMIN_ONLY) {
    overlay.querySelector("h1").textContent = "CENTRAL DO CHAT GERAL";
    overlay.querySelector("p").textContent = "Acesso exclusivo à conta administradora master.";
    const profileLabel = overlay.querySelector('label[for="adminAuthAccount"]');
    const accountSelect = overlay.querySelector("#adminAuthAccount");
    const profileRememberNote = overlay.querySelector("#adminAuthProfileRememberNote");
    const fixedProfile = document.createElement("div");
    fixedProfile.className = "admin-auth-fixed-profile";
    fixedProfile.textContent = "ADMINISTRADOR MASTER — YURI CRUZ";
    if (profileLabel) profileLabel.replaceWith(fixedProfile);
    if (accountSelect) {
      accountSelect.hidden = true;
      accountSelect.removeAttribute("required");
    }
    if (profileRememberNote) profileRememberNote.style.display = "none";
  }
  const backButton = document.getElementById("adminAuthBack");
  if (backButton) {
    if (window.APP_CHAT_ADMIN_ONLY) backButton.style.display = "none";
    else backButton.addEventListener("click", () => window.location.assign(window.APP_PATHS && typeof window.APP_PATHS.route === "function" ? window.APP_PATHS.route("/login/") : "/login/"));
  }

  const usersLink = document.createElement("button");
  usersLink.type = "button";
  usersLink.className = "auth-nav-button auth-nav-users";
  usersLink.textContent = "👤 USUÁRIOS";
  usersLink.title = "Administrar usuários";

  const logout = document.createElement("button");
  logout.type = "button";
  logout.className = "auth-nav-button auth-nav-logout";
  logout.textContent = "🚪 SAIR";
  logout.title = "Encerrar sessão";

  const chatLink = document.createElement("button");
  chatLink.type = "button";
  chatLink.className = "auth-nav-button auth-nav-chat";
  chatLink.textContent = "💬 CENTRAL DO CHAT";
  chatLink.title = "Abrir a Central do Chat em outra página";


  const ADMIN_ACCOUNT_KEY = "painel_tc_admin_perfil_unidade_v1";
  const ADMIN_PASSWORD_KEY = "painel_tc_admin_senha_v1";
  const ADMIN_REMEMBER_ACCOUNT_KEY = "painel_tc_admin_lembrar_perfil_unidade_v1";
  const ADMIN_REMEMBER_PASSWORD_KEY = "painel_tc_admin_lembrar_senha_v1";
  const adminAccountSelect = document.getElementById("adminAuthAccount");
  const adminPasswordInput = document.getElementById("adminAuthPassword");
  const rememberPasswordCheckbox = document.getElementById("adminRememberPassword");

  function displayAdminAccountLabel(label) {
    return String(label || "").replace(/\s*\(\d+\s+UNIDADES?\)\s*$/i, "");
  }

  function persistRememberedAccount() {
    // A Central do Chat compartilha a origem com o Controle Geral.
    // O login do Chat não pode apagar a preferência de perfil administrativo.
    if (window.APP_CHAT_ADMIN_ONLY) return;
    try {
      const selectedAccount=String(adminAccountSelect.value||"");
      if(selectedAccount) {
        localStorage.setItem(ADMIN_ACCOUNT_KEY,selectedAccount);
        localStorage.removeItem(ADMIN_REMEMBER_ACCOUNT_KEY);
      }
    } catch (_) {}
  }

  function persistRememberedPassword() {
    try {
      if (rememberPasswordCheckbox.checked) {
        const value=adminPasswordInput.value;
        if(value) localStorage.setItem(ADMIN_PASSWORD_KEY,value);
        else localStorage.removeItem(ADMIN_PASSWORD_KEY);
        localStorage.setItem(ADMIN_REMEMBER_PASSWORD_KEY,"1");
      } else {
        localStorage.removeItem(ADMIN_REMEMBER_PASSWORD_KEY);
        localStorage.removeItem(ADMIN_PASSWORD_KEY);
      }
    } catch (_) {}
  }

  function restoreAdminCredentials() {
    try {
      // Remove any username saved by the previous login model.
      localStorage.removeItem("painel_tc_admin_usuario_v1");
      localStorage.removeItem("painel_tc_admin_lembrar_usuario_v1");
      const savedPassword=localStorage.getItem(ADMIN_PASSWORD_KEY)||"";
      // A preferência do Controle Geral é compartilhada pela origem.
      // Só a própria tela administrativa limpa a antiga chave de compatibilidade.
      if (!window.APP_CHAT_ADMIN_ONLY) {
        localStorage.removeItem(ADMIN_REMEMBER_ACCOUNT_KEY);
      }
      rememberPasswordCheckbox.checked=localStorage.getItem(ADMIN_REMEMBER_PASSWORD_KEY)==="1"||!!savedPassword;
      if(rememberPasswordCheckbox.checked&&savedPassword)adminPasswordInput.value=savedPassword;
    } catch (_) {}
  }

  function restoreRememberedAccount(options) {
    if(window.APP_CHAT_ADMIN_ONLY)return;
    try {
      const savedAccount=localStorage.getItem(ADMIN_ACCOUNT_KEY)||"";
      if(!savedAccount)return;
      // Uma lista temporariamente incompleta não deve apagar a preferência do dispositivo.
      // A seleção é restaurada automaticamente quando o perfil voltar a estar disponível.
      if(options.some(item=>String(item.key)===String(savedAccount))) {
        adminAccountSelect.value=savedAccount;
      }
    } catch (_) {}
  }

  function loadLoginAccounts() {
    adminAccountSelect.disabled=true;
    adminAccountSelect.innerHTML='<option value="">Carregando perfis disponíveis...</option>';
    google.script.run
      .withSuccessHandler(result=>{
        const options=result&&result.success&&Array.isArray(result.options)?result.options:[];
        if (window.APP_CHAT_ADMIN_ONLY) {
          const masterOptions=options.filter(item=>item.role==="super_admin"&&String(item.label||"").toLocaleUpperCase("pt-BR").includes("YURI CRUZ"));
          adminAccountSelect.innerHTML="";
          if (masterOptions.length!==1) {
            adminAccountSelect.disabled=true;
            setError("Não foi possível localizar a conta única ADMINISTRADOR MASTER — YURI CRUZ.");
            return;
          }
          const item=masterOptions[0];
          const option=document.createElement("option");
          option.value=item.key;
          option.textContent=displayAdminAccountLabel(item.label);
          option.dataset.role=item.role;
          option.dataset.unitCode=item.unitCode||"";
          option.dataset.userId=item.userId||"";
          adminAccountSelect.appendChild(option);
          adminAccountSelect.value=String(item.key);
          adminAccountSelect.disabled=true;
          return;
        }
        adminAccountSelect.innerHTML='<option value="">Selecione seu perfil...</option>';
        options.forEach(item=>{
          const option=document.createElement("option");
          option.value=item.key;
          option.textContent=displayAdminAccountLabel(item.label);
          option.dataset.role=item.role;
          option.dataset.unitCode=item.unitCode||"";
          option.dataset.userId=item.userId||"";
          adminAccountSelect.appendChild(option);
        });
        adminAccountSelect.disabled=options.length===0;
        restoreRememberedAccount(options);
        if(!options.length)setError("Não há perfis administrativos ativos disponíveis para acesso.");
        else adminAccountSelect.focus();
      })
      .withFailureHandler(error=>{
        adminAccountSelect.innerHTML='<option value="">Não foi possível carregar os perfis</option>';
        adminAccountSelect.disabled=true;
        setError(error&&error.message?error.message:"Falha ao carregar os perfis de acesso.");
      })
      .listarOpcoesLoginAdmin();
  }

  restoreAdminCredentials();
  rememberPasswordCheckbox.addEventListener("change",persistRememberedPassword);
  adminAccountSelect.addEventListener("change",persistRememberedAccount);
  adminPasswordInput.addEventListener("input",persistRememberedPassword);
  if(!window.APP_CHAT_ADMIN_ONLY){
    adminAccountSelect.addEventListener("input",persistRememberedAccount);
    window.addEventListener("pagehide",persistRememberedAccount);
    window.addEventListener("beforeunload",persistRememberedAccount);
  }

  let readyCallback = null;
  let loginStarted = false;

  let adminAuthErrorTimer = null;
  let adminAuthErrorExitTimer = null;

  function clearAdminAuthError() {
    if (adminAuthErrorTimer) clearTimeout(adminAuthErrorTimer);
    if (adminAuthErrorExitTimer) clearTimeout(adminAuthErrorExitTimer);
    adminAuthErrorTimer = null;
    adminAuthErrorExitTimer = null;
    const el = document.getElementById("adminAuthError");
    el.classList.remove("visivel", "saindo");
    el.style.display = "none";
    el.textContent = "";
  }

  function setError(message) {
    const el = document.getElementById("adminAuthError");
    if (adminAuthErrorTimer) clearTimeout(adminAuthErrorTimer);
    if (adminAuthErrorExitTimer) clearTimeout(adminAuthErrorExitTimer);
    adminAuthErrorTimer = null;
    adminAuthErrorExitTimer = null;
    el.classList.remove("visivel", "saindo");
    el.textContent = message;
    el.style.display = "block";
    void el.offsetWidth;
    window.requestAnimationFrame(() => el.classList.add("visivel"));
    adminAuthErrorTimer = window.setTimeout(() => {
      el.classList.add("saindo");
      adminAuthErrorExitTimer = window.setTimeout(() => {
        el.classList.remove("visivel", "saindo");
        el.style.display = "none";
        el.textContent = "";
        adminAuthErrorExitTimer = null;
      }, 450);
      adminAuthErrorTimer = null;
    }, 2000);
  }

  function showOverlay() {
    stopIdleSessionMonitor();
    if (isSmoothAuthRoute) {
      document.documentElement.classList.add("admin-auth-pending");
      overlay.classList.remove("admin-auth-closing");
      const previousNotice = document.getElementById("adminAuthSuccessNotice");
      if (previousNotice) previousNotice.remove();
    } else {
      document.documentElement.classList.remove("admin-auth-pending");
    }
    overlay.style.display = "flex";
    usersLink.style.display = "none";
    logout.style.display = "none";
    loadLoginAccounts();
  }

  function setAdminControlsVisible(canManage) {
    ["btnLimparCache", "btnProcessar"].forEach(id => {
      const button = document.getElementById(id);
      if (button) button.style.display = canManage ? "inline-flex" : "none";
    });
  }

  function ensureAdminIdleTimer() {
    if (idleTimerElement) return idleTimerElement;
    const timer = document.createElement("div");
    timer.id = "adminIdleTimer";
    timer.className = "admin-idle-timer";
    timer.setAttribute("role", "timer");
    timer.setAttribute("aria-live", "off");
    timer.innerHTML = '<span class="admin-idle-timer__icon" aria-hidden="true">◷</span><span class="admin-idle-timer__label">Inatividade</span><strong class="admin-idle-timer__value">--:--</strong>';
    idleTimerValue = timer.querySelector(".admin-idle-timer__value");
    idleTimerElement = timer;
    return timer;
  }

  function mountAdminIdleTimer() {
    if (!idleTimeoutMs) {
      removeAdminIdleTimer();
      return;
    }
    const timer = ensureAdminIdleTimer();
    const toolbar = document.querySelector(".top-bar-info-bloco");
    if (toolbar) {
      toolbar.insertBefore(timer, usersLink.parentNode === toolbar ? usersLink : null);
      return;
    }
    const pageHeader = document.querySelector(".header");
    const actions = pageHeader && (pageHeader.querySelector(".header-actions") || pageHeader.querySelector(".auth-page-actions"));
    if (actions) actions.insertBefore(timer, logout.parentNode === actions ? logout : null);
  }

  function updateAdminIdleTimer() {
    if (!idleTimerElement || !idleTimerValue || !idleTimeoutMs) return;
    const remainingMs = Math.max(0, idleTimeoutMs - (Date.now() - idleActivityAt));
    const remainingSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
    const minutes = Math.floor(remainingSeconds / 60);
    const seconds = remainingSeconds % 60;
    idleTimerValue.textContent = String(minutes).padStart(2, "0") + ":" + String(seconds).padStart(2, "0");
    idleTimerElement.classList.toggle("is-warning", remainingSeconds > 0 && remainingSeconds <= 60);
    idleTimerElement.classList.toggle("is-expired", remainingSeconds === 0);
    idleTimerElement.setAttribute("aria-label", "Tempo restante para encerramento por inatividade: " + minutes + " minutos e " + seconds + " segundos");
    idleTimerElement.title = "A sessão será encerrada após " + Math.round(idleTimeoutMs / 60000) + " minutos sem atividade.";
  }

  function removeAdminIdleTimer() {
    if (idleTimerElement && idleTimerElement.parentNode) idleTimerElement.parentNode.removeChild(idleTimerElement);
    idleTimerElement = null;
    idleTimerValue = null;
  }

  function placeHeaderActions(user) {
    const canManage = !!(user && ["super_admin", "admin"].includes(user.role));
    const canOpenChat = !!(user && user.role === "super_admin" && !window.APP_CHAT_ADMIN_ONLY);
    setAdminControlsVisible(canManage);

    const toolbar = document.querySelector(".top-bar-info-bloco");
    if (toolbar) {
      if (!toolbar.contains(usersLink)) toolbar.appendChild(usersLink);
      if (!toolbar.contains(chatLink)) toolbar.appendChild(chatLink);
      if (!toolbar.contains(logout)) toolbar.appendChild(logout);
      mountAdminIdleTimer();
      usersLink.classList.remove("auth-page-logout");
      usersLink.style.display = canManage ? "inline-flex" : "none";
      chatLink.style.display = canOpenChat ? "inline-flex" : "none";
      logout.classList.remove("auth-page-logout");
      logout.style.display = "inline-flex";
      return;
    }

    // Mantém Voltar e Sair agrupados, sem espalhá-los nas extremidades do cabeçalho.
    const pageHeader = document.querySelector(".header");
    if (pageHeader) {
      if (usersLink.parentNode) usersLink.parentNode.removeChild(usersLink);
      if (chatLink.parentNode) chatLink.parentNode.removeChild(chatLink);
      let actions = pageHeader.querySelector(".header-actions") || pageHeader.querySelector(".auth-page-actions");
      if (!actions) {
        actions = document.createElement("div");
        pageHeader.appendChild(actions);
      }
      actions.classList.add("auth-page-actions");
      if (!actions.contains(logout)) actions.appendChild(logout);
      mountAdminIdleTimer();
      logout.classList.add("auth-page-logout");
      logout.style.display = "inline-flex";
      usersLink.style.display = "none";
      chatLink.style.display = "none";
      setAdminControlsVisible(false);
      return;
    }

    document.body.appendChild(usersLink);
    document.body.appendChild(chatLink);
    document.body.appendChild(logout);
    mountAdminIdleTimer();
    usersLink.style.display = canManage ? "inline-flex" : "none";
    chatLink.style.display = canOpenChat ? "inline-flex" : "none";
    logout.style.display = "inline-flex";
  }

  const IDLE_TIMEOUT_BY_ROLE = Object.freeze({
    sme: 10 * 60 * 1000,
    cme: 10 * 60 * 1000,
    supervisor: 10 * 60 * 1000,
    supervisor_cme: 10 * 60 * 1000,
    director: 5 * 60 * 1000,
    admin: 10 * 60 * 1000
  });
  const IDLE_ACTIVITY_KEY = "tc_admin_idle_activity_v1";
  const IDLE_EXPIRED_KEY = "tc_admin_idle_expired_v1";
  const IDLE_CHANNEL_NAME = "tc_admin_session_sync_v1";
  let idleTimeoutHandle = null;
  let idleDisplayInterval = null;
  let idleTimerElement = null;
  let idleTimerValue = null;
  let idleTimeoutMs = 0;
  let idleActivityAt = 0;
  let idleServerPingAt = 0;
  let idleBroadcastAt = 0;
  let idleMouseAt = 0;
  let idlePingInFlight = false;
  let idleUserId = "";
  let idleChannel = null;
  let idleListenersBound = false;
  let idleTerminationStarted = false;

  function idleRequest(method) {
    return fetch("/api/compat/" + method, {
      method:"POST",
      credentials:"same-origin",
      cache:"no-store",
      headers:{"content-type":"application/json","x-app-front":"admin"},
      body:JSON.stringify({front:"admin",args:[]})
    });
  }

  function scheduleIdleCheck() {
    if (idleTimeoutHandle) clearTimeout(idleTimeoutHandle);
    if (!idleTimeoutMs || idleTerminationStarted) return;
    const remaining = idleTimeoutMs - (Date.now() - idleActivityAt);
    idleTimeoutHandle = window.setTimeout(checkIdleSession, Math.max(250, remaining));
  }

  function publishIdleMessage(message) {
    if (idleChannel) {
      try { idleChannel.postMessage(message); } catch (_) {}
    }
    try {
      const key = message.type === "expired" ? IDLE_EXPIRED_KEY : IDLE_ACTIVITY_KEY;
      localStorage.setItem(key, JSON.stringify(message));
    } catch (_) {}
  }

  function endIdleSession(broadcast = true) {
    if (idleTerminationStarted) return;
    idleTerminationStarted = true;
    const message = {type:"expired",userId:idleUserId,timestamp:Date.now()};
    if (broadcast) publishIdleMessage(message);
    stopIdleSessionMonitor();
    window.dispatchEvent(new CustomEvent("tc:session-expired",{detail:{reason:"inactivity"}}));
    window.setTimeout(() => window.location.reload(), 180);
  }

  function receiveIdleMessage(message) {
    if (!message || !idleTimeoutMs || idleTerminationStarted) return;
    if (message.userId && idleUserId && String(message.userId) !== String(idleUserId)) return;
    if (message.type === "expired") {
      endIdleSession(false);
      return;
    }
    const timestamp = Number(message.timestamp);
    if (message.type !== "activity" || !Number.isFinite(timestamp) || timestamp <= idleActivityAt) return;
    idleActivityAt = timestamp;
    updateAdminIdleTimer();
    scheduleIdleCheck();
    sendIdleActivityPing();
  }

  function handleIdleStorage(event) {
    if (!event || !event.newValue) return;
    if (event.key !== IDLE_ACTIVITY_KEY && event.key !== IDLE_EXPIRED_KEY) return;
    try { receiveIdleMessage(JSON.parse(event.newValue)); } catch (_) {}
  }

  function sendIdleActivityPing() {
    if (!idleTimeoutMs || idleTerminationStarted || idlePingInFlight || Date.now() - idleServerPingAt < 60000) return;
    idlePingInFlight = true;
    idleRequest("recordActivity")
      .then(async response => {
        const result = await response.json().catch(() => ({}));
        if (response.status === 401) {
          endIdleSession();
          return;
        }
        if (!response.ok || !result || !result.success) return;
        idleServerPingAt = Date.now();
        const serverActivityAt = Date.parse(result.lastActivityAt || "");
        if (Number.isFinite(serverActivityAt)) idleActivityAt = Math.max(idleActivityAt, serverActivityAt);
        scheduleIdleCheck();
      })
      .catch(() => {})
      .finally(() => { idlePingInFlight = false; });
  }

  function registerHumanActivity(event) {
    if (!idleTimeoutMs || idleTerminationStarted) return;
    const now = Date.now();
    if (event && event.type === "mousemove") {
      if (now - idleMouseAt < 800) return;
      idleMouseAt = now;
    }
    idleActivityAt = now;
    updateAdminIdleTimer();
    scheduleIdleCheck();
    if (now - idleBroadcastAt >= 1000) {
      idleBroadcastAt = now;
      publishIdleMessage({type:"activity",userId:idleUserId,timestamp:now});
    }
    sendIdleActivityPing();
  }

  async function checkIdleSession() {
    if (!idleTimeoutMs || idleTerminationStarted) return;
    const remaining = idleTimeoutMs - (Date.now() - idleActivityAt);
    if (remaining > 0) {
      scheduleIdleCheck();
      return;
    }
    try {
      const response = await idleRequest("authMe");
      const result = await response.json().catch(() => ({}));
      if (response.status === 401 || !response.ok || !result || !result.success || !result.user) {
        endIdleSession();
        return;
      }
      const serverActivityAt = Date.parse(result.user.lastActivityAt || "");
      if (Number.isFinite(serverActivityAt)) idleActivityAt = Math.max(idleActivityAt, serverActivityAt);
      if (Date.now() - idleActivityAt >= idleTimeoutMs) {
        endIdleSession();
        return;
      }
      scheduleIdleCheck();
    } catch (_) {
      // Sem resposta do servidor, tenta validar novamente sem renovar a sessão.
      idleTimeoutHandle = window.setTimeout(checkIdleSession, 5000);
    }
  }

  function verifyIdleSessionOnReturn() {
    if (!idleTimeoutMs || idleTerminationStarted || document.visibilityState === "hidden") return;
    checkIdleSession();
  }

  function stopIdleSessionMonitor() {
    if (idleTimeoutHandle) clearTimeout(idleTimeoutHandle);
    if (idleDisplayInterval) clearInterval(idleDisplayInterval);
    idleTimeoutHandle = null;
    idleDisplayInterval = null;
    removeAdminIdleTimer();
    if (idleListenersBound) {
      ["pointerdown","keydown","touchstart","wheel","scroll","input","change","mousemove"].forEach(type => {
        document.removeEventListener(type, registerHumanActivity, true);
      });
      document.removeEventListener("visibilitychange", verifyIdleSessionOnReturn);
      window.removeEventListener("pageshow", verifyIdleSessionOnReturn);
      window.removeEventListener("online", verifyIdleSessionOnReturn);
      window.removeEventListener("storage", handleIdleStorage);
      idleListenersBound = false;
    }
    if (idleChannel) {
      try { idleChannel.close(); } catch (_) {}
      idleChannel = null;
    }
  }

  function startIdleSessionMonitor(user) {
    stopIdleSessionMonitor();
    idleTerminationStarted = false;
    idleTimeoutMs = window.APP_CHAT_ADMIN_ONLY ? 0 :
      Number(user && user.idleTimeoutMs) || IDLE_TIMEOUT_BY_ROLE[user && user.role] || 0;
    if (!idleTimeoutMs) return;
    idleUserId = String(user && user.id || "");
    const serverActivityAt = Date.parse(user && user.lastActivityAt || "");
    idleActivityAt = Number.isFinite(serverActivityAt) ? serverActivityAt : Date.now();
    idleServerPingAt = 0;
    idlePingInFlight = false;
    idleBroadcastAt = 0;
    idleMouseAt = 0;
    mountAdminIdleTimer();
    updateAdminIdleTimer();
    idleDisplayInterval = window.setInterval(updateAdminIdleTimer, 1000);
    if (typeof BroadcastChannel === "function") {
      try {
        idleChannel = new BroadcastChannel(IDLE_CHANNEL_NAME);
        idleChannel.onmessage = event => receiveIdleMessage(event && event.data);
      } catch (_) { idleChannel = null; }
    }
    ["pointerdown","keydown","touchstart","wheel","scroll","input","change","mousemove"].forEach(type => {
      document.addEventListener(type, registerHumanActivity, {capture:true,passive:true});
    });
    document.addEventListener("visibilitychange", verifyIdleSessionOnReturn);
    window.addEventListener("pageshow", verifyIdleSessionOnReturn);
    window.addEventListener("online", verifyIdleSessionOnReturn);
    window.addEventListener("storage", handleIdleStorage);
    idleListenersBound = true;
    scheduleIdleCheck();
    try {
      const currentActivity = JSON.parse(localStorage.getItem(IDLE_ACTIVITY_KEY) || "null");
      receiveIdleMessage(currentActivity);
    } catch (_) {}
  }

  function authenticated(user, chatSessionReady, showLoginSuccessNotice) {
    const finish = (finalUser, showSuccessNotice = showLoginSuccessNotice, revealImmediately = false) => {
      window.APP_AUTH_USER = finalUser;
      startIdleSessionMonitor(finalUser);
      if (showSuccessNotice && isSmoothAuthRoute) {
        showChatLoginSuccessNotice().then(() => revealAdminDashboard());
      } else {
        revealAdminDashboard(revealImmediately);
      }
      placeHeaderActions(finalUser);
      if (window.APP_PASSWORD && typeof window.APP_PASSWORD.attachSelfService === "function") window.APP_PASSWORD.attachSelfService();
      if (!window.APP_CHAT_ADMIN_ONLY && finalUser && ["unit", "operator"].includes(finalUser.role) && finalUser.unitCode && !document.getElementById("tcChatLaunch")) {
        const widget = document.createElement("script");
        widget.src = "/shared/chat-widget.js";
        widget.async = true;
        document.body.appendChild(widget);
      }
      if (typeof readyCallback === "function") readyCallback(finalUser);
    };
    const bootstrapChat = (finalUser, showSuccessNotice = showLoginSuccessNotice, revealImmediately = false) => {
      if (!window.APP_CHAT_ADMIN_ONLY || chatSessionReady) {
        finish(finalUser, showSuccessNotice, revealImmediately);
        return;
      }
      fetch("/api/chat/auth", { credentials: "same-origin", cache: "no-store", headers: { "x-app-front": "chat_admin" } })
        .then(async response => {
          const session = await response.json().catch(() => ({}));
          if (!response.ok || !session.success || !session.user || session.user.role !== "super_admin" ||
              (finalUser && String(session.user.id) !== String(finalUser.id))) {
            throw new Error(session.error || "Não foi possível iniciar a sessão independente da central.");
          }
          finish(session.user, showSuccessNotice, revealImmediately);
        })
        .catch(error => {
          setError(error && error.message ? error.message : "Não foi possível iniciar a sessão independente da central.");
          showOverlay();
        });
    };
    if (user && user.mustChangePassword) {
      if (window.APP_PASSWORD && typeof window.APP_PASSWORD.requireChange === "function") {
        window.APP_PASSWORD.requireChange(user, () => {
          // A troca foi confirmada pelo servidor; entregue ao dashboard o estado atualizado
          // sem solicitar um segundo login com a senha recém-criada.
          const updatedUser = { ...user, mustChangePassword:false };
          bootstrapChat(updatedUser, false, true);
        });
      } else {
        setError("A tela de troca obrigatória de senha não foi carregada. Atualize a página e tente novamente.");
        showOverlay();
      }
    } else {
      bootstrapChat(user);
    }
  }

  window.APP_AUTH = {
    showLogin() { showOverlay(); },
    guard(callback) {
      readyCallback = callback;
      // O modal fica oculto durante a checagem: só aparece se não houver sessão válida.
      if (window.APP_CHAT_ADMIN_ONLY) {
        fetch("/api/chat/auth", { credentials: "same-origin", cache: "no-store", headers: { "x-app-front": "chat_admin" } })
          .then(response => response.json())
          .then(result => {
            if (result && result.success && result.user && result.user.role === "super_admin") authenticated(result.user, true);
            else showOverlay();
          })
          .catch(showOverlay);
        return;
      }
      google.script.run
        .withSuccessHandler(result => {
          if (result && result.success && result.user && ["super_admin", "admin", "director", "supervisor", "supervisor_cme", "sme", "cme"].includes(result.user.role)) authenticated(result.user);
          else showOverlay();
        })
        .withFailureHandler(showOverlay)
        .authMe();
    }
  };

  document.getElementById("toggleAdminPassword").addEventListener("click", () => {
    const input = document.getElementById("adminAuthPassword");
    const show = input.type === "password";
    input.type = show ? "text" : "password";
    document.getElementById("toggleAdminPassword").innerHTML = show ? EYE_OPEN : EYE_OFF;
    document.getElementById("toggleAdminPassword").setAttribute("aria-label", show ? "Ocultar senha" : "Mostrar senha");
    document.getElementById("toggleAdminPassword").setAttribute("aria-pressed", String(show));
  });

  document.getElementById("adminAuthCard").addEventListener("submit", event => {
    event.preventDefault();
    if(!window.APP_CHAT_ADMIN_ONLY)persistRememberedAccount();
    if (loginStarted) return;
    loginStarted = true;

    const button = document.getElementById("adminAuthSubmit");
    button.disabled = true;
    button.textContent = "VERIFICANDO...";
    clearAdminAuthError();

    const selectedOption=adminAccountSelect.selectedOptions[0];
    if(!selectedOption||!selectedOption.dataset.role){
      loginStarted=false;
      button.disabled=false;
      button.textContent="ACESSAR PAINEL";
      setError("Selecione seu perfil de acesso.");
      return;
    }
    const account={role:selectedOption.dataset.role,unitCode:selectedOption.dataset.unitCode||null,userId:selectedOption.dataset.userId||null};
    const password = document.getElementById("adminAuthPassword").value;

    google.script.run
      .withSuccessHandler(result => {
        loginStarted = false;
        button.disabled = false;
        button.textContent = "ACESSAR PAINEL";
        if (result && result.success && window.APP_CHAT_ADMIN_ONLY && (!result.user || result.user.role !== "super_admin")) {
          // Nunca encerre a sessão compartilhada ao recusar um perfil na central.
          // O servidor deve impedir a criação dessa sessão; esta proteção é apenas defensiva.
          document.getElementById("adminAuthPassword").value = "";
          setError("Acesso exclusivo à conta superadministradora.");
        } else if (result && result.success) {
          persistRememberedAccount();
          persistRememberedPassword();
          authenticated(result.user, false, true);
        } else {
          setError(result && result.error ? result.error : "Não foi possível autenticar.");
        }
      })
      .withFailureHandler(error => {
        loginStarted = false;
        button.disabled = false;
        button.textContent = "ACESSAR PAINEL";
        setError(error && error.message ? error.message : "Falha de comunicação.");
      })
      .loginAdmin(account, password);
  });

  usersLink.addEventListener("click", () => {
    const destination = window.APP_PATHS && typeof window.APP_PATHS.route === "function"
      ? window.APP_PATHS.route("/admin/usuarios/")
      : "/admin/usuarios/";
    window.location.assign(destination);
  });

  chatLink.addEventListener("click", () => {
    // A navegação é apenas um atalho: a Central do Chat exige sua própria autenticação.
    window.open("https://www.supervisaodemonitoramento.com.br/termo-de-compromisso/chat/","_blank","noopener,noreferrer");
  });

  function showLogoutFeedback(message) {
    const previous = document.getElementById("tcAdminLogoutFeedback");
    if (previous) previous.remove();
    const feedback = document.createElement("div");
    feedback.id = "tcAdminLogoutFeedback";
    feedback.setAttribute("role", "alert");
    feedback.style.cssText = "position:fixed;top:18px;right:18px;z-index:1000000;max-width:min(440px,calc(100vw - 36px));padding:13px 16px;border:1px solid #fecaca;border-radius:12px;background:#fff5f5;color:#991b1b;box-shadow:0 12px 30px rgba(20,35,55,.18);font:700 12px/1.5 Inter,Segoe UI,sans-serif";
    feedback.textContent = message;
    document.body.appendChild(feedback);
    window.setTimeout(() => feedback.remove(), 6000);
  }

  logout.addEventListener("click", async () => {
    if (logout.disabled || idleTerminationStarted) return;
    logout.disabled = true;
    logout.textContent = "SAINDO...";
    try {
      if (!window.APP_SESSION) throw new Error("O serviço de encerramento de sessão não foi carregado.");
      const chatOnly = !!window.APP_CHAT_ADMIN_ONLY;
      const isSuperAdmin = !!(window.APP_AUTH_USER && window.APP_AUTH_USER.role === "super_admin");
      if (chatOnly || isSuperAdmin) await window.APP_SESSION.logoutChat("chat_admin");
      await window.APP_SESSION.logoutApplication(chatOnly ? "chat_admin" : "admin");

      if (idleTimeoutMs && !idleTerminationStarted) {
        publishIdleMessage({type:"expired",userId:idleUserId,timestamp:Date.now()});
      }
      stopIdleSessionMonitor();
      idleTerminationStarted = true;
      const route = chatOnly ? "/chat/" : "/admin/";
      const destination = window.APP_PATHS && typeof window.APP_PATHS.route === "function"
        ? window.APP_PATHS.route(route)
        : route;
      window.location.replace(destination);
    } catch (error) {
      console.error("[SESSÃO] Falha ao encerrar a sessão administrativa:", error);
      idleTerminationStarted = false;
      logout.disabled = false;
      logout.textContent = "🚪 SAIR";
      showLogoutFeedback("Não foi possível confirmar o encerramento da sessão no servidor. Verifique a conexão e tente novamente.");
    }
  });
})();