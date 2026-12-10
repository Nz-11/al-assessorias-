import "server-only";
import { createHash } from "node:crypto";
import { connection } from "next/server";

// Supabase Storage via API REST (sem SDK). A service role key fica só no servidor:
// este módulo é "server-only" e a variável não tem prefixo NEXT_PUBLIC_.
// O navegador nunca fala com o Storage: envio e download passam pelas rotas /api,
// que conferem sessão, perfil e empresa antes de tocar no bucket.

const BUCKET = (process.env.SUPABASE_STORAGE_BUCKET ?? "").trim() || "documentos";

type ProblemaCredencial = "ausente" | "url_invalida" | "chave_publica" | "formato_desconhecido" | "jwt_sem_service_role" | "projeto_divergente";
type FormatoChave = "secreta" | "jwt";
type ConfigStorage = { ok: true; origem: string; chave: string; formato: FormatoChave } | { ok: false; problema: ProblemaCredencial };

/** Remove espaços, quebras de linha e aspas envolventes coladas por engano no painel. */
function limpar(v: string | undefined): string {
  return (v ?? "").trim().replace(/^(["'])(.*)\1$/, "$2").trim();
}

/** Payload de um JWT legado (sem verificar assinatura; só para conferir role e projeto). */
function payloadJwt(chave: string): { role?: unknown; ref?: unknown } | null {
  const partes = chave.split(".");
  if (partes.length !== 3 || !chave.startsWith("eyJ")) return null;
  try {
    return JSON.parse(Buffer.from(partes[1], "base64url").toString("utf8")) as { role?: unknown; ref?: unknown };
  } catch {
    return null;
  }
}

/**
 * Credencial administrativa do Storage. Aceita a chave secreta nova (sb_secret_…) ou o JWT legado
 * com role service_role do MESMO projeto da URL. Recusa chave publishable/anon: ela não serve para
 * operações administrativas (o RLS esconde o bucket e o Storage responde NoSuchBucket).
 */
function config(): ConfigStorage {
  const url = limpar(process.env.NEXT_PUBLIC_SUPABASE_URL);
  const chave = limpar(process.env.SUPABASE_SERVICE_ROLE_KEY);
  if (!url || !chave) return { ok: false, problema: "ausente" };
  let origem: URL;
  try {
    // Aceita tanto a URL base quanto uma URL com caminho (ex.: .../rest/v1/).
    origem = new URL(url);
  } catch {
    return { ok: false, problema: "url_invalida" };
  }
  if (chave.startsWith("sb_publishable_")) return { ok: false, problema: "chave_publica" };
  if (chave.startsWith("sb_secret_")) return { ok: true, origem: origem.origin, chave, formato: "secreta" };
  const jwt = payloadJwt(chave);
  // Só existem dois formatos de chave administrativa; qualquer outra coisa (valor truncado, colado
  // errado, chave de outro serviço) é recusada aqui em vez de virar um 400 opaco do Storage.
  if (!jwt) return { ok: false, problema: "formato_desconhecido" };
  if (jwt.role !== "service_role") return { ok: false, problema: "jwt_sem_service_role" };
  const refUrl = origem.hostname.endsWith(".supabase.co") ? origem.hostname.split(".")[0] : null;
  if (refUrl && typeof jwt.ref === "string" && jwt.ref !== refUrl) return { ok: false, problema: "projeto_divergente" };
  return { ok: true, origem: origem.origin, chave, formato: "jwt" };
}

/**
 * Cabeçalhos de autenticação conforme o formato da chave. A chave secreta nova (sb_secret_…) não é
 * um JWT: vai só no `apikey`, e o gateway do Supabase gera o JWT de service_role para o Storage.
 * O JWT legado vai no `apikey` e também como Bearer.
 */
function cabecalhos(c: { chave: string; formato: FormatoChave }, extra: Record<string, string> = {}) {
  const auth: Record<string, string> = c.formato === "jwt" ? { apikey: c.chave, Authorization: `Bearer ${c.chave}` } : { apikey: c.chave };
  return { ...auth, ...extra };
}

// ───────────── Diagnóstico seguro de falhas ─────────────
// Os logs trazem só: operação, tipo da falha, nome da exceção, cause.code e status HTTP.
// Nunca a mensagem da exceção (um cabeçalho inválido faz o fetch repetir o valor — a chave —
// na mensagem), nem URL, host, cabeçalhos, chave ou conteúdo. Busca nos logs: "[storage]".

type OperacaoStorage = "verificar_bucket" | "enviar" | "remover" | "baixar" | "copiar" | "ler" | "listar";
type TipoFalha = "dns" | "tls" | "conexao" | "timeout" | "cabecalho_invalido" | "url_invalida" | "resposta_invalida" | "desconhecida";

const CODIGOS_DNS = new Set(["ENOTFOUND", "EAI_AGAIN", "EAI_FAIL", "EAI_NODATA", "EAI_NONAME"]);
const CODIGOS_TIMEOUT = new Set(["ETIMEDOUT", "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_HEADERS_TIMEOUT", "UND_ERR_BODY_TIMEOUT"]);
const CODIGOS_CONEXAO = new Set([
  "ECONNREFUSED", "ECONNRESET", "ECONNABORTED", "EHOSTUNREACH", "ENETUNREACH", "EADDRNOTAVAIL", "EPIPE",
  "UND_ERR_SOCKET", "UND_ERR_CLOSED",
]);
const PREFIXO_TLS = /^(ERR_TLS_|ERR_SSL_|ERR_OSSL_|CERT_|UNABLE_TO_|SELF_SIGNED|DEPTH_ZERO|EPROTO$)/;

function codigoString(v: unknown): string | undefined {
  if (!v || typeof v !== "object") return undefined;
  const code = (v as { code?: unknown }).code;
  return typeof code === "string" && /^[A-Z0-9_]{1,64}$/.test(code) ? code : undefined;
}

/** cause.code do undici; em AggregateError (vários IPs), o primeiro código encontrado. */
function codigoDaFalha(e: unknown): string | undefined {
  const causa = e && typeof e === "object" ? (e as { cause?: unknown }).cause : undefined;
  const direto = codigoString(causa) ?? codigoString(e);
  if (direto) return direto;
  const lista = causa && typeof causa === "object" ? (causa as { errors?: unknown }).errors : undefined;
  if (Array.isArray(lista)) for (const x of lista) { const c = codigoString(x); if (c) return c; }
  return undefined;
}

function nomeDaFalha(e: unknown): string {
  const nome = e instanceof Error ? e.name : typeof e;
  return /^[A-Za-z]{1,40}$/.test(nome) ? nome : "Desconhecido";
}

function classificar(e: unknown, codigo: string | undefined): TipoFalha {
  const nome = nomeDaFalha(e);
  if (nome === "AbortError" || nome === "TimeoutError") return "timeout";
  if (codigo) {
    if (CODIGOS_DNS.has(codigo)) return "dns";
    if (CODIGOS_TIMEOUT.has(codigo)) return "timeout";
    if (PREFIXO_TLS.test(codigo)) return "tls";
    if (CODIGOS_CONEXAO.has(codigo)) return "conexao";
    if (codigo === "ERR_INVALID_URL") return "url_invalida";
  }
  // A mensagem é só inspecionada, nunca registrada.
  const msg = e instanceof Error ? e.message : "";
  if (nome === "TypeError" && /invalid header|ByteString|header value/i.test(msg)) return "cabecalho_invalido";
  if (nome === "TypeError" && /invalid url|failed to parse url/i.test(msg)) return "url_invalida";
  return "desconhecida";
}

function registrarFalha(operacao: OperacaoStorage, tipo: TipoFalha, e: unknown, codigo?: string) {
  console.error("[storage] falha", JSON.stringify({ operacao, tipo, erro: nomeDaFalha(e), codigo: codigo ?? null }));
}

type CodigoStorage = "NoSuchBucket" | "AccessDenied" | "InvalidJWT" | "InvalidKey" | "InvalidRequest" | "InvalidBucketName"
  | "TenantNotFound" | "DatabaseError" | "DatabaseTimeout" | "InternalError" | "SlowDown";

// O Storage responde HTTP 400 tanto para bucket inexistente quanto para chave recusada;
// a distinção vem no campo `code` do corpo. Só códigos desta lista vão ao log.
const CODIGOS_STORAGE: ReadonlySet<string> = new Set<CodigoStorage>([
  "NoSuchBucket", "AccessDenied", "InvalidJWT", "InvalidKey", "InvalidRequest", "InvalidBucketName",
  "TenantNotFound", "DatabaseError", "DatabaseTimeout", "InternalError", "SlowDown",
]);
const LIMITE_CORPO_ERRO = 4096;

type ErroStorage = { codigo: CodigoStorage | null; statusCorpo: number | null };

function registrarHttp(operacao: OperacaoStorage, status: number, erro?: ErroStorage) {
  const dados = erro === undefined
    ? { operacao, tipo: "http", status }
    : { operacao, tipo: "http", status, codigo: erro.codigo, statusCorpo: erro.statusCorpo };
  console.error("[storage] http", JSON.stringify(dados));
}

/**
 * Lê o corpo de erro do Storage uma única vez e devolve somente o `code` (se for conhecido) e o
 * `statusCode` do corpo (se for um status HTTP de 3 dígitos). O Storage responde HTTP 400 com o
 * status real no corpo ("404" para bucket inexistente, "403" para credencial recusada).
 * O corpo, a mensagem e os demais campos são descartados. Nunca lança.
 */
async function erroStorage(r: Response): Promise<ErroStorage> {
  const vazio: ErroStorage = { codigo: null, statusCorpo: null };
  try {
    const tamanho = Number(r.headers.get("content-length"));
    if (Number.isFinite(tamanho) && tamanho > LIMITE_CORPO_ERRO) {
      await r.body?.cancel();
      return vazio;
    }
    const corpo: unknown = JSON.parse((await r.text()).slice(0, LIMITE_CORPO_ERRO));
    if (!corpo || typeof corpo !== "object") return vazio;
    const { code, statusCode } = corpo as { code?: unknown; statusCode?: unknown };
    const sc = typeof statusCode === "number" ? String(statusCode) : statusCode;
    return {
      codigo: typeof code === "string" && CODIGOS_STORAGE.has(code) ? (code as CodigoStorage) : null,
      statusCorpo: typeof sc === "string" && /^[1-5]\d\d$/.test(sc) ? Number(sc) : null,
    };
  } catch {
    return vazio; // corpo vazio, ilegível ou não-JSON
  }
}

/**
 * Erros de controle do Next.js (ex.: HangingPromiseRejectionError, quando uma pré-renderização
 * termina com o fetch pendente) têm `digest` e não são falhas de rede: devem ser relançados intactos.
 */
function erroDeControleDoNext(e: unknown): boolean {
  return !!e && typeof e === "object" && typeof (e as { digest?: unknown }).digest === "string";
}

/** Erro já higienizado: sem `cause`, sem a mensagem original. Seguro para as rotas registrarem. */
class FalhaRedeStorage extends Error {
  readonly tipo: TipoFalha;
  readonly codigo?: string;
  constructor(tipo: TipoFalha, codigo?: string) {
    super(`Falha de rede ao contatar o Storage (${tipo}${codigo ? `, ${codigo}` : ""})`);
    this.name = "FalhaRedeStorage";
    this.tipo = tipo;
    this.codigo = codigo;
  }
}

/** fetch ao Storage: em exceção, registra o diagnóstico seguro e relança um erro sem dados sensíveis. */
async function requisitar(operacao: OperacaoStorage, url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch (e) {
    if (erroDeControleDoNext(e)) throw e; // não é falha do Storage; o Next trata
    const codigo = codigoDaFalha(e);
    const tipo = classificar(e, codigo);
    registrarFalha(operacao, tipo, e, codigo);
    throw new FalhaRedeStorage(tipo, codigo);
  }
}

export type StatusStorage = { ativo: true; bucket: string } | { ativo: false; motivo: string };

let cacheStatus: { valor: StatusStorage; ate: number } | null = null;

const MOTIVO_CONFIG: Record<ProblemaCredencial, string> = {
  ausente: "As variáveis do Supabase Storage não estão configuradas no servidor.",
  formato_desconhecido: "A credencial do Storage configurada no servidor não tem formato de chave do Supabase (sb_secret_… ou JWT service_role).",
  url_invalida: "A URL do Supabase configurada no servidor é inválida.",
  chave_publica: "A credencial do Storage configurada no servidor é pública; é necessária a chave secreta.",
  jwt_sem_service_role: "A credencial do Storage configurada no servidor não é a chave secreta (service role).",
  projeto_divergente: "A credencial do Storage pertence a outro projeto do Supabase.",
};

/**
 * Verifica se o Storage está pronto para uso. Sucesso fica guardado por 60 s; falha, só por 10 s,
 * para que um problema transitório não mantenha o aviso na tela.
 */
export async function statusStorage(): Promise<StatusStorage> {
  // O status do Storage é dado de requisição: fica fora de pré-renderizações e prefetches de runtime.
  // Sem isso, o fetch pendente de um prefetch abortado rejeitava (HangingPromiseRejectionError) e o
  // "indisponível" resultante ficava no cache, aparecendo na navegação seguinte.
  await connection();
  if (cacheStatus && cacheStatus.ate > Date.now()) return cacheStatus.valor;
  // Se mesmo assim a renderização for interrompida pelo Next, o erro sobe sem tocar no cache.
  const valor = await verificar();
  cacheStatus = { valor, ate: Date.now() + (valor.ativo ? 60_000 : 10_000) };
  return valor;
}

async function verificar(): Promise<StatusStorage> {
  const c = config();
  if (!c.ok) {
    console.error("[storage] config", JSON.stringify({ operacao: "verificar_bucket", tipo: "config", problema: c.problema }));
    return { ativo: false, motivo: MOTIVO_CONFIG[c.problema] };
  }
  const indisponivel: StatusStorage = { ativo: false, motivo: "Não foi possível contatar o Supabase Storage." };
  let r: Response;
  try {
    r = await requisitar("verificar_bucket", `${c.origem}/storage/v1/bucket/${encodeURIComponent(BUCKET)}`, {
      headers: cabecalhos(c),
      cache: "no-store",
    });
  } catch (e) {
    if (erroDeControleDoNext(e)) throw e; // sem gravar no cache de status
    return indisponivel; // já registrado por requisitar()
  }
  if (!r.ok) {
    const erro = await erroStorage(r);
    registrarHttp("verificar_bucket", r.status, erro);
    return motivoFalhaHttp(r.status, erro);
  }
  let b: { public?: boolean };
  try {
    b = (await r.json()) as { public?: boolean };
  } catch (e) {
    registrarFalha("verificar_bucket", "resposta_invalida", e, codigoDaFalha(e));
    return indisponivel;
  }
  // Falha fechada: bucket público desativa envio e download.
  if (b.public !== false) return { ativo: false, motivo: `O bucket “${BUCKET}” está público. Documentos de colaboradores exigem bucket privado.` };
  return { ativo: true, bucket: BUCKET };
}

/** Mensagem do painel por causa; sem detalhes da resposta, da chave ou do projeto. */
function motivoFalhaHttp(status: number, { codigo, statusCorpo }: ErroStorage): StatusStorage {
  // Sem `code` conhecido, vale o status do corpo; sem ele, o status HTTP. Um 400 genérico
  // não é tratado como bucket inexistente.
  const efetivo = statusCorpo ?? status;
  if (codigo === "NoSuchBucket" || (codigo === null && efetivo === 404)) {
    return { ativo: false, motivo: `O bucket “${BUCKET}” não foi encontrado no Supabase Storage com a credencial do servidor (confira o nome do bucket e se a chave é a secreta do mesmo projeto).` };
  }
  if (codigo === "AccessDenied" || codigo === "InvalidJWT" || codigo === "InvalidKey" || (codigo === null && (efetivo === 401 || efetivo === 403))) {
    return { ativo: false, motivo: "O Supabase Storage recusou a credencial do servidor (chave inválida, revogada ou de outro projeto)." };
  }
  const detalhe = codigo ? `${status}, ${codigo}` : String(status);
  return { ativo: false, motivo: `O Supabase Storage respondeu ${detalhe} ao verificar o bucket.` };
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
  if (!c.ok) throw new Error("Storage não configurado");
  const r = await requisitar("enviar", `${c.origem}/storage/v1/object/${encodeURIComponent(BUCKET)}/${caminho(chave)}`, {
    method: "POST",
    headers: cabecalhos(c, { "content-type": mime, "x-upsert": "false" }),
    body: conteudo,
  });
  if (!r.ok) {
    registrarHttp("enviar", r.status);
    throw new Error(`Falha no envio ao Storage (${r.status})`);
  }
}

/**
 * Remove um arquivo. Uso restrito à compensação: apagar o objeto que a PRÓPRIA requisição
 * acabou de enviar quando a gravação no banco falha (evita arquivo órfão sem registro).
 */
export async function removerArquivoRecemEnviado(chave: string): Promise<void> {
  const c = config();
  if (!c.ok) return;
  try {
    const r = await requisitar("remover", `${c.origem}/storage/v1/object/${encodeURIComponent(BUCKET)}/${caminho(chave)}`, {
      method: "DELETE",
      headers: cabecalhos(c),
    });
    if (!r.ok) {
      registrarHttp("remover", r.status);
      console.error(`[storage] não foi possível remover o arquivo órfão (${r.status}): ${chave}`);
    }
  } catch {
    // Diagnóstico técnico já registrado por requisitar(); a exceção original não é logada.
    console.error("[storage] erro ao remover arquivo órfão", chave);
  }
}

/**
 * Chave do mesmo arquivo na pasta de outra empresa (troca de empresa por correção de cadastro).
 * Mantém o nome do objeto ({uuid}.{ext}); recusa chaves fora do padrão em vez de adivinhar.
 */
export function chaveDocumentoNaEmpresa(chaveAtual: string, empresaId: string, colaboradorId: string): string {
  const nome = chaveAtual.split("/").pop() ?? "";
  const m = /^([A-Za-z0-9_-]{1,64})\.([a-z0-9]{1,8})$/i.exec(nome);
  if (!m) throw new Error("Chave de documento fora do padrão.");
  return chaveDocumento(empresaId, colaboradorId, m[2].toLowerCase(), m[1]);
}

/** Pasta dos arquivos de um colaborador (sem barra final), usada para listar objetos. */
export function pastaColaborador(empresaId: string, colaboradorId: string): string {
  return `empresas/${segmento(empresaId)}/colaboradores/${segmento(colaboradorId)}`;
}

/** Copia um objeto dentro do bucket. Não sobrescreve: falha se o destino já existir. */
export async function copiarArquivo(origem: string, destino: string): Promise<void> {
  const c = config();
  if (!c.ok) throw new Error("Storage não configurado");
  const r = await requisitar("copiar", `${c.origem}/storage/v1/object/copy`, {
    method: "POST",
    headers: cabecalhos(c, { "content-type": "application/json" }),
    body: JSON.stringify({ bucketId: BUCKET, sourceKey: origem, destinationKey: destino }),
    cache: "no-store",
  });
  if (!r.ok) {
    registrarHttp("copiar", r.status, await erroStorage(r));
    throw new Error(`Falha ao copiar no Storage (${r.status})`);
  }
}

const LIMITE_LEITURA = 12 * 1024 * 1024;

/**
 * Lê um objeto pelo mesmo caminho autenticado usado no download e devolve tamanho e SHA-256.
 * Serve para conferir uma cópia antes de apontar os registros para ela.
 */
export async function conferirArquivo(chave: string): Promise<{ tamanho: number; sha256: string }> {
  const c = config();
  if (!c.ok) throw new Error("Storage não configurado");
  const r = await requisitar("ler", `${c.origem}/storage/v1/object/authenticated/${encodeURIComponent(BUCKET)}/${caminho(chave)}`, {
    headers: cabecalhos(c),
    cache: "no-store",
  });
  if (!r.ok) {
    registrarHttp("ler", r.status, await erroStorage(r));
    throw new Error(`Falha ao ler o arquivo do Storage (${r.status})`);
  }
  const declarado = Number(r.headers.get("content-length"));
  if (Number.isFinite(declarado) && declarado > LIMITE_LEITURA) {
    await r.body?.cancel();
    throw new Error("Arquivo acima do limite de conferência");
  }
  const bytes = new Uint8Array(await r.arrayBuffer());
  if (bytes.byteLength > LIMITE_LEITURA) throw new Error("Arquivo acima do limite de conferência");
  return { tamanho: bytes.byteLength, sha256: createHash("sha256").update(bytes).digest("hex") };
}

/**
 * Remove o arquivo de um documento cujo registro acabou de ser excluído (exclusão confirmada pela
 * equipe). Nunca lança; false = o arquivo ficou no Storage e o chamador avisa.
 */
export async function removerArquivoExcluido(chave: string): Promise<boolean> {
  const c = config();
  if (!c.ok) return false;
  try {
    const r = await requisitar("remover", `${c.origem}/storage/v1/object/${encodeURIComponent(BUCKET)}/${caminho(chave)}`, {
      method: "DELETE",
      headers: cabecalhos(c),
    });
    if (!r.ok) registrarHttp("remover", r.status, await erroStorage(r));
    return r.ok;
  } catch {
    return false; // diagnóstico já registrado por requisitar()
  }
}

/**
 * Remove um objeto e informa se conseguiu. Uso restrito: apagar o ORIGINAL de um arquivo que já
 * foi copiado, conferido e para o qual os registros já apontam (troca de empresa concluída).
 * Nunca lança; o chamador registra a pendência quando o resultado é false.
 */
export async function removerArquivoMovido(chave: string): Promise<boolean> {
  const c = config();
  if (!c.ok) return false;
  try {
    const r = await requisitar("remover", `${c.origem}/storage/v1/object/${encodeURIComponent(BUCKET)}/${caminho(chave)}`, {
      method: "DELETE",
      headers: cabecalhos(c),
    });
    if (!r.ok) registrarHttp("remover", r.status, await erroStorage(r));
    return r.ok;
  } catch {
    return false; // diagnóstico já registrado por requisitar()
  }
}

const POR_PAGINA = 100;
const MAX_OBJETOS = 10_000;
const MAX_PAGINAS = 200;
const MAX_PROFUNDIDADE = 8;
const NOME_OBJETO = /^[^/]{1,1024}$/;

/** A listagem não pôde ser feita por inteiro (erro, resposta estranha ou limite de segurança). */
export class ListagemIncompleta extends Error {
  constructor(motivo: string) {
    super(`Listagem do Storage incompleta: ${motivo}`);
    this.name = "ListagemIncompleta";
  }
}

/**
 * Todos os arquivos dentro de uma pasta, inclusive em subpastas, com o caminho relativo à pasta.
 * Percorre todas as páginas (offset) de cada pasta. Qualquer erro, resposta fora do formato ou
 * limite de segurança atingido LANÇA: quem decide com base na lista (ex.: exclusão) deve tratar
 * a falha como "não verificado", nunca como "pasta vazia".
 */
export async function listarArquivos(pasta: string): Promise<string[]> {
  const c = config();
  if (!c.ok) throw new ListagemIncompleta("Storage não configurado");
  const arquivos: string[] = [];
  let paginas = 0;

  const pagina = async (prefixo: string, offset: number): Promise<unknown[]> => {
    if (++paginas > MAX_PAGINAS) throw new ListagemIncompleta("limite de páginas atingido");
    let r: Response;
    try {
      r = await requisitar("listar", `${c.origem}/storage/v1/object/list/${encodeURIComponent(BUCKET)}`, {
        method: "POST",
        headers: cabecalhos(c, { "content-type": "application/json" }),
        body: JSON.stringify({ prefix: prefixo, limit: POR_PAGINA, offset, sortBy: { column: "name", order: "asc" } }),
        cache: "no-store",
      });
    } catch {
      throw new ListagemIncompleta("falha de rede"); // diagnóstico já registrado por requisitar()
    }
    if (!r.ok) {
      registrarHttp("listar", r.status, await erroStorage(r));
      throw new ListagemIncompleta(`HTTP ${r.status}`);
    }
    let lista: unknown;
    try {
      lista = await r.json();
    } catch (e) {
      registrarFalha("listar", "resposta_invalida", e, codigoDaFalha(e));
      throw new ListagemIncompleta("resposta inválida");
    }
    if (!Array.isArray(lista) || lista.length > POR_PAGINA) throw new ListagemIncompleta("resposta inválida");
    return lista;
  };

  const percorrer = async (prefixo: string, relativo: string, profundidade: number): Promise<void> => {
    if (profundidade > MAX_PROFUNDIDADE) throw new ListagemIncompleta("subpastas demais");
    for (let offset = 0; ; offset += POR_PAGINA) {
      const itens = await pagina(prefixo, offset);
      for (const item of itens) {
        const { name, id } = (item && typeof item === "object" ? item : {}) as { name?: unknown; id?: unknown };
        if (typeof name !== "string" || !NOME_OBJETO.test(name)) throw new ListagemIncompleta("item sem nome válido");
        // O Storage cria ".emptyFolderPlaceholder" em pastas vazias: não é arquivo.
        if (name === ".emptyFolderPlaceholder") continue;
        const caminhoRelativo = relativo ? `${relativo}/${name}` : name;
        if (id === null) {
          await percorrer(`${prefixo}/${name}`, caminhoRelativo, profundidade + 1); // subpasta
        } else if (typeof id === "string" && id) {
          arquivos.push(caminhoRelativo);
          if (arquivos.length > MAX_OBJETOS) throw new ListagemIncompleta("arquivos demais");
        } else {
          throw new ListagemIncompleta("item em formato desconhecido");
        }
      }
      if (itens.length < POR_PAGINA) return;
    }
  };

  await percorrer(pasta, "", 0);
  return arquivos;
}

/**
 * Baixa um arquivo privado pelo servidor e devolve a resposta pronta para o navegador.
 * Nenhuma URL do Supabase (assinada ou não) chega ao cliente.
 */
export async function respostaDownload(chave: string, mime: string, nomeArquivo: string): Promise<Response> {
  const c = config();
  if (!c.ok) throw new Error("Storage não configurado");
  const r = await requisitar("baixar", `${c.origem}/storage/v1/object/authenticated/${encodeURIComponent(BUCKET)}/${caminho(chave)}`, {
    headers: cabecalhos(c),
    cache: "no-store",
  });
  if (!r.ok || !r.body) {
    registrarHttp("baixar", r.status);
    throw new Error(`Falha ao ler o arquivo do Storage (${r.status})`);
  }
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
