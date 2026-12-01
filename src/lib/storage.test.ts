// Testes do diagnóstico de src/lib/storage.ts. Rodam sem rede: o fetch é simulado.
// Executar: npm test
import { afterEach, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";

type ModuloStorage = typeof import("./storage");

const URL_FALSA = "https://projeto-teste.supabase.co";
const CHAVE_FALSA = "sb_secret_CHAVE_DE_TESTE_NAO_REAL";

let instancia = 0;
/** Cada teste recebe uma instância nova do módulo (sem o cache de status de 60 s). */
async function carregar(): Promise<ModuloStorage> {
  instancia += 1;
  return (await import(new URL(`./storage.ts?t=${instancia}`, import.meta.url).href)) as ModuloStorage;
}

const fetchOriginal = globalThis.fetch;
const errorOriginal = console.error;
let logs: string[] = [];

function respostaJson(status: number, corpo: unknown): Response {
  return new Response(JSON.stringify(corpo), { status, headers: { "content-type": "application/json" } });
}

function simularFetch(impl: () => Promise<Response>) {
  globalThis.fetch = (async () => impl()) as typeof fetch;
}

/** Nenhum log pode conter chave, URL do projeto, cabeçalhos ou trechos do corpo. */
function assertLogsSemDadosSensiveis(...trechosProibidos: string[]) {
  const tudo = logs.join("\n");
  for (const t of [CHAVE_FALSA, "sb_secret_", URL_FALSA, "supabase.co", "Bearer", "apikey", "Authorization", ...trechosProibidos]) {
    assert.ok(!tudo.includes(t), `log não deveria conter "${t}"`);
  }
}

beforeEach(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = URL_FALSA;
  process.env.SUPABASE_SERVICE_ROLE_KEY = CHAVE_FALSA;
  delete process.env.SUPABASE_STORAGE_BUCKET;
  logs = [];
  console.error = (...args: unknown[]) => { logs.push(args.map(String).join(" ")); };
});

afterEach(() => {
  globalThis.fetch = fetchOriginal;
  console.error = errorOriginal;
});

