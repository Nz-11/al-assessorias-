"use server";

import { revalidatePath } from "next/cache";
import { acao, ErroNegocio } from "@/lib/acao";
import { db } from "@/lib/db";
import { registrarAuditoria } from "@/lib/auditoria";
import { podeAcessarEmpresa } from "@/lib/escopo";
import { deIso } from "@/lib/datas";
import { CAMPOS_BASE, estruturaFinanceira, MSG_ESTRUTURA_BASICA, tabelaFinanceiroAusente } from "@/lib/dal/financeiro";
import { CATEGORIAS } from "@/lib/financeiro";
import { lerMoeda } from "@/lib/validacao/cadastros";
import { schemaLancamento, schemaStatusLancamento } from "@/lib/validacao/financeiro";
import type { UsuarioAtual } from "@/lib/sessao";

const EQUIPE = ["ADMIN", "ANALISTA"] as const;

async function empresaAtivaNoAcesso(usuario: UsuarioAtual, empresaId: string) {
  if (!(await podeAcessarEmpresa(usuario, empresaId))) throw new ErroNegocio("Empresa fora do seu acesso.");
  const empresa = await db.empresa.findUnique({ where: { id: empresaId }, select: { ativa: true } });
  if (!empresa?.ativa) throw new ErroNegocio("Empresa inativa ou inexistente.");
}

function revalidar() {
  revalidatePath("/financeiro", "layout");
  revalidatePath("/calendario");
  revalidatePath("/contas-a-pagar");
}

/** Conciliações ativas do lançamento (0 sem a estrutura completa). */
async function conciliacoesAtivas(lancamentoId: string, completa: boolean) {
  if (!completa) return 0;
  return db.conciliacao.count({ where: { lancamentoId, desfeitaEm: null } });
}

export const salvarLancamento = acao({ schema: schemaLancamento, perfis: [...EQUIPE] }, async (d, usuario) => {
  const { lancamentos, completa } = await estruturaFinanceira();
  if (!lancamentos) throw new ErroNegocio(MSG_ESTRUTURA_BASICA);
  await empresaAtivaNoAcesso(usuario, d.empresaId);

  // Categoria: padrão ou própria (ativa) da empresa
  const proprias = completa ? await db.categoriaFinanceira.findMany({ where: { empresaId: d.empresaId, tipo: d.tipo, ativa: true }, select: { nome: true } }) : [];
  if (!CATEGORIAS[d.tipo].includes(d.categoria) && !proprias.some((c) => c.nome === d.categoria)) {
    return { ok: false as const, erro: "Categoria inválida para o tipo.", campos: { categoria: ["Categoria inválida para o tipo."] } };
  }

  const dados = {
    tipo: d.tipo,
    descricao: d.descricao,
    categoria: d.categoria,
    valor: lerMoeda(d.valor).toFixed(2),
    vencimento: deIso(d.vencimento),
    status: d.pago ? ("PAGO" as const) : ("PENDENTE" as const),
    pagamento: d.pago ? deIso(d.pagamento) : null,
    observacao: d.observacao || null,
  };
  const extras: { competencia?: Date | null; contaBancariaId?: string | null; centroCustoId?: string | null } = {};
  if (completa) {
    extras.competencia = d.competencia ? deIso(`${d.competencia}-01`) : null;
    if (d.contaBancariaId) {
      const c = await db.contaBancaria.findUnique({ where: { id: d.contaBancariaId }, select: { empresaId: true, ativa: true } });
      if (!c || c.empresaId !== d.empresaId) return { ok: false as const, erro: "Conta bancária de outra empresa.", campos: { contaBancariaId: ["Conta inválida para a empresa."] } };
    }
    if (d.centroCustoId) {
      const c = await db.centroCusto.findUnique({ where: { id: d.centroCustoId }, select: { empresaId: true } });
      if (!c || c.empresaId !== d.empresaId) return { ok: false as const, erro: "Centro de custo de outra empresa.", campos: { centroCustoId: ["Centro de custo inválido para a empresa."] } };
    }
    extras.contaBancariaId = d.contaBancariaId || null;
    extras.centroCustoId = d.centroCustoId || null;
  }

  try {
    await db.$transaction(async (tx) => {
      const antes = d.id ? await tx.lancamentoFinanceiro.findUnique({ where: { id: d.id }, select: CAMPOS_BASE }) : null;
      if (d.id) {
        if (!antes || !(await podeAcessarEmpresa(usuario, antes.empresaId))) throw new ErroNegocio("Lançamento não encontrado.");
        if (antes.status === "CANCELADO") throw new ErroNegocio("Lançamento cancelado não pode ser editado.");
        // Lançamento conciliado: valor, tipo, empresa e situação ficam presos ao extrato.
        if ((await conciliacoesAtivas(antes.id, completa)) > 0) {
          const mudou = antes.empresaId !== d.empresaId || antes.tipo !== d.tipo || Number(antes.valor) !== Number(dados.valor) || antes.status !== dados.status;
          if (mudou) throw new ErroNegocio("Lançamento conciliado: desfaça a conciliação antes de alterar valor, tipo, empresa ou situação.");
        }
        if (completa && antes.empresaId !== d.empresaId) {
          const vinculos = await tx.lancamentoFinanceiro.findUnique({ where: { id: antes.id }, select: { notaFiscalId: true } });
          if (vinculos?.notaFiscalId) throw new ErroNegocio("Lançamento vinculado a nota fiscal não pode mudar de empresa.");
        }
      }
      const r = d.id
        ? await tx.lancamentoFinanceiro.update({ where: { id: d.id }, data: { ...dados, ...extras, empresaId: d.empresaId }, select: { id: true } })
        : await tx.lancamentoFinanceiro.create({
            data: { ...dados, ...extras, ...(completa ? { origem: "MANUAL" } : {}), empresaId: d.empresaId, criadoPorId: usuario.id },
            select: { id: true },
          });
      await registrarAuditoria(
        { usuarioId: usuario.id, empresaId: d.empresaId, entidade: "LancamentoFinanceiro", entidadeId: r.id, acao: d.id ? "ATUALIZAR" : "CRIAR", antes, depois: { ...dados, ...extras } },
        tx,
      );
    });
  } catch (e) {
    if (tabelaFinanceiroAusente(e)) throw new ErroNegocio(MSG_ESTRUTURA_BASICA);
    throw e;
  }

  revalidar();
  return { ok: true as const, mensagem: d.id ? "Lançamento atualizado." : "Lançamento registrado." };
});

