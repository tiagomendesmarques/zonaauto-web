# Zona Auto — site com inventário automático do Standvirtual

O stand só tem de publicar as viaturas no Standvirtual. Este site lê o inventário de
`https://zonaautopt.standvirtual.com/inventory` sozinho e mostra todas as viaturas
(fotos, preço, características, equipamento e descrição). As viaturas vendidas ou
retiradas do Standvirtual desaparecem do site na sincronização seguinte.

## Como funciona

```
Standvirtual ──(a cada 30 min)──▶ Cloud Run (Node.js) ──▶ zonaauto.pt
                                     │
                                     └── último inventário guardado em Cloud Storage
```

- **Um único serviço** Node.js/Express em Cloud Run. Sem base de dados e sem WordPress.
- A leitura usa a página de inventário do stand (preço, fotos, características) e a página de cada
  anúncio (descrição, todas as fotos, equipamento). Se a página de um anúncio falhar, a viatura
  aparece na mesma com os dados do inventário.
- **Cloud Scheduler** chama `/tarefas/sincronizar` a cada 30 minutos.
- O inventário fica em memória e é guardado num bucket do Cloud Storage. Assim o site
  arranca de imediato e continua a mostrar as viaturas se o Standvirtual estiver em baixo.
- Se uma sincronização trouxer de repente muito menos viaturas (possível erro de leitura),
  o site mantém o inventário anterior até a sincronização seguinte confirmar o número.
- Custo estimado: praticamente zero (fica dentro do nível gratuito do Cloud Run com este tráfego).

## Páginas

| URL | Conteúdo |
|---|---|
| `/` | Destaque, pesquisa rápida, stock, como funciona, serviços, importação, perguntas frequentes |
| `/stock/` | Todas as viaturas, com filtros (marca, modelo, combustível, caixa, segmento, preço, ano, km) e ordenação |
| `/stock/<marca-modelo-ano-ref>/` | Galeria, preço, características agrupadas, equipamento, descrição, WhatsApp e telefone |
| `/contactos/` | Formulário que envia a mensagem por email ao stand e a guarda na área de gestão (sem WhatsApp) |
| `/importacao/` | Formulário que abre o WhatsApp do stand com o pedido já escrito |
| `/apoio-eletrico-simulador-2027/` | Simulador do apoio de 2027 para famílias carenciadas comprarem carro elétrico (o contacto fica gravado antes de se ver o resultado) |
| `/politica-de-privacidade/`, `/termos-e-condicoes-de-utilizacao/` | Textos legais do site anterior |
| `/foto/<id>/<tamanho>.jpg` | Fotos do Standvirtual servidas pelo próprio site, com cache |
| `/sitemap.xml`, `/robots.txt` | SEO (cada viatura tem também dados estruturados schema.org) |
| `/estado` | Estado: nº de viaturas, última sincronização, último erro |
| `/api/viaturas` | Inventário em JSON |
| `/blog/`, `/blog/page/{n}/` | Lista de artigos (12 por página) |
| `/blog/{slug}/` | Artigo, com perguntas frequentes, fontes e dados estruturados para o Google |
| `/feed/` | RSS dos últimos 20 artigos |
| `/api/v1/artigos/` | API para criar e gerir artigos (ver [docs/API_ARTIGOS.md](docs/API_ARTIGOS.md)) |
| `/api/leads` | Grava os contactos do simulador (Firestore, coleção `leads`) |

Os endereços antigos do WordPress (`/listings/...`) redirecionam para a viatura correspondente ou para o stock.

## Correr localmente

```bash
npm install
npm run sync     # testa a leitura do Standvirtual e grava data/inventory.json
# (atrás de um proxy HTTP, prefixar com NODE_USE_ENV_PROXY=1)
npm start        # http://localhost:8080
```

## Publicar no Google Cloud (uma só vez)

