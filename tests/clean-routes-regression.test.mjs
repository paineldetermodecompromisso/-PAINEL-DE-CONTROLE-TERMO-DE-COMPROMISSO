import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

const rootHtml = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
const config = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8"));
const legacyRouteFile = new URL("../public/unidades/index.html", import.meta.url);
const legacyBackup = readFileSync(new URL("../archive/legacy-public-unidades-index.html.backup", import.meta.url), "utf8");

test("login e unidades usam URLs limpas e compartilham a aplicação principal", () => {
  assert.equal(config.trailingSlash, true);
  assert.equal(config.cleanUrls, undefined);
  for (const [source, destination] of [
    ["/", "/login/"],
    ["/login.html", "/login/"],
    ["/unidades.html", "/unidades/"],
    ["/unidades/index.html", "/unidades/"]
  ]) {
    assert.ok(config.redirects.some(rule => rule.source === source && rule.destination === destination && rule.permanent === false), source + " mantém compatibilidade");
  }
  for (const path of ["/login/", "/unidades/"]) {
    assert.ok(config.rewrites.some(rule => rule.source === path && rule.destination === "/index.html"), path + " serve a aplicação principal");
  }
  assert.equal(existsSync(legacyRouteFile), false, "o HTML antigo não pode interceptar /unidades/");
  assert.match(legacyBackup, /<html\b/i, "a implementação antiga foi preservada fora da pasta pública");
  assert.ok(!rootHtml.includes('"/login.html"'));
  assert.ok(!rootHtml.includes('"/unidades.html"'));
});

test("helpers atualizam as URLs sem extensão e preservam query e hash", () => {
  const start = rootHtml.indexOf("function atualizarRotaLogin()");
  const end = rootHtml.indexOf("function inicializarSistema()", start);
  assert.ok(start >= 0 && end > start);
  const createApi = new Function("window", rootHtml.slice(start, end) + "; return { login: atualizarRotaLogin, units: atualizarRotaUnidades };");
  function simulate(pathname, method) {
    const window = {
      location: { pathname, search: "?origem=teste", hash: "#painel" },
      history: { state: { preserved: true }, replaceState(state, title, url) { this.last = { state, title, url }; } }
    };
    createApi(window)[method]();
    return window.history.last;
  }
  assert.deepEqual(simulate("/unidades/", "login"), { state: { preserved: true }, title: "", url: "/login/?origem=teste#painel" });
  assert.deepEqual(simulate("/login/", "units"), { state: { preserved: true }, title: "", url: "/unidades/?origem=teste#painel" });
});

test("regras novas não interceptam APIs, chat, administração ou recursos compartilhados", () => {
  for (const rule of [...config.redirects, ...config.rewrites]) {
    assert.ok(!/^\/(api|chat|admin|shared|setup)(\/|$)/.test(rule.source), "rota protegida preservada: " + rule.source);
  }
});
