"use server";

import { revalidatePath } from "next/cache";
import { acao, ErroNegocio } from "@/lib/acao";
import { db } from "@/lib/db";
import { registrarAuditoria } from "@/lib/auditoria";
import { podeAcessarEmpresa } from "@/lib/escopo";
import { deIso, formatarData, hoje } from "@/lib/datas";
import { lerMoeda } from "@/lib/validacao/cadastros";
import { enumAusenteNoBanco, MSG_MIGRATION_ETAPAS } from "@/lib/erros-db";
import {
  avisoAplicavel,
  eRescisaoAberta,
  ETAPAS_RESCISAO_ABERTAS,
  prazoPagamentoRescisao,
  proximaEtapaRescisao,
  ROTULO_ETAPA_RESCISAO,
  ROTULO_TIPO_RESCISAO,
} from "@/lib/rescisoes";
import {
  schemaAlterarRescisao,
  schemaCancelarRescisao,
  schemaCorrigirDatasRescisao,
  schemaIdRescisao,
  schemaPagamentoRescisao,
  schemaRescisao,
  schemaValorRescisao,
} from "@/lib/validacao/rescisoes";
import type { UsuarioAtual } from "@/lib/sessao";
import { sincronizarAlertasEmpresa } from "@/lib/alertas-geracao";
import { colaboradorSemMudanca, MSG_COLABORADOR_MUDOU } from "@/lib/colaborador-servidor";

const EQUIPE = ["ADMIN", "ANALISTA"] as const;
const erroCampo = (campo: string, msg: string, erro = msg) => ({ ok: false as const, erro, campos: { [campo]: [msg] } });

async function concluir(empresaId: string) {
  await sincronizarAlertasEmpresa(empresaId);
  revalidatePath("/", "layout");
}

async function rescisaoDoUsuario(usuario: UsuarioAtual, id: string) {
  const r = await db.rescisao.findUnique({ where: { id }, include: { colaborador: { select: { id: true, nome: true, situacao: true } } } });
  if (!r || !(await podeAcessarEmpresa(usuario, r.empresaId))) throw new ErroNegocio("Rescisão não encontrada.");
  return r;
}

export const abrirRescisao = acao({ schema: schemaRescisao, perfis: [...EQUIPE] }, async (d, usuario) => {
  const c = await db.colaborador.findUnique({ where: { id: d.colaboradorId }, select: { id: true, nome: true, empresaId: true, situacao: true, dataAdmissao: true } });
  if (!c || !(await podeAcessarEmpresa(usuario, c.empresaId))) throw new ErroNegocio("Colaborador não encontrado.");
  if (c.situacao === "DESLIGADO") throw new ErroNegocio("Colaborador já desligado.");
  if (c.situacao === "AFASTADO") throw new ErroNegocio("Colaborador afastado: verifique estabilidade/garantias e registre o retorno antes de abrir o desligamento.");
  if (c.situacao === "FERIAS") throw new ErroNegocio("Colaborador em gozo de férias. Registre o retorno das férias antes.");
  if (d.tipo === "TERMINO_EXPERIENCIA" && c.situacao !== "EXPERIENCIA") return erroCampo("tipo", "O colaborador não está em contrato de experiência.");
  const aberta = await db.rescisao.findFirst({ where: { colaboradorId: c.id, etapa: { in: [...ETAPAS_RESCISAO_ABERTAS] } }, select: { id: true } });
  if (aberta) throw new ErroNegocio("Já existe um processo de desligamento em aberto para este colaborador.");

  const ultimoDia = deIso(d.ultimoDia);
  if (ultimoDia < c.dataAdmissao) return erroCampo("ultimoDia", "Data anterior à admissão.");
  const aviso = avisoAplicavel(d.tipo);
  const dados = {
    empresaId: c.empresaId,
    colaboradorId: c.id,
    tipo: d.tipo,
    avisoPrevio: aviso ? d.avisoPrevio : ("NAO_SE_APLICA" as const),
    dataAviso: aviso && d.dataAviso ? deIso(d.dataAviso) : null,
    diasAviso: aviso ? d.diasAviso : null,
    ultimoDia,
    prazoPagamento: prazoPagamentoRescisao(ultimoDia),
    observacao: d.observacao || null,
  };

  const id = await db.$transaction(async (tx) => {
    if (!(await colaboradorSemMudanca(tx, c.id, { empresaId: c.empresaId, situacao: c.situacao }, "compartilhado"))) throw new ErroNegocio(MSG_COLABORADOR_MUDOU);
    const r = await tx.rescisao.create({ data: dados });
    await registrarAuditoria({ usuarioId: usuario.id, empresaId: c.empresaId, entidade: "Rescisao", entidadeId: r.id, acao: "CRIAR", depois: dados }, tx);
    await tx.historicoColaborador.create({
      data: {
        colaboradorId: c.id,
        data: hoje(),
        tipo: "RESCISAO",
        usuarioId: usuario.id,
        descricao: `Desligamento iniciado: ${ROTULO_TIPO_RESCISAO[d.tipo]} · último dia ${formatarData(ultimoDia)}.`,
      },
    });
    return r.id;
  });
  await concluir(c.empresaId);
  return { ok: true as const, dados: { id }, mensagem: "Processo de desligamento aberto." };
});

