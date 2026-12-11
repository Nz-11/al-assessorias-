// Regras do perfil COLABORADOR que não dependem do banco.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { menuDoPerfil, paginaInicial, perfisDaRota } from "@/lib/perfis";
import { schemaUsuario } from "@/lib/validacao/usuario";

describe("perfil COLABORADOR: rotas e menu", () => {
  test("vê só Meus dados, Solicitações e Assinaturas", () => {
    assert.deepEqual(menuDoPerfil("COLABORADOR").map((i) => i.href), ["/meus-dados", "/solicitacoes", "/assinaturas"]);
  });

  test("nenhuma página da empresa aceita o perfil", () => {
    for (const rota of ["/visao-geral", "/calendario", "/colaboradores", "/colaboradores/x", "/ferias", "/documentos", "/relatorios", "/rescisoes", "/usuarios", "/financeiro", "/contas-a-pagar"]) {
      assert.ok(!perfisDaRota(rota)!.includes("COLABORADOR"), rota);
    }
  });

  test("Meus dados é exclusiva do colaborador e a página inicial depende do perfil", () => {
    assert.deepEqual(perfisDaRota("/meus-dados"), ["COLABORADOR"]);
    assert.equal(paginaInicial("COLABORADOR"), "/meus-dados");
    assert.equal(paginaInicial("CLIENTE"), "/visao-geral");
    assert.equal(paginaInicial(undefined), "/visao-geral");
  });
});

describe("cadastro de usuário COLABORADOR", () => {
  const base = { nome: "Maria da Silva", email: "maria@ex.com", perfil: "COLABORADOR" as const, empresaIds: [], colaboradorId: "col-1", ativo: true, senha: "senha-forte" };

  test("exige o colaborador e dispensa empresas", () => {
    assert.ok(schemaUsuario.safeParse(base).success);
    const sem = schemaUsuario.safeParse({ ...base, colaboradorId: "" });
    assert.ok(!sem.success);
    assert.deepEqual(sem.error.issues.map((i) => i.path.join(".")), ["colaboradorId"]);
  });

  test("analista e cliente continuam exigindo empresas", () => {
    for (const perfil of ["ANALISTA", "CLIENTE"] as const) {
      const r = schemaUsuario.safeParse({ ...base, perfil, colaboradorId: "" });
      assert.ok(!r.success);
      assert.deepEqual(r.error.issues.map((i) => i.path.join(".")), ["empresaIds"]);
    }
  });
});

describe("Financeiro para o cliente", () => {
  test("cliente vê a Gestão financeira, mas não conciliação, notas e cadastros", () => {
    assert.ok(perfisDaRota("/financeiro")!.includes("CLIENTE"));
    for (const rota of ["/financeiro/conciliacao", "/financeiro/notas", "/financeiro/cadastros"]) {
      assert.deepEqual(perfisDaRota(rota), ["ADMIN", "ANALISTA"], rota);
    }
    assert.ok(!perfisDaRota("/financeiro")!.includes("COLABORADOR"));
  });
});