export const alterarStatusLancamento = acao({ schema: schemaStatusLancamento, perfis: [...EQUIPE] }, async (d, usuario) => {
  const { lancamentos, completa } = await estruturaFinanceira();
  if (!lancamentos) throw new ErroNegocio(MSG_ESTRUTURA_BASICA);
  try {
    await db.$transaction(async (tx) => {
      const antes = await tx.lancamentoFinanceiro.findUnique({ where: { id: d.id }, select: CAMPOS_BASE });
      if (!antes || !(await podeAcessarEmpresa(usuario, antes.empresaId))) throw new ErroNegocio("Lançamento não encontrado.");
      if (antes.status === "CANCELADO") throw new ErroNegocio("Lançamento já está cancelado.");
      if (d.acao !== "PAGAR" && (await conciliacoesAtivas(antes.id, completa)) > 0) {
        throw new ErroNegocio("Lançamento conciliado com o extrato: desfaça a conciliação antes de reabrir ou cancelar.");
      }

      const dados =
        d.acao === "PAGAR"
          ? { status: "PAGO" as const, pagamento: deIso(d.pagamento) }
          : d.acao === "REABRIR"
            ? { status: "PENDENTE" as const, pagamento: null }
            : { status: "CANCELADO" as const, pagamento: null };
      if (d.acao === "PAGAR" && antes.status === "PAGO") throw new ErroNegocio("Lançamento já está pago.");
      if (d.acao === "REABRIR" && antes.status !== "PAGO") throw new ErroNegocio("Só lançamentos pagos podem ser reabertos.");

      await tx.lancamentoFinanceiro.update({ where: { id: d.id }, data: dados, select: { id: true } });
      await registrarAuditoria(
        {
          usuarioId: usuario.id,
          empresaId: antes.empresaId,
          entidade: "LancamentoFinanceiro",
          entidadeId: d.id,
          acao: "STATUS",
          antes: { status: antes.status, pagamento: antes.pagamento },
          depois: dados,
        },
        tx,
      );
    });
  } catch (e) {
    if (tabelaFinanceiroAusente(e)) throw new ErroNegocio(MSG_ESTRUTURA_BASICA);
    throw e;
  }

  revalidar();
  const msg = { PAGAR: "Pagamento registrado.", REABRIR: "Lançamento reaberto.", CANCELAR: "Lançamento cancelado." }[d.acao];
  return { ok: true as const, mensagem: msg };
});