describe("statusStorage — respostas HTTP de erro", () => {
  test("HTTP 400 com NoSuchBucket → bucket não encontrado, código no log", async () => {
    simularFetch(async () => respostaJson(400, { statusCode: "404", error: "Bucket not found", message: "Bucket not found", code: "NoSuchBucket" }));
    const s = await (await carregar()).statusStorage();
    assert.deepEqual(s, { ativo: false, motivo: "O bucket “documentos” não foi encontrado no Supabase Storage com a credencial do servidor (confira o nome do bucket e se a chave é a secreta do mesmo projeto)." });
    assert.deepEqual(logs, ['[storage] http {"operacao":"verificar_bucket","tipo":"http","status":400,"codigo":"NoSuchBucket","statusCorpo":404}']);
    assertLogsSemDadosSensiveis("Bucket not found");
  });

  test("HTTP 400 com AccessDenied → credencial recusada, não 'bucket inexistente'", async () => {
    simularFetch(async () => respostaJson(400, { statusCode: "403", error: "Unauthorized", message: "Invalid Compact JWS", code: "AccessDenied" }));
    const s = await (await carregar()).statusStorage();
    assert.deepEqual(s, { ativo: false, motivo: "O Supabase Storage recusou a credencial do servidor (chave inválida, revogada ou de outro projeto)." });
    assert.deepEqual(logs, ['[storage] http {"operacao":"verificar_bucket","tipo":"http","status":400,"codigo":"AccessDenied","statusCorpo":403}']);
    assertLogsSemDadosSensiveis("Invalid Compact JWS", "Unauthorized");
  });

  test("HTTP 400 sem código conhecido → mensagem genérica, nada do corpo no log", async () => {
    simularFetch(async () => respostaJson(400, { code: `vazou ${CHAVE_FALSA}`, message: `token ${CHAVE_FALSA}` }));
    const s = await (await carregar()).statusStorage();
    assert.deepEqual(s, { ativo: false, motivo: "O Supabase Storage respondeu 400 ao verificar o bucket." });
    assert.deepEqual(logs, ['[storage] http {"operacao":"verificar_bucket","tipo":"http","status":400,"codigo":null,"statusCorpo":null}']);
    assertLogsSemDadosSensiveis("vazou", "token");
  });

  test("corpo não-JSON e corpo grande → código nulo, sem lançar", async () => {
    simularFetch(async () => new Response("<html>Bad Gateway</html>", { status: 502 }));
    assert.deepEqual(await (await carregar()).statusStorage(), { ativo: false, motivo: "O Supabase Storage respondeu 502 ao verificar o bucket." });
    simularFetch(async () => new Response("x".repeat(10_000), { status: 400, headers: { "content-length": "10000" } }));
    assert.deepEqual(await (await carregar()).statusStorage(), { ativo: false, motivo: "O Supabase Storage respondeu 400 ao verificar o bucket." });
    assert.equal(logs.length, 2);
    assert.ok(logs.every((l) => l.endsWith('"codigo":null,"statusCorpo":null}')));
    assertLogsSemDadosSensiveis("Bad Gateway", "xxxx");
  });

  test("código desconhecido: o statusCode do corpo decide (404 → bucket, 403 → credencial)", async () => {
    simularFetch(async () => respostaJson(400, { statusCode: "404", code: "CodigoNovo" }));
    assert.deepEqual(await (await carregar()).statusStorage(), { ativo: false, motivo: "O bucket “documentos” não foi encontrado no Supabase Storage com a credencial do servidor (confira o nome do bucket e se a chave é a secreta do mesmo projeto)." });
    simularFetch(async () => respostaJson(400, { statusCode: 403, code: "CodigoNovo" }));
    assert.deepEqual(await (await carregar()).statusStorage(), { ativo: false, motivo: "O Supabase Storage recusou a credencial do servidor (chave inválida, revogada ou de outro projeto)." });
    simularFetch(async () => respostaJson(400, { statusCode: "4044", code: "CodigoNovo" }));
    assert.deepEqual(await (await carregar()).statusStorage(), { ativo: false, motivo: "O Supabase Storage respondeu 400 ao verificar o bucket." });
    assert.deepEqual(logs, [
      '[storage] http {"operacao":"verificar_bucket","tipo":"http","status":400,"codigo":null,"statusCorpo":404}',
      '[storage] http {"operacao":"verificar_bucket","tipo":"http","status":400,"codigo":null,"statusCorpo":403}',
      '[storage] http {"operacao":"verificar_bucket","tipo":"http","status":400,"codigo":null,"statusCorpo":null}',
    ]);
  });

  test("HTTP 401/403/404 sem corpo útil → mapeados pelo status HTTP", async () => {
    for (const [status, motivo] of [[401, "O Supabase Storage recusou a credencial do servidor (chave inválida, revogada ou de outro projeto)."], [403, "O Supabase Storage recusou a credencial do servidor (chave inválida, revogada ou de outro projeto)."], [404, "O bucket “documentos” não foi encontrado no Supabase Storage com a credencial do servidor (confira o nome do bucket e se a chave é a secreta do mesmo projeto)."]] as const) {
      simularFetch(async () => new Response("", { status }));
      assert.deepEqual(await (await carregar()).statusStorage(), { ativo: false, motivo });
    }
  });

  test("HTTP 400 com código conhecido não listado nos mapas → status e código na mensagem", async () => {
    simularFetch(async () => respostaJson(400, { statusCode: "400", code: "InvalidBucketName" }));
    assert.deepEqual(await (await carregar()).statusStorage(), { ativo: false, motivo: "O Supabase Storage respondeu 400, InvalidBucketName ao verificar o bucket." });
  });

  test("HTTP 200 com bucket privado → ativo, sem log", async () => {
    simularFetch(async () => respostaJson(200, { id: "documentos", public: false }));
    assert.deepEqual(await (await carregar()).statusStorage(), { ativo: true, bucket: "documentos" });
    assert.deepEqual(logs, []);
  });
});

describe("statusStorage — exceções", () => {
  test("erro de controle do Next (digest) é relançado intacto, sem log de falha", async () => {
    const erroNext = Object.assign(new Error("During prerendering, fetch() rejects when the prerender is complete."), {
      digest: "HANGING_PROMISE_REJECTION",
    });
    simularFetch(async () => { throw erroNext; });
    const m = await carregar();
    await assert.rejects(m.statusStorage(), (e) => e === erroNext);
    assert.deepEqual(logs, []);
    // Não ficou "indisponível" no cache: a próxima chamada consulta de novo.
    simularFetch(async () => respostaJson(200, { id: "documentos", public: false }));
    assert.deepEqual(await m.statusStorage(), { ativo: true, bucket: "documentos" });
  });

  test("falha de DNS → tipo dns com cause.code", async () => {
    simularFetch(async () => {
      throw new TypeError("fetch failed", { cause: Object.assign(new Error(`getaddrinfo ENOTFOUND ${URL_FALSA}`), { code: "ENOTFOUND" }) });
    });
    const s = await (await carregar()).statusStorage();
    assert.deepEqual(s, { ativo: false, motivo: "Não foi possível contatar o Supabase Storage." });
    assert.deepEqual(logs, ['[storage] falha {"operacao":"verificar_bucket","tipo":"dns","erro":"TypeError","codigo":"ENOTFOUND"}']);
    assertLogsSemDadosSensiveis("getaddrinfo");
  });

  test("exceção inesperada → tipo desconhecida, sem a mensagem original", async () => {
    simularFetch(async () => { throw new Error(`falha estranha com ${CHAVE_FALSA}`); });
    const s = await (await carregar()).statusStorage();
    assert.deepEqual(s, { ativo: false, motivo: "Não foi possível contatar o Supabase Storage." });
    assert.deepEqual(logs, ['[storage] falha {"operacao":"verificar_bucket","tipo":"desconhecida","erro":"Error","codigo":null}']);
    assertLogsSemDadosSensiveis("falha estranha");
  });
});

