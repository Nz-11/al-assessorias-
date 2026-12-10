// Testes da troca de empresa (correção de cadastro) e da exclusão de colaborador.
// Rodam sem banco e sem rede: o cliente Prisma e o Storage são simulados em memória.
// Executar: npm test
import { beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  excluirColaborador,
  PERFIS_GESTAO_COLABORADOR,
  previaExclusao,
  previaTransferencia,
  transferirColaborador,
  type DepsColaborador,
} from "@/lib/colaborador-operacoes";
import { nomeConfere } from "@/lib/confirmacao-nome";
import { chavePertenceAEmpresa } from "@/lib/storage";

// ───────────── Banco em memória (subconjunto do Prisma usado pelas regras) ─────────────

// Registro genérico do banco simulado.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Reg = Record<string, any>;
type Estado = Record<string, Reg[]>;

const TABELAS = [
  "empresa", "colaborador", "dependente", "historicoColaborador", "periodoAquisitivo", "ferias", "afastamento",
  "rescisao", "apuracaoPonto", "documento", "admissao", "alerta", "auditLog", "usuarioColaborador",
] as const;

function vazio(): Estado {
  return Object.fromEntries(TABELAS.map((t) => [t, []]));
}

let estado: Estado;
let travas: string[];
let seq = 0;

function combina(tabela: string, r: Reg, where: Reg | undefined): boolean {
  if (!where) return true;
  for (const [k, cond] of Object.entries(where)) {
    if (cond === undefined) continue;
    if (k === "NOT") {
      if (cond && combina(tabela, r, cond)) return false;
      continue;
    }
    if (k === "ferias" && tabela === "periodoAquisitivo") {
      const tem = estado.ferias.some((f) => f.periodoAquisitivoId === r.id);
      if (cond.none && tem) return false;
      continue;
    }
    if (cond !== null && typeof cond === "object" && !(cond instanceof Date)) {
      if ("not" in cond && r[k] === cond.not) return false;
      if ("in" in cond && !cond.in.includes(r[k])) return false;
      continue;
    }
    if (r[k] !== cond) return false;
  }
  return true;
}

// ───────────── Regras de FK para Colaborador, lidas do schema.prisma ─────────────
// O banco simulado aplica no DELETE de colaborador as mesmas ações do schema real:
// Restrict/NoAction recusa (P2003), Cascade apaga, SetNull desvincula. Sem onDelete explícito vale o
// padrão do Prisma: Restrict para relação obrigatória, SetNull para opcional.

type AcaoFk = "Restrict" | "NoAction" | "Cascade" | "SetNull";

function regrasFkColaborador(schema: string): Record<string, AcaoFk> {
  const regras: Record<string, AcaoFk> = {};
  for (const m of schema.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)) {
    const campo = /^\s+\w+\s+Colaborador(\??)\s+@relation\(fields: \[colaboradorId\][^)]*\)/m.exec(m[2]);
    if (!campo) continue;
    const explicita = /onDelete: (\w+)/.exec(campo[0])?.[1] as AcaoFk | undefined;
    const tabela = m[1][0].toLowerCase() + m[1].slice(1);
    regras[tabela] = explicita ?? (campo[1] === "?" ? "SetNull" : "Restrict");
  }
  return regras;
}

const SCHEMA = readFileSync(new URL("../../prisma/schema.prisma", import.meta.url), "utf8");
const FK_COLABORADOR = regrasFkColaborador(SCHEMA);

class ErroFk extends Error {
  code = "P2003";
}

function excluirColaboradorNoBanco(id: string) {
  for (const [tabela, acao] of Object.entries(FK_COLABORADOR)) {
    const filhos = estado[tabela].filter((r) => r.colaboradorId === id);
    if (!filhos.length) continue;
    if (acao === "Restrict" || acao === "NoAction") throw new ErroFk(`Foreign key constraint violated: ${tabela}_colaboradorId_fkey`);
  }
  for (const [tabela, acao] of Object.entries(FK_COLABORADOR)) {
    if (acao === "Cascade") estado[tabela] = estado[tabela].filter((r) => r.colaboradorId !== id);
    if (acao === "SetNull") for (const r of estado[tabela]) if (r.colaboradorId === id) r.colaboradorId = null;
  }
}

