"use server";

import { revalidatePath } from "next/cache";
import { acao, ErroNegocio } from "@/lib/acao";
import { db } from "@/lib/db";
import { registrarAuditoria } from "@/lib/auditoria";
import { podeAcessarEmpresa } from "@/lib/escopo";
import { deIso, formatarData, hoje, paraIso, somarDias } from "@/lib/datas";
import { criarFeriados } from "@/lib/obrigacoes";
import { colaboradorSemMudanca, MSG_COLABORADOR_MUDOU, situacaoAntesDaUltimaMudanca } from "@/lib/colaborador-servidor";
import { situacaoAoRetornar } from "@/lib/situacao";
import { periodosAquisitivos, prazosFerias, PROXIMO_STATUS_FERIAS, ROTULO_STATUS_FERIAS, ROTULO_TIPO_AFASTAMENTO, validarProgramacao } from "@/lib/ferias";
import {
  schemaAfastamento,
  schemaCancelarFerias,
  schemaFerias,
  schemaRetornoEfetivo,
  schemaRetornoPrevisto,
  schemaStatusFerias,
} from "@/lib/validacao/ferias";
import type { UsuarioAtual } from "@/lib/sessao";
import { sincronizarAlertasEmpresa } from "@/lib/alertas-geracao";

const EQUIPE = ["ADMIN", "ANALISTA"] as const;
const erroCampo = (campo: string, msg: string, erro = msg) => ({ ok: false as const, erro, campos: { [campo]: [msg] } });

async function colaboradorAtivo(usuario: UsuarioAtual, id: string) {
  const c = await db.colaborador.findUnique({
    where: { id },
    select: { id: true, nome: true, empresaId: true, situacao: true, dataAdmissao: true, diasExperiencia1: true, diasExperiencia2: true, empresa: { select: { uf: true } } },
  });
  if (!c || !(await podeAcessarEmpresa(usuario, c.empresaId))) throw new ErroNegocio("Colaborador não encontrado.");
  if (c.situacao === "DESLIGADO") throw new ErroNegocio("Colaborador desligado.");
  return c;
}

async function concluir(empresaId: string) {
  await sincronizarAlertasEmpresa(empresaId);
  revalidatePath("/", "layout");
}

// ───────────── Férias ─────────────

