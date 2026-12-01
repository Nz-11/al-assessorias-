// Verificação real do Supabase Storage com as credenciais de um arquivo .env — sem imprimir valores.
//
// Uso:
//   node scripts/verificar-storage.mjs [arquivo-env] [--escrita]
//
//   arquivo-env  padrão: .env.local. Para produção: `vercel env pull .env.producao.local --environment=production`
//                (o arquivo fica fora do Git pelo padrão .env* do .gitignore; apague-o depois).
//   --escrita    além de ler o bucket, envia, baixa e apaga um arquivo de teste próprio em
//                _verificacao/ (nunca toca em documentos existentes).
//
// Mostra só: formato da chave, se URL e chave são do mesmo projeto, status HTTP e `code` do Storage.
import fs from "node:fs";
import crypto from "node:crypto";

const args = process.argv.slice(2);
const escrita = args.includes("--escrita");
const arquivo = args.find((a) => !a.startsWith("--")) ?? ".env.local";

const limpar = (v) => (v ?? "").trim().replace(/^(["'])(.*)\1$/, "$2").trim();
const env = {};
for (const linha of fs.readFileSync(arquivo, "utf8").split(/\r?\n/)) {
  const m = /^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*)$/.exec(linha);
  if (m) env[m[1]] = limpar(m[2]);
}

// Variáveis marcadas como "Sensitive" na Vercel não são baixadas pelo `vercel env pull`: chegam como
// placeholder. Testar com o placeholder daria um falso "credencial inválida"; por isso o script para.
const PLACEHOLDER = /^\[?\s*(SENSITIVE|REDACTED|ENCRYPTED|HIDDEN)\s*\]?$|^\*{3,}$/i;
const indisponiveis = ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_STORAGE_BUCKET"].filter((k) => PLACEHOLDER.test(env[k] ?? ""));
if (indisponiveis.length) {
  console.log(`Arquivo: ${arquivo}`);
  console.log(`  INCONCLUSIVO  ${indisponiveis.join(", ")} veio como placeholder (variável Sensitive da Vercel).`);
  console.log("  O valor real não está neste arquivo; nada foi testado e nada se conclui sobre a credencial.");
  process.exit(2);
}

const url = env.NEXT_PUBLIC_SUPABASE_URL;
const chave = env.SUPABASE_SERVICE_ROLE_KEY;
const bucket = (env.SUPABASE_STORAGE_BUCKET ?? "").trim() || "documentos";
let falhou = false;
const ok = (msg) => console.log(`  ok    ${msg}`);
const erro = (msg) => { falhou = true; console.log(`  ERRO  ${msg}`); };

console.log(`Arquivo: ${arquivo}`);
console.log(`Bucket:  ${bucket}${env.SUPABASE_STORAGE_BUCKET !== undefined ? " (definido por SUPABASE_STORAGE_BUCKET)" : " (padrão)"}`);
if (!url) erro("NEXT_PUBLIC_SUPABASE_URL ausente");
if (!chave) erro("SUPABASE_SERVICE_ROLE_KEY ausente");
if (falhou) process.exit(1);

const origem = new URL(url);
const refUrl = origem.hostname.endsWith(".supabase.co") ? origem.hostname.split(".")[0] : null;
let formato = "desconhecido";
let refChave = null;
if (chave.startsWith("sb_secret_")) formato = "sb_secret_ (chave secreta nova)";
else if (chave.startsWith("sb_publishable_")) formato = "sb_publishable_ (PÚBLICA — não serve)";
else if (chave.startsWith("eyJ") && chave.split(".").length === 3) {
  try {
    const p = JSON.parse(Buffer.from(chave.split(".")[1], "base64url").toString("utf8"));
    formato = `JWT legado, role=${p.role}`;
    refChave = typeof p.ref === "string" ? p.ref : null;
  } catch { formato = "JWT ilegível"; }
}
console.log(`Chave:   ${formato}, ${chave.length} caracteres`);
if (refChave && refUrl) (refChave === refUrl ? ok : erro)(`projeto da chave ${refChave === refUrl ? "=" : "≠"} projeto da URL`);

const jwt = formato.startsWith("JWT");
const headers = jwt ? { apikey: chave, Authorization: `Bearer ${chave}` } : { apikey: chave };
const base = `${origem.origin}/storage/v1`;

async function chamar(nome, caminho, init = {}) {
  const r = await fetch(`${base}${caminho}`, { ...init, headers: { ...headers, ...(init.headers ?? {}) } });
  let corpo = null;
  const texto = await r.text();
  try { corpo = JSON.parse(texto); } catch { /* binário ou vazio */ }
  const extra = corpo && !r.ok ? ` code=${corpo.code ?? "-"} statusCode=${corpo.statusCode ?? "-"} error=${corpo.error ?? "-"}` : "";
  (r.ok ? ok : erro)(`${nome}: HTTP ${r.status}${extra}`);
  return { r, corpo, texto };
}

const v = await chamar("verificar bucket", `/bucket/${encodeURIComponent(bucket)}`);
if (v.r.ok) (v.corpo?.public === false ? ok : erro)(`bucket ${v.corpo?.public === false ? "privado" : "PÚBLICO"}`);

if (escrita && v.r.ok) {
  const chaveObj = `_verificacao/${crypto.randomUUID()}.pdf`;
  const conteudo = `%PDF-1.4
% verificacao ${new Date().toISOString()}
%%EOF
`;
  const env1 = await chamar("upload", `/object/${bucket}/${chaveObj}`, {
    method: "POST", body: conteudo, headers: { "content-type": "application/pdf", "x-upsert": "false" },
  });
  if (env1.r.ok) {
    const d = await chamar("download", `/object/authenticated/${bucket}/${chaveObj}`);
    if (d.r.ok) (d.texto === conteudo ? ok : erro)("conteúdo baixado confere");
    await chamar("exclusão do arquivo de teste", `/object/${bucket}/${chaveObj}`, { method: "DELETE" });
  }
}

console.log(falhou ? "\nResultado: FALHOU" : "\nResultado: OK");
process.exit(falhou ? 1 : 0);