function modelo(tabela: string) {
  const linhas = () => estado[tabela];
  const comRelacoes = (r: Reg, select?: Reg) => {
    const c = { ...r };
    if (tabela === "colaborador" && select?.empresa) {
      const e = estado.empresa.find((x) => x.id === r.empresaId);
      c.empresa = { nomeFantasia: e?.nomeFantasia };
    }
    return c;
  };
  return {
    findUnique: async ({ where, select }: Reg) => {
      const r = linhas().find((x) => combina(tabela, x, where));
      return r ? comRelacoes(r, select) : null;
    },
    findFirst: async ({ where, select }: Reg) => {
      const r = linhas().find((x) => combina(tabela, x, where));
      return r ? comRelacoes(r, select) : null;
    },
    findMany: async ({ where, orderBy }: Reg = {}) => {
      const l = linhas().filter((x) => combina(tabela, x, where)).map((x) => ({ ...x }));
      if (orderBy?.id === "asc") l.sort((a, b) => (a.id < b.id ? -1 : 1));
      return l;
    },
    count: async ({ where }: Reg = {}) => linhas().filter((x) => combina(tabela, x, where)).length,
    create: async ({ data }: Reg) => {
      const r = { id: `${tabela}-${++seq}`, criadoEm: new Date(), ...data };
      linhas().push(r);
      return { ...r };
    },
    update: async ({ where, data }: Reg) => {
      const r = linhas().find((x) => combina(tabela, x, where));
      if (!r) throw new Error(`P2025 ${tabela}`);
      Object.assign(r, data);
      return { ...r };
    },
    updateMany: async ({ where, data }: Reg) => {
      const l = linhas().filter((x) => combina(tabela, x, where));
      for (const r of l) Object.assign(r, data);
      return { count: l.length };
    },
    delete: async ({ where }: Reg) => {
      const i = linhas().findIndex((x) => combina(tabela, x, where));
      if (i < 0) throw new Error(`P2025 ${tabela}`);
      if (tabela === "colaborador") excluirColaboradorNoBanco(linhas()[i].id);
      return linhas().splice(i, 1)[0];
    },
    deleteMany: async ({ where }: Reg) => {
      const manter = linhas().filter((x) => !combina(tabela, x, where));
      const n = linhas().length - manter.length;
      estado[tabela] = manter;
      return { count: n };
    },
  };
}

const cliente: Reg = Object.fromEntries(TABELAS.map((t) => [t, modelo(t)]));
cliente.$queryRaw = async (partes: TemplateStringsArray, ...valores: unknown[]) => {
  const sql = partes.join("?");
  if (/FOR UPDATE/.test(sql)) travas.push(String(valores[0]));
  return [];
};

const copia = (e: Estado): Estado => structuredClone(e);

// ───────────── Storage em memória ─────────────

let arquivos: Map<string, string>;
let storageAtivo: boolean;
let falhas: { copiarDiverge?: boolean; removerOriginal?: boolean; conferirAposCommit?: boolean; listar?: boolean };
let removidosOriginais: string[];
let removidasCopias: string[];
let copias: number;
let leiturasAposCommit = false;

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

// ───────────── Dependências ─────────────

let sincronizadas: string[];
let antesDaTransacao: (() => void) | null;
let acessoNegado: Set<string>;

const SENHA = "senha-do-admin";
const conferencias: string[] = [];

function deps(): DepsColaborador {
  return {
    db: cliente as never,
    transacao: async (fn) => {
      antesDaTransacao?.();
      const salvo = copia(estado);
      try {
        const r = await fn(cliente as never);
        leiturasAposCommit = true;
        return r;
      } catch (e) {
        estado = salvo; // rollback
        throw e;
      }
    },
    auditar: async (r, tx) => {
      await (tx as Reg).auditLog.create({ data: { ...r, antes: r.antes ?? null, depois: r.depois ?? null } });
    },
    sincronizarAlertas: async (empresaId) => {
      sincronizadas.push(empresaId);
    },
    conferirSenha: async (usuarioId, senha) => {
      conferencias.push(usuarioId);
      return usuarioId === "u-admin" && senha === SENHA;
    },
    acesso: async (usuario, empresaId) => usuario.perfil === "ADMIN" ? !acessoNegado.has(empresaId) : usuario.empresaIds.includes(empresaId),
    storage: {
      status: async () => (storageAtivo ? { ativo: true } : { ativo: false, motivo: "Storage desligado no teste." }),
      copiar: async (o, d) => {
        if (!arquivos.has(o)) throw new Error("origem inexistente");
        if (arquivos.has(d)) throw new Error("destino já existe");
        copias++;
        arquivos.set(d, falhas.copiarDiverge ? "CORROMPIDO" : arquivos.get(o)!);
      },
      conferir: async (k) => {
        if (leiturasAposCommit && falhas.conferirAposCommit) throw new Error("leitura falhou");
        const v = arquivos.get(k);
        if (v === undefined) throw new Error("não encontrado");
        return { tamanho: v.length, sha256: sha(v) };
      },
      removerCopia: async (k) => {
        removidasCopias.push(k);
        arquivos.delete(k);
      },
      removerOriginal: async (k) => {
        if (falhas.removerOriginal) return false;
        removidosOriginais.push(k);
        return arquivos.delete(k);
      },
      listar: async (pasta) => {
        if (falhas.listar) throw new Error("listar falhou");
        const nomes = new Set<string>();
        for (const k of arquivos.keys()) if (k.startsWith(`${pasta}/`)) nomes.add(k.slice(pasta.length + 1).split("/")[0]);
        return [...nomes];
      },
    },
  };
}

// ───────────── Cenário ─────────────

