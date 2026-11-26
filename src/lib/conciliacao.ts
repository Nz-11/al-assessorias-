// Regras de conciliação bancária (sem dependências de servidor).
// Critérios transparentes; nenhuma correspondência é gravada sem confirmação do usuário.
import type { Tom } from "@/components/status-badge";
import { formatarMoeda } from "@/lib/datas";

export const CRITERIOS = {
  /** Diferença máxima de dias para sugerir correspondência exata. */
  toleranciaDias: 3,
  /** Janela para apontar "divergência de data" (mesmo valor, data mais distante). */
  janelaDias: 10,
  /** Diferença relativa máxima para apontar "divergência de valor". */
  toleranciaValor: 0.1,
} as const;

export const DESCRICAO_CRITERIOS = [
  `Correspondência sugerida: mesmo sentido (crédito = receita, débito = despesa), mesmo valor e até ${CRITERIOS.toleranciaDias} dias de diferença entre a data do extrato e a data do lançamento (pagamento, ou vencimento se ainda pendente).`,
  "A sugestão só é oferecida quando é única dos dois lados: um único lançamento para a movimentação e uma única movimentação para o lançamento. Com mais de uma possibilidade, a escolha é manual.",
  `Divergência de data: mesmo valor, mas a diferença de datas fica entre ${CRITERIOS.toleranciaDias + 1} e ${CRITERIOS.janelaDias} dias.`,
  `Divergência de valor: datas próximas (até ${CRITERIOS.toleranciaDias} dias), mas valores diferentes em até ${CRITERIOS.toleranciaValor * 100}%.`,
  "Nenhuma conciliação altera o valor do lançamento. Registrar o pagamento ou vincular a conta só acontece se marcado na confirmação.",
];

export type MovimentoConc = { id: string; data: string; valorCentavos: number };
export type LancamentoConc = { id: string; tipo: "RECEITA" | "DESPESA"; valorCentavos: number; dataRef: string; descricao: string };

export type ClasseMovimento = "SUGESTAO" | "AMBIGUA" | "DIVERGENCIA_DATA" | "DIVERGENCIA_VALOR" | "SEM_LANCAMENTO";

export type Candidato = { lancamentoId: string; diferencaCentavos: number; diferencaDias: number; criterio: string };
export type ResultadoMovimento = { movimentoId: string; classe: ClasseMovimento; candidatos: Candidato[] };

export const ROTULO_CLASSE: Record<ClasseMovimento | "CONCILIADA" | "CONCILIADA_DIFERENCA" | "IGNORADA" | "SEM_MOVIMENTACAO", string> = {
  CONCILIADA: "Conciliado",
  CONCILIADA_DIFERENCA: "Conciliado com diferença",
  SUGESTAO: "Pendente · sugestão única",
  AMBIGUA: "Pendente · mais de uma possibilidade",
  DIVERGENCIA_DATA: "Divergência de data",
  DIVERGENCIA_VALOR: "Divergência de valor",
  SEM_LANCAMENTO: "Sem lançamento correspondente",
  IGNORADA: "Ignorada",
  SEM_MOVIMENTACAO: "Lançamento sem movimentação",
};

export const TOM_CLASSE: Record<keyof typeof ROTULO_CLASSE, Tom> = {
  CONCILIADA: "ok",
  CONCILIADA_DIFERENCA: "atencao",
  SUGESTAO: "info",
  AMBIGUA: "atencao",
  DIVERGENCIA_DATA: "atencao",
  DIVERGENCIA_VALOR: "atencao",
  SEM_LANCAMENTO: "critico",
  IGNORADA: "neutro",
  SEM_MOVIMENTACAO: "critico",
};

export function diasEntreIso(a: string, b: string): number {
  return Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86_400_000);
}

/** Valor do lançamento com o sinal do extrato: receita = crédito (+), despesa = débito (−). */
export function valorComSinal(l: Pick<LancamentoConc, "tipo" | "valorCentavos">): number {
  return l.tipo === "RECEITA" ? l.valorCentavos : -l.valorCentavos;
}

function descreverCriterio(dif: number, dias: number): string {
  const partes = [dif === 0 ? "mesmo valor" : `diferença de ${formatarMoeda(dif / 100)}`];
  partes.push(dias === 0 ? "mesma data" : `${Math.abs(dias)} dia(s) de diferença`);
  return partes.join(", ");
}

/**
 * Classifica movimentações pendentes frente aos lançamentos ainda não conciliados.
 * Puro e determinístico: mesma entrada, mesma saída.
 */
export function classificar(movimentos: MovimentoConc[], lancamentos: LancamentoConc[]): ResultadoMovimento[] {
  const exatosDoLancamento = new Map<string, number>();
  const analise = movimentos.map((m) => {
    const exatos: Candidato[] = [];
    const porData: Candidato[] = [];
    const porValor: Candidato[] = [];
    for (const l of lancamentos) {
      const v = valorComSinal(l);
      if (Math.sign(v) !== Math.sign(m.valorCentavos)) continue;
      const dias = diasEntreIso(l.dataRef, m.data);
      const dif = m.valorCentavos - v;
      const c = { lancamentoId: l.id, diferencaCentavos: dif, diferencaDias: dias, criterio: descreverCriterio(dif, dias) };
      if (dif === 0 && Math.abs(dias) <= CRITERIOS.toleranciaDias) exatos.push(c);
      else if (dif === 0 && Math.abs(dias) <= CRITERIOS.janelaDias) porData.push(c);
      else if (dif !== 0 && Math.abs(dias) <= CRITERIOS.toleranciaDias && Math.abs(dif) <= Math.abs(v) * CRITERIOS.toleranciaValor) porValor.push(c);
    }
    for (const c of exatos) exatosDoLancamento.set(c.lancamentoId, (exatosDoLancamento.get(c.lancamentoId) ?? 0) + 1);
    const ordena = (a: Candidato, b: Candidato) => Math.abs(a.diferencaDias) - Math.abs(b.diferencaDias) || Math.abs(a.diferencaCentavos) - Math.abs(b.diferencaCentavos);
    return { m, exatos: exatos.sort(ordena), porData: porData.sort(ordena), porValor: porValor.sort(ordena) };
  });

  return analise.map(({ m, exatos, porData, porValor }) => {
    if (exatos.length === 1 && exatosDoLancamento.get(exatos[0].lancamentoId) === 1) {
      return { movimentoId: m.id, classe: "SUGESTAO", candidatos: [{ ...exatos[0], criterio: `${exatos[0].criterio}; correspondência única` }] };
    }
    if (exatos.length > 0) return { movimentoId: m.id, classe: "AMBIGUA", candidatos: exatos };
    if (porData.length > 0) return { movimentoId: m.id, classe: "DIVERGENCIA_DATA", candidatos: porData };
    if (porValor.length > 0) return { movimentoId: m.id, classe: "DIVERGENCIA_VALOR", candidatos: porValor };
    return { movimentoId: m.id, classe: "SEM_LANCAMENTO", candidatos: [] };
  });
}
