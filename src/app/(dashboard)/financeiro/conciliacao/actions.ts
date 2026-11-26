"use server";

import { acao, ErroNegocio } from "@/lib/acao";
import { db } from "@/lib/db";
import { registrarAuditoria } from "@/lib/auditoria";
import { podeAcessarEmpresa } from "@/lib/escopo";
import { formatarData, formatarMoeda, paraIso } from "@/lib/datas";
import { CATEGORIAS } from "@/lib/financeiro";
import { diasEntreIso, valorComSinal } from "@/lib/conciliacao";
import { dadosConciliacao } from "@/lib/dal/conciliacao";
import {
  schemaConciliar,
  schemaConfirmarSugestoes,
  schemaDesfazer,
  schemaIgnorarMov,
  schemaLancamentoDaMov,
  schemaReativarMov,
} from "@/lib/validacao/financeiro-extra";
import { contaDoUsuario, EQUIPE, eUnico, exigirEstruturaCompleta, revalidarFinanceiro } from "@/lib/financeiro-servidor";
import type { UsuarioAtual } from "@/lib/sessao";
import type { Prisma } from "@/generated/prisma/client";

type Tx = Prisma.TransactionClient;

async function movimentacaoDoUsuario(usuario: UsuarioAtual, id: string) {
  const m = await db.movimentacaoBancaria.findUnique({ where: { id } });
  if (!m || !(await podeAcessarEmpresa(usuario, m.empresaId))) throw new ErroNegocio("Movimentação não encontrada.");
  return m;
}

/**
 * Grava uma conciliação. Alterações no lançamento só acontecem se pedidas explicitamente
 * (registrar pagamento / vincular conta) e ficam registradas na auditoria.
 */
async function gravarConciliacao(
  tx: Tx,
  usuario: UsuarioAtual,
  mov: { id: string; empresaId: string; contaBancariaId: string; data: Date; valor: Prisma.Decimal },
  lancamentoId: string,
  opcoes: { tipo: "AUTOMATICA" | "MANUAL"; criterio: string; registrarPagamento: boolean; vincularConta: boolean; aceitarDiferenca: boolean },
) {
  const l = await tx.lancamentoFinanceiro.findUnique({
    where: { id: lancamentoId },
    select: { id: true, empresaId: true, tipo: true, valor: true, status: true, vencimento: true, pagamento: true, contaBancariaId: true, descricao: true },
  });
  if (!l || l.empresaId !== mov.empresaId) throw new ErroNegocio("Lançamento não encontrado nesta empresa.");
  if (l.status === "CANCELADO") throw new ErroNegocio("Lançamento cancelado não pode ser conciliado.");
  const movCent = Math.round(Number(mov.valor) * 100);
  const lancCent = valorComSinal({ tipo: l.tipo, valorCentavos: Math.round(Number(l.valor) * 100) });
  if (Math.sign(movCent) !== Math.sign(lancCent)) throw new ErroNegocio(movCent > 0 ? "Crédito no extrato só concilia com receita." : "Débito no extrato só concilia com despesa.");
  if (l.contaBancariaId && l.contaBancariaId !== mov.contaBancariaId) throw new ErroNegocio("O lançamento está vinculado a outra conta bancária.");
  const dataRef = l.pagamento ?? l.vencimento;
  const difCent = movCent - lancCent;
  const dias = diasEntreIso(paraIso(dataRef), paraIso(mov.data));
  if ((difCent !== 0 || dias !== 0) && !opcoes.aceitarDiferenca) {
    throw new ErroNegocio(`Há diferença (${difCent !== 0 ? `valor ${formatarMoeda(difCent / 100)}` : ""}${difCent !== 0 && dias !== 0 ? ", " : ""}${dias !== 0 ? `${Math.abs(dias)} dia(s)` : ""}). Confirme a diferença para conciliar.`);
  }
  if (l.status === "PENDENTE" && !opcoes.registrarPagamento) {
    throw new ErroNegocio(`“${l.descricao}” ainda está pendente. Marque “registrar pagamento na data do extrato” para conciliar.`);
  }

  const c = await tx.conciliacao.create({
    data: {
      empresaId: mov.empresaId,
      movimentacaoId: mov.id,
      lancamentoId: l.id,
      tipo: opcoes.tipo,
      criterio: opcoes.criterio,
      diferencaValor: (difCent / 100).toFixed(2),
      diferencaDias: dias,
      usuarioId: usuario.id,
    },
  });
  const u = await tx.movimentacaoBancaria.updateMany({ where: { id: mov.id, status: "PENDENTE" }, data: { status: "CONCILIADA" } });
  if (u.count === 0) throw new ErroNegocio("A movimentação foi alterada por outra pessoa. Recarregue a página.");

  const mudancas: Record<string, unknown> = {};
  if (l.status === "PENDENTE" && opcoes.registrarPagamento) Object.assign(mudancas, { status: "PAGO", pagamento: mov.data });
  if (!l.contaBancariaId && opcoes.vincularConta) mudancas.contaBancariaId = mov.contaBancariaId;
  if (Object.keys(mudancas).length) {
    await tx.lancamentoFinanceiro.update({ where: { id: l.id }, data: mudancas, select: { id: true } });
    await registrarAuditoria(
      {
        usuarioId: usuario.id,
        empresaId: l.empresaId,
        entidade: "LancamentoFinanceiro",
        entidadeId: l.id,
        acao: "ATUALIZAR",
        antes: { status: l.status, pagamento: l.pagamento, contaBancariaId: l.contaBancariaId },
        depois: { ...mudancas, descricao: `Alterado na conciliação ${c.id} (confirmado pelo usuário)` },
      },
      tx,
    );
  }
  await registrarAuditoria(
    { usuarioId: usuario.id, empresaId: mov.empresaId, entidade: "Conciliacao", entidadeId: c.id, acao: "CRIAR", depois: { movimentacaoId: mov.id, lancamentoId: l.id, tipo: opcoes.tipo, criterio: opcoes.criterio, diferencaCentavos: difCent, diferencaDias: dias } },
    tx,
  );
  return c.id;
}

