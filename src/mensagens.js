// Formulário de contactos (/contactos/): cada mensagem fica guardada no Firestore (coleção "mensagens",
// visível na área de gestão) e é enviada por email para a caixa do stand, com "Responder" para a pessoa.
const crypto = require('crypto');
const { z } = require('zod');
const config = require('./config');
const db = require('./blog/db');
const mail = require('./mail');

const LIMITE_IP = { pedidos: 5, segundos: 3600 };

const fields = z.object({
  nome: z.string().trim().min(1).max(120),
  telemovel: z.string().trim().max(30).optional().default(''),
  email: z.string().trim().toLowerCase().max(200).optional().default(''),
  mensagem: z.string().trim().min(1).max(4000),
  website: z.string().max(500).optional().default(''),
}).superRefine((v, ctx) => {
  if (v.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email)) ctx.addIssue({ code: 'custom', path: ['email'], message: 'email' });
  const digits = v.telemovel.replace(/\D/g, '');
  if (v.telemovel && (digits.length < 9 || digits.length > 15)) ctx.addIssue({ code: 'custom', path: ['telemovel'], message: 'telemovel' });
  if (!v.email && !v.telemovel) ctx.addIssue({ code: 'custom', path: ['email'], message: 'contacto' });
});

const ipKey = (ip) => crypto.createHash('sha256').update(String(ip || '')).digest('hex').slice(0, 16);

// Valida o formulário. Devolve { form, error } (error: null, 'campos', 'contacto' ou 'email').
function parse(body) {
  const form = {};
  for (const k of ['nome', 'telemovel', 'email', 'mensagem', 'website']) form[k] = String(body?.[k] ?? '').slice(0, 4000);
  const r = fields.safeParse(form);
  if (r.success) return { form: r.data, error: null };
  const issues = r.error.issues.map((i) => `${i.path[0]}:${i.message}`);
  const error = issues.some((i) => i.startsWith('nome') || i.startsWith('mensagem')) ? 'campos'
    : issues.includes('email:contacto') ? 'contacto' : 'email';
  return { form, error };
}

/**
 * Guarda e envia uma mensagem. Devolve { ok, limited }. ok = ficou guardada OU foi enviada por email
 * (assim, se o email falhar, a mensagem continua visível na área de gestão).
 */
async function receive(form, ip) {
  try {
    if (!(await db.guarded(() => db.rateLimit(`contactos-${ipKey(ip)}`, LIMITE_IP.pedidos, LIMITE_IP.segundos)))) return { ok: false, limited: true };
  } catch { /* sem Firestore não há limite, mas o email ainda segue */ }

  const doc = { origem: 'formulario-contactos', criadoEm: new Date(), nome: form.nome, telemovel: form.telemovel, email: form.email, mensagem: form.mensagem, estado: 'novo' };
  let saved = false;
  let sent = false;
  try {
    await db.guarded(() => db.firestore().collection('mensagens').add(doc));
    saved = true;
  } catch (err) {
    console.error('[contactos] não foi possível guardar:', err.message);
  }
  try {
    await mail.send({
      subject: `Contacto pelo site: ${form.nome}`,
      replyTo: form.email || undefined,
      title: 'Nova mensagem pelo site',
      intro: form.email ? 'Para responder, basta carregar em "Responder".' : 'A pessoa não deixou email: responde por telefone.',
      rows: [['Nome', form.nome], ['Telemóvel', form.telemovel], ['Email', form.email], ['Mensagem', form.mensagem]],
      link: { url: `${config.siteUrl}/gestao/mensagens/`, label: 'Ver na área de gestão' },
    });
    sent = true;
  } catch (err) {
    console.error('[contactos] não foi possível enviar o email:', err.message);
  }
  return { ok: saved || sent, saved, sent };
}

module.exports = { parse, receive };
