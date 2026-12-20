/* Compatibility bridge: preserves the Apps Script client call shape. */
(function installGoogleScriptBridge() {
  const front = window.APP_CONFIG?.front === "chat_admin" ? "chat_admin" : window.APP_CONFIG?.front === "admin" ? "admin" : "units";
  window.google = window.google || {};
  window.google.script = window.google.script || {};
  function runner(successHandler, failureHandler) {
    return new Proxy({}, {
      get(_target, property) {
        if (property === "withSuccessHandler") return callback => runner(callback, failureHandler);
        if (property === "withFailureHandler") return callback => runner(successHandler, callback);
        if (property === "then" || property === Symbol.toStringTag) return undefined;
        if (typeof property !== "string") return undefined;
        return (...args) => {
          fetch("/api/compat/" + encodeURIComponent(property), {
            method:"POST", credentials:"same-origin",
            headers:{"content-type":"application/json","accept":"application/json","x-app-front":front},
            body:JSON.stringify({front,args})
          }).then(async response => {
            const raw=await response.text();
            let value;
            try { value=raw?JSON.parse(raw):null; }
            catch { throw new Error("A API devolveu uma resposta inválida."); }
            return value;
          }).then(value => {
            if (front === "units" &&
                (property === "validarLogin" || property === "validarUnidadeParaMaster") &&
                value?.success === true) {
              window.dispatchEvent(new CustomEvent("app:login-success"));
            }
            if(typeof successHandler==="function") successHandler(value);
          }).catch(error => {
            console.error("[API] "+property+":",error);
            if(typeof failureHandler==="function") failureHandler({message:error.message||"Falha de comunicação."});
          });
        };
      }
    });
  }
  Object.defineProperty(window.google.script,"run",{
    configurable:false, enumerable:true, get(){return runner(null,null);}
  });
  // Feedback visual da entrada no painel, sem interferir na autenticação.
  if (front === "units") {
    const feedbackStyles = document.createElement("style");
    feedbackStyles.id = "loginFeedbackStyles";
    feedbackStyles.textContent = `
      .main-content.entrando {
        animation: loginPanelEntrance .88s cubic-bezier(.16,1,.3,1) both !important;
        will-change: opacity, transform, filter;
      }
      @keyframes loginPanelEntrance {
        0% { opacity: 0; transform: translate3d(0,20px,0) scale(.99); filter: blur(3px); }
        72% { opacity: 1; transform: translate3d(0,-1px,0) scale(1.001); filter: blur(0); }
        100% { opacity: 1; transform: translate3d(0,0,0) scale(1); filter: blur(0); }
      }
      #loginSuccessNotice {
        position:fixed; left:50%; bottom:24px; z-index:10000; display:flex; align-items:center; gap:11px;
        width:max-content; max-width:calc(100vw - 32px); padding:13px 18px; border:1px solid #a7e2b8;
        border-radius:14px; background:linear-gradient(135deg,#effff3 0%,#d9fbe3 100%); color:#166534;
        font-size:13px; font-weight:800; letter-spacing:.2px; box-shadow:0 14px 36px rgba(22,101,52,.22);
        opacity:0; visibility:hidden; transform:translate3d(-50%,16px,0) scale(.98); pointer-events:none;
        transition:opacity .35s cubic-bezier(.2,.8,.2,1),transform .45s cubic-bezier(.16,1,.3,1),visibility 0s linear .45s;
      }
      #loginSuccessNotice.visivel {
        opacity:1; visibility:visible; transform:translate3d(-50%,0,0) scale(1);
        transition:opacity .35s cubic-bezier(.2,.8,.2,1),transform .45s cubic-bezier(.16,1,.3,1),visibility 0s;
      }
      #loginSuccessNotice .login-success-icon {
        flex:0 0 25px; width:25px; height:25px; display:grid; place-items:center; border-radius:50%;
        background:#15803d; color:#fff; font-size:16px; line-height:1;
      }
      @media(max-width:520px) { #loginSuccessNotice { bottom:14px; padding:12px 15px; font-size:12px; } }
      @media(prefers-reduced-motion:reduce) {
        .main-content.entrando,#loginSuccessNotice { animation:none!important; transition:none!important; }
      }
    `;
    document.head.appendChild(feedbackStyles);

    const installLoginNotice = () => {
      if (!document.body || document.getElementById("loginSuccessNotice")) return;
      const notice = document.createElement("div");
      notice.id = "loginSuccessNotice";
      notice.setAttribute("role", "status");
      notice.setAttribute("aria-live", "polite");
      notice.setAttribute("aria-atomic", "true");
      const icon = document.createElement("span");
      icon.className = "login-success-icon";
      icon.setAttribute("aria-hidden", "true");
      icon.textContent = "✓";
      const message = document.createElement("span");
      message.textContent = "Acesso confirmado com sucesso!";
      notice.append(icon, message);
      document.body.appendChild(notice);

      let pending = false;
      let hideTimer = null;
      const panel = document.getElementById("mainContent");
      if (!panel) return;
      const observer = new MutationObserver(() => {
        if (!pending || window.getComputedStyle(panel).display === "none") return;
        pending = false;
        observer.disconnect();
        window.setTimeout(() => {
          if (hideTimer) window.clearTimeout(hideTimer);
          notice.classList.add("visivel");
          hideTimer = window.setTimeout(() => notice.classList.remove("visivel"), 4200);
        }, 350);
      });
      observer.observe(panel, { attributes:true, attributeFilter:["style"] });
      window.addEventListener("app:login-success", () => {
        pending = true;
        if (window.getComputedStyle(panel).display !== "none") {
          pending = false;
          notice.classList.add("visivel");
          hideTimer = window.setTimeout(() => notice.classList.remove("visivel"), 4200);
        }
      });
    };

    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", installLoginNotice, { once:true });
    } else {
      installLoginNotice();
    }
  }

})();