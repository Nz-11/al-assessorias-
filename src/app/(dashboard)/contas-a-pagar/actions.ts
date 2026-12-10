"use server";

import { revalidatePath } from "next/cache";
import { acao, ErroNegocio } from "@/lib/acao";
import { db } from "@/lib/db";
import { registrarAuditoria } from "@/lib/auditoria";
import { podeAcessarEmpresa } from "@/lib/escopo";
import { estruturaFinanceira, MSG_ESTRUTURA_BASICA, tabelaFinanceiroAusente } from "@/lib/dal/financeiro";
import { paraCentavos } from "@/lib/contas-pagar";
import { chaveNota, criarNotaFornecedor, MSG_MIGRATION_CONTAS_PAGAR, notasJaLancadas, tabelaNotaAusente } from "@/lib/contas-pagar-servidor";
import { lerMoeda } from "@/lib/validacao/cadastros";
import { schemaCancelarNotaFornecedor, schemaNotaFornecedor } from "@/lib/validacao/contas-pagar";

const EQUIPE = ["ADMIN", "ANALISTA"] as const;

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

  try {
    const ja = await notasJaLancadas(d.empresaId, [d.numero]);
    if (ja.has(chaveNota(d.fornecedor, d.numero))) return { ok: false as const, erro: "Esta nota já foi lançada para este fornecedor.", campos: { numero: ["Nota já lançada para este fornecedor."] } };

    const id = await db.$transaction((tx) =>
      criarNotaFornecedor(
        tx,
        {
          empresaId: d.empresaId,
          fornecedor: d.fornecedor,
          numero: d.numero,
          totalCentavos: paraCentavos(total),
          condicao: d.condicao,
          formaPagamento: d.formaPagamento,
          parcelas: d.parcelas.map((p) => ({ vencimento: p.vencimento, centavos: paraCentavos(lerMoeda(p.valor)) })),
          observacao: d.observacao,
        },
        usuario.id,
        completa,
        "MANUAL",
      ),
    );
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