const ADMIN = { id: "u-admin", nome: "Admin", email: "a@x", perfil: "ADMIN" as const, empresaIds: [] , colaborador: null };
const ANALISTA = { id: "u-ana", nome: "Ana", email: "b@x", perfil: "ANALISTA" as const, empresaIds: ["emp-a", "emp-b"] , colaborador: null };
const CLIENTE = { id: "u-cli", nome: "Cli", email: "c@x", perfil: "CLIENTE" as const, empresaIds: ["emp-a", "emp-b"] , colaborador: null };

const CPF = "52998224725";
const CHAVE_DOC = "empresas/emp-a/colaboradores/col-1/11111111-aaaa.pdf";
const CONTEUDO_DOC = "%PDF-conteudo-do-documento";

function cenario() {
  seq = 0;
  travas = [];
  sincronizadas = [];
  antesDaTransacao = null;
  acessoNegado = new Set();
  arquivos = new Map();
  storageAtivo = true;
  falhas = {};
  removidosOriginais = [];
  removidasCopias = [];
  copias = 0;
  leiturasAposCommit = false;
  estado = vazio();
  estado.empresa.push(
    { id: "emp-a", nomeFantasia: "Alfa", ativa: true },
    { id: "emp-b", nomeFantasia: "Beta", ativa: true },
    { id: "emp-inativa", nomeFantasia: "Antiga", ativa: false },
  );
  estado.colaborador.push(
    {
      id: "col-1", empresaId: "emp-a", nome: "Maria da Silva", cpf: CPF, rg: "1234567", pis: "12345678901", email: "maria@ex.com",
      telefone: "11999990000", endereco: "Rua Secreta, 10", matricula: "0001", cargo: "Auxiliar", situacao: "ATIVO",
      dataAdmissao: new Date("2026-11-02"), criadoEm: new Date("2026-11-02"),
    },
    // outro colaborador da empresa B, para checar que nada dele é tocado
    { id: "col-2", empresaId: "emp-b", nome: "João", cpf: "11144477735", matricula: "0001", cargo: "Vendedor", situacao: "ATIVO", dataAdmissao: new Date("2026-01-01") },
  );
  estado.dependente.push(
    { id: "dep-1", colaboradorId: "col-1", nome: "Filho", cpf: "39053344705", parentesco: "FILHO" },
    { id: "dep-2", colaboradorId: "col-2", nome: "Filha do João", parentesco: "FILHO" },
  );
  estado.historicoColaborador.push(
    { id: "hist-1", colaboradorId: "col-1", tipo: "ADMISSAO", data: new Date("2026-11-02"), descricao: "Admissão como Auxiliar." },
    { id: "hist-2", colaboradorId: "col-1", tipo: "CADASTRO", data: new Date("2026-11-03"), descricao: "Dependente incluído." },
    { id: "hist-9", colaboradorId: "col-2", tipo: "ADMISSAO", data: new Date("2026-01-01"), descricao: "Admissão." },
  );
  estado.periodoAquisitivo.push({ id: "pa-1", colaboradorId: "col-1", inicio: new Date("2026-11-02"), fim: new Date("2027-11-01") });
  estado.alerta.push(
    { id: "al-1", chave: "EXPERIENCIA_1:col-1:2026-12-16", empresaId: "emp-a", colaboradorId: "col-1", tipo: "EXPERIENCIA_1", status: "PENDENTE" },
    { id: "al-9", chave: "EXPERIENCIA_1:col-2:2026-02-14", empresaId: "emp-b", colaboradorId: "col-2", tipo: "EXPERIENCIA_1", status: "CONCLUIDO" },
  );
  estado.auditLog.push({ id: "log-antigo", entidade: "Colaborador", entidadeId: "col-1", acao: "CRIAR", empresaId: "emp-a" });
}

function comDocumento(extra: Reg = {}) {
  estado.documento.push({ id: "doc-1", empresaId: "emp-a", colaboradorId: "col-1", solicitacaoId: null, storageKey: CHAVE_DOC, tamanhoBytes: CONTEUDO_DOC.length, ...extra });
  arquivos.set(CHAVE_DOC, CONTEUDO_DOC);
}

/** O colaborador do cenário (undefined depois de excluído). */
const col1 = () => estado.colaborador.find((c) => c.id === "col-1") as Reg;
const logs = (filtro: (l: Reg) => boolean) => estado.auditLog.filter(filtro);

beforeEach(cenario);

// ───────────── Permissões ─────────────

