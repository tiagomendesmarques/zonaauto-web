const path = require('path');
const express = require('express');
const compression = require('compression');
const config = require('./config');
const store = require('./store');
const photos = require('./photos');
const blog = require('./blog/routes');
const media = require('./blog/media');
const leads = require('./leads');
const admin = require('./admin');
const mensagens = require('./mensagens');

const app = express();
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, '..', 'views'));
app.set('trust proxy', true);
app.disable('x-powered-by');
app.use(compression());
app.use('/static', express.static(path.join(__dirname, '..', 'public'), { maxAge: '7d' }));
app.get('/foto/:id/:size.jpg', photos.handler);
app.get(/^\/media\/(.+)$/, media.handler);
// API de artigos: tem a sua própria leitura do corpo (JSON até 1 MB)
app.use('/api/v1/artigos', blog.apiRouter);
// Contactos do simulador do apoio a carros elétricos (JSON)
app.use('/api/leads', leads.router);
app.use(express.urlencoded({ extended: false, limit: '20kb' }));
// Endereço da página (para o canonical) e "Blog" no menu quando há artigos
app.use((req, res, next) => {
  res.locals.reqPath = req.path;
  next();
});
app.use(blog.nav);
// Área de gestão escondida (contactos do simulador). Ver src/admin.js.
app.use('/gestao', admin.router);

// ---------- helpers disponíveis nas views ----------
const nf = new Intl.NumberFormat('pt-PT', { useGrouping: 'always' }); // "9 990" e não "9990"
const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const monthNum = (m) => {
  const i = MONTHS.indexOf(String(m || '').toLowerCase());
  return i >= 0 ? String(i + 1).padStart(2, '0') : null;
};

