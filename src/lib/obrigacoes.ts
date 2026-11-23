// Obrigações mensais/anuais do DP e cálculo de vencimento com feriados.
// Sem dependências de servidor: usado pelo seed, pelas páginas e (futuramente) pelo motor de alertas.
import type { AjusteFimDeSemana, RegraVencimento, TipoObrigacao } from "@/generated/prisma/enums";

export type ObrigacaoBase = {
  tipo: TipoObrigacao;
  descricao: string;
  regra: RegraVencimento;
  dia: number;
  mes: number | null;
  ajuste: AjusteFimDeSemana;
  sabadoDiaUtil: boolean;
};

/** Configuração padrão aplicada a toda empresa nova (editável por empresa). */
export const OBRIGACOES_PADRAO: ObrigacaoBase[] = [
  { tipo: "SALARIO_5_DIA_UTIL", descricao: "Pagamento de salários (5º dia útil)", regra: "DIA_UTIL", dia: 5, mes: null, ajuste: "NENHUM", sabadoDiaUtil: true },
  { tipo: "ESOCIAL_PERIODICOS", descricao: "eSocial — eventos periódicos (S-1200/S-1299)", regra: "DIA_FIXO", dia: 15, mes: null, ajuste: "ANTECIPAR", sabadoDiaUtil: false },
  { tipo: "FGTS_DIGITAL", descricao: "FGTS Digital — guia mensal", regra: "DIA_FIXO", dia: 20, mes: null, ajuste: "ANTECIPAR", sabadoDiaUtil: false },
  { tipo: "DCTFWEB_DARF", descricao: "DCTFWeb / DARF previdenciário", regra: "DIA_FIXO", dia: 20, mes: null, ajuste: "ANTECIPAR", sabadoDiaUtil: false },
  { tipo: "DECIMO_TERCEIRO_1", descricao: "13º salário — 1ª parcela", regra: "DATA_ANUAL", dia: 30, mes: 11, ajuste: "ANTECIPAR", sabadoDiaUtil: false },
  { tipo: "DECIMO_TERCEIRO_2", descricao: "13º salário — 2ª parcela", regra: "DATA_ANUAL", dia: 20, mes: 12, ajuste: "ANTECIPAR", sabadoDiaUtil: false },
];

export const ROTULO_TIPO_OBRIGACAO: Record<TipoObrigacao, string> = {
  FGTS_DIGITAL: "FGTS Digital",
  DCTFWEB_DARF: "DCTFWeb / DARF",
  ESOCIAL_PERIODICOS: "eSocial periódicos",
  SALARIO_5_DIA_UTIL: "Salários",
  DECIMO_TERCEIRO_1: "13º — 1ª parcela",
  DECIMO_TERCEIRO_2: "13º — 2ª parcela",
  PERSONALIZADA: "Personalizada",
};

export const ROTULO_AJUSTE: Record<AjusteFimDeSemana, string> = {
  ANTECIPAR: "Antecipa para o dia útil anterior",
  POSTERGAR: "Posterga para o próximo dia útil",
  NENHUM: "Sem ajuste",
};

export function descreverRegra(o: Pick<ObrigacaoBase, "regra" | "dia" | "mes" | "sabadoDiaUtil">): string {
  if (o.regra === "DIA_UTIL") return `${o.dia}º dia útil do mês seguinte${o.sabadoDiaUtil ? " (sábado conta)" : ""}`;
  if (o.regra === "DATA_ANUAL") return `Todo ano em ${String(o.dia).padStart(2, "0")}/${String(o.mes ?? 1).padStart(2, "0")}`;
  return `Dia ${o.dia} do mês seguinte à competência`;
}

// ───────────── Calendário ─────────────

const DIA = 86_400_000;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const utc = (a: number, m: number, d: number) => new Date(Date.UTC(a, m - 1, d));
const ultimoDia = (a: number, m: number) => new Date(Date.UTC(a, m, 0)).getUTCDate();

/** Conjunto de datas ISO (yyyy-mm-dd) que não são dia útil por feriado. */
export type Feriados = Set<string>;

export function criarFeriados(datas: Date[]): Feriados {
  return new Set(datas.map(iso));
}

export function eDiaUtil(data: Date, feriados: Feriados, sabadoDiaUtil = false): boolean {
  const dow = data.getUTCDay();
  if (dow === 0) return false;
  if (dow === 6 && !sabadoDiaUtil) return false;
  return !feriados.has(iso(data));
}

function ajustar(data: Date, ajuste: AjusteFimDeSemana, feriados: Feriados): Date {
  if (ajuste === "NENHUM") return data;
  let d = data;
  const passo = ajuste === "ANTECIPAR" ? -DIA : DIA;
  while (!eDiaUtil(d, feriados)) d = new Date(d.getTime() + passo);
  return d;
}

/** N-ésimo dia útil de um mês. */
export function enesimoDiaUtil(ano: number, mes: number, n: number, feriados: Feriados, sabadoDiaUtil: boolean): Date {
  let d = utc(ano, mes, 1);
  let conta = 0;
  for (;;) {
    if (eDiaUtil(d, feriados, sabadoDiaUtil)) conta++;
    if (conta === n) return d;
    d = new Date(d.getTime() + DIA);
  }
}

/**
 * Vencimento de uma obrigação para a competência (dia 1 do mês de referência).
 * - DIA_FIXO / DIA_UTIL vencem no mês seguinte à competência.
 * - DATA_ANUAL vence no ano da competência (só existe na competência do mês configurado ou anterior).
 */
export function calcularVencimento(o: ObrigacaoBase, competencia: Date, feriados: Feriados): Date {
  const ano = competencia.getUTCFullYear();
  const mes = competencia.getUTCMonth() + 1;

  if (o.regra === "DATA_ANUAL") {
    const m = o.mes ?? 12;
    return ajustar(utc(ano, m, Math.min(o.dia, ultimoDia(ano, m))), o.ajuste, feriados);
  }

  const proxAno = mes === 12 ? ano + 1 : ano;
  const proxMes = mes === 12 ? 1 : mes + 1;
  if (o.regra === "DIA_UTIL") return enesimoDiaUtil(proxAno, proxMes, o.dia, feriados, o.sabadoDiaUtil);
  return ajustar(utc(proxAno, proxMes, Math.min(o.dia, ultimoDia(proxAno, proxMes))), o.ajuste, feriados);
}

/**
 * Próximo vencimento a partir de hoje: procura na competência anterior (vencendo este mês)
 * e nas seguintes, devolvendo o primeiro que ainda não passou.
 */
export function proximoVencimento(o: ObrigacaoBase, hoje: Date, feriados: Feriados): { vencimento: Date; competencia: Date } {
  const base = utc(hoje.getUTCFullYear(), hoje.getUTCMonth() + 1, 1);
  for (let k = -1; k <= 13; k++) {
    const competencia = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + k, 1));
    const vencimento = calcularVencimento(o, competencia, feriados);
    if (o.regra === "DATA_ANUAL" && competencia.getUTCMonth() + 1 !== (o.mes ?? 12)) continue;
    if (vencimento >= hoje) return { vencimento, competencia };
  }
  // Inalcançável na prática; devolve a competência atual.
  return { vencimento: calcularVencimento(o, base, feriados), competencia: base };
}
