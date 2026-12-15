const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const PORTA = process.env.PORT || 3000;
const SENHA = process.env.SENHA;
// Em plano pago com disco persistente, defina PASTA_DADOS com o caminho do disco.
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

// Devolve { ok, lista }. Arquivo existente mas ilegível gera ok: false, nunca lista vazia.
function lerRegistros() {
  if (!fs.existsSync(ARQUIVO)) return { ok: true, lista: [] };
  try {
    const dados = JSON.parse(fs.readFileSync(ARQUIVO, "utf8"));
    return Array.isArray(dados) ? { ok: true, lista: dados } : { ok: false };
  } catch (e) {
    return { ok: false };
  }
}

// Guarda cópia só quando o conteúdo mudou, para o histórico não ser tomado por cópias iguais.
let ultimaCopia = null;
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

// Une as duas listas e nunca remove nada.
// Para cada id, vence o registro com atualizadoEm mais recente.
// Exclusão é um registro com apagado: true, que também é mantido.
function mesclar(atuais, recebidos) {
  const mapa = new Map();
  atuais.forEach(r => { if (r && r.id) mapa.set(r.id, r); });
  recebidos.forEach(r => {
    if (!r || !r.id) return;
    const antigo = mapa.get(r.id);
    if (!antigo || (Number(r.atualizadoEm) || 0) >= (Number(antigo.atualizadoEm) || 0)) {
      mapa.set(r.id, r);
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
  res.end(JSON.stringify(obj));
}

const server = http.createServer((req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  if (req.method === "OPTIONS") { res.statusCode = 204; return res.end(); }

  const rota = req.url.split("?")[0];
  if (rota === "/ping") return enviar(res, 200, { ok: true });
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
      tamanho += parte.length; // bytes, não caracteres
      if (tamanho > LIMITE_BYTES) {
        recusado = true;
        return enviar(res, 413, { erro: "dados muito grandes" });
      }
      partes.push(parte);
    });
    req.on("end", () => {
      if (recusado) return;
      // Junta os bytes primeiro e converte para texto uma vez só: os acentos não se quebram.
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
