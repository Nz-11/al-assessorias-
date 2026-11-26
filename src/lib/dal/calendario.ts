import "server-only";
import { db } from "@/lib/db";
import type { Escopo } from "@/lib/escopo";
import { eEquipe, type UsuarioAtual } from "@/lib/sessao";
import { fimExperiencia, formatarCompetenciaDb, formatarMoeda, paraIso, somarDias } from "@/lib/datas";
import { comEmpresa, TODAS } from "@/lib/empresa-param";
import { criarFeriados } from "@/lib/obrigacoes";
import { fimDoMes, inicioDoMes, mesIso, type Mes } from "@/lib/periodo";
import { listarLancamentos } from "@/lib/dal/financeiro";
import { ordenarEventos, vencimentosNoMes, type EventoCalendario } from "@/lib/calendario";

const ROTULO_AFASTAMENTO: Record<string, string> = {
  INSS: "afastamento INSS",
  LICENCA_MATERNIDADE: "licença-maternidade",
  ATESTADO: "atestado",
  ACIDENTE_TRABALHO: "acidente de trabalho",
};

export type CalendarioDoMes = {
  eventos: EventoCalendario[];
  /** Fontes que não puderam ser lidas (ex.: tabela financeira ainda não criada). */
  avisos: string[];
};

/**
 * Eventos do mês para as empresas do escopo.
 * Todos os perfis veem obrigações e feriados; dados de pessoas e financeiros só a equipe (ADMIN/ANALISTA).
 */
