"use server";

import { revalidatePath } from "next/cache";
import { acao, ErroNegocio } from "@/lib/acao";
import { db } from "@/lib/db";
import { registrarAuditoria } from "@/lib/auditoria";
import { podeAcessarEmpresa } from "@/lib/escopo";
import { hoje } from "@/lib/datas";
import { fimDoMes, inicioDoMes, lerMes, mesDeData, rotuloMes } from "@/lib/periodo";
import { formatarSemanal, lerHoras } from "@/lib/ponto";
import { schemaAbrirPeriodo, schemaApuracao, schemaJornada, schemaPeriodoStatus } from "@/lib/validacao/ponto";
import type { UsuarioAtual } from "@/lib/sessao";
import { colaboradorSemMudanca, MSG_COLABORADOR_MUDOU } from "@/lib/colaborador-servidor";

const EQUIPE = ["ADMIN", "ANALISTA"] as const;

function revalidar() {
  revalidatePath("/ponto");
  revalidatePath("/colaboradores", "layout");
  revalidatePath("/relatorios");
}

export const alterarJornada = acao({ schema: schemaJornada, perfis: [...EQUIPE] }, async (d, usuario) => {
  const c = await db.colaborador.findUnique({ where: { id: d.colaboradorId }, select: { id: true, empresaId: true, situacao: true, jornada: true, jornadaSemanalMin: true } });
  if (!c || !(await podeAcessarEmpresa(usuario, c.empresaId))) throw new ErroNegocio("Colaborador não encontrado.");
  if (c.situacao === "DESLIGADO") throw new ErroNegocio("Vínculo encerrado.");
  const jornadaSemanalMin = Math.round(Number(d.jornadaSemanalHoras.replace(",", ".")) * 60);
  if (c.jornada === d.jornada && c.jornadaSemanalMin === jornadaSemanalMin) return { ok: true as const, mensagem: "Nada mudou." };
  await db.$transaction(async (tx) => {
    if (!(await colaboradorSemMudanca(tx, c.id, { empresaId: c.empresaId, situacao: c.situacao }, "alteracao"))) throw new ErroNegocio(MSG_COLABORADOR_MUDOU);
    await tx.colaborador.update({ where: { id: c.id }, data: { jornada: d.jornada, jornadaSemanalMin } });
    await tx.historicoColaborador.create({
      data: {
        colaboradorId: c.id,
        data: hoje(),
        tipo: "ALTERACAO_JORNADA",
        usuarioId: usuario.id,
        descricao: `Jornada: ${c.jornada} (${formatarSemanal(c.jornadaSemanalMin)}) → ${d.jornada} (${formatarSemanal(jornadaSemanalMin)}).`,
      },
    });
    await registrarAuditoria(
      { usuarioId: usuario.id, empresaId: c.empresaId, entidade: "Colaborador", entidadeId: c.id, acao: "ATUALIZAR", antes: { jornada: c.jornada, jornadaSemanalMin: c.jornadaSemanalMin }, depois: { jornada: d.jornada, jornadaSemanalMin } },
      tx,
    );
  });
  revalidar();
  return { ok: true as const, mensagem: "Jornada atualizada." };
});

export const abrirPeriodo = acao({ schema: schemaAbrirPeriodo, perfis: [...EQUIPE] }, async (d, usuario) => {
  if (!(await podeAcessarEmpresa(usuario, d.empresaId))) throw new ErroNegocio("Empresa fora do seu acesso.");
  const atual = mesDeData(hoje());
  const mes = lerMes(d.mes, atual);
  if (mes.ano * 12 + mes.mes > atual.ano * 12 + atual.mes) throw new ErroNegocio("Não é possível abrir apuração de mês futuro.");
  const inicio = inicioDoMes(mes);
  const existe = await db.periodoApuracao.findUnique({ where: { empresaId_inicio: { empresaId: d.empresaId, inicio } }, select: { id: true } });
  if (existe) return { ok: true as const, mensagem: "A apuração deste mês já estava aberta." };
  await db.$transaction(async (tx) => {
    const p = await tx.periodoApuracao.create({ data: { empresaId: d.empresaId, inicio, fim: fimDoMes(mes) } });
    await registrarAuditoria({ usuarioId: usuario.id, empresaId: d.empresaId, entidade: "PeriodoApuracao", entidadeId: p.id, acao: "CRIAR", depois: { mes: d.mes } }, tx);
  });
  revalidar();
  return { ok: true as const, mensagem: `Apuração de ${rotuloMes(mes)} aberta.` };
});

