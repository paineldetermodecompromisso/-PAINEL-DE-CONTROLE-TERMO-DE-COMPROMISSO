import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const worker = readFileSync(new URL("../cloudflare/worker/worker.js", import.meta.url), "utf8");
const adminUsers = readFileSync(new URL("../public/admin/usuarios/index.html", import.meta.url), "utf8");

function extractAsyncFunction(source, name) {
  const match = source.match(new RegExp("async function " + name + "\\([^]*?\\n\\}"));
  assert.ok(match, "função " + name + " deve existir");
  return match[0];
}

function mockUnitDb(activeCodes, grantedCodes = []) {
  return {
    DB: {
      prepare(sql) {
        const result = {
          args: [],
          async first() {
            if (sql.includes("FROM units WHERE code=? AND active=1")) {
              return activeCodes.includes(result.args[0]) ? { allowed:1 } : null;
            }
            if (sql.includes("FROM user_unit_access")) {
              return grantedCodes.includes(result.args[1]) ? { allowed:1 } : null;
            }
            return null;
          },
          async all() {
            if (sql.includes("SELECT code FROM units WHERE active=1")) return { results:activeCodes.map(code=>({code})) };
            if (sql.includes("FROM user_unit_access")) return { results:grantedCodes.map(unit_code=>({unit_code})) };
            return { results:[] };
          },
          bind(...args) {
            result.args=args;
            return result;
          }
        };
        return result;
      }
    }
  };
}

test("SME recebe todas as unidades ativas sem depender de vínculos manuais", async () => {
  const active = ["SME","CME-IMPERATRIZ","UPR-A","UPR-B"];
  const getAccessibleUnits = new Function("ROLE_ADMIN", "return (" + extractAsyncFunction(worker,"getAccessibleUnits") + ")")(new Set(["super_admin","admin"]));
  const env = mockUnitDb(active, ["UPR-A"]);
  assert.deepEqual(await getAccessibleUnits(env,{id:"sme-1",role:"sme",unit_code:null}),active);
  assert.deepEqual(await getAccessibleUnits(env,{id:"sup-1",role:"supervisor",unit_code:null}),["UPR-A"]);
});

test("SME alcança qualquer unidade ativa, mas não uma unidade inativa", async () => {
  const active = ["SME","CME-IMPERATRIZ","UPR-A"];
  const canAccessUnit = new Function("ROLE_ADMIN","ROLE_SUPERVISION","return (" + extractAsyncFunction(worker,"canAccessUnit") + ")")(
    new Set(["super_admin","admin"]),
    new Set(["super_admin","admin","director","supervisor","supervisor_cme","sme","cme"])
  );
  const env = mockUnitDb(active, ["UPR-A"]);
  assert.equal(await canAccessUnit(env,{id:"sme-1",role:"sme",unit_code:null},"CME-IMPERATRIZ"),true);
  assert.equal(await canAccessUnit(env,{id:"sme-1",role:"sme",unit_code:null},"INATIVA"),false);
  assert.equal(await canAccessUnit(env,{id:"sup-1",role:"supervisor",unit_code:null},"CME-IMPERATRIZ"),false);
  assert.equal(await canAccessUnit(env,{id:"sup-1",role:"supervisor",unit_code:null},"UPR-A"),true);
});

test("Worker bloqueia operações de alteração para SME, mantendo métodos de consulta fora da lista", () => {
  const match = worker.match(/const SME_READ_ONLY_METHODS = new Set\((\[[\s\S]*?\])\);/);
  assert.ok(match,"lista de operações somente de escrita deve existir");
  const methods = JSON.parse(match[1]);
  for (const method of ["inserirRegistro","editarRegistro","excluirRegistro","limparRegistro","limparRegistroAdmin","transferirRegistro","salvarBaseCadastro","removerDaBaseCadastro","forcarProcessoAutomatico","executarProcessamento"]) {
    assert.ok(methods.includes(method),method+" deve ser bloqueado");
  }
  for (const method of ["buscarTodosRegistros","obterEstatisticas","buscarBaseCadastro","authMe","changePassword"]) {
    assert.ok(!methods.includes(method),method+" deve continuar disponível");
  }
  assert.ok(worker.includes('if (user.role === "sme" && SME_READ_ONLY_METHODS.has(method))'));
});

test("cadastro de SME usa automaticamente todas as unidades ativas sem campo de seleção", () => {
  assert.ok(worker.includes('const globalUnitRole=role==="sme"'));
  assert.ok(worker.includes('const allActiveUnits=await env.DB.prepare("SELECT code FROM units WHERE active=1 ORDER BY name").all();'));
  assert.ok(adminUsers.includes('const scoped=["cme","supervisor","supervisor_cme"].includes(role);'));
  assert.ok(adminUsers.includes('if(role==="sme"){'));
});

test("opções de SME e CME são ocultadas individualmente quando já existe conta", () => {
  const match = adminUsers.match(/function syncUniqueProfileOptions\(\)\s*\{[\s\S]*?\n\}/);
  assert.ok(match,"sincronização de perfis únicos deve existir");
  const options = [{value:"operator"},{value:"sme"},{value:"cme"}];
  const select = { options, value:"sme" };
  const usersByRole = {sme:[{role:"sme"}],cme:[]};
  const sync = new Function("el","existingUsersForRole",match[0]+";return syncUniqueProfileOptions;")(
    id=>id==="role"?select:null,
    role=>usersByRole[role]||[]
  );
  sync();
  assert.equal(options.find(option=>option.value==="sme").hidden,true);
  assert.equal(options.find(option=>option.value==="sme").disabled,true);
  assert.equal(options.find(option=>option.value==="cme").hidden,false);
  assert.equal(select.value,"operator");
});

test("SME aparece com todas as unidades e sem botão EDITAR UNIDADES", () => {
  assert.ok(adminUsers.includes('if(["admin","super_admin","sme"].includes(user.role)){cell.textContent="TODAS AS UNIDADES";return cell;}'));
  assert.ok(adminUsers.includes('if(["cme","supervisor","supervisor_cme"].includes(u.role))appendActionButton(group,"EDITAR UNIDADES"'));
  assert.ok(adminUsers.includes('if(!user||!["cme","supervisor","supervisor_cme"].includes(user.role))return;'));
  const start = worker.indexOf('if (method === "updateUserUnits")');
  const end = worker.indexOf('if (method === "applyOperatorPasswordPolicy")',start);
  const handler = worker.slice(start,end);
  assert.ok(handler.includes('if(target.role==="sme")return fail("A conta SME possui acesso automático a todas as unidades ativas e não permite edição manual do escopo.",403);'));
});