Object.assign(app.locals, {
  stand: config.stand,
  gtmId: config.gtmId,
  // Muda a cada publicação (o Cloud Run define K_REVISION), para o browser não usar CSS/JS antigos da cache
  assetVersion: process.env.K_REVISION || Date.now().toString(36),
  siteUrl: config.siteUrl,
  fmtNum: (v) => (v != null ? nf.format(v) : '—'),
  fmtLongDate: (d) => new Intl.DateTimeFormat('pt-PT', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Lisbon' }).format(d),
  fmtPrice: (v) => (v ? `${nf.format(Math.round(v))} €` : 'Sob consulta'),
  fmtKm: (v) => (v != null ? `${nf.format(v)} km` : '—'),
  // "07/2009" quando há mês de registo
  fmtDate: (c) => (c.year ? (monthNum(c.month) ? `${monthNum(c.month)}/${c.year}` : String(c.year)) : '—'),
  // Fotos do Standvirtual servidas pelo nosso domínio, no tamanho pedido
  img: (url, size = '640x480') => (url ? photos.localPath(url, size) || url : '/static/img/sem-foto.svg'),
  carName: (c) => [c.make, c.model].filter(Boolean).join(' ') || c.title,
  // Versão do anúncio, ou segmento e potência quando o anúncio não tem versão
  carSub: (c) => c.version || [c.body, c.engineCc && (c.engineCc / 1000).toFixed(1), c.power && `${c.power} cv`].filter(Boolean).join(' · ') || c.title,
  // O número nunca vai por extenso no HTML (há bots a recolhê-lo):
  //  - WhatsApp: os links vão para /whatsapp/, que só no clique reencaminha para o wa.me;
  //  - telefone: aparece como "912 347 •••" e o browser monta o número quando a pessoa carrega em "Ver".
  waLink: (text) => `/whatsapp/${text ? `?t=${encodeURIComponent(text)}` : ''}`,
  phoneLink: (cls = '', icon = '') => {
    const national = config.stand.phone.replace(/^\+351\s*/, '');
    const coded = Buffer.from([...config.stand.phone].reverse().join('')).toString('base64');
    return `<a href="/contactos/" class="js-phone ${cls}" data-p="${coded}" rel="nofollow" title="Mostrar o número">${icon === 'circulo' ? '<span class="ic"><svg><use href="#i-phone"/></svg></span>' : icon ? '<svg><use href="#i-phone"/></svg>' : ''}<span class="num js-phone-text">${national.replace(/\d{3}$/, '•••')}</span><span class="phone-reveal">Ver</span></a>`;
  },
  mapsLink: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${config.stand.street}, ${config.stand.city}`)}`,
  mapsEmbed: `https://www.google.com/maps?q=${encodeURIComponent(`${config.stand.street}, ${config.stand.city}`)}&output=embed`,
  carUrl: (c) => `/stock/${c.slug}/`,
});

// ---------- filtros da listagem ----------
const SORTS = {
  recentes: (a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''),
  'preco-asc': (a, b) => (a.price || Infinity) - (b.price || Infinity),
  'preco-desc': (a, b) => (b.price || 0) - (a.price || 0),
  'km-asc': (a, b) => (a.km ?? Infinity) - (b.km ?? Infinity),
  'ano-desc': (a, b) => (b.year || 0) - (a.year || 0),
};
const SORT_LABELS = [
  ['recentes', 'Mais recentes'],
  ['preco-asc', 'Preço mais baixo'],
  ['preco-desc', 'Preço mais alto'],
  ['km-asc', 'Menos quilómetros'],
  ['ano-desc', 'Mais novos'],
];

function uniqueSorted(cars, field) {
  return [...new Set(cars.map((c) => c[field]).filter(Boolean))].sort((a, b) =>
    typeof a === 'number' ? a - b : String(a).localeCompare(String(b), 'pt')
  );
}

function applyFilters(cars, q) {
  const num = (v) => (v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
  const f = {
    marca: q.marca || '',
    modelo: q.modelo || '',
    combustivel: q.combustivel || '',
    caixa: q.caixa || '',
    segmento: q.segmento || '',
    precoMax: num(q.precoMax),
    anoMin: num(q.anoMin),
    kmMax: num(q.kmMax),
    q: (q.q || '').trim(),
    ordem: SORTS[q.ordem] ? q.ordem : 'recentes',
  };
  const needle = f.q.toLowerCase();
  const results = cars
    .filter(
      (c) =>
        (!f.marca || c.make === f.marca) &&
        (!f.modelo || c.model === f.modelo) &&
        (!f.combustivel || c.fuel === f.combustivel) &&
        (!f.caixa || c.gearbox === f.caixa) &&
        (!f.segmento || c.body === f.segmento) &&
        (f.precoMax == null || (c.price && c.price <= f.precoMax)) &&
        (f.anoMin == null || (c.year && c.year >= f.anoMin)) &&
        (f.kmMax == null || (c.km != null && c.km <= f.kmMax)) &&
        (!needle || `${c.title} ${c.make} ${c.model} ${c.version}`.toLowerCase().includes(needle))
    )
    .sort(SORTS[f.ordem]);
  const active = ['marca', 'modelo', 'combustivel', 'caixa', 'segmento', 'precoMax', 'anoMin', 'kmMax', 'q'].filter(
    (k) => f[k] !== '' && f[k] != null
  ).length;
  return { filters: f, results, active };
}

// Escalões de preço que fazem sentido para o stock atual
function priceSteps(cars) {
  const max = Math.max(0, ...cars.map((c) => c.price || 0));
  const steps = [5000, 7500, 10000, 12500, 15000, 20000, 25000, 30000, 40000, 50000, 75000, 100000];
  const out = steps.filter((s) => s < max);
  return max ? [...out, steps.find((s) => s >= max) || max] : steps.slice(0, 6);
}

// ---------- rotas ----------
const wrap = (fn) => (req, res, next) => fn(req, res, next).catch(next);

app.get('/', wrap(async (req, res) => {
  const cars = await store.getCars();
  res.render('home', {
    page: 'home',
    cars,
    featured: [...cars].sort(SORTS.recentes).slice(0, 8),
    makes: uniqueSorted(cars, 'make'),
    fuels: uniqueSorted(cars, 'fuel'),
    prices: priceSteps(cars),
  });
}));

app.get('/stock', wrap(async (req, res) => {
  const cars = await store.getCars();
  const { filters, results, active } = applyFilters(cars, req.query);
  res.render('stock', {
    page: 'stock',
    total: cars.length,
    results,
    filters,
    active,
    sorts: SORT_LABELS,
    makes: uniqueSorted(cars, 'make'),
    models: uniqueSorted(filters.marca ? cars.filter((c) => c.make === filters.marca) : cars, 'model'),
    fuels: uniqueSorted(cars, 'fuel'),
    gearboxes: uniqueSorted(cars, 'gearbox'),
    bodies: uniqueSorted(cars, 'body'),
    years: uniqueSorted(cars, 'year').reverse(),
    prices: priceSteps(cars),
  });
}));

app.get('/stock/:slug', wrap(async (req, res) => {
  const cars = await store.getCars();
  const id = req.params.slug.split('-').pop();
  const car = cars.find((c) => c.slug === req.params.slug) || cars.find((c) => String(c.id).toLowerCase() === id);
  if (!car) return res.status(404).render('404', { page: '', sold: true });
  if (car.slug !== req.params.slug) return res.redirect(301, `/stock/${car.slug}/`);
  const related = cars
    .filter((c) => c.id !== car.id)
    .sort(
      (a, b) =>
        (b.body === car.body) - (a.body === car.body) ||
        Math.abs((a.price || 0) - (car.price || 0)) - Math.abs((b.price || 0) - (car.price || 0))
    )
    .slice(0, 3);
  res.render('car', { page: 'stock', car, related });
}));

// Endereços antigos do WordPress
app.get(['/viaturas', '/listings', '/inventory'], (req, res) => res.redirect(301, '/stock/'));
app.get(['/listings/:slug', '/viaturas/:slug'], wrap(async (req, res) => {
  const cars = await store.getCars();
  const words = req.params.slug.split('-');
  const match = cars.find((c) => c.make && c.model && words.includes(c.make.toLowerCase()) && words.includes(c.model.toLowerCase()));
  res.redirect(301, match ? `/stock/${match.slug}/` : '/stock/');
}));
app.get(['/contact-us', '/contact'], (req, res) => res.redirect(301, '/contactos/'));

app.get('/importacao', (req, res) => res.render('importacao', { page: 'importacao', missing: false, form: {} }));
app.get('/contactos', (req, res) => res.render('contactos', { page: 'contactos', form: {}, status: req.query.enviado === '1' ? 'enviado' : null }));
const apoioRegras = require('../public/js/apoio-eletrico-regras');
const eurPt = (n) => `${nf.format(Math.round(n)).replace(/\s/g, '.')} €`;
// O simulador mudou de endereço; o antigo continua a funcionar (301)
app.get('/apoio-eletrico', (req, res) => {
  const qs = req.originalUrl.indexOf('?');
  res.redirect(301, `/apoio-eletrico-simulador-2027/${qs >= 0 ? req.originalUrl.slice(qs) : ''}`);
});
app.get('/apoio-eletrico-simulador-2027', (req, res) => res.render('apoio-eletrico', {
  page: 'apoio', consentimento: leads.CONSENTIMENTO, rules: apoioRegras.RULES, exemplo: apoioRegras.simulate(20000, false), eur: eurPt,
}));
app.get('/politica-de-privacidade', (req, res) => res.render('privacidade', { page: '' }));
app.get('/termos-e-condicoes-de-utilizacao', (req, res) => res.render('termos', { page: '' }));

// WhatsApp: reencaminha para o wa.me com a mensagem já escrita (o número não aparece no HTML).
const waUrl = (text) => `https://wa.me/${config.stand.whatsapp}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
app.get('/whatsapp', (req, res) => {
  res.set('X-Robots-Tag', 'noindex, nofollow');
  res.redirect(302, waUrl(String(req.query.t || '').slice(0, 1500)));
});

// Contactos: a mensagem é guardada e enviada por email ao stand (sem WhatsApp). Ver src/mensagens.js.
app.post('/contactos', wrap(async (req, res) => {
  const { form, error } = mensagens.parse(req.body);
  if (error) return res.status(400).render('contactos', { page: 'contactos', form, status: error });
  // Campo escondido preenchido = bot: responde como se tivesse corrido bem
  if (form.website) return res.redirect(303, '/contactos/?enviado=1');
  const r = await mensagens.receive(form, req.ip);
  if (r.limited) return res.status(429).render('contactos', { page: 'contactos', form, status: 'limite' });
  if (!r.ok) return res.status(503).render('contactos', { page: 'contactos', form, status: 'falhou' });
  res.redirect(303, '/contactos/?enviado=1');
}));

// Importação: o pedido segue pelo WhatsApp do stand, com a mensagem já escrita.
const FORMS = {
  importacao: {
    title: 'Pedido de importação',
    fields: [['nome', 'Nome'], ['telemovel', 'Telemóvel'], ['email', 'Email'], ['anuncio', 'Anúncio em vista'], ['prazo', 'Quando quer avançar'], ['detalhes', 'Detalhes']],
    required: ['nome', 'telemovel'],
  },
};

for (const [name, def] of Object.entries(FORMS)) {
  app.post(`/${name}`, (req, res) => {
    const form = {};
    for (const [k] of def.fields) form[k] = String(req.body[k] || '').trim().slice(0, 2000);
    if (def.required.some((k) => !form[k])) return res.status(400).render(name, { page: name, missing: true, form });
    const lines = def.fields.filter(([k]) => form[k]).map(([k, label]) => `${label}: ${form[k]}`);
    res.redirect(303, waUrl(`*${def.title}*\n${lines.join('\n')}`));
  });
}

app.get('/api/viaturas', wrap(async (req, res) => {
  res.json({ updatedAt: store.state.updatedAt, cars: await store.getCars() });
}));

app.get('/sitemap.xml', wrap(async (req, res) => {
  const cars = await store.getCars();
  const posts = await blog.sitemapEntries();
  const urls = [
    ...['/', '/stock/', '/importacao/', '/apoio-eletrico-simulador-2027/', '/contactos/', ...cars.map((c) => `/stock/${c.slug}/`)].map((path) => ({ path })),
    ...(posts.length ? [{ path: '/blog/', lastmod: posts.reduce((a, p) => (p.lastmod > a ? p.lastmod : a), posts[0].lastmod) }, ...posts] : []),
  ];
  res.type('application/xml').send(
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
      .map((u) => `  <url><loc>${config.siteUrl}${u.path}</loc>${u.lastmod ? `<lastmod>${u.lastmod.toISOString()}</lastmod>` : ''}</url>`)
      .join('\n')}\n</urlset>`
  );
}));