export const conciliarManual = acao({ schema: schemaConciliar, perfis: [...EQUIPE] }, async (d, usuario) => {
  await exigirEstruturaCompleta();
  const mov = await movimentacaoDoUsuario(usuario, d.movimentacaoId);
  if (mov.status !== "PENDENTE") throw new ErroNegocio("Movimentação já conciliada ou ignorada.");
  try {
    await db.$transaction((tx) =>
      gravarConciliacao(tx, usuario, mov, d.lancamentoId, {
        tipo: "MANUAL",
        criterio: `Escolha manual${d.observacao ? `: ${d.observacao}` : ""}`,
        registrarPagamento: d.registrarPagamento,
        vincularConta: d.vincularConta,
        aceitarDiferenca: d.aceitarDiferenca,
      }),
    );
  } catch (e) {
    if (eUnico(e)) throw new ErroNegocio("Este lançamento ou movimentação acabou de ser conciliado por outra pessoa.");
    throw e;
  }
  revalidarFinanceiro();
  return { ok: true as const, mensagem: "Conciliação registrada." };
});

/** Confirma sugestões únicas. A classificação é refeita no servidor: só passa o que ainda é sugestão única. */
export const confirmarSugestoes = acao({ schema: schemaConfirmarSugestoes, perfis: [...EQUIPE] }, async (d, usuario) => {
  await exigirEstruturaCompleta();
  const conta = await contaDoUsuario(usuario, d.contaBancariaId);
  const movs = await db.movimentacaoBancaria.findMany({ where: { id: { in: d.pares.map((p) => p.movimentacaoId) }, contaBancariaId: conta.id } });
  if (movs.length === 0) throw new ErroNegocio("Nenhuma movimentação válida selecionada.");
  const datas = movs.map((m) => m.data.getTime());
  const atual = await dadosConciliacao(conta.id, new Date(Math.min(...datas)), new Date(Math.max(...datas)));
  const sugestoes = new Map(atual!.linhas.filter((l) => l.classe === "SUGESTAO").map((l) => [l.id, l.candidatos[0]]));

  let feitas = 0;
  const recusadas: string[] = [];
  for (const par of d.pares) {
    const mov = movs.find((m) => m.id === par.movimentacaoId);
    const sug = sugestoes.get(par.movimentacaoId);
    if (!mov || !sug || sug.lancamentoId !== par.lancamentoId) {
      recusadas.push("deixou de ser sugestão única");
      continue;
    }
    if (sug.status === "PENDENTE" && !d.registrarPagamento) {
      recusadas.push(`“${sug.descricao}” está pendente`);
      continue;
    }
    try {
      await db.$transaction((tx) =>
        gravarConciliacao(tx, usuario, mov, par.lancamentoId, {
          tipo: "AUTOMATICA",
          criterio: `Sugestão confirmada: ${sug.criterio}`,
          registrarPagamento: d.registrarPagamento,
          vincularConta: d.vincularConta,
          aceitarDiferenca: true,
        }),
      );
      feitas++;
    } catch (e) {
      recusadas.push(e instanceof ErroNegocio ? e.message : eUnico(e) ? "já conciliada" : "erro ao gravar");
      if (!(e instanceof ErroNegocio) && !eUnico(e)) console.error("[conciliacao]", e);
    }
  }
  revalidarFinanceiro();
  if (feitas === 0) return { ok: false as const, erro: `Nenhuma conciliação feita (${recusadas[0] ?? "sem sugestões válidas"}).` };
  return { ok: true as const, mensagem: `${feitas} ${feitas === 1 ? "conciliação confirmada" : "conciliações confirmadas"}${recusadas.length ? `; ${recusadas.length} não aplicada(s)` : ""}.` };
});

