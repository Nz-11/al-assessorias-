import "server-only";
import { db } from "@/lib/db";
import { diasEntre, hoje, somarDias } from "@/lib/datas";
import { fimDoMes, inicioDoMes, mesIso, rotuloMes, somarMeses, type Mes } from "@/lib/periodo";
import { pendenciasDoColaborador } from "@/lib/documentos";
import { ROTULO_TIPO_AFASTAMENTO } from "@/lib/ferias";
import { STATUS_SOLICITACAO_ABERTOS } from "@/lib/solicitacoes";
import type { TipoAfastamento } from "@/generated/prisma/enums";

export const MAX_MESES_RELATORIO = 24;

/** Lista de meses entre `de` e `ate` (inclusive), limitada a 24. */
export function mesesEntre(de: Mes, ate: Mes): Mes[] {
  const lista: Mes[] = [];
  for (let m = de; m.ano * 12 + m.mes <= ate.ano * 12 + ate.mes && lista.length < MAX_MESES_RELATORIO; m = somarMeses(m, 1)) lista.push(m);
  return lista;
}

export type Relatorio = Awaited<ReturnType<typeof gerarRelatorio>>;

/** Indicadores do período para as empresas informadas. Tudo vem do banco; nada é estimado. */
export async function gerarRelatorio(empresaIds: string[], de: Mes, ate: Mes) {
  const meses = mesesEntre(de, ate);
  const inicio = inicioDoMes(meses[0]);
  const fim = fimDoMes(meses[meses.length - 1]);
  const dataHoje = hoje();
  const ref = fim < dataHoje ? fim : dataHoje;
  const emp = { empresaId: { in: empresaIds } };

  const [empresas, colaboradores, ferias, afastamentos, solicitacoes, documentos] = await Promise.all([
    db.empresa.findMany({ where: { id: { in: empresaIds } }, select: { id: true, nomeFantasia: true }, orderBy: { nomeFantasia: "asc" } }),
    db.colaborador.findMany({ where: emp, select: { id: true, empresaId: true, dataAdmissao: true, dataDesligamento: true, situacao: true } }),
    db.ferias.findMany({
      where: { ...emp, status: { not: "CANCELADA" }, inicio: { gte: inicio, lte: fim } },
      select: { empresaId: true, inicio: true, dias: true, diasAbono: true, emDobro: true, status: true },
    }),
    db.afastamento.findMany({
      where: { ...emp, inicio: { lte: fim }, OR: [{ retornoEfetivo: null }, { retornoEfetivo: { gte: inicio } }] },
      select: { empresaId: true, tipo: true, inicio: true, retornoEfetivo: true },
    }),
    db.solicitacao.findMany({
      where: { ...emp, OR: [{ criadoEm: { gte: inicio, lte: somarDias(fim, 1) } }, { status: { in: [...STATUS_SOLICITACAO_ABERTOS] } }] },
      select: { empresaId: true, tipo: true, status: true, criadoEm: true, atualizadoEm: true },
    }),
    db.documento.findMany({ where: emp, select: { colaboradorId: true, tipo: true, validade: true, criadoEm: true } }),
  ]);

  const ativoEm = (c: (typeof colaboradores)[number], data: Date) => c.dataAdmissao <= data && (!c.dataDesligamento || c.dataDesligamento > data);
  const noPeriodo = (d: Date | null) => !!d && d >= inicio && d <= fim;

  // Quadro de pessoal mês a mês
  const serie = meses.map((m) => {
    const i = inicioDoMes(m);
    const f = fimDoMes(m);
    return {
      mes: mesIso(m),
      rotulo: rotuloMes(m),
      headcount: colaboradores.filter((c) => ativoEm(c, f)).length,
      admissoes: colaboradores.filter((c) => c.dataAdmissao >= i && c.dataAdmissao <= f).length,
      desligamentos: colaboradores.filter((c) => c.dataDesligamento && c.dataDesligamento >= i && c.dataDesligamento <= f).length,
    };
  });
  const inicioHc = colaboradores.filter((c) => ativoEm(c, somarDias(inicio, -1))).length;
  const fimHc = colaboradores.filter((c) => ativoEm(c, fim)).length;
  const admissoes = colaboradores.filter((c) => noPeriodo(c.dataAdmissao)).length;
  const desligamentos = colaboradores.filter((c) => noPeriodo(c.dataDesligamento)).length;
  const medio = (inicioHc + fimHc) / 2;
  const rotatividade = medio > 0 ? (((admissoes + desligamentos) / 2) / medio) * 100 : null;

  const porEmpresa = empresas.map((e) => {
    const cs = colaboradores.filter((c) => c.empresaId === e.id);
    return {
      empresa: e.nomeFantasia,
      headcount: cs.filter((c) => ativoEm(c, fim)).length,
      admissoes: cs.filter((c) => noPeriodo(c.dataAdmissao)).length,
      desligamentos: cs.filter((c) => noPeriodo(c.dataDesligamento)).length,
    };
  });

  // Férias com início no período
  const feriasPeriodo = ferias.filter((f) => noPeriodo(f.inicio));
  const feriasResumo = {
    quantidade: feriasPeriodo.length,
    dias: feriasPeriodo.reduce((s, f) => s + f.dias, 0),
    diasAbono: feriasPeriodo.reduce((s, f) => s + f.diasAbono, 0),
    emDobro: feriasPeriodo.filter((f) => f.emDobro).length,
    concluidas: feriasPeriodo.filter((f) => f.status === "CONCLUIDA").length,
  };

  // Afastamentos: iniciados no período e dias afastados dentro do período
  const tipos = Object.keys(ROTULO_TIPO_AFASTAMENTO) as TipoAfastamento[];
  const afastPorTipo = tipos
    .map((t) => {
      const lista = afastamentos.filter((a) => a.tipo === t);
      const dias = lista.reduce((s, a) => {
        const ini = a.inicio > inicio ? a.inicio : inicio;
        const ultimo = a.retornoEfetivo ? somarDias(a.retornoEfetivo, -1) : ref;
        const f = ultimo < fim ? ultimo : fim;
        return s + Math.max(0, diasEntre(ini, f) + 1);
      }, 0);
      return { tipo: t, rotulo: ROTULO_TIPO_AFASTAMENTO[t], iniciados: lista.filter((a) => noPeriodo(a.inicio)).length, dias };
    })
    .filter((x) => x.iniciados > 0 || x.dias > 0);

  // Documentos pendentes (situação atual dos vínculos ativos)
  const ativosHoje = colaboradores.filter((c) => c.situacao !== "DESLIGADO");
  let comPendencia = 0;
  let itensPendentes = 0;
  for (const c of ativosHoje) {
    const p = pendenciasDoColaborador(documentos.filter((d) => d.colaboradorId === c.id), dataHoje);
    if (p.length) comPendencia++;
    itensPendentes += p.length;
  }
  const docsVencidos = documentos.filter((d) => d.validade && d.validade < dataHoje).length;

  // Solicitações
  const fimExclusivo = somarDias(fim, 1);
  const abertasNoPeriodo = solicitacoes.filter((s) => s.criadoEm >= inicio && s.criadoEm < fimExclusivo);
  const concluidas = abertasNoPeriodo.filter((s) => s.status === "CONCLUIDA");
  const tempoMedio = concluidas.length ? concluidas.reduce((s, c) => s + (c.atualizadoEm.getTime() - c.criadoEm.getTime()) / 86_400_000, 0) / concluidas.length : null;
  const porTipo = [...new Set(abertasNoPeriodo.map((s) => s.tipo))]
    .map((t) => ({ tipo: t, quantidade: abertasNoPeriodo.filter((s) => s.tipo === t).length }))
    .sort((a, b) => b.quantidade - a.quantidade);
  const solicResumo = {
    abertas: abertasNoPeriodo.length,
    concluidas: concluidas.length,
    rejeitadas: abertasNoPeriodo.filter((s) => s.status === "REJEITADA").length,
    emAbertoAgora: solicitacoes.filter((s) => (STATUS_SOLICITACAO_ABERTOS as readonly string[]).includes(s.status)).length,
    tempoMedioDias: tempoMedio,
    porTipo,
  };

  return {
    periodo: { de: mesIso(meses[0]), ate: mesIso(meses[meses.length - 1]), rotulo: meses.length === 1 ? rotuloMes(meses[0]) : `${rotuloMes(meses[0])} a ${rotuloMes(meses[meses.length - 1])}`, meses: meses.length },
    pessoal: { inicio: inicioHc, fim: fimHc, admissoes, desligamentos, rotatividade, serie, porEmpresa },
    ferias: feriasResumo,
    afastamentos: afastPorTipo,
    documentos: { ativos: ativosHoje.length, comPendencia, itensPendentes, vencidos: docsVencidos },
    solicitacoes: solicResumo,
  };
}

