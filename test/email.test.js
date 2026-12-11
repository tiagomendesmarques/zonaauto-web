// Formulário de contactos (validação) e emails (texto e HTML).
const test = require('node:test');
const assert = require('node:assert/strict');
const { parse } = require('../src/mensagens');
const mail = require('../src/mail');

test('contactos: validação do formulário', () => {
  const base = { nome: 'Ana', mensagem: 'Queria saber do Volvo', email: 'Ana@Exemplo.pt', telemovel: '' };
  const ok = parse(base);
  assert.equal(ok.error, null);
  assert.equal(ok.form.email, 'ana@exemplo.pt');
  assert.equal(parse({ ...base, email: '', telemovel: '912 345 678' }).error, null);
  assert.equal(parse({ ...base, nome: ' ' }).error, 'campos');
  assert.equal(parse({ ...base, mensagem: '' }).error, 'campos');
  assert.equal(parse({ ...base, email: '', telemovel: '' }).error, 'contacto');
  assert.equal(parse({ ...base, email: 'ana' }).error, 'email');
  assert.equal(parse({ ...base, email: '', telemovel: '123' }).error, 'email');
  // campos a mais são ignorados, e o campo-armadilha passa (é tratado na rota)
  assert.equal(parse({ ...base, extra: 'x', website: 'http://spam' }).form.website, 'http://spam');
});

test('email: texto e HTML, com o conteúdo escapado', () => {
  const { text, html } = mail.layout({
    title: 'Nova mensagem', intro: 'Olá', rows: [['Nome', '<b>Ana</b>'], ['Vazio', ''], ['Mensagem', 'linha 1\nlinha 2']],
    link: { url: 'https://zonaauto.pt/gestao/', label: 'Ver' },
  });
  assert.match(text, /Nome: <b>Ana<\/b>/);
  assert.doesNotMatch(text, /Vazio/);
  assert.match(html, /&lt;b&gt;Ana&lt;\/b&gt;/);
  assert.match(html, /linha 1<br>linha 2/);
  assert.doesNotMatch(html, /Vazio/);
});

test('email: sem SMTP configurado, o envio falha com uma mensagem clara', async () => {
  const saved = { ...process.env };
  delete process.env.MAIL_TEST_DIR; delete process.env.SMTP_HOST; delete process.env.SMTP_PASS;
  assert.equal(mail.configured(), false);
  await assert.rejects(mail.send({ subject: 'x', title: 'x' }), /não está configurado/);
  Object.assign(process.env, saved);
});
