"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const PORTA = Number(process.env.PORT || 3000);
const SENHA = process.env.SENHA || "";
const PASTA = path.resolve(process.env.PASTA_DADOS || path.join(__dirname, "dados"));
const ARQUIVO = path.join(PASTA, "registros.json");
const PASTA_BACKUP = path.join(PASTA, "backups");
const MAX_BACKUPS_ENV = Number(process.env.MAX_BACKUPS || 100);
const MAX_BACKUPS = Number.isFinite(MAX_BACKUPS_ENV) ? Math.max(5, MAX_BACKUPS_ENV) : 100;
const LIMITE_BYTES = 2 * 1024 * 1024;
const ARQUIVOS_PUBLICOS = {
  "/icone.svg": ["icone.svg", "image/svg+xml"],
  "/icone-192.png": ["icone-192.png", "image/png"],
  "/icone-512.png": ["icone-512.png", "image/png"],
  "/apple-touch-icon.png": ["apple-touch-icon.png", "image/png"]
};

if (!SENHA) {
  console.error("ERRO: defina a variável SENHA no painel do Render.");
  process.exit(1);
}

fs.mkdirSync(PASTA_BACKUP, { recursive: true });

const HEAD_EXTRA = [
  '<link rel="manifest" href="/manifest.json">',
  '<link rel="icon" href="/icone.svg" type="image/svg+xml">',
  '<link rel="apple-touch-icon" href="/apple-touch-icon.png">',
  '<meta name="theme-color" content="#0E7C7B">'
].join("");
const SW_SCRIPT = '<script>if("serviceWorker" in navigator){window.addEventListener("load",function(){navigator.serviceWorker.register("/sw.js").catch(function(e){console.warn("Service Worker não registrado",e);});});}</script>';

