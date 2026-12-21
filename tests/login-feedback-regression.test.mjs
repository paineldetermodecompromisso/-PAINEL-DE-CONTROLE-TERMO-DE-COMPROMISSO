import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const rootHtml = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const unitsHtml = rootHtml;
const authScript = readFileSync(new URL('../public/shared/admin-auth.js', import.meta.url), 'utf8');
const adminHtml = readFileSync(new URL('../public/admin/index.html', import.meta.url), 'utf8');
const adminUsersHtml = readFileSync(new URL('../public/admin/usuarios/index.html', import.meta.url), 'utf8');
const passwordScript = readFileSync(new URL('../public/shared/password-change.js', import.meta.url), 'utf8');
const workerScript = readFileSync(new URL('../cloudflare/worker/worker.js', import.meta.url), 'utf8');

for (const [screen, html] of [['login principal', rootHtml], ['/unidades/', unitsHtml]]) {
  test(screen + ': mantém feedback de erro vermelho, sem confirmação verde nas unidades', () => {
    assert.ok(html.includes('.login-error {'));
    assert.ok(!html.includes('.login-error.success'));
    assert.ok(!html.includes('mostrarFeedbackLogin("Acesso confirmado com sucesso!","success")'));
    assert.ok(html.includes('mostrarFeedbackLogin(erroMsg,"error")'));
    assert.ok(html.includes('mostrarFeedbackLogin("Selecione uma unidade!","error")'));
    assert.ok(html.includes('mostrarFeedbackLogin("Digite a senha!","error")'));
    assert.ok(html.includes('role="status" aria-live="polite" aria-atomic="true"'));
    assert.ok(html.includes('.login-error.saindo'));
    assert.ok(!html.includes('.login-error.blinking'));
  });

  test(screen + ': mensagens ficam por dois segundos e desaparecem em fade', () => {
    assert.ok(html.includes('function mostrarFeedbackLogin(mensagem,tipo)'));
    assert.ok(html.includes('loginFeedbackTimer=window.setTimeout(function(){'));
    assert.ok(html.includes('},2000);'));
    assert.ok(html.includes('},450);'));
    assert.ok(html.includes('function limparFeedbackLogin()'));
  });

  test(screen + ': scripts inline seguem sintaticamente válidos', () => {
    const inlineScripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)]
      .filter((match) => !/\bsrc\s*=/.test(match[1]))
      .map((match) => match[2].trim())
      .filter(Boolean);

    assert.ok(inlineScripts.length > 0, 'scripts inline devem existir');
    for (const script of inlineScripts) new vm.Script(script);
  });
}

test('telas de unidades mantêm a animação, não exibem confirmação verde e mostram o acesso admin completo', () => {
  assert.ok(unitsHtml.includes('function loginAnimSucesso(fn)'));
  assert.ok(unitsHtml.includes('function loginTerminal(unidade,fim)'));
  for (const html of [rootHtml, unitsHtml]) {
    assert.ok(!html.includes('mostrarFeedbackLogin("Acesso confirmado com sucesso!","success")'));
    assert.ok(!html.includes('.login-error.success'));
    assert.ok(html.includes('CONTROLE GERAL - ADMIN</a>'));
    assert.ok(html.includes('aria-label="Acessar o Controle Geral - Admin"'));
  }
  assert.ok(!unitsHtml.includes("mostrarModalInfo('LOGIN REALIZADO COM SUCESSO!'"));
});

