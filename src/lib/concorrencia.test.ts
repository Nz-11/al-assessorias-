// Proteções de concorrência entre a troca de empresa/exclusão de colaborador e os demais módulos.
// Sem banco: o comportamento real das travas do Postgres não é exercitado aqui; os testes conferem
// o SQL emitido, as decisões tomadas a partir do estado travado e que cada módulo usa a trava.
// Executar: npm test
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { colaboradorSemMudanca, travarColaborador } from "@/lib/colaborador-servidor";
import { gravarSincronizacao, type AlertaDesejado, type AlertaExistente } from "@/lib/alertas-sincronizacao";

type Linha = { empresaId: string; situacao: string };

function clienteRaw(linhas: Linha[]) {
  const sqls: string[] = [];
  const valores: unknown[][] = [];
  return {
    sqls,
    valores,
    $queryRaw: async (partes: TemplateStringsArray, ...v: unknown[]) => {
      sqls.push(partes.join("?").replace(/\s+/g, " ").trim());
      valores.push(v);
      return linhas;
    },
  };
}

describe("trava da linha do colaborador", () => {
  test("cada modo emite a trava correspondente, sempre pelo id", async () => {
    const modos = { compartilhado: "FOR SHARE", alteracao: "FOR NO KEY UPDATE", exclusivo: "FOR UPDATE" } as const;
    for (const [modo, sql] of Object.entries(modos)) {
      const c = clienteRaw([{ empresaId: "e1", situacao: "ATIVO" }]);
      const r = await travarColaborador(c as never, "col-1", modo as keyof typeof modos);
      assert.deepEqual(r, { empresaId: "e1", situacao: "ATIVO" });
      assert.ok(c.sqls[0].endsWith(sql), `${modo}: ${c.sqls[0]}`);
      assert.match(c.sqls[0], /FROM "Colaborador" WHERE "id" = \?/);
      assert.deepEqual(c.valores[0], ["col-1"]);
    }
  });

  test("colaboradorSemMudanca recusa empresa diferente, situação diferente ou colaborador excluído", async () => {
    const ativo = (empresaId = "e1", situacao = "ATIVO") => clienteRaw([{ empresaId, situacao }]) as never;
    assert.equal(await colaboradorSemMudanca(ativo(), "c", { empresaId: "e1", situacao: "ATIVO" }, "alteracao"), true);
    assert.equal(await colaboradorSemMudanca(ativo(), "c", { empresaId: "e1" }, "compartilhado"), true);
    assert.equal(await colaboradorSemMudanca(ativo("e2"), "c", { empresaId: "e1" }, "compartilhado"), false, "trocou de empresa");
    assert.equal(await colaboradorSemMudanca(ativo("e1", "FERIAS"), "c", { empresaId: "e1", situacao: "ATIVO" }, "alteracao"), false, "situação mudou");
    assert.equal(await colaboradorSemMudanca(clienteRaw([]) as never, "c", { empresaId: "e1" }, "compartilhado"), false, "excluído");
  });
});

// ───────────── Gravação da sincronização de alertas ─────────────

type Alerta = { id: string; chave: string; empresaId: string; colaboradorId?: string; status: string; titulo: string; descricao: string | null; vencimento: Date; tipo: string };

function txAlertas(alertas: Alerta[], colaboradoresNaEmpresa: string[]) {
  const sqls: string[] = [];
  const combina = (a: Alerta, w: Record<string, unknown>) =>
    Object.entries(w).every(([k, v]) =>
      v && typeof v === "object" && "in" in v ? (v.in as unknown[]).includes(a[k as keyof Alerta]) : a[k as keyof Alerta] === v,
    );
  return {
    sqls,
    alertas,
    $queryRaw: async (partes: TemplateStringsArray, ids: string[], empresaId: string) => {
      sqls.push(partes.join("?").replace(/\s+/g, " ").trim());
      return ids.filter((id) => colaboradoresNaEmpresa.includes(id) && empresaId === "e1").map((id) => ({ id }));
    },
    alerta: {
      createMany: async ({ data }: { data: Alerta[] }) => {
        let n = 0;
        for (const d of data) if (!alertas.some((a) => a.chave === d.chave)) alertas.push({ ...d, id: `novo-${++n}`, status: "PENDENTE" });
        return { count: n };
      },
      updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Partial<Alerta> }) => {
        const alvo = alertas.filter((a) => combina(a, where));
        for (const a of alvo) Object.assign(a, data);
        return { count: alvo.length };
      },
    },
  };
}

const vence = new Date("2027-01-10");
const desejado = (chave: string, colaboradorId?: string, titulo = "T"): AlertaDesejado => ({ chave, tipo: "EXPERIENCIA_1", titulo, vencimento: vence, colaboradorId });
const existente = (a: Alerta): AlertaExistente => ({ id: a.id, chave: a.chave, status: a.status, titulo: a.titulo, descricao: a.descricao, vencimento: a.vencimento, tipo: a.tipo });