const MANIFEST = JSON.stringify({
  id: "/",
  name: "Gerador de Receituário",
  short_name: "Receituário",
  description: "Receituários e listas de materiais com sincronização entre dispositivos.",
  start_url: "/",
  scope: "/",
  display: "standalone",
  display_override: ["standalone", "minimal-ui"],
  background_color: "#F3F6F8",
  theme_color: "#0E7C7B",
  icons: [
    { src: "/icone-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
    { src: "/icone-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    { src: "/icone.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }
  ]
});

const SW = `
const CACHE = "receituario-shell-v3";
const SHELL = ["/", "/manifest.json", "/icone.svg", "/icone-192.png", "/icone-512.png", "/apple-touch-icon.png"];
self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith("receituario-shell-") && key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  // Nunca guardar respostas da API ou dados protegidos no cache offline.
  if (url.pathname === "/lista" || url.pathname === "/ping") return;
  if (request.mode === "navigate") {
    event.respondWith(fetch(request).then(response => {
      if (response && response.ok) {
        const copy = response.clone();
        caches.open(CACHE).then(cache => cache.put("/", copy));
      }
      return response;
    }).catch(() => caches.match("/").then(cached => cached || new Response("<h1>Aplicativo indisponível</h1><p>Abra novamente quando houver conexão para atualizar os arquivos.</p>", {headers:{"Content-Type":"text/html; charset=utf-8"}}))));
    return;
  }
  if (SHELL.includes(url.pathname)) {
    event.respondWith(caches.match(request).then(cached => cached || fetch(request).then(response => {
      if (response && response.ok) caches.open(CACHE).then(cache => cache.put(request, response.clone()));
      return response;
    })));
  }
});
`;

let ultimaCopia = null;

function lerRegistros() {
  if (!fs.existsSync(ARQUIVO)) return { ok: true, lista: [] };
  try {
    const dados = JSON.parse(fs.readFileSync(ARQUIVO, "utf8"));
    return Array.isArray(dados) ? { ok: true, lista: dados } : { ok: false };
  } catch (erro) {
    console.error("Falha ao ler registros.json:", erro.message);
    return { ok: false };
  }
}

function guardarCopia(texto) {
  if (texto === ultimaCopia) return;
  const carimbo = new Date().toISOString().replace(/[:.]/g, "-");
  const destino = path.join(PASTA_BACKUP, "registros-" + carimbo + ".json");
  fs.writeFileSync(destino, texto, { mode: 0o600 });
  ultimaCopia = texto;
  const copias = fs.readdirSync(PASTA_BACKUP)
    .filter(nome => /^registros-.*\.json$/.test(nome))
    .sort();
  while (copias.length > MAX_BACKUPS) {
    const remover = copias.shift();
    fs.unlinkSync(path.join(PASTA_BACKUP, remover));
  }
}

function gravar(lista) {
  const texto = JSON.stringify(lista, null, 2);
  const temporario = ARQUIVO + "." + process.pid + "." + crypto.randomBytes(5).toString("hex") + ".tmp";
  try {
    fs.writeFileSync(temporario, texto, { mode: 0o600 });
    fs.renameSync(temporario, ARQUIVO);
    guardarCopia(texto);
  } catch (erro) {
    try { if (fs.existsSync(temporario)) fs.unlinkSync(temporario); } catch (_) {}
    throw erro;
  }
}

// Mantém o formato atual e reconhece exclusões como registros-túmulo (apagado: true).
function assinaturaRegistro(registro) {
  const normalizado = {};
  Object.keys(registro).sort().forEach(chave => {
    if (chave !== "sincronizado") normalizado[chave] = registro[chave];
  });
  return JSON.stringify(normalizado);
}

function mesclar(atuais, recebidos) {
  const mapa = new Map();
  atuais.forEach(registro => {
    if (registro && registro.id) mapa.set(registro.id, registro);
  });
  recebidos.forEach(registro => {
    if (!registro || typeof registro.id !== "string" || !registro.id) return;
    const antigo = mapa.get(registro.id);
    const novaVersao = Number(registro.atualizadoEm) || 0;
    const versaoAntiga = antigo ? (Number(antigo.atualizadoEm) || 0) : -1;
    const empate = antigo && novaVersao === versaoAntiga;
    const exclusaoVence = empate && registro.apagado && !antigo.apagado;
    const desempate = empate && Boolean(registro.apagado) === Boolean(antigo.apagado)
      && assinaturaRegistro(registro) > assinaturaRegistro(antigo);
    if (!antigo || novaVersao > versaoAntiga || exclusaoVence || desempate) {
      mapa.set(registro.id, registro);
    }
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
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(obj));
}

function servirPagina(res) {
  const arq = path.join(__dirname, "index.html");
  if (!fs.existsSync(arq)) return enviar(res, 404, { erro: "index.html não encontrado no repositório" });
  let html = fs.readFileSync(arq, "utf8");
  if (!/<link\s+rel=["']manifest["']/i.test(html)) {
    html = html.replace(/<\/head>/i, HEAD_EXTRA + "</head>");
  }
  // Anchor to the document's final closing tags. The HTML generator itself
  // contains the text "</body>" inside a JavaScript string for backup export.
  if (!html.includes("navigator.serviceWorker.register")) {
    html = html.replace(/<\/body>(\s*<\/html>\s*)$/i, SW_SCRIPT + "</body>$1");
  }
  res.statusCode = 200;
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache");
  res.end(html);
}

function servirArquivo(res, nome, tipo) {
  const arq = path.join(__dirname, nome);
  if (!fs.existsSync(arq)) return enviar(res, 404, { erro: "arquivo não encontrado" });
  res.statusCode = 200;
  res.setHeader("Content-Type", tipo);
  res.setHeader("Cache-Control", "public, max-age=86400");
  fs.createReadStream(arq).pipe(res);
}

const server = http.createServer((req, res) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("X-Frame-Options", "DENY");
  // Mantido para compatibilidade com a forma atual de acesso ao aplicativo.
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");

  if (req.method === "OPTIONS") { res.statusCode = 204; return res.end(); }

  let rota;
  try { rota = new URL(req.url, "http://localhost").pathname; }
  catch (_) { return enviar(res, 400, { erro: "endereço inválido" }); }

  if (req.method === "GET" && (rota === "/" || rota === "/index.html")) return servirPagina(res);
  if (req.method === "GET" && rota === "/manifest.json") {
    res.statusCode = 200;
    res.setHeader("Content-Type", "application/manifest+json; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache");
    return res.end(MANIFEST);
  }
  if (req.method === "GET" && rota === "/sw.js") {
    res.statusCode = 200;
    res.setHeader("Content-Type", "application/javascript; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Service-Worker-Allowed", "/");
    return res.end(SW);
  }
  if (req.method === "GET" && ARQUIVOS_PUBLICOS[rota]) {
    const [nome, tipo] = ARQUIVOS_PUBLICOS[rota];
    return servirArquivo(res, nome, tipo);
  }
  if (req.method === "GET" && rota === "/ping") return enviar(res, 200, { ok: true, versao: "3.0.0", horario: new Date().toISOString() });

  if (rota !== "/lista") return enviar(res, 404, { erro: "não encontrado" });
  if (!autorizado(req)) return enviar(res, 401, { erro: "senha incorreta" });

  if (req.method === "GET") {
    const resultado = lerRegistros();
    if (!resultado.ok) return enviar(res, 500, { erro: "arquivo de dados ilegível; nada foi alterado" });
    return enviar(res, 200, resultado.lista);
  }

  if (req.method === "POST") {
    const partes = [];
    let tamanho = 0;
    let recusado = false;
    req.on("error", erro => console.error("Erro ao receber dados:", erro.message));
    req.on("data", parte => {
      if (recusado) return;
      tamanho += parte.length;
      if (tamanho > LIMITE_BYTES) {
        recusado = true;
        enviar(res, 413, { erro: "dados muito grandes (limite de 2 MB)" });
        req.resume();
        return;
      }
      partes.push(parte);
    });
    req.on("end", () => {
      if (recusado) return;
      let recebidos;
      try { recebidos = JSON.parse(Buffer.concat(partes).toString("utf8")); }
      catch (_) { return enviar(res, 400, { erro: "JSON inválido" }); }
      if (!Array.isArray(recebidos)) return enviar(res, 400, { erro: "esperada uma lista" });
      if (recebidos.some(r => !r || typeof r !== "object" || Array.isArray(r) || typeof r.id !== "string" || !r.id || r.id.length > 200)) {
        return enviar(res, 400, { erro: "há registros com identificador inválido" });
      }
      const atual = lerRegistros();
      if (!atual.ok) return enviar(res, 500, { erro: "arquivo de dados ilegível; nada foi gravado" });
      try {
        const final = mesclar(atual.lista, recebidos);
        gravar(final);
        enviar(res, 200, { ok: true, total: final.length, lista: final, salvo_em: new Date().toISOString() });
      } catch (erro) {
        console.error("Falha ao gravar dados:", erro.message);
        enviar(res, 500, { erro: "não foi possível gravar os dados no servidor" });
      }
    });
    return;
  }
  return enviar(res, 405, { erro: "método não permitido" });
});

server.requestTimeout = 30000;
server.headersTimeout = 35000;
server.keepAliveTimeout = 5000;
server.listen(PORTA, "0.0.0.0", () => {
  console.log("Receituário 3.0 rodando na porta " + PORTA);
  console.log("Diretório de dados: " + PASTA);
  console.log("Persistência depende de disco persistente ou banco de dados no provedor.");
});

function encerrar(sinal) {
  console.log("Recebido " + sinal + "; encerrando servidor...");
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 10000).unref();
}
process.on("SIGTERM", () => encerrar("SIGTERM"));
process.on("SIGINT", () => encerrar("SIGINT"));