test('/admin/: saudação superior usa perfil autenticado e horário de São Luís', () => {
  const greetingPosition = adminHtml.indexOf('id="adminGreetingBar"');
  const statsPosition = adminHtml.indexOf('<!-- ESTATÍSTICAS -->');
  assert.ok(greetingPosition >= 0 && greetingPosition < statsPosition);
  assert.ok(adminHtml.includes('window.APP_AUTH_USER || {}'));
  assert.ok(adminHtml.includes('timeZone: "America/Fortaleza"'));
  assert.ok(adminHtml.includes('atualizarSaudacaoAdmin();'));

  const nameHelperMatch = adminHtml.match(/function capitalizarNomeSaudacaoAdmin\(valor\)\s*\{[\s\S]*?\n    \}/);
  const formatterMatch = adminHtml.match(/function formatarNomeSaudacaoAdmin\(user\)\s*\{[\s\S]*?\n    \}/);
  const periodMatch = adminHtml.match(/function obterPeriodoSaudacaoAdmin\(hora\)\s*\{[\s\S]*?\n    \}/);
  assert.ok(nameHelperMatch && formatterMatch && periodMatch);
  const nameHelper = vm.runInNewContext('(' + nameHelperMatch[0] + ')');
  const formatter = vm.runInNewContext('(' + formatterMatch[0] + ')', { capitalizarNomeSaudacaoAdmin: nameHelper });
  const period = vm.runInNewContext('(' + periodMatch[0] + ')');

  assert.equal(formatter({ role: 'super_admin', displayName: 'ADMINISTRADOR MASTER - YURI CRUZ' }), 'Yuri Cruz');
  assert.equal(formatter({ role: 'sme', displayName: 'SR. INÁCIO - SME' }), 'Sr. Inácio');
  assert.equal(formatter({ role: 'cme', displayName: 'SR. RENATO - CME' }), 'Sr. Renato');
  assert.equal(formatter({ role: 'supervisor', displayName: 'SUPERVISÃO' }), 'Supervisão');
  assert.equal(formatter({ role: 'supervisor_cme', displayName: 'SUPERVISÃO - CME' }), 'Supervisão - CME');
  assert.equal(formatter({ role: 'director', displayName: 'DIRETOR - UPR DE AÇAILÂNDIA' }), 'Diretor da UPR de Açailândia');

  assert.equal(period(8).mensagem, 'Bom dia');
  assert.equal(period(8).emoji, '☀️');
  assert.equal(period(14).mensagem, 'Boa tarde');
  assert.equal(period(14).emoji, '🌤️');
  assert.equal(period(21).mensagem, 'Boa noite');
  assert.equal(period(21).emoji, '🌙');
});

test('perfil administrativo é salvo também no envio e na saída da página para sobreviver ao Ctrl+F5', () => {
  assert.ok(authScript.includes('adminAccountSelect.addEventListener("input",persistRememberedAccount);'));
  assert.ok(authScript.includes('window.addEventListener("pagehide",persistRememberedAccount);'));
  assert.ok(authScript.includes('window.addEventListener("beforeunload",persistRememberedAccount);'));
  assert.ok(authScript.includes('if(!window.APP_CHAT_ADMIN_ONLY)persistRememberedAccount();'));
  assert.ok(authScript.includes('if(!window.APP_CHAT_ADMIN_ONLY){'));
});

test('perfil administrativo escolhido é salvo e não é apagado quando a lista temporariamente não o contém', () => {
  assert.ok(!authScript.includes('adminRememberAccount'));
  assert.ok(authScript.includes('O último perfil selecionado será lembrado neste dispositivo.'));
  assert.ok(authScript.includes('restoreRememberedAccount(options);'));
  assert.ok(authScript.includes('adminAccountSelect.addEventListener("change",persistRememberedAccount);'));

  const persistMatch = authScript.match(/function persistRememberedAccount\(\)\s*\{[\s\S]*?\n  \}/);
  const restoreMatch = authScript.match(/function restoreRememberedAccount\(options\)\s*\{[\s\S]*?\n  \}/);
  const credentialsMatch = authScript.match(/function restoreAdminCredentials\(\)\s*\{[\s\S]*?\n  \}/);
  assert.ok(persistMatch && restoreMatch && credentialsMatch);

  const profileKey = 'painel_tc_admin_perfil_unidade_v1';
  const rememberKey = 'painel_tc_admin_lembrar_perfil_unidade_v1';
  const values = new Map([[rememberKey, '1']]);
  const storage = {
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) { values.set(key, String(value)); },
    removeItem(key) { values.delete(key); }
  };
  const context = {
    window: { APP_CHAT_ADMIN_ONLY: false },
    localStorage: storage,
    adminAccountSelect: { value: 'profile-director-01' },
    ADMIN_ACCOUNT_KEY: profileKey,
    ADMIN_REMEMBER_ACCOUNT_KEY: rememberKey
  };

  vm.runInNewContext(persistMatch[0] + '; persistRememberedAccount();', context);
  assert.equal(values.get(profileKey), 'profile-director-01');
  assert.equal(values.has(rememberKey), false);

  context.adminAccountSelect.value = '';
  vm.runInNewContext(persistMatch[0] + '; persistRememberedAccount();', context);
  assert.equal(values.get(profileKey), 'profile-director-01');

  vm.runInNewContext(restoreMatch[0] + '; restoreRememberedAccount(options);', {
    ...context,
    options: [{ key: 'other-profile' }, { key: 'profile-director-01' }]
  });
  assert.equal(context.adminAccountSelect.value, 'profile-director-01');

  values.set(profileKey, 'profile-director-01');
  context.adminAccountSelect.value = '';
  vm.runInNewContext(restoreMatch[0] + '; restoreRememberedAccount(options);', {
    ...context,
    options: [{ key: 'other-profile' }]
  });
  assert.equal(values.get(profileKey), 'profile-director-01');
  assert.equal(context.adminAccountSelect.value, '');

  // Quando o perfil reaparece na lista, a preferência anteriormente salva é restaurada.
  vm.runInNewContext(restoreMatch[0] + '; restoreRememberedAccount(options);', {
    ...context,
    options: [{ key: 'other-profile' }, { key: 'profile-director-01' }]
  });
  assert.equal(values.get(profileKey), 'profile-director-01');
  assert.equal(context.adminAccountSelect.value, 'profile-director-01');

  // A tela exclusiva do Chat usa o mesmo localStorage da origem.
  // Ela não pode apagar a seleção salva pelo Controle Geral.
  values.set(profileKey, 'profile-chat');
  context.window.APP_CHAT_ADMIN_ONLY = true;
  vm.runInNewContext(persistMatch[0] + '; persistRememberedAccount();', context);
  assert.equal(values.get(profileKey), 'profile-chat');
  context.rememberPasswordCheckbox = { checked: false };
  context.adminPasswordInput = { value: '' };
  context.ADMIN_PASSWORD_KEY = 'admin-password';
  context.ADMIN_REMEMBER_PASSWORD_KEY = 'remember-password';
  vm.runInNewContext(credentialsMatch[0] + '; restoreAdminCredentials();', context);
  assert.equal(values.get(profileKey), 'profile-chat');
});