describe("permissões", () => {
  test("as duas operações são exclusivas do ADMIN", () => {
    assert.deepEqual(PERFIS_GESTAO_COLABORADOR, ["ADMIN"]);
  });

  test("as Server Actions usam o perfil exclusivo do ADMIN", () => {
    const fonte = readFileSync(new URL("../app/(dashboard)/colaboradores/actions.ts", import.meta.url), "utf8");
    for (const nome of ["verificarTrocaEmpresa", "trocarEmpresaColaborador", "verificarExclusaoColaborador", "excluirColaborador"]) {
      const trecho = fonte.slice(fonte.indexOf(`export const ${nome} = acao(`));
      const fim = trecho.indexOf("export const ", 10);
      const bloco = fim > 0 ? trecho.slice(0, fim) : trecho;
      assert.match(bloco, /perfis: PERFIS_GESTAO_COLABORADOR/, `${nome} deveria exigir ADMIN`);
    }
  });

  for (const usuario of [ANALISTA, CLIENTE]) {
    test(`${usuario.perfil} não troca empresa nem exclui, mesmo com acesso às duas empresas`, async () => {
      comDocumento();
      const antes = copia(estado);
      const t = await transferirColaborador(deps(), { colaboradorId: "col-1", empresaDestinoId: "emp-b", motivo: "Cadastro na empresa errada" }, usuario);
      const x = await excluirColaborador(deps(), { colaboradorId: "col-1", senha: SENHA }, usuario);
      const p1 = await previaTransferencia(deps(), { colaboradorId: "col-1", empresaDestinoId: "emp-b" }, usuario);
      const p2 = await previaExclusao(deps(), "col-1", usuario);
      for (const r of [t, x, p1, p2]) assert.deepEqual(r, { ok: false, erro: "Você não tem permissão para esta ação." });
      assert.deepEqual(estado, antes);
      assert.equal(copias, 0);
    });
  }

  test("ADMIN sem acesso à empresa de origem recebe 'não encontrado'", async () => {
    acessoNegado.add("emp-a");
    const r = await transferirColaborador(deps(), { colaboradorId: "col-1", empresaDestinoId: "emp-b", motivo: "Cadastro na empresa errada" }, ADMIN);
    assert.deepEqual(r, { ok: false, erro: "Colaborador não encontrado." });
    const x = await excluirColaborador(deps(), { colaboradorId: "col-1", senha: SENHA }, ADMIN);
    assert.deepEqual(x, { ok: false, erro: "Colaborador não encontrado." });
    assert.equal(col1().empresaId, "emp-a");
  });

  test("ADMIN sem acesso à empresa de destino não troca", async () => {
    acessoNegado.add("emp-b");
    const r = await transferirColaborador(deps(), { colaboradorId: "col-1", empresaDestinoId: "emp-b", motivo: "Cadastro na empresa errada" }, ADMIN);
    assert.equal(r.ok, false);
    assert.match((r as { erro: string }).erro, /destino fora do seu acesso/);
    assert.equal(col1().empresaId, "emp-a");
  });
});

// ───────────── Troca de empresa ─────────────

const trocar = (destino = "emp-b") =>
  transferirColaborador(deps(), { colaboradorId: "col-1", empresaDestinoId: destino, motivo: "Admissão lançada na filial errada" }, ADMIN);