describe("sincronização de alertas com troca de empresa/exclusão em curso", () => {
  test("não cria alerta para colaborador que saiu da empresa ou foi excluído; trava os que ficam", async () => {
    const tx = txAlertas([], ["col-fica"]);
    const r = await gravarSincronizacao(tx as never, "e1", [desejado("A:col-fica", "col-fica"), desejado("A:col-saiu", "col-saiu"), desejado("OBRIGACAO:x")], []);
    assert.deepEqual(r, { criados: 2, atualizados: 0, resolvidos: 0, descartados: 1 });
    assert.deepEqual(tx.alertas.map((a) => a.chave).sort(), ["A:col-fica", "OBRIGACAO:x"]);
    assert.match(tx.sqls[0], /"empresaId" = \? ORDER BY "id" FOR SHARE$/);
  });

  test("alerta já movido para a empresa nova não é atualizado nem concluído pela empresa antiga", async () => {
    // Lido como PENDENTE da e1 antes da troca; no momento da gravação já está na e2.
    const movido: Alerta = { id: "al-1", chave: "A:col-1", empresaId: "e2", colaboradorId: "col-1", status: "PENDENTE", titulo: "Antigo", descricao: null, vencimento: vence, tipo: "EXPERIENCIA_1" };
    const lido = existente({ ...movido, empresaId: "e1" });
    const tx = txAlertas([movido], []);
    // 1) a e1 ainda "deseja" o alerta, com título novo → tentaria atualizar
    let r = await gravarSincronizacao(tx as never, "e1", [desejado("A:col-1", "col-1", "Novo")], [lido]);
    assert.equal(r.atualizados, 0);
    assert.equal(movido.titulo, "Antigo");
    // 2) a e1 não deseja mais o alerta → tentaria concluir
    r = await gravarSincronizacao(tx as never, "e1", [], [lido]);
    assert.equal(r.resolvidos, 0);
    assert.equal(movido.status, "PENDENTE");
    assert.equal(movido.empresaId, "e2");
  });

  test("na mesma empresa, atualiza e conclui normalmente", async () => {
    const a: Alerta = { id: "al-1", chave: "A:col-1", empresaId: "e1", colaboradorId: "col-1", status: "PENDENTE", titulo: "Antigo", descricao: null, vencimento: vence, tipo: "EXPERIENCIA_1" };
    const b: Alerta = { ...a, id: "al-2", chave: "B:col-1" };
    const tx = txAlertas([a, b], ["col-1"]);
    const r = await gravarSincronizacao(tx as never, "e1", [desejado("A:col-1", "col-1", "Novo")], [existente(a), existente(b)]);
    assert.deepEqual(r, { criados: 0, atualizados: 1, resolvidos: 1, descartados: 0 });
    assert.equal(a.titulo, "Novo");
    assert.equal(b.status, "CONCLUIDO");
  });
});

// ───────────── Todos os módulos usam a trava ─────────────

const fonte = (caminho: string) => readFileSync(new URL(`../${caminho}`, import.meta.url), "utf8");

/** Corpo de `export const nome = acao(` até a próxima exportação. */
function corpo(arquivo: string, nome: string) {
  const s = fonte(arquivo);
  const i = s.indexOf(`export const ${nome} = acao(`);
  assert.ok(i >= 0, `${nome} não encontrada em ${arquivo}`);
  const j = s.indexOf("\nexport ", i + 10);
  return s.slice(i, j > 0 ? j : undefined);
}