test('perfis de supervisão não exibem contagem de unidades no seletor', () => {
  assert.ok(authScript.includes('function displayAdminAccountLabel(label)'));
  assert.ok(authScript.includes('return String(label || "").replace'));
  assert.equal(authScript.split('option.textContent=displayAdminAccountLabel(item.label);').length - 1, 2);
  const countPattern = /\s*\(\d+\s+UNIDADES?\)\s*$/i;
  assert.equal('SUPERVISÃO (28 UNIDADES)'.replace(countPattern, ''), 'SUPERVISÃO');
  assert.equal('SUPERVISÃO - CME (9 UNIDADES)'.replace(countPattern, ''), 'SUPERVISÃO - CME');
});

test('login administrativo mantém a senha digitada após autenticação bem-sucedida', () => {
  const successStart = authScript.indexOf('} else if (result && result.success) {');
  assert.notEqual(successStart, -1);
  const successEnd = authScript.indexOf('} else {', successStart + 1);
  assert.notEqual(successEnd, -1);
  const successBranch = authScript.slice(successStart, successEnd);
  assert.ok(successBranch.includes('persistRememberedPassword();'));
  assert.ok(successBranch.includes('authenticated(result.user, false, true);'));
  assert.ok(!successBranch.includes('adminAuthPassword").value = ""'));
  assert.ok(authScript.includes('document.getElementById("adminAuthPassword").value = "";'));
});

test('confirmação verde de acesso concluído permanece exclusiva do login admin', () => {
  assert.ok(authScript.includes('function showAdminLoginSuccessNotice()'));
  assert.ok(authScript.includes('if (!isAdminDashboardRoute) return Promise.resolve();'));
  assert.ok(authScript.includes('if (showLoginSuccessNotice && isAdminDashboardRoute)'));
  assert.ok(authScript.includes('showAdminLoginSuccessNotice().then(() => revealAdminDashboard());'));
  assert.ok(authScript.includes('message.textContent = "Acesso confirmado com sucesso!";'));
  assert.ok(!rootHtml.includes('mostrarFeedbackLogin("Acesso confirmado com sucesso!","success")'));
  assert.ok(!unitsHtml.includes('mostrarFeedbackLogin("Acesso confirmado com sucesso!","success")'));
});


test('painel administrativo impede seleção/arraste só na interface principal, preservando campos e modais', () => {
  const protectionStyle = adminHtml.match(new RegExp('/\\* Painel administrativo: textos informativos[\\s\\S]*?\\*/([\\s\\S]*?)<\\/style>'));
  assert.ok(protectionStyle, 'CSS da proteção deve existir');
  assert.match(protectionStyle[1], new RegExp('\\.admin-static-ui,\\s*\\.admin-static-ui \\*'));
  assert.match(protectionStyle[1], /user-select: none !important/);
  assert.match(protectionStyle[1], new RegExp('\\.admin-static-ui img[\\s\\S]*?pointer-events: none !important'));
  assert.match(protectionStyle[1], new RegExp('\\.admin-static-ui input,[\\s\\S]*?user-select: text !important'));
  assert.ok(adminHtml.includes('<div class="page admin-static-ui">'));
  assert.ok(adminHtml.includes('<div class="footer admin-static-ui">'));
  assert.ok(adminHtml.includes('<div class="lateral-pilha admin-static-ui" id="lateralPilha">'));
  const modalPosition = adminHtml.indexOf('<div class="modal-overlay" id="modalObservacao"');
  const lateralPosition = adminHtml.indexOf('<div class="lateral-pilha admin-static-ui"');
  assert.ok(lateralPosition >= 0 && modalPosition > lateralPosition);
  assert.ok(adminHtml.includes("protectedSelector = '.admin-static-ui'"));
  assert.ok(adminHtml.includes("editableSelector = 'input, textarea, [contenteditable=\"true\"], [contenteditable=\"\"]'"));
  assert.ok(adminHtml.includes("addEventListener('selectstart'"));
  assert.ok(adminHtml.includes("addEventListener('dragstart'"));
});