export const programarFerias = acao({ schema: schemaFerias, perfis: [...EQUIPE] }, async (d, usuario) => {
  const c = await colaboradorAtivo(usuario, d.colaboradorId);
  const inicio = deIso(d.inicio);
  const diasAbono = d.abono ? d.diasAbono : 0;
  const periodo = periodosAquisitivos(c.dataAdmissao, inicio).find((p) => paraIso(p.inicio) === d.periodoInicio);
  if (!periodo) return erroCampo("periodoInicio", "Período aquisitivo inválido para este colaborador.");

  const feriados = await db.feriado.findMany({
    where: { data: { gte: inicio, lte: somarDias(inicio, 3) }, OR: [{ uf: null }, { uf: c.empresa.uf }] },
    select: { data: true },
  });
  const registro = await db.periodoAquisitivo.findUnique({ where: { colaboradorId_inicio: { colaboradorId: c.id, inicio: periodo.inicio } }, select: { id: true, diasDireito: true } });
  const outros = registro
    ? await db.ferias.findMany({ where: { periodoAquisitivoId: registro.id, status: { not: "CANCELADA" } }, select: { dias: true, diasAbono: true } })
    : [];
  const direito = registro?.diasDireito ?? 30;
  const erro = validarProgramacao({ periodo, direito, inicio, dias: d.dias, diasAbono, outros, feriados: criarFeriados(feriados.map((f) => f.data)) });
  if (erro) return erroCampo(erro.campo, erro.mensagem, "Programação fora das regras da CLT.");

  const prazos = prazosFerias(inicio, d.dias, periodo.limiteConcessivo);
  // Não pode sobrepor outras férias nem afastamento em aberto.
  const conflito = await db.ferias.findFirst({
    where: { colaboradorId: c.id, status: { not: "CANCELADA" }, inicio: { lte: prazos.fim } },
    select: { inicio: true, dias: true },
    orderBy: { inicio: "desc" },
  });
  if (conflito && somarDias(conflito.inicio, conflito.dias - 1) >= inicio) {
    return erroCampo("inicio", `Sobrepõe férias já programadas a partir de ${formatarData(conflito.inicio)}.`);
  }
  const afastado = await db.afastamento.findFirst({
    where: { colaboradorId: c.id, inicio: { lte: prazos.fim }, OR: [{ retornoEfetivo: null }, { retornoEfetivo: { gt: inicio } }] },
    select: { inicio: true },
  });
  if (afastado) return erroCampo("inicio", `Há afastamento registrado desde ${formatarData(afastado.inicio)} neste intervalo.`);

  const id = await db.$transaction(async (tx) => {
    if (!(await colaboradorSemMudanca(tx, c.id, { empresaId: c.empresaId, situacao: c.situacao }, "compartilhado"))) throw new ErroNegocio(MSG_COLABORADOR_MUDOU);
    const pa = await tx.periodoAquisitivo.upsert({
      where: { colaboradorId_inicio: { colaboradorId: c.id, inicio: periodo.inicio } },
      create: { colaboradorId: c.id, inicio: periodo.inicio, fim: periodo.fim, limiteConcessivo: periodo.limiteConcessivo },
      update: {},
    });
    const f = await tx.ferias.create({
      data: {
        empresaId: c.empresaId,
        colaboradorId: c.id,
        periodoAquisitivoId: pa.id,
        inicio,
        dias: d.dias,
        abonoPecuniario: diasAbono > 0,
        diasAbono,
        dataLimiteAviso: prazos.dataLimiteAviso,
        dataLimitePagamento: prazos.dataLimitePagamento,
        emDobro: prazos.emDobro,
      },
    });
    await tx.historicoColaborador.create({
      data: {
        colaboradorId: c.id,
        data: hoje(),
        tipo: "FERIAS",
        usuarioId: usuario.id,
        descricao: `Férias programadas: ${formatarData(inicio)} a ${formatarData(prazos.fim)} (${d.dias} dias${diasAbono ? ` + ${diasAbono} de abono` : ""}).`,
      },
    });
    await registrarAuditoria({ usuarioId: usuario.id, empresaId: c.empresaId, entidade: "Ferias", entidadeId: f.id, acao: "CRIAR", depois: { colaboradorId: c.id, inicio: d.inicio, dias: d.dias, diasAbono, ...prazos } }, tx);
    return f.id;
  });

  await concluir(c.empresaId);
  return { ok: true as const, dados: { id }, mensagem: prazos.emDobro ? "Férias programadas. Atenção: terminam após o limite concessivo (pagamento em dobro)." : "Férias programadas." };
});

