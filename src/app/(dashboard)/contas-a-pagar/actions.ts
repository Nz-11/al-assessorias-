"use server";

import { revalidatePath } from "next/cache";
import { acao, ErroNegocio } from "@/lib/acao";
import { db } from "@/lib/db";
import { registrarAuditoria } from "@/lib/auditoria";
import { podeAcessarEmpresa } from "@/lib/escopo";
import { deIso } from "@/lib/datas";
import { estruturaFinanceira, MSG_ESTRUTURA_BASICA, tabelaFinanceiroAusente } from "@/lib/dal/financeiro";
import { CATEGORIA_FORNECEDORES, ORIGEM_NOTA_FORNECEDOR, ROTULO_CONDICAO, ROTULO_FORMA } from "@/lib/contas-pagar";
import { lerMoeda } from "@/lib/validacao/cadastros";
import { schemaCancelarNotaFornecedor, schemaNotaFornecedor } from "@/lib/validacao/contas-pagar";

const EQUIPE = ["ADMIN", "ANALISTA"] as const;

// Arquivo "use server": só funções assíncronas podem ser exportadas.
const MSG_MIGRATION_CONTAS_PAGAR =
  "Contas a pagar depende da migration 20261211000000_notas_fornecedor, que ainda não foi aplicada no banco. Nada foi gravado.";

/** Tabelas desta migration ausentes (o restante do financeiro pode existir). */
function tabelaNotaAusente(e: unknown): boolean {
  const msg = e instanceof Error ? e.message : String(e);
  const p2021 = typeof e === "object" && e !== null && "code" in e && (e as { code: string }).code === "P2021";
  return p2021 || (/NotaFornecedor|CondicaoPagamento|FormaPagamento/.test(msg) && /does not exist|não existe/i.test(msg));
}

function revalidar() {
  revalidatePath("/contas-a-pagar");
  revalidatePath("/financeiro", "layout");
  revalidatePath("/calendario");
}

/** Lança a nota e gera uma DESPESA no Financeiro interno para cada parcela. Somente a equipe. */
export const salvarNotaFornecedor = acao({ schema: schemaNotaFornecedor, perfis: [...EQUIPE] }, async (d, usuario) => {
  const { lancamentos, completa } = await estruturaFinanceira();
  if (!lancamentos) throw new ErroNegocio(MSG_ESTRUTURA_BASICA);
  if (!(await podeAcessarEmpresa(usuario, d.empresaId))) throw new ErroNegocio("Empresa fora do seu acesso.");
  const empresa = await db.empresa.findUnique({ where: { id: d.empresaId }, select: { ativa: true } });
  if (!empresa?.ativa) throw new ErroNegocio("Empresa inativa ou inexistente.");

  const total = lerMoeda(d.valorTotal);
  const n = d.parcelas.length;
  const forma = ROTULO_FORMA[d.formaPagamento];

  try {
    const duplicada = await db.notaFornecedor.findFirst({
      where: { empresaId: d.empresaId, numero: d.numero, fornecedor: { equals: d.fornecedor, mode: "insensitive" }, situacao: "ATIVA" },
      select: { id: true },
    });
    if (duplicada) return { ok: false as const, erro: "Esta nota já foi lançada para este fornecedor.", campos: { numero: ["Nota já lançada para este fornecedor."] } };

    const id = await db.$transaction(async (tx) => {
      const nota = await tx.notaFornecedor.create({
        data: {
          empresaId: d.empresaId,
          fornecedor: d.fornecedor,
          numero: d.numero,
          valorTotal: total.toFixed(2),
          condicao: d.condicao,
          formaPagamento: d.formaPagamento,
          observacao: d.observacao || null,
          criadoPorId: usuario.id,
        },
        select: { id: true },
      });
      for (const [i, p] of d.parcelas.entries()) {
        const vencimento = deIso(p.vencimento);
        const l = await tx.lancamentoFinanceiro.create({
          data: {
            empresaId: d.empresaId,
            tipo: "DESPESA",
            descricao: `NF ${d.numero} · ${d.fornecedor}${n > 1 ? ` (${i + 1}/${n})` : ""}`,
            categoria: CATEGORIA_FORNECEDORES,
            valor: lerMoeda(p.valor).toFixed(2),
            vencimento,
            observacao: `${ROTULO_CONDICAO[d.condicao]} · ${forma}`,
            criadoPorId: usuario.id,
            ...(completa ? { origem: ORIGEM_NOTA_FORNECEDOR, competencia: new Date(Date.UTC(vencimento.getUTCFullYear(), vencimento.getUTCMonth(), 1)) } : {}),
          },
          select: { id: true },
        });
        await tx.parcelaNotaFornecedor.create({ data: { notaId: nota.id, numero: i + 1, lancamentoId: l.id } });
      }
      await registrarAuditoria(
        {
          usuarioId: usuario.id,
          empresaId: d.empresaId,
          entidade: "NotaFornecedor",
          entidadeId: nota.id,
          acao: "CRIAR",
          depois: { fornecedor: d.fornecedor, numero: d.numero, valorTotal: total, condicao: d.condicao, formaPagamento: d.formaPagamento, parcelas: d.parcelas },
        },
        tx,
      );
      return nota.id;
    });
    revalidar();
    return { ok: true as const, dados: { id }, mensagem: n > 1 ? `Nota lançada em ${n} parcelas.` : "Nota lançada." };
  } catch (e) {
    if (tabelaNotaAusente(e)) throw new ErroNegocio(MSG_MIGRATION_CONTAS_PAGAR);
    if (tabelaFinanceiroAusente(e)) throw new ErroNegocio(MSG_ESTRUTURA_BASICA);
    throw e;
  }
});