test('proteção administrativa bloqueia arraste/seleção dos painéis, sem bloquear modais ou campos', () => {
  const start = adminHtml.indexOf('/* Proteção da interface administrativa');
  const scriptStart = adminHtml.lastIndexOf('<script>', start);
  const scriptEnd = adminHtml.indexOf('</script>', start) + 9;
  assert.ok(start >= 0 && scriptStart >= 0 && scriptEnd > scriptStart);
  const script = adminHtml.slice(scriptStart + 8, scriptEnd - 9);
  assert.doesNotThrow(() => new vm.Script(script, { filename: 'admin-selection-protection.js' }));

  class FakeElement {
    constructor(protectedArea, editable) { this.protectedArea = protectedArea; this.editable = editable; }
    closest(selector) {
      if (selector === '.admin-static-ui') return this.protectedArea ? this : null;
      if (selector.startsWith('input') || selector.includes('contenteditable')) return this.editable ? this : null;
      return null;
    }
  }
  const listeners = {};
  const context = { Element: FakeElement, document: { addEventListener: (name, callback) => { listeners[name] = callback; } } };
  vm.runInNewContext(script, context, { filename: 'admin-selection-protection.js' });
  function dispatch(name, target) {
    let prevented = false;
    listeners[name]({ target, preventDefault: () => { prevented = true; } });
    return prevented;
  }
  assert.equal(dispatch('selectstart', new FakeElement(true, false)), true, 'texto do painel não deve ser selecionável');
  assert.equal(dispatch('dragstart', new FakeElement(true, false)), true, 'brasão/elemento do painel não deve ser arrastável');
  assert.equal(dispatch('selectstart', new FakeElement(true, true)), false, 'campos continuam selecionáveis/editáveis');
  assert.equal(dispatch('dragstart', new FakeElement(true, true)), false, 'campos mantêm comportamento nativo');
  assert.equal(dispatch('selectstart', new FakeElement(false, false)), false, 'modais fora do escopo permanecem livres');
  assert.equal(dispatch('dragstart', new FakeElement(false, false)), false, 'modais não têm arraste bloqueado por este script');
});

test('login de diretor mantém a troca obrigatória visível sobre a tela de login admin', () => {
  assert.ok(authScript.includes('html.admin-auth-pending body>*:not(#adminAuthOverlay):not(#forcePasswordOverlay)'));
  assert.ok(authScript.includes('if (user && user.mustChangePassword)'));
  assert.ok(authScript.includes('window.APP_PASSWORD.requireChange(user, () => bootstrapChat(user))'));
  assert.ok(authScript.includes('A tela de troca obrigatória de senha não foi carregada'));
  assert.ok(passwordScript.includes('window.APP_PASSWORD={requireChange(_user,onComplete)'));
  assert.ok(passwordScript.includes('const current=forced?"":byId("forceCurrentPassword").value'));
  assert.ok(passwordScript.includes('.changePassword(current,next)'));
});

test('máscara inicial das telas administrativas mantém o modal obrigatório de senha visível', () => {
  const selector = 'html.admin-auth-pending body>*:not(#adminAuthOverlay):not(#forcePasswordOverlay)';
  assert.ok(adminHtml.includes(selector));
  assert.ok(adminUsersHtml.includes(selector));
});

test('Worker admite a troca quando must_change_password está ativo e libera após salvar', () => {
  assert.ok(workerScript.includes('const ROLE_SUPERVISION = new Set(["super_admin", "admin", "director"'));
  assert.ok(workerScript.includes('if (method === "changePassword")'));
  assert.ok(workerScript.includes('if (user.must_change_password && !["changePassword","authMe","logoutSession"].includes(method))'));
  assert.ok(workerScript.includes('must_change_password=0'));
  assert.ok(workerScript.includes('const allowedLoginRoles=new Set(["super_admin","admin","sme","cme","supervisor","supervisor_cme","director"])'));
  assert.ok(workerScript.includes('must_change_password,active) VALUES(?,?,?,?,?,?,?,?,?,?,?,1,1)'));
});
