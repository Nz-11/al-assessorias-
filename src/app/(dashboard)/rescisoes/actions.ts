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
import { schemaCancelarRescisao, schemaIdRescisao, schemaPagamentoRescisao, schemaRescisao, schemaValorRescisao } from "@/lib/validacao/rescisoes";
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