export const alterarStatusFerias = acao({ schema: schemaStatusFerias, perfis: [...EQUIPE] }, async (d, usuario) => {
  const f = await db.ferias.findUnique({
    where: { id: d.id },
    include: { colaborador: { select: { id: true, situacao: true, dataAdmissao: true, diasExperiencia1: true, diasExperiencia2: true } } },
  });
  if (!f || !(await podeAcessarEmpresa(usuario, f.empresaId))) throw new ErroNegocio("Férias não encontradas.");
  if (PROXIMO_STATUS_FERIAS[f.status] !== d.para) throw new ErroNegocio(`Não é possível passar de “${ROTULO_STATUS_FERIAS[f.status]}” para “${ROTULO_STATUS_FERIAS[d.para]}”.`);
  const dataHoje = hoje();
  if (d.para === "EM_GOZO" && f.inicio > dataHoje) throw new ErroNegocio(`O gozo começa em ${formatarData(f.inicio)}.`);
  if (d.para === "EM_GOZO" && f.colaborador.situacao === "DESLIGADO") throw new ErroNegocio("Colaborador desligado.");
  if (d.para === "EM_GOZO" && f.colaborador.situacao === "AFASTADO") throw new ErroNegocio("Colaborador está afastado. Registre o retorno antes.");

  await db.$transaction(async (tx) => {
    if (!(await colaboradorSemMudanca(tx, f.colaboradorId, { empresaId: f.empresaId, situacao: f.colaborador.situacao }, "alteracao"))) {
      throw new ErroNegocio(MSG_COLABORADOR_MUDOU);
    }
    const r = await tx.ferias.updateMany({ where: { id: f.id, status: f.status }, data: { status: d.para } });
    if (r.count === 0) throw new ErroNegocio("As férias foram alteradas por outra pessoa. Recarregue a página.");
    await registrarAuditoria({ usuarioId: usuario.id, empresaId: f.empresaId, entidade: "Ferias", entidadeId: f.id, acao: "STATUS", antes: { status: f.status }, depois: { status: d.para } }, tx);

    const fim = somarDias(f.inicio, f.dias - 1);
    if (d.para === "EM_GOZO" && f.colaborador.situacao !== "FERIAS") {
      await tx.colaborador.update({ where: { id: f.colaboradorId }, data: { situacao: "FERIAS" } });
      await registrarAuditoria({ usuarioId: usuario.id, empresaId: f.empresaId, entidade: "Colaborador", entidadeId: f.colaboradorId, acao: "STATUS", antes: { situacao: f.colaborador.situacao }, depois: { situacao: "FERIAS" } }, tx);
      await tx.historicoColaborador.create({
        data: { colaboradorId: f.colaboradorId, data: f.inicio, tipo: "FERIAS", usuarioId: usuario.id, descricao: `Início do gozo de férias (até ${formatarData(fim)}).` },
      });
    }
    if (d.para === "CONCLUIDA" && f.colaborador.situacao === "FERIAS") {
      const anterior = await situacaoAntesDaUltimaMudanca(tx, f.colaboradorId);
      const nova = situacaoAoRetornar(f.colaborador, dataHoje, anterior === "EXPERIENCIA");
      await tx.colaborador.update({ where: { id: f.colaboradorId }, data: { situacao: nova } });
      await registrarAuditoria({ usuarioId: usuario.id, empresaId: f.empresaId, entidade: "Colaborador", entidadeId: f.colaboradorId, acao: "ATUALIZAR", antes: { situacao: "FERIAS" }, depois: { situacao: nova } }, tx);
      await tx.historicoColaborador.create({
        data: { colaboradorId: f.colaboradorId, data: dataHoje, tipo: "FERIAS", usuarioId: usuario.id, descricao: "Retorno de férias." },
      });
    }
  });

  await concluir(f.empresaId);
  return { ok: true as const, mensagem: `Férias: ${ROTULO_STATUS_FERIAS[d.para].toLowerCase()}.` };
});

export const cancelarFerias = acao({ schema: schemaCancelarFerias, perfis: [...EQUIPE] }, async (d, usuario) => {
  const f = await db.ferias.findUnique({ where: { id: d.id }, select: { id: true, empresaId: true, colaboradorId: true, status: true, inicio: true } });
  if (!f || !(await podeAcessarEmpresa(usuario, f.empresaId))) throw new ErroNegocio("Férias não encontradas.");
  if (!["PROGRAMADA", "AVISADA", "PAGA"].includes(f.status)) throw new ErroNegocio("Só é possível cancelar férias que ainda não começaram.");
  await db.$transaction(async (tx) => {
    const r = await tx.ferias.updateMany({ where: { id: f.id, status: f.status }, data: { status: "CANCELADA" } });
    if (r.count === 0) throw new ErroNegocio("As férias foram alteradas por outra pessoa. Recarregue a página.");
    await registrarAuditoria({ usuarioId: usuario.id, empresaId: f.empresaId, entidade: "Ferias", entidadeId: f.id, acao: "STATUS", antes: { status: f.status }, depois: { status: "CANCELADA", motivo: d.motivo } }, tx);
    await tx.historicoColaborador.create({
      data: { colaboradorId: f.colaboradorId, data: hoje(), tipo: "FERIAS", usuarioId: usuario.id, descricao: `Férias de ${formatarData(f.inicio)} canceladas: ${d.motivo}` },
    });
  });
  await concluir(f.empresaId);
  return { ok: true as const, mensagem: f.status === "PAGA" ? "Férias canceladas. Verifique a devolução do valor já pago." : "Férias canceladas." };
});