async function periodoDoUsuario(usuario: UsuarioAtual, id: string) {
  const p = await db.periodoApuracao.findUnique({ where: { id } });
  if (!p || !(await podeAcessarEmpresa(usuario, p.empresaId))) throw new ErroNegocio("Período não encontrado.");
  return p;
}

export const salvarApuracao = acao({ schema: schemaApuracao, perfis: [...EQUIPE] }, async (d, usuario) => {
  const p = await periodoDoUsuario(usuario, d.periodoId);
  if (p.fechado) throw new ErroNegocio("Período fechado. Reabra para alterar.");
  const c = await db.colaborador.findUnique({ where: { id: d.colaboradorId }, select: { id: true, empresaId: true, nome: true, dataAdmissao: true, dataDesligamento: true } });
  if (!c || c.empresaId !== p.empresaId) throw new ErroNegocio("Colaborador não pertence à empresa do período.");
  if (c.dataAdmissao > p.fim || (c.dataDesligamento && c.dataDesligamento < p.inicio)) throw new ErroNegocio("Colaborador sem vínculo neste mês.");

  const valores = {
    horasExtras50Min: lerHoras(d.horasExtras50),
    horasExtras100Min: lerHoras(d.horasExtras100),
    bancoMovimentoMin: lerHoras(d.bancoMovimento),
    faltasDias: d.faltasDias,
    atrasosMin: lerHoras(d.atrasos),
  };

  await db.$transaction(async (tx) => {
    // O colaborador precisa continuar na empresa do período (troca de empresa/exclusão em curso).
    if (!(await colaboradorSemMudanca(tx, c.id, { empresaId: p.empresaId }, "compartilhado"))) throw new ErroNegocio(MSG_COLABORADOR_MUDOU);
    const antes = await tx.apuracaoPonto.findUnique({ where: { periodoId_colaboradorId: { periodoId: p.id, colaboradorId: c.id } } });
    await tx.apuracaoPonto.upsert({
      where: { periodoId_colaboradorId: { periodoId: p.id, colaboradorId: c.id } },
      create: { periodoId: p.id, colaboradorId: c.id, ...valores, bancoSaldoMin: 0, origem: "MANUAL" },
      update: { ...valores, origem: "MANUAL" },
    });
    // Saldo do banco de horas = soma acumulada dos movimentos, em ordem de período.
    const cadeia = await tx.apuracaoPonto.findMany({
      where: { colaboradorId: c.id, periodo: { empresaId: p.empresaId } },
      select: { id: true, bancoMovimentoMin: true, bancoSaldoMin: true },
      orderBy: { periodo: { inicio: "asc" } },
    });
    let saldo = 0;
    for (const a of cadeia) {
      saldo += a.bancoMovimentoMin;
      if (a.bancoSaldoMin !== saldo) await tx.apuracaoPonto.update({ where: { id: a.id }, data: { bancoSaldoMin: saldo } });
    }
    await registrarAuditoria(
      { usuarioId: usuario.id, empresaId: p.empresaId, entidade: "ApuracaoPonto", entidadeId: `${p.id}:${c.id}`, acao: antes ? "ATUALIZAR" : "CRIAR", antes, depois: valores },
      tx,
    );
  });
  revalidar();
  return { ok: true as const, mensagem: `Apuração de ${c.nome} salva.` };
});

export const alterarStatusPeriodo = acao({ schema: schemaPeriodoStatus, perfis: [...EQUIPE] }, async (d, usuario) => {
  const p = await periodoDoUsuario(usuario, d.periodoId);
  if (p.fechado === d.fechar) return { ok: true as const, mensagem: d.fechar ? "Período já estava fechado." : "Período já estava aberto." };
  if (!d.fechar && usuario.perfil !== "ADMIN") throw new ErroNegocio("Somente o administrador reabre um período fechado.");
  await db.$transaction(async (tx) => {
    await tx.periodoApuracao.update({ where: { id: p.id }, data: { fechado: d.fechar } });
    await registrarAuditoria({ usuarioId: usuario.id, empresaId: p.empresaId, entidade: "PeriodoApuracao", entidadeId: p.id, acao: "STATUS", antes: { fechado: p.fechado }, depois: { fechado: d.fechar } }, tx);
  });
  revalidar();
  return { ok: true as const, mensagem: d.fechar ? "Período fechado. Os valores ficam bloqueados." : "Período reaberto." };
});