describe("troca de empresa", () => {
  test("move o cadastro preservando ID, dependentes, histórico, períodos, alertas, admissão e documentos", async () => {
    comDocumento();
    estado.admissao.push({ id: "adm-1", empresaId: "emp-a", colaboradorId: "col-1" });
    estado.colaborador.find((c) => c.id === "col-2")!.matricula = "0007"; // sem conflito de matrícula

    const r = await trocar();
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.deepEqual((r as Reg).dados, { id: "col-1", empresaId: "emp-b" });

    const c = col1();
    assert.equal(c.id, "col-1");
    assert.equal(c.empresaId, "emp-b");
    assert.equal(c.matricula, "0001");
    assert.equal(c.cpf, CPF);

    // relações por colaboradorId continuam íntegras
    assert.equal(estado.dependente.filter((d) => d.colaboradorId === "col-1").length, 1);
    assert.equal(estado.periodoAquisitivo.filter((p) => p.colaboradorId === "col-1").length, 1);
    assert.deepEqual(
      estado.historicoColaborador.filter((h) => h.colaboradorId === "col-1").map((h) => h.tipo),
      ["ADMISSAO", "CADASTRO", "TRANSFERENCIA_EMPRESA"],
    );
    assert.equal(estado.admissao[0].empresaId, "emp-b");
    assert.equal(estado.alerta.find((a) => a.id === "al-1")!.empresaId, "emp-b");
    assert.equal(estado.alerta.find((a) => a.id === "al-9")!.empresaId, "emp-b"); // alerta de outro colaborador intacto

    // documento: novo arquivo na pasta do destino, conferido, original removido
    const doc = estado.documento[0];
    assert.equal(doc.empresaId, "emp-b");
    assert.equal(doc.storageKey, "empresas/emp-b/colaboradores/col-1/11111111-aaaa.pdf");
    assert.ok(chavePertenceAEmpresa(doc.storageKey, "emp-b"), "o download valida a chave pela empresa do registro");
    assert.equal(arquivos.get(doc.storageKey), CONTEUDO_DOC);
    assert.equal(arquivos.has(CHAVE_DOC), false);
    assert.deepEqual(removidosOriginais, [CHAVE_DOC]);
    assert.deepEqual(removidasCopias, []);

    // auditoria nas duas empresas, com origem e destino
    const entradas = logs((l) => l.entidade === "Colaborador" && l.acao === "ATUALIZAR");
    assert.deepEqual(entradas.map((l) => l.empresaId).sort(), ["emp-a", "emp-b"]);
    for (const l of entradas) {
      assert.equal(l.entidadeId, "col-1");
      assert.equal(l.usuarioId, "u-admin");
      assert.equal(l.depois.operacao, "TRANSFERENCIA_EMPRESA");
      assert.equal(l.depois.empresaOrigemId, "emp-a");
      assert.equal(l.depois.empresaDestinoId, "emp-b");
      assert.equal(l.depois.motivo, "Admissão lançada na filial errada");
      assert.deepEqual(l.depois.documentosMovidos, ["doc-1"]);
    }
    assert.ok(logs((l) => l.id === "log-antigo").length === 1, "auditoria anterior preservada");
    assert.deepEqual(travas, ["col-1"], "a linha do colaborador é travada na transação");
    assert.deepEqual(sincronizadas, ["emp-a", "emp-b"]);
  });

  test("bloqueia empresa de destino inativa sem tocar em nada", async () => {
    comDocumento();
    const antes = copia(estado);
    const r = await trocar("emp-inativa");
    assert.equal(r.ok, false);
    assert.match((r as Reg).erro, /destino está inativa/);
    assert.deepEqual(estado, antes);
    assert.equal(copias, 0);
  });

  test("bloqueia empresa de destino inexistente e a própria empresa", async () => {
    assert.match(((await trocar("emp-x")) as Reg).erro, /destino não encontrada/);
    assert.match(((await trocar("emp-a")) as Reg).erro, /já está nesta empresa/);
    assert.equal(col1().empresaId, "emp-a");
  });

  test("bloqueia quando o CPF já tem vínculo ativo no destino", async () => {
    estado.colaborador.push({ id: "col-3", empresaId: "emp-b", nome: "Maria (dup)", cpf: CPF, matricula: "0050", situacao: "EXPERIENCIA" });
    const r = await trocar();
    assert.match((r as Reg).erro, /CPF já tem vínculo ativo na empresa de destino/);
    assert.equal(col1().empresaId, "emp-a");
  });

  test("CPF com vínculo apenas DESLIGADO no destino não bloqueia", async () => {
    estado.colaborador.push({ id: "col-3", empresaId: "emp-b", nome: "Maria (antigo)", cpf: CPF, matricula: "0050", situacao: "DESLIGADO" });
    const r = await trocar();
    assert.equal(r.ok, true, JSON.stringify(r));
  });

  test("matrícula repetida no destino recebe a próxima matrícula livre", async () => {
    // col-2 já usa 0001 em emp-b
    estado.colaborador.push({ id: "col-4", empresaId: "emp-b", nome: "Outro", cpf: "98765432100", matricula: "0009", situacao: "ATIVO" });
    const r = await trocar();
    assert.equal(r.ok, true);
    assert.equal(col1().matricula, "0010");
    assert.match((r as Reg).mensagem, /nova matrícula: 0010/);
    const l = logs((x) => x.acao === "ATUALIZAR")[0];
    assert.equal(l.depois.matriculaAntes, "0001");
    assert.equal(l.depois.matriculaDepois, "0010");
  });

  for (const [tabela, texto] of [
    ["ferias", /férias/],
    ["afastamento", /afastamento/],
    ["rescisao", /rescisão/],
    ["apuracaoPonto", /apuração de ponto/],
  ] as const) {
    test(`bloqueia quando há ${tabela}`, async () => {
      estado[tabela].push({ id: `${tabela}-x`, colaboradorId: "col-1", empresaId: "emp-a" });
      const r = await trocar();
      assert.equal(r.ok, false);
      assert.match((r as Reg).erro, texto);
      assert.equal(col1().empresaId, "emp-a");
    });
  }

  test("bloqueia vínculo desligado", async () => {
    col1().situacao = "DESLIGADO";
    assert.match(((await trocar()) as Reg).erro, /Vínculo encerrado/);
  });

  test("bloqueia documento anexado a solicitação da empresa atual", async () => {
    comDocumento({ solicitacaoId: "sol-1" });
    const r = await trocar();
    assert.match((r as Reg).erro, /anexado a solicitações/);
    assert.equal(copias, 0);
  });

  test("bloqueia documento com chave fora da pasta da empresa", async () => {
    comDocumento({ storageKey: "empresas/emp-z/colaboradores/col-1/x.pdf" });
    assert.match(((await trocar()) as Reg).erro, /fora da pasta da empresa atual/);
  });

  test("com documentos e Storage indisponível, não altera nada", async () => {
    comDocumento();
    storageAtivo = false;
    const antes = copia(estado);
    const r = await trocar();
    assert.match((r as Reg).erro, /Storage está indisponível/);
    assert.deepEqual(estado, antes);
  });

  test("sem documentos, a troca não depende do Storage", async () => {
    storageAtivo = false;
    const r = await trocar();
    assert.equal(r.ok, true);
  });

  test("cópia divergente: desfaz a cópia e não altera registros nem o original", async () => {
    comDocumento();
    falhas.copiarDiverge = true;
    const antes = copia(estado);
    const r = await trocar();
    assert.match((r as Reg).erro, /Nada foi alterado/);
    assert.deepEqual(estado, antes);
    assert.equal(arquivos.get(CHAVE_DOC), CONTEUDO_DOC);
    assert.deepEqual(removidasCopias, ["empresas/emp-b/colaboradores/col-1/11111111-aaaa.pdf"]);
    assert.equal(arquivos.size, 1);
  });

  test("arquivo original que não confere com o registro bloqueia a troca", async () => {
    comDocumento({ tamanhoBytes: 999 });
    const r = await trocar();
    assert.match((r as Reg).erro, /não confere com o registro/);
    assert.equal(copias, 0);
  });

  test("movimentação criada entre a verificação e a transação: rollback e cópias desfeitas", async () => {
    comDocumento();
    antesDaTransacao = () => estado.ferias.push({ id: "f-corrida", colaboradorId: "col-1", empresaId: "emp-a" });
    const r = await trocar();
    assert.equal(r.ok, false);
    assert.match((r as Reg).erro, /férias/);
    assert.equal(col1().empresaId, "emp-a");
    assert.equal(estado.documento[0].storageKey, CHAVE_DOC);
    assert.equal(arquivos.get(CHAVE_DOC), CONTEUDO_DOC);
    assert.equal(arquivos.size, 1, "cópia removida");
    assert.equal(logs((l) => l.acao === "ATUALIZAR").length, 0);
  });

  test("falha ao remover o original: troca concluída e pendência registrada", async () => {
    comDocumento();
    falhas.removerOriginal = true;
    const r = await trocar();
    assert.equal(r.ok, true);
    assert.match((r as Reg).mensagem, /não pôde ser removido/);
    assert.equal(estado.documento[0].empresaId, "emp-b");
    assert.equal(arquivos.get(estado.documento[0].storageKey), CONTEUDO_DOC, "arquivo válido preservado");
    const p = logs((l) => l.depois?.operacao === "REMOCAO_ARQUIVO_PENDENTE");
    assert.equal(p.length, 1);
    assert.equal(p[0].acao, "STATUS");
    assert.equal(p[0].entidadeId, "doc-1");
    assert.equal(p[0].depois.chaveOriginal, CHAVE_DOC);
  });

  test("cópia ilegível após o commit: original mantido e pendência registrada", async () => {
    comDocumento();
    falhas.conferirAposCommit = true;
    const r = await trocar();
    assert.equal(r.ok, true);
    assert.equal(arquivos.has(CHAVE_DOC), true);
    assert.deepEqual(removidosOriginais, []);
    assert.match(logs((l) => l.depois?.operacao === "REMOCAO_ARQUIVO_PENDENTE")[0].depois.motivo, /original mantido/);
  });

  test("prévia informa bloqueios e o que será alterado", async () => {
    comDocumento();
    const r = await previaTransferencia(deps(), { colaboradorId: "col-1", empresaDestinoId: "emp-b" }, ADMIN);
    assert.equal(r.ok, true);
    assert.deepEqual((r as Reg).dados, { bloqueios: [], matriculaAtual: "0001", matriculaNova: "0002", documentos: 1, alertas: 1, admissao: false });
    const r2 = await previaTransferencia(deps(), { colaboradorId: "col-1", empresaDestinoId: "emp-inativa" }, ADMIN);
    assert.deepEqual((r2 as Reg).dados.bloqueios.map((b: Reg) => b.codigo), ["DESTINO_INATIVO"]);
    assert.equal(copias, 0);
  });
});