app.get('/robots.txt', (req, res) =>
  res.type('text/plain').send(`User-agent: *\nAllow: /\nDisallow: /whatsapp/\nDisallow: /api/\nSitemap: ${config.siteUrl}/sitemap.xml\n`)
);

// /healthz não funciona no Cloud Run (endereços acabados em "z" são reservados)
app.get(['/estado', '/healthz'], (req, res) =>
  res.json({ ok: true, cars: store.state.cars.length, updatedAt: store.state.updatedAt, lastError: store.state.lastError })
);

// Chamado pelo Cloud Scheduler para forçar a sincronização.
app.all('/tarefas/sincronizar', wrap(async (req, res) => {
  const token = req.get('x-sync-token') || req.query.token;
  if (!config.syncToken || token !== config.syncToken) return res.status(403).json({ ok: false });
  await store.sync();
  res.json({ ok: !store.state.lastError, cars: store.state.cars.length, error: store.state.lastError });
}));

// Limpeza diária das imagens do blog que nenhum artigo usa (Cloud Scheduler).
app.all('/tarefas/limpar-imagens', wrap(async (req, res) => {
  const token = req.get('x-sync-token') || req.query.token;
  if (!config.syncToken || token !== config.syncToken) return res.status(403).json({ ok: false });
  try {
    res.json({ ok: true, ...(await blog.cleanupImages()) });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
}));

app.use(blog.pages);
app.use(blog.redirects);
app.use((req, res) => res.status(404).render('404', { page: '', sold: false }));
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).send('Erro interno');
});

if (require.main === module) {
  store.init().then(() => {
    app.listen(config.port, () => console.log(`Zona Auto a correr em http://localhost:${config.port}`));
  });
}

module.exports = app;