export const avancarEtapaRescisao = acao({ schema: schemaIdRescisao, perfis: [...EQUIPE] }, async (d, usuario) => {
  const r = await rescisaoDoUsuario(usuario, d.id);
  const nova = proximaEtapaRescisao(r.etapa);
  if (!eRescisaoAberta(r.etapa) || !nova || nova === "HOMOLOGADA") throw new ErroNegocio("Use “Concluir desligamento” na última etapa.");
  if (nova === "AGUARDANDO_PAGAMENTO" && r.valorEstimado === null) throw new ErroNegocio("Informe o valor líquido calculado na folha antes de liberar para pagamento.");
  await db.$transaction(async (tx) => {
    const u = await tx.rescisao.updateMany({ where: { id: r.id, etapa: r.etapa }, data: { etapa: nova } });
    if (u.count === 0) throw new ErroNegocio("A rescisão foi alterada por outra pessoa. Recarregue a página.");
    await registrarAuditoria({ usuarioId: usuario.id, empresaId: r.empresaId, entidade: "Rescisao", entidadeId: r.id, acao: "STATUS", antes: { etapa: r.etapa }, depois: { etapa: nova } }, tx);
  });
  await concluir(r.empresaId);
  return { ok: true as const, mensagem: `Rescisão em “${ROTULO_ETAPA_RESCISAO[nova]}”.` };
});

export const informarValorRescisao = acao({ schema: schemaValorRescisao, perfis: [...EQUIPE] }, async (d, usuario) => {
  const r = await rescisaoDoUsuario(usuario, d.id);
  if (!eRescisaoAberta(r.etapa)) throw new ErroNegocio("Rescisão encerrada.");
  if (r.pagoEm) throw new ErroNegocio("O pagamento já foi registrado.");
  const valor = d.valor.trim() ? lerMoeda(d.valor) : null;
  await db.$transaction(async (tx) => {
    await tx.rescisao.update({ where: { id: r.id }, data: { valorEstimado: valor } });
    await registrarAuditoria({ usuarioId: usuario.id, empresaId: r.empresaId, entidade: "Rescisao", entidadeId: r.id, acao: "ATUALIZAR", antes: { valorEstimado: r.valorEstimado }, depois: { valorEstimado: valor, descricao: valor === null ? "Valor removido" : "Valor líquido informado" } }, tx);
  });
  revalidatePath("/rescisoes", "layout");
  return { ok: true as const, mensagem: valor === null ? "Valor removido." : "Valor registrado." };
});

