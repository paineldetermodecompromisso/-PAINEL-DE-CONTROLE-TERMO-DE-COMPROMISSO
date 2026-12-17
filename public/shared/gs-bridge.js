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