// ───────────── Afastamentos ─────────────

export const registrarAfastamento = acao({ schema: schemaAfastamento, perfis: [...EQUIPE] }, async (d, usuario) => {
  const c = await colaboradorAtivo(usuario, d.colaboradorId);
  const inicio = deIso(d.inicio);
  const dataHoje = hoje();
  if (inicio > dataHoje) return erroCampo("inicio", "Registre o afastamento a partir do primeiro dia (a data não pode ser futura).");
  if (inicio < c.dataAdmissao) return erroCampo("inicio", "Data anterior à admissão.");
  if (c.situacao === "FERIAS") throw new ErroNegocio("Colaborador em gozo de férias. Registre o retorno das férias antes.");
  const aberto = await db.afastamento.findFirst({ where: { colaboradorId: c.id, retornoEfetivo: null }, select: { inicio: true } });
  if (aberto) throw new ErroNegocio(`Já existe afastamento em aberto desde ${formatarData(aberto.inicio)}.`);

  const dados = {
    empresaId: c.empresaId,
    colaboradorId: c.id,
    tipo: d.tipo,
    inicio,
    retornoPrevisto: d.retornoPrevisto ? deIso(d.retornoPrevisto) : null,
    cid: d.cid ? d.cid.toUpperCase() : null,
    numeroCat: d.tipo === "ACIDENTE_TRABALHO" ? d.numeroCat : null,
    exigeAsoRetorno: d.exigeAsoRetorno,
    observacao: d.observacao || null,
  };

  await db.$transaction(async (tx) => {
    if (!(await colaboradorSemMudanca(tx, c.id, { empresaId: c.empresaId, situacao: c.situacao }, "alteracao"))) throw new ErroNegocio(MSG_COLABORADOR_MUDOU);
    const a = await tx.afastamento.create({ data: dados });
    await tx.colaborador.update({ where: { id: c.id }, data: { situacao: "AFASTADO" } });
    await registrarAuditoria({ usuarioId: usuario.id, empresaId: c.empresaId, entidade: "Afastamento", entidadeId: a.id, acao: "CRIAR", depois: dados }, tx);
    await registrarAuditoria({ usuarioId: usuario.id, empresaId: c.empresaId, entidade: "Colaborador", entidadeId: c.id, acao: "STATUS", antes: { situacao: c.situacao }, depois: { situacao: "AFASTADO" } }, tx);
    await tx.historicoColaborador.create({
      data: {
        colaboradorId: c.id,
        data: inicio,
        tipo: "AFASTAMENTO",
        usuarioId: usuario.id,
        descricao: `Afastamento: ${ROTULO_TIPO_AFASTAMENTO[d.tipo]}${dados.retornoPrevisto ? ` · retorno previsto em ${formatarData(dados.retornoPrevisto)}` : ""}.`,
      },
    });
  });
  await concluir(c.empresaId);
  return { ok: true as const, mensagem: "Afastamento registrado." };
});

async function afastamentoAberto(usuario: UsuarioAtual, id: string) {
  const a = await db.afastamento.findUnique({
    where: { id },
    include: { colaborador: { select: { id: true, situacao: true, dataAdmissao: true, diasExperiencia1: true, diasExperiencia2: true } } },
  });
  if (!a || !(await podeAcessarEmpresa(usuario, a.empresaId))) throw new ErroNegocio("Afastamento não encontrado.");
  if (a.retornoEfetivo) throw new ErroNegocio("Afastamento já encerrado.");
  return a;
}