export const registrarPagamentoRescisao = acao({ schema: schemaPagamentoRescisao, perfis: [...EQUIPE] }, async (d, usuario) => {
  const r = await rescisaoDoUsuario(usuario, d.id);
  if (r.etapa !== "AGUARDANDO_PAGAMENTO") throw new ErroNegocio("O pagamento é registrado na etapa “Aguardando pagamento”.");
  const pagoEm = deIso(d.pagoEm);
  if (pagoEm > hoje()) return erroCampo("pagoEm", "A data do pagamento não pode ser futura.");
  await db.$transaction(async (tx) => {
    await tx.rescisao.update({ where: { id: r.id }, data: { pagoEm } });
    await registrarAuditoria({ usuarioId: usuario.id, empresaId: r.empresaId, entidade: "Rescisao", entidadeId: r.id, acao: "ATUALIZAR", antes: { pagoEm: r.pagoEm }, depois: { pagoEm, descricao: `Pagamento registrado em ${formatarData(pagoEm)}${pagoEm > r.prazoPagamento ? " (fora do prazo)" : ""}` } }, tx);
  });
  await concluir(r.empresaId);
  return { ok: true as const, mensagem: pagoEm > r.prazoPagamento ? "Pagamento registrado fora do prazo legal (sujeito à multa do art. 477, §8º)." : "Pagamento registrado." };
});

export const concluirRescisao = acao({ schema: schemaIdRescisao, perfis: [...EQUIPE] }, async (d, usuario) => {
  const r = await rescisaoDoUsuario(usuario, d.id);
  if (r.etapa !== "AGUARDANDO_PAGAMENTO") throw new ErroNegocio("Conclua as etapas anteriores primeiro.");
  if (!r.pagoEm) throw new ErroNegocio("Registre o pagamento antes de concluir.");
  if (r.colaborador.situacao === "DESLIGADO") throw new ErroNegocio("Colaborador já consta como desligado.");
  const dataHoje = hoje();
  if (r.ultimoDia > dataHoje) throw new ErroNegocio(`O contrato vai até ${formatarData(r.ultimoDia)}. Conclua a partir dessa data.`);
  await db.$transaction(async (tx) => {
    if (!(await colaboradorSemMudanca(tx, r.colaboradorId, { empresaId: r.empresaId, situacao: r.colaborador.situacao }, "alteracao"))) {
      throw new ErroNegocio(MSG_COLABORADOR_MUDOU);
    }
    const u = await tx.rescisao.updateMany({ where: { id: r.id, etapa: r.etapa }, data: { etapa: "HOMOLOGADA" } });
    if (u.count === 0) throw new ErroNegocio("A rescisão foi alterada por outra pessoa. Recarregue a página.");
    await tx.colaborador.update({ where: { id: r.colaboradorId }, data: { situacao: "DESLIGADO", dataDesligamento: r.ultimoDia } });
    // Férias ainda não iniciadas deixam de valer (o saldo entra no cálculo da rescisão).
    const futuras = await tx.ferias.findMany({ where: { colaboradorId: r.colaboradorId, status: { in: ["PROGRAMADA", "AVISADA", "PAGA"] } }, select: { id: true, status: true } });
    for (const f of futuras) {
      await tx.ferias.update({ where: { id: f.id }, data: { status: "CANCELADA" } });
      await registrarAuditoria({ usuarioId: usuario.id, empresaId: r.empresaId, entidade: "Ferias", entidadeId: f.id, acao: "STATUS", antes: { status: f.status }, depois: { status: "CANCELADA", motivo: "Desligamento concluído" } }, tx);
    }
    await tx.historicoColaborador.create({
      data: { colaboradorId: r.colaboradorId, data: r.ultimoDia, tipo: "DESLIGAMENTO", usuarioId: usuario.id, descricao: `Desligamento: ${ROTULO_TIPO_RESCISAO[r.tipo]}. Rescisão paga em ${formatarData(r.pagoEm)}.` },
    });
    await registrarAuditoria({ usuarioId: usuario.id, empresaId: r.empresaId, entidade: "Rescisao", entidadeId: r.id, acao: "STATUS", antes: { etapa: r.etapa }, depois: { etapa: "HOMOLOGADA" } }, tx);
    await registrarAuditoria({ usuarioId: usuario.id, empresaId: r.empresaId, entidade: "Colaborador", entidadeId: r.colaboradorId, acao: "ATUALIZAR", antes: { situacao: r.colaborador.situacao }, depois: { situacao: "DESLIGADO", dataDesligamento: r.ultimoDia, concluidoEm: dataHoje } }, tx);
  });
  await concluir(r.empresaId);
  return { ok: true as const, mensagem: "Desligamento concluído. O colaborador passa a constar como desligado." };
});