export const desfazerConciliacao = acao({ schema: schemaDesfazer, perfis: [...EQUIPE] }, async (d, usuario) => {
  await exigirEstruturaCompleta();
  const c = await db.conciliacao.findUnique({ where: { id: d.conciliacaoId } });
  if (!c || !(await podeAcessarEmpresa(usuario, c.empresaId))) throw new ErroNegocio("Conciliação não encontrada.");
  if (c.desfeitaEm) throw new ErroNegocio("Conciliação já desfeita.");
  await db.$transaction(async (tx) => {
    const u = await tx.conciliacao.updateMany({ where: { id: c.id, desfeitaEm: null }, data: { desfeitaEm: new Date(), desfeitaPorId: usuario.id, motivoDesfeita: d.motivo } });
    if (u.count === 0) throw new ErroNegocio("Conciliação já desfeita.");
    await tx.movimentacaoBancaria.update({ where: { id: c.movimentacaoId }, data: { status: "PENDENTE" } });
    await registrarAuditoria({ usuarioId: usuario.id, empresaId: c.empresaId, entidade: "Conciliacao", entidadeId: c.id, acao: "STATUS", antes: { ativa: true }, depois: { ativa: false, motivo: d.motivo } }, tx);
  });
  revalidarFinanceiro();
  return { ok: true as const, mensagem: "Conciliação desfeita. O lançamento não foi alterado; revise-o se necessário." };
});

export const ignorarMovimentacao = acao({ schema: schemaIgnorarMov, perfis: [...EQUIPE] }, async (d, usuario) => {
  await exigirEstruturaCompleta();
  const m = await movimentacaoDoUsuario(usuario, d.movimentacaoId);
  if (m.status !== "PENDENTE") throw new ErroNegocio("Só movimentações pendentes podem ser ignoradas.");
  await db.$transaction(async (tx) => {
    await tx.movimentacaoBancaria.update({ where: { id: m.id }, data: { status: "IGNORADA", motivoIgnorada: d.motivo } });
    await registrarAuditoria({ usuarioId: usuario.id, empresaId: m.empresaId, entidade: "MovimentacaoBancaria", entidadeId: m.id, acao: "STATUS", antes: { status: m.status }, depois: { status: "IGNORADA", motivo: d.motivo } }, tx);
  });
  revalidarFinanceiro();
  return { ok: true as const, mensagem: "Movimentação marcada como ignorada." };
});