/** CSV (separador ;, compatível com Excel em português). */
export function relatorioCsv(r: Relatorio, escopo: string): string {
  const linhas: (string | number)[][] = [];
  const num = (n: number | null, casas = 1) => (n === null ? "" : n.toFixed(casas).replace(".", ","));
  linhas.push(["Relatório AL Assessorias"], ["Empresas", escopo], ["Período", r.periodo.rotulo], []);
  linhas.push(["Quadro de pessoal"], ["Colaboradores no início", r.pessoal.inicio], ["Colaboradores no fim", r.pessoal.fim], ["Admissões", r.pessoal.admissoes], ["Desligamentos", r.pessoal.desligamentos], ["Rotatividade (%)", num(r.pessoal.rotatividade)], []);
  linhas.push(["Mês", "Colaboradores no fim do mês", "Admissões", "Desligamentos"], ...r.pessoal.serie.map((s) => [s.rotulo, s.headcount, s.admissoes, s.desligamentos]), []);
  if (r.pessoal.porEmpresa.length > 1) linhas.push(["Empresa", "Colaboradores no fim", "Admissões", "Desligamentos"], ...r.pessoal.porEmpresa.map((e) => [e.empresa, e.headcount, e.admissoes, e.desligamentos]), []);
  linhas.push(["Férias com início no período"], ["Quantidade", r.ferias.quantidade], ["Dias de gozo", r.ferias.dias], ["Dias de abono", r.ferias.diasAbono], ["Em dobro", r.ferias.emDobro], []);
  linhas.push(["Afastamentos", "Iniciados no período", "Dias afastados no período"], ...r.afastamentos.map((a) => [a.rotulo, a.iniciados, a.dias]), []);
  linhas.push(["Documentos (situação atual)"], ["Vínculos ativos", r.documentos.ativos], ["Com pendência", r.documentos.comPendencia], ["Itens pendentes", r.documentos.itensPendentes], ["Documentos vencidos", r.documentos.vencidos], []);
  linhas.push(["Solicitações"], ["Abertas no período", r.solicitacoes.abertas], ["Concluídas (das abertas no período)", r.solicitacoes.concluidas], ["Rejeitadas", r.solicitacoes.rejeitadas], ["Em aberto agora", r.solicitacoes.emAbertoAgora], ["Tempo médio de conclusão (dias)", num(r.solicitacoes.tempoMedioDias)], []);
  linhas.push(["Tipo de solicitação", "Quantidade"], ...r.solicitacoes.porTipo.map((t) => [t.tipo, t.quantidade]));
  const campo = (v: string | number) => {
    let s = String(v);
    if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`; // evita fórmulas ao abrir no Excel
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return "\uFEFF" + linhas.map((l) => l.map(campo).join(";")).join("\r\n");
}
