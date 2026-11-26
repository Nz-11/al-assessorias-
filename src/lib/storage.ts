import "server-only";

// Supabase Storage via API REST (sem SDK). A service role key fica só no servidor:
// este módulo é "server-only" e a variável não tem prefixo NEXT_PUBLIC_.
// O navegador nunca fala com o Storage: envio e download passam pelas rotas /api,
// que conferem sessão, perfil e empresa antes de tocar no bucket.

const BUCKET = process.env.SUPABASE_STORAGE_BUCKET || "documentos";

function config() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const chave = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !chave) return null;
  try {
    // Aceita tanto a URL base quanto uma URL com caminho (ex.: .../rest/v1/).
    return { origem: new URL(url).origin, chave };
  } catch {
    return null;
  }
}

function cabecalhos(chave: string, extra: Record<string, string> = {}) {
  return { Authorization: `Bearer ${chave}`, apikey: chave, ...extra };
}

export type StatusStorage = { ativo: true; bucket: string } | { ativo: false; motivo: string };

let cacheStatus: { valor: StatusStorage; ate: number } | null = null;

/** Verifica se o Storage está pronto para uso (resultado guardado por 60 s). */
export async function statusStorage(): Promise<StatusStorage> {
  if (cacheStatus && cacheStatus.ate > Date.now()) return cacheStatus.valor;
  const valor = await verificar();
  cacheStatus = { valor, ate: Date.now() + 60_000 };
  return valor;
}

async function verificar(): Promise<StatusStorage> {
  const c = config();
  if (!c) return { ativo: false, motivo: "As variáveis do Supabase Storage não estão configuradas no servidor." };
  try {
    const r = await fetch(`${c.origem}/storage/v1/bucket/${encodeURIComponent(BUCKET)}`, {
      headers: cabecalhos(c.chave),
      cache: "no-store",
    });
    if (r.status === 404 || r.status === 400) return { ativo: false, motivo: `O bucket “${BUCKET}” não existe no Supabase Storage.` };
    if (!r.ok) return { ativo: false, motivo: `O Supabase Storage respondeu ${r.status} ao verificar o bucket.` };
    const b = (await r.json()) as { public?: boolean };
    // Falha fechada: bucket público desativa envio e download.
    if (b.public !== false) return { ativo: false, motivo: `O bucket “${BUCKET}” está público. Documentos de colaboradores exigem bucket privado.` };
    return { ativo: true, bucket: BUCKET };
  } catch {
    return { ativo: false, motivo: "Não foi possível contatar o Supabase Storage." };
  }
}

// ───────────── Organização das chaves ─────────────
// empresas/{empresaId}/colaboradores/{colaboradorId}/{uuid}.{ext}
// empresas/{empresaId}/empresa/{uuid}.{ext}
// empresas/{empresaId}/notas/{notaId}/{uuid}.{ext}
// O nome original nunca entra na chave (evita dados pessoais e caracteres arbitrários no caminho).

const ID_SEGURO = /^[A-Za-z0-9_-]{1,64}$/;

function segmento(id: string): string {
  if (!ID_SEGURO.test(id)) throw new Error("Identificador inválido para a chave do Storage.");
  return id;
}

export function chaveDocumento(empresaId: string, colaboradorId: string | null, extensao: string, id: string): string {
  const pasta = colaboradorId ? `colaboradores/${segmento(colaboradorId)}` : "empresa";
  return `empresas/${segmento(empresaId)}/${pasta}/${id}.${extensao}`;
}

export function chaveNota(empresaId: string, notaId: string, extensao: string, id: string): string {
  return `empresas/${segmento(empresaId)}/notas/${segmento(notaId)}/${id}.${extensao}`;
}

/**
 * Defesa extra contra acesso entre empresas: a chave gravada precisa estar sob a pasta
 * da empresa do registro. Aceita o formato antigo ({empresaId}/...) dos envios anteriores.
 */
export function chavePertenceAEmpresa(chave: string, empresaId: string): boolean {
  if (chave.includes("..") || chave.includes("//") || chave.startsWith("/")) return false;
  return chave.startsWith(`empresas/${empresaId}/`) || chave.startsWith(`${empresaId}/`);
}