// ───────────── Exclusão ─────────────

const excluir = (senha = SENHA) => excluirColaborador(deps(), { colaboradorId: "col-1", senha }, ADMIN);

describe("exclusão", () => {
  test("exclui cadastro sem movimentação, tratando cada relação explicitamente", async () => {
    const r = await excluir();
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(col1(), undefined);
    assert.equal(estado.dependente.filter((d) => d.colaboradorId === "col-1").length, 0);
    assert.equal(estado.historicoColaborador.filter((h) => h.colaboradorId === "col-1").length, 0);
    assert.equal(estado.periodoAquisitivo.length, 0);
    assert.equal(estado.alerta.filter((a) => a.colaboradorId === "col-1").length, 0);
    // dados de outro colaborador intactos
    assert.equal(estado.colaborador.length, 1);
    assert.equal(estado.dependente.length, 1);
    assert.equal(estado.historicoColaborador.length, 1);
    assert.equal(estado.alerta.length, 1);
    assert.deepEqual(travas, ["col-1"]);
    assert.deepEqual(sincronizadas, ["emp-a"]);
  });

  test("auditoria EXCLUIR com dados mascarados e auditoria anterior preservada", async () => {
    await excluir();
    const [l] = logs((x) => x.acao === "EXCLUIR");
    assert.equal(l.entidade, "Colaborador");
    assert.equal(l.entidadeId, "col-1");
    assert.equal(l.empresaId, "emp-a");
    assert.equal(l.usuarioId, "u-admin");
    assert.equal(l.antes.nome, "Maria da Silva");
    assert.equal(l.antes.cpfMascarado, "***.982.247-**");
    assert.deepEqual(l.antes.dependentes, [{ id: "dep-1", parentesco: "FILHO" }]);
    assert.deepEqual(l.antes.historico.map((h: Reg) => h.tipo), ["ADMISSAO", "CADASTRO"]);
    assert.deepEqual(l.antes.alertasPendentes, [{ id: "al-1", tipo: "EXPERIENCIA_1" }]);
    const json = JSON.stringify(l);
    for (const sensivel of [CPF, "1234567", "12345678901", "maria@ex.com", "11999990000", "Rua Secreta", "39053344705"]) {
      assert.ok(!json.includes(sensivel), `auditoria não deveria conter ${sensivel}`);
    }
    assert.equal(logs((x) => x.id === "log-antigo").length, 1);
  });

  test("confirmação exige a senha do administrador", async () => {
    for (const senha of ["", "errada", "Senha-Do-Admin", " senha-do-admin"]) {
      const r = await excluir(senha);
      assert.equal(r.ok, false);
      assert.deepEqual(Object.keys((r as Reg).campos), ["senha"]);
    }
    assert.ok(col1());
    assert.deepEqual(conferencias.at(-1), "u-admin");
    assert.equal((await excluir()).ok, true);
  });

  const bloqueios: [string, () => void, RegExp][] = [
    ["situação DESLIGADO", () => (col1().situacao = "DESLIGADO"), /desligado/],
    ["documentos", () => comDocumento(), /documento/],
    ["admissão vinculada", () => estado.admissao.push({ id: "adm-1", empresaId: "emp-a", colaboradorId: "col-1" }), /admissão/],
    ["férias", () => estado.ferias.push({ id: "f1", colaboradorId: "col-1", periodoAquisitivoId: "pa-1" }), /férias/],
    ["afastamentos", () => estado.afastamento.push({ id: "a1", colaboradorId: "col-1" }), /afastamento/],
    ["rescisão", () => estado.rescisao.push({ id: "r1", colaboradorId: "col-1" }), /rescisão/],
    ["apuração de ponto", () => estado.apuracaoPonto.push({ id: "p1", colaboradorId: "col-1" }), /apuração de ponto/],
    ["alerta concluído", () => estado.alerta.push({ id: "al-c", colaboradorId: "col-1", status: "CONCLUIDO" }), /alerta já tratado/],
    ["alerta ignorado", () => estado.alerta.push({ id: "al-i", colaboradorId: "col-1", status: "IGNORADO" }), /alerta já tratado/],
    ["histórico de alteração salarial", () => estado.historicoColaborador.push({ id: "h-s", colaboradorId: "col-1", tipo: "ALTERACAO_SALARIAL", data: new Date() }), /histórico/],
    ["histórico de situação", () => estado.historicoColaborador.push({ id: "h-t", colaboradorId: "col-1", tipo: "ALTERACAO_SITUACAO", data: new Date() }), /histórico/],
    ["arquivo órfão no Storage", () => arquivos.set("empresas/emp-a/colaboradores/col-1/orfao.pdf", "x"), /Storage sem registro/],
    ["arquivo órfão em subpasta do Storage", () => arquivos.set("empresas/emp-a/colaboradores/col-1/antigos/2025/orfao.pdf", "x"), /Storage sem registro/],
    ["Storage indisponível", () => (storageAtivo = false), /verificar os arquivos no Storage/],
    ["falha ao listar o Storage", () => (falhas.listar = true), /verificar os arquivos no Storage/],
  ];
  for (const [nome, preparar, motivo] of bloqueios) {
    test(`bloqueia: ${nome}`, async () => {
      preparar();
      const antes = copia(estado);
      const r = await excluir();
      assert.equal(r.ok, false);
      assert.match((r as Reg).erro, /^Exclusão bloqueada\./);
      assert.match((r as Reg).erro, motivo);
      assert.deepEqual(estado, antes, "nada pode ser alterado");
      const p = await previaExclusao(deps(), "col-1", ADMIN);
      assert.ok((p as Reg).dados.bloqueios.length > 0, "a prévia também mostra o bloqueio");
    });
  }

  test("histórico de troca de empresa (correção) não impede a exclusão", async () => {
    estado.historicoColaborador.push({ id: "h-tr", colaboradorId: "col-1", tipo: "TRANSFERENCIA_EMPRESA", data: new Date() });
    assert.equal((await excluir()).ok, true);
  });

  test("movimentação criada entre a verificação e a transação: rollback completo", async () => {
    antesDaTransacao = () => estado.rescisao.push({ id: "r-corrida", colaboradorId: "col-1" });
    const r = await excluir();
    assert.equal(r.ok, false);
    assert.match((r as Reg).erro, /rescisão/);
    assert.ok(col1());
    assert.equal(estado.dependente.length, 2);
    assert.equal(estado.historicoColaborador.length, 3);
    assert.equal(estado.alerta.length, 2);
    assert.equal(logs((x) => x.acao === "EXCLUIR").length, 0);
  });

  test("não apaga nada do Storage", async () => {
    arquivos.set("empresas/emp-a/empresa/outro.pdf", "y");
    await excluir();
    assert.equal(arquivos.size, 1);
    assert.deepEqual(removidosOriginais, []);
    assert.deepEqual(removidasCopias, []);
  });

  test("prévia lista o que será removido", async () => {
    const r = await previaExclusao(deps(), "col-1", ADMIN);
    assert.deepEqual((r as Reg).dados, { bloqueios: [], removidos: { dependentes: 1, historico: 2, periodos: 1, alertas: 1 } });
  });

  test("colaborador inexistente", async () => {
    const r = await excluirColaborador(deps(), { colaboradorId: "nao-existe", senha: SENHA }, ADMIN);
    assert.deepEqual(r, { ok: false, erro: "Colaborador não encontrado." });
  });
});