describe("auditoria estática: gravações ligadas ao colaborador conferem a linha dentro da transação", () => {
  const casos: [string, string, "compartilhado" | "alteracao"][] = [
    ["app/(dashboard)/colaboradores/actions.ts", "salvarColaborador", "alteracao"],
    ["app/(dashboard)/colaboradores/actions.ts", "salvarDependente", "compartilhado"],
    ["app/(dashboard)/colaboradores/actions.ts", "excluirDependente", "compartilhado"],
    ["app/(dashboard)/ferias/actions.ts", "programarFerias", "compartilhado"],
    ["app/(dashboard)/ferias/actions.ts", "alterarStatusFerias", "alteracao"],
    ["app/(dashboard)/ferias/actions.ts", "registrarAfastamento", "alteracao"],
    ["app/(dashboard)/ferias/actions.ts", "registrarRetorno", "alteracao"],
    ["app/(dashboard)/rescisoes/actions.ts", "abrirRescisao", "compartilhado"],
    ["app/(dashboard)/rescisoes/actions.ts", "concluirRescisao", "alteracao"],
    ["app/(dashboard)/rescisoes/actions.ts", "alterarRescisao", "compartilhado"],
    ["app/(dashboard)/rescisoes/actions.ts", "corrigirDatasRescisao", "alteracao"],
    ["app/(dashboard)/ponto/actions.ts", "alterarJornada", "alteracao"],
    ["app/(dashboard)/ponto/actions.ts", "salvarApuracao", "compartilhado"],
    ["app/(dashboard)/documentos/actions.ts", "excluirDocumento", "compartilhado"],
  ];
  for (const [arquivo, nome, modo] of casos) {
    test(`${nome}: trava (${modo}) antes da primeira gravação`, () => {
      const b = corpo(arquivo, nome);
      const tx = b.indexOf("$transaction(");
      assert.ok(tx > 0, "deve gravar numa transação");
      const trava = b.indexOf("colaboradorSemMudanca(", tx);
      assert.ok(trava > tx, "deve travar dentro da transação");
      assert.ok(b.slice(trava, trava + 250).includes(`"${modo}"`), `modo esperado: ${modo}`);
      const primeiraGravacao = b.slice(tx).search(/tx\.\w+\.(create|createMany|update|updateMany|upsert|delete|deleteMany)\(/);
      assert.ok(primeiraGravacao > trava - tx, "a trava vem antes de qualquer gravação");
    });
  }

  test("a edição do cadastro nunca regrava a empresa", () => {
    assert.match(corpo("app/(dashboard)/colaboradores/actions.ts", "salvarColaborador"), /data: \{ \.\.\.dados, empresaId: undefined \}/);
  });

  test("upload de documento confere a empresa do colaborador com FOR SHARE na transação", () => {
    const s = fonte("app/api/documentos/route.ts");
    const tx = s.indexOf("$transaction(");
    assert.ok(s.indexOf("FOR SHARE", tx) > tx && s.indexOf("FOR SHARE", tx) < s.indexOf("tx.documento.create", tx));
  });

  test("alterações por id de documento e alerta conferem a empresa na própria gravação", () => {
    assert.match(corpo("app/(dashboard)/documentos/actions.ts", "atualizarDocumento"), /updateMany\(\{ where: \{ id: doc\.id, empresaId: doc\.empresaId \}/);
    assert.match(corpo("app/(dashboard)/alertas/actions.ts", "atualizarStatusAlerta"), /updateMany\(\{\s*where: \{ id: a\.id, empresaId: a\.empresaId, status: a\.status \}/);
  });

  test("a sincronização de alertas grava numa transação", () => {
    assert.match(fonte("lib/alertas-geracao.ts"), /db\.\$transaction\(\(tx\) => gravarSincronizacao\(tx, empresaId, desejados, existentes\)/);
  });

  test("nenhuma outra gravação em tabelas ligadas ao colaborador ficou fora do inventário", () => {
    // Se esta lista mudar, avalie a trava do novo ponto e atualize os casos acima.
    const arquivos = [
      "app/(dashboard)/colaboradores/actions.ts", "app/(dashboard)/ferias/actions.ts", "app/(dashboard)/rescisoes/actions.ts",
      "app/(dashboard)/ponto/actions.ts", "app/(dashboard)/admissoes/actions.ts", "app/(dashboard)/documentos/actions.ts",
      "app/(dashboard)/alertas/actions.ts", "app/api/documentos/route.ts",
    ];
    const exportadas = arquivos.flatMap((a) => [...fonte(a).matchAll(/export const (\w+) = acao\(/g)].map((m) => m[1]));
    const comTrava = casos.map((c) => c[1]);
    // Por que as demais não precisam da trava do colaborador:
    const semTrava: Record<string, string> = {
      // operam só sobre registros que já bloqueiam a troca e a exclusão (férias, afastamento, rescisão, ponto)
      cancelarFerias: "férias existente", prorrogarAfastamento: "afastamento existente",
      avancarEtapaRescisao: "rescisão existente", cancelarRescisao: "rescisão existente",
      informarValorRescisao: "rescisão existente", registrarPagamentoRescisao: "rescisão existente",
      abrirPeriodo: "período da empresa, sem colaborador", alterarStatusPeriodo: "período da empresa, sem colaborador",
      // admissões abertas ainda não têm colaborador; a concluída não aceita alterações
      salvarAdmissao: "admissão aberta", avancarEtapaAdmissao: "admissão aberta", cancelarAdmissao: "admissão aberta",
      incluirItemChecklist: "admissão aberta", marcarItemChecklist: "admissão aberta",
      concluirAdmissao: "cria um colaborador novo; CPF protegido pelo índice único",
      // conferem a empresa na própria gravação (testado acima)
      atualizarDocumento: "updateMany com empresaId", atualizarStatusAlerta: "updateMany com empresaId e status",
      recalcularAlertas: "usa a sincronização transacional",
      // as próprias operações (travam com FOR UPDATE)
      trocarEmpresaColaborador: "operação", excluirColaborador: "operação",
      verificarTrocaEmpresa: "somente leitura", verificarExclusaoColaborador: "somente leitura",
    };
    assert.deepEqual(exportadas.sort(), [...comTrava, ...Object.keys(semTrava)].sort());
  });
});