function caminho(chave: string) {
  return chave.split("/").map(encodeURIComponent).join("/");
}

// ───────────── Operações ─────────────

/** Envia um arquivo. Não sobrescreve (x-upsert: false). */
export async function enviarArquivo(chave: string, conteudo: ArrayBuffer, mime: string): Promise<void> {
  const c = config();
  if (!c) throw new Error("Storage não configurado");
  const r = await fetch(`${c.origem}/storage/v1/object/${encodeURIComponent(BUCKET)}/${caminho(chave)}`, {
    method: "POST",
    headers: cabecalhos(c.chave, { "content-type": mime, "x-upsert": "false" }),
    body: conteudo,
  });
  if (!r.ok) throw new Error(`Falha no envio ao Storage (${r.status})`);
}

/**
 * Remove um arquivo. Uso restrito à compensação: apagar o objeto que a PRÓPRIA requisição
 * acabou de enviar quando a gravação no banco falha (evita arquivo órfão sem registro).
 */
export async function removerArquivoRecemEnviado(chave: string): Promise<void> {
  const c = config();
  if (!c) return;
  try {
    const r = await fetch(`${c.origem}/storage/v1/object/${encodeURIComponent(BUCKET)}/${caminho(chave)}`, {
      method: "DELETE",
      headers: cabecalhos(c.chave),
    });
    if (!r.ok) console.error(`[storage] não foi possível remover o arquivo órfão (${r.status}): ${chave}`);
  } catch (e) {
    console.error("[storage] erro ao remover arquivo órfão", chave, e);
  }
}

/**
 * Baixa um arquivo privado pelo servidor e devolve a resposta pronta para o navegador.
 * Nenhuma URL do Supabase (assinada ou não) chega ao cliente.
 */
export async function respostaDownload(chave: string, mime: string, nomeArquivo: string): Promise<Response> {
  const c = config();
  if (!c) throw new Error("Storage não configurado");
  const r = await fetch(`${c.origem}/storage/v1/object/authenticated/${encodeURIComponent(BUCKET)}/${caminho(chave)}`, {
    headers: cabecalhos(c.chave),
    cache: "no-store",
  });
  if (!r.ok || !r.body) throw new Error(`Falha ao ler o arquivo do Storage (${r.status})`);
  const headers = new Headers({
    "content-type": mime,
    "content-disposition": disposicao(nomeArquivo),
    "cache-control": "private, no-store",
    "x-content-type-options": "nosniff",
    "content-security-policy": "default-src 'none'; sandbox",
    "referrer-policy": "no-referrer",
  });
  const tamanho = r.headers.get("content-length");
  if (tamanho) headers.set("content-length", tamanho);
  return new Response(r.body, { status: 200, headers });
}

function disposicao(nome: string): string {
  const limpo = nome.replace(/[\r\n"\\/]/g, "").replace(/[^\p{L}\p{N} ._()-]/gu, "").trim().slice(0, 150) || "arquivo";
  const ascii = limpo.normalize("NFD").replace(/[^\x20-\x7e]/g, "") || "arquivo";
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(limpo)}`;
}

// ───────────── Validação de conteúdo ─────────────

/** Confere o tipo real pelo início do arquivo (não confia só no cabeçalho do navegador). */
export function tipoReal(bytes: Uint8Array): string | null {
  if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) return "application/pdf";
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  return null;
}

/** O tipo declarado pelo navegador (quando há) precisa bater com o conteúdo real. */
export function mimeDeclaradoConfere(declarado: string, real: string): boolean {
  const d = declarado.toLowerCase().split(";")[0].trim();
  if (!d || d === "application/octet-stream") return true; // navegador não informou
  const normal = d === "image/jpg" || d === "image/pjpeg" ? "image/jpeg" : d;
  return normal === real;
}

/**
 * Rejeita o corpo antes de lê-lo quando o Content-Length já passa do limite
 * (margem para os campos do formulário multipart).
 */
export function corpoExcedeLimite(req: Request, limiteArquivo: number): boolean {
  const n = Number(req.headers.get("content-length"));
  return Number.isFinite(n) && n > limiteArquivo + 64 * 1024;
}