export const cancelarRescisao = acao({ schema: schemaCancelarRescisao, perfis: [...EQUIPE] }, async (d, usuario) => {
  const r = await rescisaoDoUsuario(usuario, d.id);
  if (!eRescisaoAberta(r.etapa)) throw new ErroNegocio("Somente processos em aberto podem ser cancelados.");
  if (r.pagoEm) throw new ErroNegocio("Pagamento já registrado: o processo não pode ser cancelado.");
  try {
    await db.$transaction(async (tx) => {
      const u = await tx.rescisao.updateMany({ where: { id: r.id, etapa: r.etapa }, data: { etapa: "CANCELADA" } });
      if (u.count === 0) throw new ErroNegocio("A rescisão foi alterada por outra pessoa. Recarregue a página.");
      await registrarAuditoria({ usuarioId: usuario.id, empresaId: r.empresaId, entidade: "Rescisao", entidadeId: r.id, acao: "STATUS", antes: { etapa: r.etapa }, depois: { etapa: "CANCELADA", motivo: d.motivo } }, tx);
      await tx.historicoColaborador.create({
        data: { colaboradorId: r.colaboradorId, data: hoje(), tipo: "RESCISAO", usuarioId: usuario.id, descricao: `Processo de desligamento cancelado: ${d.motivo}` },
      });
    });
  } catch (e) {
    if (enumAusenteNoBanco(e)) throw new ErroNegocio(MSG_MIGRATION_ETAPAS);
    throw e;
  }
  await concluir(r.empresaId);
  return { ok: true as const, mensagem: "Processo cancelado. O colaborador segue ativo." };
});

// ───────────── Alteração e correção de datas ─────────────

type Valor = Date | string | number | null;
const igual = (x: Valor, y: Valor) => (x instanceof Date && y instanceof Date ? x.getTime() === y.getTime() : x === y);
const dataOuVazio = (d: Date | null) => (d ? formatarData(d) : "—");

/** Campos que mudaram, no formato { antes, depois } para a auditoria. */
function diferencas<T extends Record<string, Valor>>(antes: T, depois: T) {
  const chaves = (Object.keys(depois) as (keyof T)[]).filter((k) => !igual(antes[k], depois[k]));
  return {
    chaves,
    antes: Object.fromEntries(chaves.map((k) => [k, antes[k]])),
    depois: Object.fromEntries(chaves.map((k) => [k, depois[k]])),
  };
}

const MSG_RESCISAO_MUDOU = "A rescisão foi alterada por outra pessoa. Recarregue a página.";

