const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const PORTA = process.env.PORT || 3000;
const SENHA = process.env.SENHA;
const PASTA = process.env.PASTA_DADOS || path.join(__dirname, "dados");
const ARQUIVO = path.join(PASTA, "registros.json");
const PASTA_BACKUP = path.join(PASTA, "backups");
const MAX_BACKUPS = 100;
const LIMITE_BYTES = 2 * 1024 * 1024;

if (!SENHA) {
  console.error("ERRO: defina a variável SENHA no painel do Render.");
  process.exit(1);
}
fs.mkdirSync(PASTA_BACKUP, { recursive: true });

const HEAD_EXTRA = '<link rel="manifest" href="/manifest.json"><meta name="theme-color" content="#0E7C7B"><link rel="icon" href="/icone.svg">';
const SW_SCRIPT = '<script>if("serviceWorker" in navigator){navigator.serviceWorker.register("/sw.js");}</script>';

const MANIFEST = JSON.stringify({
  name: "Receituário",
  short_name: "Receituário",
  start_url: "/",
  scope: "/",
  display: "standalone",
  background_color: "#F3F6F8",
  theme_color: "#0E7C7B",
  icons: [{ src: "/icone.svg", sizes: "any", type: "image/svg+xml" }]
});

const ICONE = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" rx="22" fill="#0E7C7B"/><text x="50" y="68" font-size="58" text-anchor="middle" fill="#fff" font-family="Arial" font-weight="bold">R</text></svg>';

// Guarda a página principal para abrir sem internet. A lista continua no navegador.
const SW = [
  'const V = "receituario-v1";',
  'self.addEventListener("install", e => { self.skipWaiting(); e.waitUntil(caches.open(V).then(c => c.add("/").catch(() => {}))); });',
  'self.addEventListener("activate", e => { e.waitUntil(self.clients.claim()); });',
  'self.addEventListener("fetch", e => {',
  '  const u = new URL(e.request.url);',
  '  if (e.request.method !== "GET" || u.origin !== self.location.origin || u.pathname !== "/") return;',
  '  e.respondWith(fetch(e.request).then(r => { const c = r.clone(); caches.open(V).then(x => x.put("/", c)); return r; }).catch(() => caches.match("/")));',
  '});'
].join("\n");

let ultimaCopia = null;

function lerRegistros() {
  if (!fs.existsSync(ARQUIVO)) return { ok: true, lista: [] };
  try {
    const dados = JSON.parse(fs.readFileSync(ARQUIVO, "utf8"));
    return Array.isArray(dados) ? { ok: true, lista: dados } : { ok: false };
  } catch (e) {
    return { ok: false };
  }
}

function guardarCopia(texto) {
  if (texto === ultimaCopia) return;
  ultimaCopia = texto;
  const carimbo = new Date().toISOString().replace(/[:.]/g, "-");
  fs.writeFileSync(path.join(PASTA_BACKUP, "registros-" + carimbo + ".json"), texto);
  const copias = fs.readdirSync(PASTA_BACKUP).filter(f => f.endsWith(".json")).sort();
  while (copias.length > MAX_BACKUPS) fs.unlinkSync(path.join(PASTA_BACKUP, copias.shift()));
}

function gravar(lista) {
  const texto = JSON.stringify(lista, null, 2);
  const temp = ARQUIVO + ".tmp";
  fs.writeFileSync(temp, texto);
  fs.renameSync(temp, ARQUIVO);
  guardarCopia(texto);
}

// Une as listas e nunca remove nada. Vence o registro com atualizadoEm mais recente.
function mesclar(atuais, recebidos) {
  const mapa = new Map();
  atuais.forEach(r => { if (r && r.id) mapa.set(r.id, r); });
  recebidos.forEach(r => {
    if (!r || !r.id) return;
    const antigo = mapa.get(r.id);
    if (!antigo || (Number(r.atualizadoEm) || 0) >= (Number(antigo.atualizadoEm) || 0)) mapa.set(r.id, r);
  });
  return Array.from(mapa.values());
}

function autorizado(req) {
  const esperado = Buffer.from("Bearer " + SENHA);
  const recebido = Buffer.from(req.headers.authorization || "");
  return esperado.length === recebido.length && crypto.timingSafeEqual(esperado, recebido);
}

function enviar(res, status, obj) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(obj));
}

function servirPagina(res) {
  const arq = path.join(__dirname, "index.html");
  if (!fs.existsSync(arq)) return enviar(res, 404, { erro: "index.html não encontrado no repositório" });
  let html = fs.readFileSync(arq, "utf8");
  html = html.replace("</head>", HEAD_EXTRA + "</head>").replace("</body>", SW_SCRIPT + "</body>");
  res.statusCode = 200;
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.end(html);
}

const server = http.createServer((req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  if (req.method === "OPTIONS") { res.statusCode = 204; return res.end(); }

  const rota = req.url.split("?")[0];

  // Rotas públicas: página, ícone, manifesto e teste
  if (rota === "/" || rota === "/index.html") return servirPagina(res);
  if (rota === "/manifest.json") {
    res.setHeader("Content-Type", "application/manifest+json");
    return res.end(MANIFEST);
  }
  if (rota === "/icone.svg") {
    res.setHeader("Content-Type", "image/svg+xml");
    return res.end(ICONE);
  }
  if (rota === "/sw.js") {
    res.setHeader("Content-Type", "application/javascript");
    return res.end(SW);
  }
  if (rota === "/ping") return enviar(res, 200, { ok: true });

  // Rotas protegidas por senha
  if (rota !== "/lista") return enviar(res, 404, { erro: "não encontrado" });
  if (!autorizado(req)) return enviar(res, 401, { erro: "senha incorreta" });

  if (req.method === "GET") {
    const r = lerRegistros();
    if (!r.ok) return enviar(res, 500, { erro: "arquivo de dados ilegível" });
    return enviar(res, 200, r.lista);
  }

  if (req.method === "POST") {
    const partes = [];
    let tamanho = 0;
    let recusado = false;
    req.on("error", () => {});
    req.on("data", parte => {
      if (recusado) return;
      tamanho += parte.length;
      if (tamanho > LIMITE_BYTES) {
        recusado = true;
        return enviar(res, 413, { erro: "dados muito grandes" });
      }
      partes.push(parte);
    });
    req.on("end", () => {
      if (recusado) return;
      const corpo = Buffer.concat(partes).toString("utf8");
      let recebidos;
      try {
        recebidos = JSON.parse(corpo);
      } catch (e) {
        return enviar(res, 400, { erro: "JSON inválido" });
      }
      if (!Array.isArray(recebidos)) return enviar(res, 400, { erro: "esperada uma lista" });

      const atual = lerRegistros();
      if (!atual.ok) return enviar(res, 500, { erro: "arquivo de dados ilegível; nada foi gravado" });

      const final = mesclar(atual.lista, recebidos);
      gravar(final);
      enviar(res, 200, { ok: true, total: final.length, salvo_em: new Date().toISOString() });
    });
    return;
  }

  enviar(res, 405, { erro: "método não permitido" });
});

server.listen(PORTA, "0.0.0.0", () => {
  console.log("Servidor rodando na porta " + PORTA);
});