export const prorrogarAfastamento = acao({ schema: schemaRetornoPrevisto, perfis: [...EQUIPE] }, async (d, usuario) => {
  const a = await afastamentoAberto(usuario, d.id);
  const nova = deIso(d.retornoPrevisto);
  if (nova <= a.inicio) return erroCampo("retornoPrevisto", "O retorno deve ser depois do início.");
  await db.$transaction(async (tx) => {
    await tx.afastamento.update({ where: { id: a.id }, data: { retornoPrevisto: nova } });
    await registrarAuditoria({ usuarioId: usuario.id, empresaId: a.empresaId, entidade: "Afastamento", entidadeId: a.id, acao: "ATUALIZAR", antes: { retornoPrevisto: a.retornoPrevisto }, depois: { retornoPrevisto: nova } }, tx);
    await tx.historicoColaborador.create({
      data: { colaboradorId: a.colaboradorId, data: hoje(), tipo: "AFASTAMENTO", usuarioId: usuario.id, descricao: `Retorno previsto alterado para ${formatarData(nova)}.` },
    });
  });
  await concluir(a.empresaId);
  return { ok: true as const, mensagem: "Retorno previsto atualizado." };
});

export const registrarRetorno = acao({ schema: schemaRetornoEfetivo, perfis: [...EQUIPE] }, async (d, usuario) => {
  const a = await afastamentoAberto(usuario, d.id);
  const retorno = deIso(d.retornoEfetivo);
  const dataHoje = hoje();
  if (retorno <= a.inicio) return erroCampo("retornoEfetivo", "O retorno deve ser depois do início.");
  if (retorno > dataHoje) return erroCampo("retornoEfetivo", "Registre o retorno no dia em que ele acontecer.");
  await db.$transaction(async (tx) => {
    if (!(await colaboradorSemMudanca(tx, a.colaboradorId, { empresaId: a.empresaId, situacao: a.colaborador.situacao }, "alteracao"))) {
      throw new ErroNegocio(MSG_COLABORADOR_MUDOU);
    }
    await tx.afastamento.update({ where: { id: a.id }, data: { retornoEfetivo: retorno } });
    await registrarAuditoria({ usuarioId: usuario.id, empresaId: a.empresaId, entidade: "Afastamento", entidadeId: a.id, acao: "STATUS", antes: { retornoEfetivo: null }, depois: { retornoEfetivo: retorno } }, tx);
    if (a.colaborador.situacao === "AFASTADO") {
      const anterior = await situacaoAntesDaUltimaMudanca(tx, a.colaboradorId);
      const nova = situacaoAoRetornar(a.colaborador, retorno, anterior === "EXPERIENCIA");
      await tx.colaborador.update({ where: { id: a.colaboradorId }, data: { situacao: nova } });
      await registrarAuditoria({ usuarioId: usuario.id, empresaId: a.empresaId, entidade: "Colaborador", entidadeId: a.colaboradorId, acao: "ATUALIZAR", antes: { situacao: "AFASTADO" }, depois: { situacao: nova } }, tx);
    }
    await tx.historicoColaborador.create({
      data: {
        colaboradorId: a.colaboradorId,
        data: retorno,
        tipo: "AFASTAMENTO",
        usuarioId: usuario.id,
        descricao: `Retorno do afastamento (${ROTULO_TIPO_AFASTAMENTO[a.tipo]}).${a.exigeAsoRetorno ? " Exige ASO de retorno." : ""}`,
      },
    });
  });
  await concluir(a.empresaId);
  return { ok: true as const, mensagem: a.exigeAsoRetorno ? "Retorno registrado. Lembre-se do ASO de retorno." : "Retorno registrado." };
});