describe("operações de arquivo (comportamento preservado)", () => {
  test("download com sucesso devolve o conteúdo com cabeçalhos seguros", async () => {
    simularFetch(async () => new Response("%PDF-1.4 conteudo", { status: 200 }));
    const r = await (await carregar()).respostaDownload("empresas/e1/empresa/a.pdf", "application/pdf", "Contrato.pdf");
    assert.equal(r.status, 200);
    assert.equal(r.headers.get("content-type"), "application/pdf");
    assert.equal(r.headers.get("cache-control"), "private, no-store");
    assert.equal(await r.text(), "%PDF-1.4 conteudo");
  });

  test("download/envio com HTTP de erro: log só com status (formato anterior)", async () => {
    simularFetch(async () => respostaJson(400, { code: "NoSuchKey", message: "Object not found" }));
    const m = await carregar();
    await assert.rejects(m.respostaDownload("empresas/e1/empresa/a.pdf", "application/pdf", "a.pdf"), /Falha ao ler o arquivo do Storage \(400\)/);
    await assert.rejects(m.enviarArquivo("empresas/e1/empresa/b.pdf", new ArrayBuffer(4), "application/pdf"), /Falha no envio ao Storage \(400\)/);
    assert.deepEqual(logs, [
      '[storage] http {"operacao":"baixar","tipo":"http","status":400}',
      '[storage] http {"operacao":"enviar","tipo":"http","status":400}',
    ]);
  });

  test("envio com sucesso usa POST sem sobrescrever", async () => {
    let metodo = "";
    let upsert: string | null = null;
    globalThis.fetch = (async (_url: string, init: RequestInit) => {
      metodo = String(init.method);
      upsert = new Headers(init.headers).get("x-upsert");
      return new Response("{}", { status: 200 });
    }) as unknown as typeof fetch;
    await (await carregar()).enviarArquivo("empresas/e1/empresa/b.pdf", new ArrayBuffer(4), "application/pdf");
    assert.equal(metodo, "POST");
    assert.equal(upsert, "false");
    assert.deepEqual(logs, []);
  });
});

