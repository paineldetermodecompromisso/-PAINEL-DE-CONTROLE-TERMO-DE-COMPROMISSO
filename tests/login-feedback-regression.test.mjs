import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const rootHtml = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const unitsHtml = readFileSync(new URL('../public/unidades/index.html', import.meta.url), 'utf8');
const authScript = readFileSync(new URL('../public/shared/admin-auth.js', import.meta.url), 'utf8');
const passwordScript = readFileSync(new URL('../public/shared/password-change.js', import.meta.url), 'utf8');
const workerScript = readFileSync(new URL('../cloudflare/worker/worker.js', import.meta.url), 'utf8');

for (const [screen, html] of [['login principal', rootHtml], ['/unidades/', unitsHtml]]) {
  test(screen + ': confirmação verde e erro vermelho usam o mesmo componente', () => {
    assert.ok(html.includes('.login-error.success'));
    assert.ok(html.includes('Acesso confirmado com sucesso!'));
    assert.ok(html.includes('mostrarFeedbackLogin("Acesso confirmado com sucesso!","success")'));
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

test('login de diretor mantém a troca obrigatória visível sobre a tela de login admin', () => {
  assert.ok(authScript.includes('html.admin-auth-pending body>*:not(#adminAuthOverlay):not(#forcePasswordOverlay)'));
  assert.ok(authScript.includes('if (user && user.mustChangePassword)'));
  assert.ok(authScript.includes('window.APP_PASSWORD.requireChange(user, () => bootstrapChat(user))'));
  assert.ok(authScript.includes('A tela de troca obrigatória de senha não foi carregada'));
  assert.ok(passwordScript.includes('window.APP_PASSWORD={requireChange(_user,onComplete)'));
  assert.ok(passwordScript.includes('const current=forced?"":byId("forceCurrentPassword").value'));
  assert.ok(passwordScript.includes('.changePassword(current,next)'));
});

test('Worker admite a troca quando must_change_password está ativo e libera após salvar', () => {
  assert.ok(workerScript.includes('const ROLE_SUPERVISION = new Set(["super_admin", "admin", "director"'));
  assert.ok(workerScript.includes('if (method === "changePassword")'));
  assert.ok(workerScript.includes('if (user.must_change_password && !["changePassword","authMe","logoutSession"].includes(method))'));
  assert.ok(workerScript.includes('must_change_password=0'));
});