/** Alterar tipo, aviso, datas e observação de um processo em aberto e ainda não pago. */
export const alterarRescisao = acao({ schema: schemaAlterarRescisao, perfis: [...EQUIPE] }, async (d, usuario) => {
  const r = await rescisaoDoUsuario(usuario, d.id);
  if (!eRescisaoAberta(r.etapa)) throw new ErroNegocio("Somente processos em aberto podem ser alterados. Para ajustar datas, use “Corrigir datas”.");
  if (r.pagoEm) throw new ErroNegocio("O pagamento já foi registrado. Para ajustar datas, use “Corrigir datas”.");
  const c = await db.colaborador.findUnique({ where: { id: r.colaboradorId }, select: { situacao: true, dataAdmissao: true } });
  if (!c) throw new ErroNegocio("Colaborador não encontrado.");
  if (d.tipo === "TERMINO_EXPERIENCIA" && c.situacao !== "EXPERIENCIA") return erroCampo("tipo", "O colaborador não está em contrato de experiência.");

  const aviso = avisoAplicavel(d.tipo);
  const ultimoDia = deIso(d.ultimoDia);
  const dataAviso = aviso && d.dataAviso ? deIso(d.dataAviso) : null;
  if (dataAviso && dataAviso < c.dataAdmissao) return erroCampo("dataAviso", "Data anterior à admissão.");
  if (ultimoDia < c.dataAdmissao) return erroCampo("ultimoDia", "Data anterior à admissão.");

  const novo = {
    tipo: d.tipo as string,
    avisoPrevio: (aviso ? d.avisoPrevio : "NAO_SE_APLICA") as string,
    dataAviso,
    diasAviso: aviso ? d.diasAviso : null,
    ultimoDia,
    prazoPagamento: prazoPagamentoRescisao(ultimoDia),
    observacao: d.observacao || null,
  };
  const atual = { tipo: r.tipo as string, avisoPrevio: r.avisoPrevio as string, dataAviso: r.dataAviso, diasAviso: r.diasAviso, ultimoDia: r.ultimoDia, prazoPagamento: r.prazoPagamento, observacao: r.observacao };
  const dif = diferencas(atual, novo);
  if (!dif.chaves.length) return { ok: true as const, mensagem: "Nenhuma alteração." };

  await db.$transaction(async (tx) => {
    // A situação lida acima (experiência) não pode ter mudado.
    if (!(await colaboradorSemMudanca(tx, r.colaboradorId, { empresaId: r.empresaId, situacao: c.situacao }, "compartilhado"))) throw new ErroNegocio(MSG_COLABORADOR_MUDOU);
    const u = await tx.rescisao.updateMany({
      where: { id: r.id, etapa: r.etapa, pagoEm: null, atualizadoEm: r.atualizadoEm },
      data: { ...novo, tipo: d.tipo, avisoPrevio: aviso ? d.avisoPrevio : "NAO_SE_APLICA" },
    });
    if (u.count === 0) throw new ErroNegocio(MSG_RESCISAO_MUDOU);
    await registrarAuditoria(
      { usuarioId: usuario.id, empresaId: r.empresaId, entidade: "Rescisao", entidadeId: r.id, acao: "ATUALIZAR", antes: dif.antes, depois: { ...dif.depois, descricao: "Dados do desligamento alterados" } },
      tx,
    );
    if (dif.chaves.includes("tipo") || dif.chaves.includes("ultimoDia")) {
      await tx.historicoColaborador.create({
        data: {
          colaboradorId: r.colaboradorId,
          data: hoje(),
          tipo: "RESCISAO",
          usuarioId: usuario.id,
          descricao: `Desligamento alterado: ${ROTULO_TIPO_RESCISAO[d.tipo]} · último dia ${formatarData(ultimoDia)}.`,
        },
      });
    }
  });
  await concluir(r.empresaId);
  return { ok: true as const, mensagem: "Desligamento alterado." };
});

/**
 * Corrigir datas (aviso, último dia, pagamento) de qualquer processo não cancelado, inclusive
 * pago ou concluído. Exige motivo. Se o desligamento já foi concluído, corrige também a data de
 * desligamento do colaborador e o registro de desligamento no histórico.
 */