function jwtFalso(payload: Record<string, unknown>): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${b64({ alg: "HS256", typ: "JWT" })}.${b64(payload)}.assinatura-falsa`;
}

describe("configuração e credenciais", () => {
  test("bucket com espaços/quebra de linha é aparado; padrão é 'documentos'", async () => {
    let urlChamada = "";
    globalThis.fetch = (async (url: string) => { urlChamada = url; return respostaJson(200, { id: "documentos", public: false }); }) as unknown as typeof fetch;
    process.env.SUPABASE_STORAGE_BUCKET = "  documentos \n";
    assert.deepEqual(await (await carregar()).statusStorage(), { ativo: true, bucket: "documentos" });
    assert.ok(urlChamada.endsWith("/storage/v1/bucket/documentos"));
    process.env.SUPABASE_STORAGE_BUCKET = "   ";
    assert.deepEqual(await (await carregar()).statusStorage(), { ativo: true, bucket: "documentos" });
  });

  test("chave com aspas/espaços colados é limpa antes de ir aos cabeçalhos", async () => {
    let apikey: string | null = null;
    globalThis.fetch = (async (_u: string, init: RequestInit) => {
      apikey = new Headers(init.headers).get("apikey");
      return respostaJson(200, { id: "documentos", public: false });
    }) as unknown as typeof fetch;
    process.env.SUPABASE_SERVICE_ROLE_KEY = ` "${CHAVE_FALSA}"\n`;
    assert.deepEqual(await (await carregar()).statusStorage(), { ativo: true, bucket: "documentos" });
    assert.equal(apikey, CHAVE_FALSA);
  });

  const casosRecusados: [string, () => string, string, string][] = [
    ["chave publishable", () => "sb_publishable_CHAVE_PUBLICA_TESTE", "chave_publica", "é pública"],
    ["JWT legado anon", () => jwtFalso({ role: "anon", ref: "projeto-teste" }), "jwt_sem_service_role", "não é a chave secreta"],
    ["JWT service_role de outro projeto", () => jwtFalso({ role: "service_role", ref: "outro-projeto" }), "projeto_divergente", "outro projeto"],
  ];
  for (const [nome, chave, problema, trecho] of casosRecusados) {
    test(`${nome} é recusada sem chamar o Storage`, async () => {
      let chamou = false;
      globalThis.fetch = (async () => { chamou = true; return respostaJson(200, {}); }) as unknown as typeof fetch;
      const valor = chave();
      process.env.SUPABASE_SERVICE_ROLE_KEY = valor;
      const m = await carregar();
      const s = await m.statusStorage();
      assert.equal(s.ativo, false);
      assert.ok(!s.ativo && s.motivo.includes(trecho), !s.ativo ? s.motivo : "");
      assert.equal(chamou, false);
      assert.deepEqual(logs, [`[storage] config {"operacao":"verificar_bucket","tipo":"config","problema":"${problema}"}`]);
      assertLogsSemDadosSensiveis(valor);
      await assert.rejects(m.enviarArquivo("empresas/e1/empresa/b.pdf", new ArrayBuffer(4), "application/pdf"), /Storage não configurado/);
    });
  }

  test("JWT legado service_role do mesmo projeto é aceito e vai como apikey + Bearer", async () => {
    let h = new Headers();
    globalThis.fetch = (async (_u: string, init: RequestInit) => { h = new Headers(init.headers); return respostaJson(200, { id: "documentos", public: false }); }) as unknown as typeof fetch;
    const jwt = jwtFalso({ role: "service_role", ref: "projeto-teste" });
    process.env.SUPABASE_SERVICE_ROLE_KEY = jwt;
    assert.deepEqual(await (await carregar()).statusStorage(), { ativo: true, bucket: "documentos" });
    assert.equal(h.get("apikey"), jwt);
    assert.equal(h.get("authorization"), `Bearer ${jwt}`);
  });

  test("chave sb_secret_ (não é JWT) vai só no apikey, sem Authorization Bearer — em todas as operações", async () => {
    const vistos: Headers[] = [];
    globalThis.fetch = (async (_u: string, init: RequestInit) => {
      vistos.push(new Headers(init.headers));
      // 1ª chamada: verificação do bucket; as demais: envio, download e remoção.
      return vistos.length === 1 ? respostaJson(200, { id: "documentos", public: false }) : new Response("conteudo", { status: 200 });
    }) as unknown as typeof fetch;
    const m = await carregar();
    assert.deepEqual(await m.statusStorage(), { ativo: true, bucket: "documentos" });
    await m.enviarArquivo("empresas/e1/empresa/a.pdf", new ArrayBuffer(4), "application/pdf");
    await m.respostaDownload("empresas/e1/empresa/a.pdf", "application/pdf", "a.pdf");
    await m.removerArquivoRecemEnviado("empresas/e1/empresa/a.pdf");
    assert.equal(vistos.length, 4);
    for (const h of vistos) {
      assert.equal(h.get("apikey"), CHAVE_FALSA);
      assert.equal(h.get("authorization"), null);
    }
  });

  for (const [nome, valor] of [["valor truncado/sem formato", "abc123"], ["JWT malformado", "eyJ.quebrado"]] as const) {
    test(`chave com formato desconhecido (${nome}) é recusada sem chamar o Storage`, async () => {
      let chamou = false;
      globalThis.fetch = (async () => { chamou = true; return respostaJson(200, {}); }) as unknown as typeof fetch;
      process.env.SUPABASE_SERVICE_ROLE_KEY = valor;
      const s = await (await carregar()).statusStorage();
      assert.ok(!s.ativo && s.motivo.includes("não tem formato de chave do Supabase"));
      assert.equal(chamou, false);
      assert.deepEqual(logs, ['[storage] config {"operacao":"verificar_bucket","tipo":"config","problema":"formato_desconhecido"}']);
      assertLogsSemDadosSensiveis(valor);
    });
  }

  test("falha não fica 60 s no cache (recupera após 10 s)", async () => {
    const agoraReal = Date.now;
    let agora = agoraReal();
    Date.now = () => agora;
    try {
      simularFetch(async () => { throw new TypeError("fetch failed", { cause: Object.assign(new Error("x"), { code: "ECONNRESET" }) }); });
      const m = await carregar();
      assert.equal((await m.statusStorage()).ativo, false);
      simularFetch(async () => respostaJson(200, { id: "documentos", public: false }));
      agora += 5_000;
      assert.equal((await m.statusStorage()).ativo, false); // ainda no cache curto
      agora += 6_000;
      assert.deepEqual(await m.statusStorage(), { ativo: true, bucket: "documentos" });
    } finally {
      Date.now = agoraReal;
    }
  });
});
