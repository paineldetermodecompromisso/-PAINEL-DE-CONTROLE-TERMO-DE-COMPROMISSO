import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const shared = readFileSync(new URL("../public/shared/password-change.js", import.meta.url), "utf8");
const adminUsers = readFileSync(new URL("../public/admin/usuarios/index.html", import.meta.url), "utf8");
const api = readFileSync(new URL("../api/compat/[method].js", import.meta.url), "utf8");

function extractFunction(source, name) {
  const pattern = name === "passwordRuleStatus"
    ? /function passwordRuleStatus\(value\)\s*\{[\s\S]*?\n\s*\}/
    : /function passwordPolicyError\(value\)\s*\{[\s\S]*?\n\}/;
  const match = source.match(pattern);
  assert.ok(match, "função " + name + " deve existir");
  return vm.runInNewContext("(" + match[0] + ")");
}

const validPassword = "Senha#Forte2026";
const invalidPasswords = [
  ["curta", "Ab#1"],
  ["sem maiúscula", "senha#forte2026"],
  ["sem minúscula", "SENHA#FORTE2026"],
  ["sem número", "Senha#Forte"],
  ["sem especial", "SenhaForte2026"]
];

test("regras do formulário compartilhado validam os cinco requisitos", () => {
  const rules = extractFunction(shared, "passwordRuleStatus");
  assert.deepEqual({ ...rules(validPassword) }, {
    length: true, uppercase: true, lowercase: true, number: true, special: true
  });
  for (const [label, password] of invalidPasswords) {
    assert.ok(Object.values(rules(password)).some(value => !value), label + " deve falhar");
  }
  for (const label of ["length", "uppercase", "lowercase", "number", "special"]) {
    assert.ok(shared.includes('data-password-rule="' + label + '"'));
  }
  assert.ok(shared.includes('minlength="8"'));
  assert.ok(shared.includes("A confirmação não corresponde à nova senha."));
});

test("modal compartilhado apresenta carregamento e sucesso em linha e fecha suavemente", () => {
  assert.ok(shared.includes('id="forcePasswordStatus" role="status" aria-live="polite"'));
  assert.ok(shared.includes('setStatus("loading","Alteração sendo realizada...")'));
  assert.ok(shared.includes('setStatus("success","Senha alterada com sucesso.")'));
  assert.ok(shared.includes('successTimer=setTimeout(()=>{successTimer=null;hide(onComplete);},2000)'));
  assert.ok(shared.includes('overlay.classList.remove("is-open")'));
  assert.ok(shared.includes('transition:opacity .24s ease'));
  assert.ok(shared.includes('transitionTimer=setTimeout(()=>{'));
  assert.ok(shared.indexOf('id="forcePasswordStatus"') > shared.indexOf('class="force-password-actions"'));
  assert.ok(!shared.includes("alert("), "a confirmação não deve usar modal global do navegador");
});

test("modal administrativo informa critérios, acompanha digitação e exige coincidência", () => {
  assert.ok(adminUsers.includes('id="resetPasswordRules"'));
  for (const label of ["length", "uppercase", "lowercase", "number", "special"]) {
    assert.ok(adminUsers.includes('data-password-rule="' + label + '"'));
  }
  assert.ok(adminUsers.includes('id="resetPassword" type="password" minlength="8"'));
  assert.ok(adminUsers.includes('id="resetPasswordConfirm" type="password" minlength="8"'));
  assert.ok(adminUsers.includes('updatePasswordRules();updateMatch("resetPassword","resetPasswordConfirm","resetPasswordMatch")'));
  assert.ok(adminUsers.includes('if(first!==second)'));
  assert.ok(adminUsers.includes('resetUserPassword(resetTarget.id,"custom",first)'));
  assert.ok(adminUsers.includes('resetUserPassword(user.id,"unit_default")'));
  assert.ok(adminUsers.includes('resetUserPassword(user.id,"standard_default")'));
});

test("API Vercel aplica regra no servidor e preserva reset padrão sem validação", async () => {
  const policy = extractFunction(api, "passwordPolicyError");
  assert.equal(policy(validPassword), "");
  for (const [label, password] of invalidPasswords) {
    assert.ok(policy(password), label + " deve ser recusada no servidor");
  }
  const source = api.replace("export default async function handler", "async function handler");
  let upstreamCalls = 0;
  const mockFetch = async () => {
    upstreamCalls++;
    return { status:200, headers:{get:()=>null}, text:async()=>JSON.stringify({success:true}) };
  };
  const handler = new Function("process","fetch","URL","encodeURIComponent",source+"\nreturn handler;")(
    {env:{CF_WORKER_URL:"https://worker.example",WORKER_PROXY_SECRET:"test-secret"}},
    mockFetch, class MockURL { constructor(value){this.href=value;} }, encodeURIComponent
  );
  async function invoke(method,args) {
    const result={headers:{},statusCode:0,body:null};
    const response={
      setHeader(name,value){result.headers[name]=value;return this;},
      status(code){result.statusCode=code;return this;},
      json(body){result.body=body;return this;},
      send(body){result.body=body;return this;}
    };
    await handler({method:"POST",query:{method},body:{front:"units",args},headers:{}},response);
    return result;
  }
  upstreamCalls=0;
  const weakChange=await invoke("changePassword",["","senha#forte2026"]);
  assert.equal(weakChange.statusCode,400);
  assert.equal(upstreamCalls,0);
  const validChange=await invoke("changePassword",["",validPassword]);
  assert.equal(validChange.statusCode,200);
  assert.equal(upstreamCalls,1);
  const weakCustom=await invoke("resetUserPassword",["user","custom","SenhaFraca1"]);
  assert.equal(weakCustom.statusCode,400);
  assert.equal(upstreamCalls,1);
  const unitDefault=await invoke("resetUserPassword",["user","unit_default"]);
  const standardDefault=await invoke("resetUserPassword",["user","standard_default"]);
  assert.equal(unitDefault.statusCode,200);
  assert.equal(standardDefault.statusCode,200);
  assert.equal(upstreamCalls,3);
});