export async function eventosDoMes(usuario: UsuarioAtual, escopo: Escopo, mes: Mes): Promise<CalendarioDoMes> {
  const ids = escopo.empresaIds;
  if (ids.length === 0) return { eventos: [], avisos: [] };

  const de = inicioDoMes(mes);
  const ate = fimDoMes(mes);
  const equipe = eEquipe(usuario);
  const selecionada = escopo.todas ? TODAS : escopo.empresaId;

  const empresas = await db.empresa.findMany({
    where: { id: { in: ids } },
    select: { id: true, nomeFantasia: true, corAba: true, uf: true, obrigacoes: { where: { ativa: true } } },
  });
  const porId = new Map(empresas.map((e) => [e.id, e]));
  const ufs = [...new Set(empresas.map((e) => e.uf))];
  const marca = (empresaId: string) => {
    const e = porId.get(empresaId);
    return e ? { nome: e.nomeFantasia, cor: e.corAba } : undefined;
  };

  // Feriados com folga antes/depois: o ajuste de vencimento olha dias vizinhos.
  const feriados = await db.feriado.findMany({
    where: { data: { gte: somarDias(de, -40), lte: somarDias(ate, 40) }, OR: [{ uf: null }, { uf: { in: ufs } }] },
    select: { id: true, data: true, nome: true, uf: true },
    orderBy: { data: "asc" },
  });

  const eventos: EventoCalendario[] = [];
  const avisos: string[] = [];

  for (const f of feriados) {
    if (f.data < de || f.data > ate) continue;
    eventos.push({ id: `feriado-${f.id}`, data: paraIso(f.data), categoria: "feriado", titulo: f.nome, detalhe: f.uf ? `Feriado estadual (${f.uf})` : "Feriado nacional" });
  }

  for (const e of empresas) {
    const daUf = criarFeriados(feriados.filter((f) => f.uf === null || f.uf === e.uf).map((f) => f.data));
    for (const o of e.obrigacoes) {
      for (const v of vencimentosNoMes(o, mes, daUf)) {
        eventos.push({
          id: `obrigacao-${o.id}-${paraIso(v.vencimento)}`,
          data: paraIso(v.vencimento),
          categoria: "obrigacao",
          titulo: o.descricao,
          detalhe: `Competência ${formatarCompetenciaDb(v.competencia)}`,
          empresa: { nome: e.nomeFantasia, cor: e.corAba },
          href: equipe ? comEmpresa(`/empresas/${e.id}`, e.id) : undefined,
        });
      }
    }
  }

  if (!equipe) return { eventos: ordenarEventos(eventos), avisos };

  const noMes = { gte: de, lte: ate };
  const [experiencia, afastamentos, ferias, rescisoes, alertas, lancamentos] = await Promise.all([
    db.colaborador.findMany({
      where: { empresaId: { in: ids }, situacao: "EXPERIENCIA" },
      select: { id: true, nome: true, empresaId: true, dataAdmissao: true, diasExperiencia1: true, diasExperiencia2: true },
    }),
    db.afastamento.findMany({
      where: { empresaId: { in: ids }, retornoEfetivo: null, retornoPrevisto: noMes },
      select: { id: true, empresaId: true, tipo: true, retornoPrevisto: true, colaborador: { select: { id: true, nome: true } } },
    }),
    db.ferias.findMany({
      where: { empresaId: { in: ids }, status: { not: "CANCELADA" }, OR: [{ inicio: noMes }, { dataLimitePagamento: noMes }] },
      select: { id: true, empresaId: true, inicio: true, dias: true, dataLimitePagamento: true, status: true, colaborador: { select: { id: true, nome: true } } },
    }),
    db.rescisao.findMany({
      where: { empresaId: { in: ids }, pagoEm: null, prazoPagamento: noMes },
      select: { id: true, empresaId: true, prazoPagamento: true, colaborador: { select: { id: true, nome: true } } },
    }),
    db.alerta.findMany({
      where: { empresaId: { in: ids }, status: "PENDENTE", vencimento: noMes },
      select: { id: true, empresaId: true, titulo: true, descricao: true, vencimento: true },
    }),
    listarLancamentos(ids, de, ate),
  ]);

  const linkColab = (id: string) => comEmpresa(`/colaboradores/${id}`, selecionada);

  for (const c of experiencia) {
    const { fim1, fim2 } = fimExperiencia(c.dataAdmissao, c.diasExperiencia1, c.diasExperiencia2);
    const fins: [Date | null, string][] = [
      [fim1, "Fim do 1º período de experiência"],
      [fim2, "Fim da prorrogação de experiência"],
    ];
    for (const [data, titulo] of fins) {
      if (!data || data < de || data > ate) continue;
      eventos.push({ id: `exp-${c.id}-${paraIso(data)}`, data: paraIso(data), categoria: "vencimento", titulo, detalhe: c.nome, empresa: marca(c.empresaId), href: linkColab(c.id) });
    }
  }

  for (const a of afastamentos) {
    eventos.push({
      id: `afast-${a.id}`,
      data: paraIso(a.retornoPrevisto),
      categoria: "evento",
      titulo: "Retorno previsto de afastamento",
      detalhe: `${a.colaborador.nome} · ${ROTULO_AFASTAMENTO[a.tipo] ?? "afastamento"}`,
      empresa: marca(a.empresaId),
      href: linkColab(a.colaborador.id),
    });
  }

  for (const f of ferias) {
    if (f.inicio >= de && f.inicio <= ate) {
      eventos.push({ id: `ferias-${f.id}`, data: paraIso(f.inicio), categoria: "evento", titulo: "Início de férias", detalhe: `${f.colaborador.nome} · ${f.dias} dias`, empresa: marca(f.empresaId), href: linkColab(f.colaborador.id) });
    }
    if (f.status !== "PAGA" && f.dataLimitePagamento >= de && f.dataLimitePagamento <= ate) {
      eventos.push({ id: `ferias-pg-${f.id}`, data: paraIso(f.dataLimitePagamento), categoria: "vencimento", titulo: "Pagamento de férias", detalhe: f.colaborador.nome, empresa: marca(f.empresaId), href: linkColab(f.colaborador.id) });
    }
  }

  for (const r of rescisoes) {
    eventos.push({ id: `resc-${r.id}`, data: paraIso(r.prazoPagamento), categoria: "vencimento", titulo: "Prazo de pagamento da rescisão", detalhe: r.colaborador.nome, empresa: marca(r.empresaId), href: linkColab(r.colaborador.id) });
  }

  for (const a of alertas) {
    eventos.push({ id: `alerta-${a.id}`, data: paraIso(a.vencimento), categoria: "vencimento", titulo: a.titulo, detalhe: a.descricao ?? undefined, empresa: marca(a.empresaId) });
  }

  if (lancamentos === null) {
    avisos.push("Os vencimentos financeiros aparecerão aqui depois que a migration do módulo financeiro for aplicada.");
  } else {
    const linkFin = comEmpresa("/financeiro", selecionada, { mes: mesIso(mes) });
    for (const l of lancamentos) {
      if (l.status !== "PENDENTE") continue;
      eventos.push({
        id: `fin-${l.id}`,
        data: paraIso(l.vencimento),
        categoria: "vencimento",
        titulo: `${l.tipo === "RECEITA" ? "A receber" : "A pagar"}: ${l.descricao}`,
        detalhe: formatarMoeda(l.valor),
        empresa: marca(l.empresaId),
        href: linkFin,
      });
    }
  }

  return { eventos: ordenarEventos(eventos), avisos };
}