describe("nomeConfere", () => {
  test("ignora espaços e caixa, não ignora acentos", () => {
    assert.ok(nomeConfere(" JOSÉ  souza ", "José Souza"));
    assert.ok(!nomeConfere("Jose Souza", "José Souza"));
    assert.ok(!nomeConfere("   ", ""));
  });
});

describe("FKs de Colaborador com ON DELETE RESTRICT (migration 20261209000000)", () => {
  test("o schema declara Restrict para Dependente e HistoricoColaborador", () => {
    assert.equal(FK_COLABORADOR.dependente, "Restrict");
    assert.equal(FK_COLABORADOR.historicoColaborador, "Restrict");
  });

  test("o banco simulado segue todas as relações do schema com Colaborador", () => {
    assert.deepEqual(FK_COLABORADOR, {
      dependente: "Restrict",
      historicoColaborador: "Restrict",
      admissao: "SetNull",
      periodoAquisitivo: "Cascade",
      ferias: "Restrict",
      afastamento: "Restrict",
      rescisao: "Restrict",
      apuracaoPonto: "Restrict",
      documento: "SetNull",
      alerta: "SetNull",
      usuarioColaborador: "Cascade",
    });
  });

  test("excluir o colaborador remove junto o vínculo de login (perfil Colaborador)", async () => {
    cenario();
    estado.usuarioColaborador = [
      { usuarioId: "u-colab", colaboradorId: "col-1" },
      { usuarioId: "u-outro", colaboradorId: "col-2" },
    ];
    const r = await excluirColaborador(deps(), { colaboradorId: "col-1", senha: SENHA }, ADMIN);
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.deepEqual(estado.usuarioColaborador, [{ usuarioId: "u-outro", colaboradorId: "col-2" }]);
  });

  test("DELETE direto de colaborador com dependente ou histórico é recusado (nada é apagado)", async () => {
    for (const restante of ["dependente", "historicoColaborador"] as const) {
      cenario();
      const outro = restante === "dependente" ? "historicoColaborador" : "dependente";
      estado[outro] = estado[outro].filter((r) => r.colaboradorId !== "col-1");
      const antes = copia(estado);
      await assert.rejects(cliente.colaborador.delete({ where: { id: "col-1" } }), (e: Error & { code?: string }) => e.code === "P2003");
      assert.deepEqual(estado, antes);
    }
  });

  test("a exclusão do aplicativo funciona com RESTRICT: remove os filhos explicitamente antes", async () => {
    const r = await excluir();
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(col1(), undefined);
    assert.equal(estado.dependente.filter((d) => d.colaboradorId === "col-1").length, 0);
    assert.equal(estado.historicoColaborador.filter((h) => h.colaboradorId === "col-1").length, 0);
  });

  test("se a exclusão falhar por FK dentro da transação, nada é removido", async () => {
    // Simula um dependente gravado entre a remoção explícita e o DELETE do colaborador.
    const deleteOriginal = cliente.colaborador.delete;
    cliente.colaborador.delete = async (args: Reg) => {
      estado.dependente.push({ id: "dep-tardio", colaboradorId: "col-1", nome: "Tardio", parentesco: "FILHO" });
      return deleteOriginal(args);
    };
    try {
      await assert.rejects(excluir(), (e: Error & { code?: string }) => e.code === "P2003");
    } finally {
      cliente.colaborador.delete = deleteOriginal;
    }
    assert.ok(col1(), "colaborador mantido");
    assert.equal(estado.dependente.filter((d) => d.colaboradorId === "col-1").length, 1, "rollback do dependente original");
    assert.equal(estado.historicoColaborador.filter((h) => h.colaboradorId === "col-1").length, 2);
    assert.equal(logs((l) => l.acao === "EXCLUIR").length, 0);
  });
});
