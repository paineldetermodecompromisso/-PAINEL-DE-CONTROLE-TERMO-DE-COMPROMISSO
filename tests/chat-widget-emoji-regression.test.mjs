import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const widget = readFileSync(new URL('../public/shared/chat-widget.js', import.meta.url), 'utf8');

function getEmojiOnlyHelper() {
  const start = widget.indexOf('function isEmojiOnlyText(value){');
  const end = widget.indexOf('\n function draw(messages)', start);
  assert.ok(start >= 0 && end > start, 'helper de detecção de mensagens somente com emojis deve existir');
  return new Function(widget.slice(start, end) + '\nreturn isEmojiOnlyText;')();
}

test('o chat das unidades reconhece mensagens compostas somente por emojis', () => {
  const isEmojiOnlyText = getEmojiOnlyHelper();
  for (const value of ['🙂', '😂 ❤️', '🇧🇷', '1️⃣', '👍🏽', '👨‍👩‍👧‍👦']) {
    assert.equal(isEmojiOnlyText(value), true, value + ' deve ser classificado como emoji');
  }
  for (const value of ['', '   ', 'Bom dia 🙂', '🙂 tudo bem?', '👍 ok']) {
    assert.equal(isEmojiOnlyText(value), false, JSON.stringify(value) + ' contém texto ou está vazio');
  }
});

test('somente mensagens sem texto e sem imagem recebem a classe de emoji ampliado', () => {
  assert.ok(widget.includes('const hasImageAttachments=(m.attachments||[]).some(a=>String(a.mime_type||"").startsWith("image/"));'));
  assert.ok(widget.includes('const emojiOnly=!hasImageAttachments&&isEmojiOnlyText(m.body);'));
  assert.ok(widget.includes('p.className="tc-chat-body"+(emojiOnly?" emoji-only":"");'));
  assert.ok(widget.includes('if(emojiOnly)bubble.classList.add("emoji-only");'));
  assert.ok(widget.includes('.tc-chat-bubble .tc-chat-body.emoji-only{display:block;margin:0;font-size:36px;line-height:1.18;letter-spacing:.5px;text-align:center;white-space:pre-wrap}'));
  assert.ok(widget.includes('@media(prefers-reduced-motion:reduce){.tc-chat-bubble .tc-chat-body.emoji-only{font-size:32px}}'));
});

test('mensagens com texto ou imagem continuam usando a apresentação normal do chat', () => {
  const isEmojiOnlyText = getEmojiOnlyHelper();
  assert.equal(isEmojiOnlyText('Olá 🙂'), false);
  assert.ok(widget.includes('const emojiOnly=!hasImageAttachments&&isEmojiOnlyText(m.body);'));
  assert.ok(widget.includes('const hasImageAttachments=(m.attachments||[]).some(a=>String(a.mime_type||"").startsWith("image/"));'));
});