O mais simples é usar o **Cloud Shell** (https://shell.cloud.google.com), que já tem o `gcloud`:

```bash
gh auth login                      # para clonar o repositório privado e criar as variáveis do GitHub
gh repo clone tiagomendesmarques/zonaauto-web && cd zonaauto-web
PROJECT_ID=o-meu-projeto ./deploy.sh
```

O `deploy.sh` cria tudo: Cloud Run, bucket do inventário, a sincronização a cada 30 minutos e a
ligação do GitHub ao projeto (Workload Identity, sem chaves guardadas no GitHub). Pode ser
corrido de novo sem problema. No fim mostra o endereço do site.

Para usar o domínio: Cloud Run → `zonaauto` → *Domínios personalizados* → `zonaauto.pt`, e
copiar os registos DNS indicados para o fornecedor do domínio.

## Atualizações

| O quê | Como acontece |
|---|---|
| Carros (novos, vendidos, preços, fotos) | Automático. O Cloud Scheduler sincroniza com o Standvirtual a cada 30 minutos. |
| Código, textos ou design | Automático. Cada `git push` para `main` publica uma nova versão (GitHub Actions → Cloud Run). |
| Telefone, horário, morada | Editar `env.yaml` e correr `./deploy.sh`, ou mudar as variáveis no Cloud Run. |

Se uma publicação falhar, o Cloud Run continua a servir a versão anterior. Para voltar atrás:
Cloud Run → `zonaauto` → *Revisões* → enviar o tráfego para a revisão anterior.

## Blog

Os artigos entram pela API (`/api/v1/artigos/`), pensada para uma tarefa agendada do Claude: cada
artigo leva uma pontuação SEO de 0 a 100 e é recusado se tiver erros. Ficam guardados no Firestore;
as imagens do Pexels são convertidas para WebP e guardadas no bucket, as do Unsplash ficam no Unsplash.
Não há back-office. Instalar uma vez: `PROJECT_ID=o-meu-projeto ./deploy/blog-setup.sh`.
Tudo sobre a API: [docs/API_ARTIGOS.md](docs/API_ARTIGOS.md).

## Simulador do apoio a carros elétricos

`/apoio-eletrico-simulador-2027/`: 5 perguntas, contacto obrigatório e depois o resultado (tem direito, perto do limite,
acima do limite) com as contas do apoio. As regras anunciadas estão todas em `RULES`, no topo de
`public/js/apoio-eletrico-regras.js`; quando sair o regulamento, muda-se só aí (as contas do servidor e
os testes usam o mesmo ficheiro). A prestação indicativa do crédito (120 meses, TAEG de referência de 11%)
está também em `RULES` (`creditMonths`, `creditRate`).

Os contactos ficam no Firestore, na coleção `leads` (consola do GCP → Firestore), com as respostas,
o resultado recalculado no servidor e o texto e a data do consentimento. Máximo de 10 contactos por hora
por IP e 500 no total; um campo escondido apanha bots.

## Email

O formulário de contactos e o simulador do apoio elétrico comunicam por email, sem WhatsApp:
- **Contactos:** cada mensagem é enviada para `geral@zonaauto.pt` (com "Responder" para a pessoa) e fica
  guardada no Firestore (coleção `mensagens`), visível em `/gestao/mensagens/`.
- **Simulador:** cada simulação envia um aviso ao stand e um resumo à pessoa.
- Envio pelo SMTP do domínio (`smtp-pt.securemail.pro`, porta 465). A palavra-passe fica no Secret Manager
  (`zonaauto-smtp-password`); ligar uma vez com `PROJECT_ID=… ./deploy/email-setup.sh`.
- Se o email falhar ou ainda não estiver ligado, nada se perde: fica tudo na área de gestão.

## Área de gestão (escondida)

`/gestao/`: lista das simulações (e, em `/gestao/mensagens/`, das mensagens do formulário de contactos), com filtros, estado (novo, contactado, interessado, sem
interesse), nota, botão para apagar e exportação para Excel (CSV). Não há ligações para lá, não entra
no sitemap e as páginas pedem para não ser indexadas. Entra-se com a conta Google; só os emails de
`ADMIN_EMAILS` têm acesso, e a sessão dura 12 horas.

Ligar uma vez: criar no GCP um cliente OAuth do tipo "Aplicação Web" (origem `https://zonaauto.pt`,
redirecionamento `https://zonaauto.pt/gestao/entrar`) e correr
`PROJECT_ID=… GOOGLE_CLIENT_ID=… ADMIN_EMAILS=… ./deploy/gestao-setup.sh`.

## Medição (Google Tag Manager / Meta)

O site carrega o GTM `GTM-NNQ8RX77` (variável `GTM_ID`) e envia para o `dataLayer`:

| Evento | Quando | Parâmetros |
|---|---|---|
| `whatsapp_click` | Qualquer botão de WhatsApp, incluindo os formulários | `contacto_local`, e na página de uma viatura `viatura`, `valor`, `moeda` |
| `telefone_click` | Clique num número de telefone | os mesmos |
| `lead_simulador` | Contacto gravado no simulador do apoio a carros elétricos | `contacto_local` (`simulador_apoio_eletrico`), `resultado` (`ok`, `warn`, `no`) |

`contacto_local`: `botao_flutuante`, `rodape`, `viatura_informacoes`, `viatura_agendar_visita`,
`viatura_marcar_visita`, `formulario_contactos`, `formulario_importacao`, `stock_vazio`, `simulador_apoio_eletrico`, `cabecalho`, `pagina`.

## Personalizar

- Cores e fontes: variáveis no topo de `public/css/style.css`.
- Imagens e logótipo: `public/img/`.
- Dados do stand: `env.yaml` (ver `env.example.yaml`).
- Textos: `views/*.ejs`.
- Leitura do Standvirtual: `src/scraper.js`.