export const corrigirDatasRescisao = acao({ schema: schemaCorrigirDatasRescisao, perfis: [...EQUIPE] }, async (d, usuario) => {
  const r = await rescisaoDoUsuario(usuario, d.id);
  if (r.etapa === "CANCELADA") throw new ErroNegocio("Processo cancelado: não há datas a corrigir.");
  const c = await db.colaborador.findUnique({ where: { id: r.colaboradorId }, select: { situacao: true, dataAdmissao: true, empresaId: true } });
  if (!c) throw new ErroNegocio("Colaborador não encontrado.");

  const dataHoje = hoje();
  const concluida = r.etapa === "HOMOLOGADA";
  const aviso = avisoAplicavel(r.tipo);
  if (aviso && !d.dataAviso) return erroCampo("dataAviso", "Informe a data do aviso.");
  const dataAviso = aviso && d.dataAviso ? deIso(d.dataAviso) : null;
  const ultimoDia = deIso(d.ultimoDia);
  if (dataAviso && dataAviso < c.dataAdmissao) return erroCampo("dataAviso", "Data anterior à admissão.");
  if (ultimoDia < c.dataAdmissao) return erroCampo("ultimoDia", "Data anterior à admissão.");
  if (concluida && ultimoDia > dataHoje) return erroCampo("ultimoDia", "O desligamento já foi concluído: o último dia não pode ser uma data futura.");

  let pagoEm: Date | null = null;
  if (r.pagoEm) {
    if (!d.pagoEm) return erroCampo("pagoEm", "Informe a data do pagamento.");
    pagoEm = deIso(d.pagoEm);
    if (pagoEm > dataHoje) return erroCampo("pagoEm", "A data do pagamento não pode ser futura.");
  }

  const novo = { dataAviso, ultimoDia, prazoPagamento: prazoPagamentoRescisao(ultimoDia), pagoEm };
  const dif = diferencas({ dataAviso: r.dataAviso, ultimoDia: r.ultimoDia, prazoPagamento: r.prazoPagamento, pagoEm: r.pagoEm }, novo);
  if (!dif.chaves.length) return { ok: false as const, erro: "As datas informadas são iguais às atuais." };

  const ROTULOS: Record<string, string> = { dataAviso: "aviso", ultimoDia: "último dia", pagoEm: "pagamento" };
  const resumo = dif.chaves
    .filter((k) => k in ROTULOS)
    .map((k) => `${ROTULOS[k as string]} ${dataOuVazio(dif.antes[k as string] as Date | null)} → ${dataOuVazio(dif.depois[k as string] as Date | null)}`)
    .join("; ");
  const mudouUltimoDia = dif.chaves.includes("ultimoDia");

  await db.$transaction(async (tx) => {
    if (!(await colaboradorSemMudanca(tx, r.colaboradorId, { empresaId: c.empresaId, situacao: c.situacao }, "alteracao"))) {
      throw new ErroNegocio(MSG_COLABORADOR_MUDOU);
    }
    const u = await tx.rescisao.updateMany({ where: { id: r.id, etapa: r.etapa, atualizadoEm: r.atualizadoEm }, data: novo });
    if (u.count === 0) throw new ErroNegocio(MSG_RESCISAO_MUDOU);
    await registrarAuditoria(
      { usuarioId: usuario.id, empresaId: r.empresaId, entidade: "Rescisao", entidadeId: r.id, acao: "ATUALIZAR", antes: dif.antes, depois: { ...dif.depois, motivo: d.motivo, descricao: `Datas corrigidas: ${resumo}` } },
      tx,
    );

    if (concluida && mudouUltimoDia && c.situacao === "DESLIGADO") {
      await tx.colaborador.update({ where: { id: r.colaboradorId }, data: { dataDesligamento: ultimoDia } });
      await tx.historicoColaborador.updateMany({ where: { colaboradorId: r.colaboradorId, tipo: "DESLIGAMENTO", data: r.ultimoDia }, data: { data: ultimoDia } });
      await registrarAuditoria(
        { usuarioId: usuario.id, empresaId: r.empresaId, entidade: "Colaborador", entidadeId: r.colaboradorId, acao: "ATUALIZAR", antes: { dataDesligamento: r.ultimoDia }, depois: { dataDesligamento: ultimoDia, motivo: d.motivo } },
        tx,
      );
    }

    await tx.historicoColaborador.create({
      data: { colaboradorId: r.colaboradorId, data: dataHoje, tipo: "RESCISAO", usuarioId: usuario.id, descricao: `Datas do desligamento corrigidas (${resumo}). Motivo: ${d.motivo}` },
    });
  });
  await concluir(r.empresaId);
  return { ok: true as const, mensagem: "Datas corrigidas." };
});
