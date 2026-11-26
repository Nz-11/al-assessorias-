// Tipos e cálculos do Calendário (sem dependências de servidor).
import { calcularVencimento, type Feriados, type ObrigacaoBase } from "@/lib/obrigacoes";
import { fimDoMes, inicioDoMes, somarMeses, type Mes } from "@/lib/periodo";

export const CATEGORIAS_EVENTO = ["obrigacao", "vencimento", "evento", "feriado"] as const;
export type CategoriaEvento = (typeof CATEGORIAS_EVENTO)[number];

export const ROTULO_CATEGORIA_EVENTO: Record<CategoriaEvento, string> = {
  obrigacao: "Obrigações",
  vencimento: "Vencimentos",
  evento: "Eventos",
  feriado: "Feriados",
};

export const DESCRICAO_CATEGORIA_EVENTO: Record<CategoriaEvento, string> = {
  obrigacao: "Prazos legais e personalizados do DP de cada empresa",
  vencimento: "Experiência, pagamentos de férias e rescisões, alertas e lançamentos financeiros",
  evento: "Início de férias e retornos de afastamento",
  feriado: "Feriados nacionais e estaduais das empresas",
};

/** Evento já serializável (vai para o componente cliente). */
export type EventoCalendario = {
  id: string;
  data: string; // aaaa-mm-dd
  categoria: CategoriaEvento;
  titulo: string;
  detalhe?: string;
  empresa?: { nome: string; cor: string };
  href?: string;
};

const iso = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Datas de vencimento de uma obrigação que caem dentro do mês.
 * Varre as competências próximas (as mensais vencem no mês seguinte à competência;
 * as anuais, no mês configurado) e remove repetições.
 */
export function vencimentosNoMes(o: ObrigacaoBase, mes: Mes, feriados: Feriados): { vencimento: Date; competencia: Date }[] {
  const de = inicioDoMes(mes);
  const ate = fimDoMes(mes);
  const vistos = new Map<string, { vencimento: Date; competencia: Date }>();
  for (let k = -13; k <= 1; k++) {
    const c = somarMeses(mes, k);
    if (o.regra === "DATA_ANUAL" && c.mes !== (o.mes ?? 12)) continue;
    const competencia = inicioDoMes(c);
    const vencimento = calcularVencimento(o, competencia, feriados);
    if (vencimento >= de && vencimento <= ate && !vistos.has(iso(vencimento))) vistos.set(iso(vencimento), { vencimento, competencia });
  }
  return [...vistos.values()];
}

/** Ordena por data, depois categoria e título. */
export function ordenarEventos(eventos: EventoCalendario[]): EventoCalendario[] {
  const ordem = (c: CategoriaEvento) => CATEGORIAS_EVENTO.indexOf(c);
  return [...eventos].sort(
    (a, b) => a.data.localeCompare(b.data) || ordem(a.categoria) - ordem(b.categoria) || a.titulo.localeCompare(b.titulo, "pt-BR"),
  );
}