export const reativarMovimentacao = acao({ schema: schemaReativarMov, perfis: [...EQUIPE] }, async (d, usuario) => {
  await exigirEstruturaCompleta();
  const m = await movimentacaoDoUsuario(usuario, d.movimentacaoId);
  if (m.status !== "IGNORADA") throw new ErroNegocio("A movimentação não está ignorada.");
  await db.$transaction(async (tx) => {
    await tx.movimentacaoBancaria.update({ where: { id: m.id }, data: { status: "PENDENTE", motivoIgnorada: null } });
    await registrarAuditoria({ usuarioId: usuario.id, empresaId: m.empresaId, entidade: "MovimentacaoBancaria", entidadeId: m.id, acao: "STATUS", antes: { status: m.status }, depois: { status: "PENDENTE" } }, tx);
  });
  revalidarFinanceiro();
  return { ok: true as const, mensagem: "Movimentação voltou para pendente." };
});

/** Cria um lançamento já pago a partir da movimentação e concilia os dois (ação explícita do usuário). */
export const criarLancamentoDaMovimentacao = acao({ schema: schemaLancamentoDaMov, perfis: [...EQUIPE] }, async (d, usuario) => {
  await exigirEstruturaCompleta();
  const m = await movimentacaoDoUsuario(usuario, d.movimentacaoId);
  if (m.status !== "PENDENTE") throw new ErroNegocio("Movimentação já conciliada ou ignorada.");
  const tipo = Number(m.valor) > 0 ? ("RECEITA" as const) : ("DESPESA" as const);
  const proprias = await db.categoriaFinanceira.findMany({ where: { empresaId: m.empresaId, tipo, ativa: true }, select: { nome: true } });
  if (!CATEGORIAS[tipo].includes(d.categoria) && !proprias.some((c) => c.nome === d.categoria)) {
    return { ok: false as const, erro: "Categoria inválida.", campos: { categoria: ["Categoria inválida para o tipo."] } };
  }
  if (d.centroCustoId) {
    const cc = await db.centroCusto.findUnique({ where: { id: d.centroCustoId }, select: { empresaId: true } });
    if (!cc || cc.empresaId !== m.empresaId) throw new ErroNegocio("Centro de custo inválido.");
  }
  try {
    await db.$transaction(async (tx) => {
      const l = await tx.lancamentoFinanceiro.create({
        data: {
          empresaId: m.empresaId,
          tipo,
          descricao: d.descricao,
          categoria: d.categoria,
          valor: Math.abs(Number(m.valor)).toFixed(2),
          vencimento: m.data,
          pagamento: m.data,
          status: "PAGO",
          contaBancariaId: m.contaBancariaId,
          centroCustoId: d.centroCustoId || null,
          origem: "EXTRATO",
          observacao: `Criado a partir do extrato: ${m.descricao} (${formatarData(m.data)})`,
          criadoPorId: usuario.id,
        },
        select: { id: true },
      });
      await registrarAuditoria({ usuarioId: usuario.id, empresaId: m.empresaId, entidade: "LancamentoFinanceiro", entidadeId: l.id, acao: "CRIAR", depois: { origem: "EXTRATO", movimentacaoId: m.id, valor: m.valor, categoria: d.categoria } }, tx);
      await gravarConciliacao(tx, usuario, m, l.id, { tipo: "MANUAL", criterio: "Lançamento criado a partir da movimentação", registrarPagamento: false, vincularConta: false, aceitarDiferenca: false });
    });
  } catch (e) {
    if (eUnico(e)) throw new ErroNegocio("A movimentação acabou de ser conciliada por outra pessoa.");
    throw e;
  }
  revalidarFinanceiro();
  return { ok: true as const, mensagem: "Lançamento criado e conciliado." };
});
