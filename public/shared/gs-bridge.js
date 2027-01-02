/* Compatibility bridge: preserves the Apps Script client call shape. */
(function installApplicationNavigationAndLogout() {
  const institutionalPrefix = "/termo-de-compromisso";
  const currentPath = String(window.location.pathname || "/");
  const basePath = currentPath === institutionalPrefix || currentPath.startsWith(institutionalPrefix + "/")
    ? institutionalPrefix
    : "";
  window.APP_PATHS = Object.freeze({
    basePath,
    route(path) {
      const value = String(path || "/");
      const normalized = value.startsWith("/") ? value : "/" + value;
      const suffixIndex = normalized.search(/[?#]/);
      const pathname = suffixIndex < 0 ? normalized : normalized.slice(0, suffixIndex);
      const suffix = suffixIndex < 0 ? "" : normalized.slice(suffixIndex);
      let canonicalPath = pathname;
      if (basePath) {
        while (canonicalPath === basePath || canonicalPath.startsWith(basePath + "/")) {
          canonicalPath = canonicalPath.slice(basePath.length) || "/";
        }
      }
      return basePath + canonicalPath + suffix;
    }
  });

  async function postLogout(url, headers, body, acceptExpiredSession = false) {
    const response = await fetch(url, {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers,
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const raw = await response.text();
    let result = null;
    try { result = raw ? JSON.parse(raw) : null; }
    catch (_) { throw new Error("O servidor devolveu uma resposta inválida ao encerrar a sessão."); }

    if (acceptExpiredSession && response.status === 401 &&
        result && result.error === "Sessão expirada. Faça login novamente.") {
      return { success: true, alreadyLoggedOut: true };
    }
    if (!response.ok || !result || result.success !== true) {
      throw new Error(result && (result.error || result.message) ||
        "O servidor não confirmou o encerramento da sessão.");
    }
    return result;
  }

  window.APP_SESSION = Object.freeze({
    logoutApplication(front) {
      const resolvedFront=front==="units"&&window.APP_AUTH_USER?.masterUnitSession?"master_unit":front;
      if (!["units", "admin", "chat_admin", "master_unit"].includes(resolvedFront)) return Promise.reject(new Error("Área de sessão inválida."));
      return postLogout("/api/compat/logoutSession", {
        "content-type": "application/json", "accept": "application/json", "x-app-front": resolvedFront
      }, { front:resolvedFront, args: [] }, true);
    },
    logoutChat(front) {
      if (window.APP_AUTH_USER?.masterUnitSession) return Promise.resolve({success:true,skipped:true});
      if (!["units", "chat_admin"].includes(front)) {
        return Promise.reject(new Error("Área de sessão do chat inválida."));
      }
      return postLogout("/api/chat/logout", {
        "content-type": "application/json",
        "accept": "application/json",
        "x-chat-front": front
      }, { front }, false);
    }
  });
})();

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
})();