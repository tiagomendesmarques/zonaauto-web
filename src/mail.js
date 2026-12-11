// Envio de emails pelo servidor SMTP do domínio (geral@zonaauto.pt).
//
// Variáveis (no Cloud Run; ver deploy/email-setup.sh):
//   SMTP_HOST   ex.: smtp-pt.securemail.pro
//   SMTP_PORT   465 (SSL)
//   SMTP_USER   geral@zonaauto.pt
//   SMTP_PASS   palavra-passe da caixa de correio (Secret Manager: zonaauto-smtp-password)
//   MAIL_TO     para onde vão os avisos do site (por omissão, SMTP_USER)
// Para testes locais: MAIL_TEST_DIR=pasta grava cada email num ficheiro .json em vez de o enviar.
const fs = require('fs');
const path = require('path');
const nodemailer = require('nodemailer');
const config = require('./config');

const smtp = () => ({
  host: process.env.SMTP_HOST || '',
  port: Number(process.env.SMTP_PORT || 465),
  user: process.env.SMTP_USER || '',
  pass: process.env.SMTP_PASS || '',
});
const mailTo = () => process.env.MAIL_TO || smtp().user || config.stand.email;
const configured = () => Boolean(process.env.MAIL_TEST_DIR || (smtp().host && smtp().user && smtp().pass));

let transporter = null;
let transporterKey = '';
function getTransporter() {
  const s = smtp();
  const key = process.env.MAIL_TEST_DIR ? `test:${process.env.MAIL_TEST_DIR}` : `${s.host}:${s.port}:${s.user}`;
  if (!transporter || key !== transporterKey) {
    transporter = process.env.MAIL_TEST_DIR
      ? nodemailer.createTransport({ jsonTransport: true })
      : nodemailer.createTransport({
        host: s.host, port: s.port, secure: s.port === 465, auth: { user: s.user, pass: s.pass },
        connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000,
      });
    transporterKey = key;
  }
  return transporter;
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Monta um email simples: título, linhas "Campo: valor" e um texto final. Devolve { text, html }.
function layout({ title, intro, rows = [], outro, link }) {
  const text = [title, '', intro, '', ...rows.filter(([, v]) => v != null && v !== '').map(([k, v]) => `${k}: ${v}`), '', outro, link ? link.url : '']
    .filter((l) => l !== undefined && l !== null).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  const html = `<!doctype html><html><body style="margin:0;background:#f5f4f9;font-family:Arial,Helvetica,sans-serif;color:#17121f">
<div style="max-width:560px;margin:0 auto;padding:24px 16px">
<div style="background:#0e001e;color:#fff;border-radius:14px 14px 0 0;padding:18px 22px;font-weight:bold;font-size:18px">${esc(config.stand.name)}</div>
<div style="background:#fff;border:1px solid #e4e1ee;border-top:0;border-radius:0 0 14px 14px;padding:22px">
<h1 style="margin:0 0 12px;font-size:20px">${esc(title)}</h1>
${intro ? `<p style="margin:0 0 16px;line-height:1.5">${esc(intro).replace(/\n/g, '<br>')}</p>` : ''}
${rows.length ? `<table style="width:100%;border-collapse:collapse;font-size:15px">${rows.filter(([, v]) => v != null && v !== '')
    .map(([k, v]) => `<tr><td style="padding:6px 10px 6px 0;color:#6b6680;vertical-align:top;white-space:nowrap">${esc(k)}</td><td style="padding:6px 0;vertical-align:top">${esc(v).replace(/\n/g, '<br>')}</td></tr>`).join('')}</table>` : ''}
${outro ? `<p style="margin:16px 0 0;line-height:1.5">${esc(outro).replace(/\n/g, '<br>')}</p>` : ''}
${link ? `<p style="margin:20px 0 0"><a href="${esc(link.url)}" style="display:inline-block;background:#542be4;color:#fff;text-decoration:none;padding:12px 20px;border-radius:999px;font-weight:bold">${esc(link.label)}</a></p>` : ''}
</div>
<p style="font-size:12px;color:#6b6680;margin:14px 4px 0">${esc(config.stand.name)} · ${esc(config.stand.street)}, ${esc(config.stand.city)} · ${esc(config.siteUrl.replace(/^https?:\/\//, ''))}</p>
</div></body></html>`;
  return { text, html };
}

/**
 * Envia um email. `to` por omissão é a caixa do stand. Lança erro se falhar ou se o envio não estiver configurado.
 * Devolve o messageId.
 */
async function send({ to = mailTo(), subject, replyTo, title, intro, rows, outro, link }) {
  if (!configured()) throw new Error('O envio de emails não está configurado (faltam SMTP_HOST, SMTP_USER ou SMTP_PASS).');
  const { text, html } = layout({ title: title || subject, intro, rows, outro, link });
  const from = `"${config.stand.name}" <${smtp().user || config.stand.email}>`;
  const info = await getTransporter().sendMail({ from, to, subject, text, html, ...(replyTo ? { replyTo } : {}) });
  if (process.env.MAIL_TEST_DIR) {
    fs.mkdirSync(process.env.MAIL_TEST_DIR, { recursive: true });
    fs.writeFileSync(path.join(process.env.MAIL_TEST_DIR, `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.json`), info.message);
  }
  return info.messageId;
}

module.exports = { send, configured, mailTo, layout };