/** Cancela a nota e as parcelas pendentes. Bloqueado se alguma parcela já foi paga. */
export const cancelarNotaFornecedor = acao({ schema: schemaCancelarNotaFornecedor, perfis: [...EQUIPE] }, async (d, usuario) => {
  try {
    const nota = await db.notaFornecedor.findUnique({
      where: { id: d.id },
      select: { id: true, empresaId: true, situacao: true, parcelas: { select: { lancamento: { select: { id: true, status: true } } } } },
    });
    if (!nota || !(await podeAcessarEmpresa(usuario, nota.empresaId))) throw new ErroNegocio("Nota não encontrada.");
    if (nota.situacao === "CANCELADA") throw new ErroNegocio("Nota já cancelada.");
    if (nota.parcelas.some((p) => p.lancamento.status === "PAGO")) {
      throw new ErroNegocio("Há parcela paga. Reabra o pagamento no Financeiro antes de cancelar a nota.");
    }
    const pendentes = nota.parcelas.filter((p) => p.lancamento.status === "PENDENTE").map((p) => p.lancamento.id);

    await db.$transaction(async (tx) => {
      const u = await tx.notaFornecedor.updateMany({ where: { id: nota.id, situacao: "ATIVA" }, data: { situacao: "CANCELADA" } });
      if (u.count === 0) throw new ErroNegocio("A nota foi alterada por outra pessoa. Recarregue a página.");
      // Só cancela o que continua pendente (um pagamento registrado nesse meio tempo interrompe).
      const c = await tx.lancamentoFinanceiro.updateMany({ where: { id: { in: pendentes }, status: "PENDENTE" }, data: { status: "CANCELADO", pagamento: null } });
      if (c.count !== pendentes.length) throw new ErroNegocio("Uma parcela mudou durante a operação. Recarregue a página.");
      await registrarAuditoria(
        { usuarioId: usuario.id, empresaId: nota.empresaId, entidade: "NotaFornecedor", entidadeId: nota.id, acao: "STATUS", antes: { situacao: "ATIVA" }, depois: { situacao: "CANCELADA", motivo: d.motivo, parcelasCanceladas: pendentes.length } },
        tx,
      );
    });
  } catch (e) {
    if (tabelaNotaAusente(e)) throw new ErroNegocio(MSG_MIGRATION_CONTAS_PAGAR);
    throw e;
  }
  revalidar();
  return { ok: true as const, mensagem: "Nota cancelada. As parcelas pendentes foram canceladas no Financeiro." };
});
