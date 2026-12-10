// Rótulos, categorias e cálculos do Financeiro (sem dependências de servidor).
import type { StatusLancamento, TipoLancamento } from "@/generated/prisma/enums";
import type { Tom } from "@/components/status-badge";

export const TIPOS_LANCAMENTO = ["RECEITA", "DESPESA"] as const;
export const STATUS_LANCAMENTO = ["PENDENTE", "PAGO", "CANCELADO"] as const;

export const ROTULO_TIPO_LANCAMENTO: Record<TipoLancamento, string> = {
  RECEITA: "Receita",
  DESPESA: "Despesa",
};

export const CATEGORIAS: Record<TipoLancamento, readonly string[]> = {
  RECEITA: ["Honorários", "Serviços avulsos", "Reembolsos", "Outras receitas"],
  DESPESA: ["Folha e encargos", "Impostos e taxas", "Aluguel e estrutura", "Sistemas e tecnologia", "Serviços de terceiros", "Fornecedores", "Outras despesas"],
};

/** Status exibido: pendente com vencimento passado aparece como "Vencido". */
export type SituacaoLancamento = StatusLancamento | "VENCIDO";

export function situacaoLancamento(status: StatusLancamento, vencimento: Date, hoje: Date): SituacaoLancamento {
  if (status === "PENDENTE" && vencimento < hoje) return "VENCIDO";
  return status;
}

export const ROTULO_SITUACAO_LANCAMENTO: Record<SituacaoLancamento, string> = {
  PENDENTE: "Pendente",
  VENCIDO: "Vencido",
  PAGO: "Pago",
  CANCELADO: "Cancelado",
};

export const TOM_SITUACAO_LANCAMENTO: Record<SituacaoLancamento, Tom> = {
  PENDENTE: "atencao",
  VENCIDO: "critico",
  PAGO: "ok",
  CANCELADO: "neutro",
};

export type LancamentoResumo = {
  tipo: TipoLancamento;
  status: StatusLancamento;
  categoria: string;
  valor: number;
  vencimento: Date;
};

export type ResumoFinanceiro = {
  receitasPagas: number;
  despesasPagas: number;
  saldoRealizado: number;
  aReceber: number;
  aPagar: number;
  saldoPrevisto: number;
  vencidos: { quantidade: number; valor: number };
  porCategoria: { tipo: TipoLancamento; categoria: string; previsto: number; realizado: number }[];
};

/** Consolida os lançamentos de um período. Cancelados não entram em nenhum total. */
export function resumir(lancamentos: LancamentoResumo[], hoje: Date): ResumoFinanceiro {
  let receitasPagas = 0, despesasPagas = 0, aReceber = 0, aPagar = 0, qVenc = 0, vVenc = 0;
  const cat = new Map<string, { tipo: TipoLancamento; categoria: string; previsto: number; realizado: number }>();

  for (const l of lancamentos) {
    if (l.status === "CANCELADO") continue;
    const receita = l.tipo === "RECEITA";
    if (l.status === "PAGO") {
      if (receita) receitasPagas += l.valor;
      else despesasPagas += l.valor;
    } else {
      if (receita) aReceber += l.valor;
      else aPagar += l.valor;
      if (l.vencimento < hoje) {
        qVenc++;
        vVenc += l.valor;
      }
    }
    const chave = `${l.tipo}|${l.categoria}`;
    const c = cat.get(chave) ?? { tipo: l.tipo, categoria: l.categoria, previsto: 0, realizado: 0 };
    c.previsto += l.valor;
    if (l.status === "PAGO") c.realizado += l.valor;
    cat.set(chave, c);
  }

  const arred = (n: number) => Math.round(n * 100) / 100;
  return {
    receitasPagas: arred(receitasPagas),
    despesasPagas: arred(despesasPagas),
    saldoRealizado: arred(receitasPagas - despesasPagas),
    aReceber: arred(aReceber),
    aPagar: arred(aPagar),
    saldoPrevisto: arred(receitasPagas + aReceber - despesasPagas - aPagar),
    vencidos: { quantidade: qVenc, valor: arred(vVenc) },
    porCategoria: [...cat.values()]
      .map((c) => ({ ...c, previsto: arred(c.previsto), realizado: arred(c.realizado) }))
      .sort((a, b) => a.tipo.localeCompare(b.tipo) || b.previsto - a.previsto),
  };
}

/** Rótulo da situação considerando o tipo: receita paga aparece como "Recebido". */
export function rotuloSituacao(s: SituacaoLancamento, tipo: TipoLancamento): string {
  if (s === "PAGO" && tipo === "RECEITA") return "Recebido";
  return ROTULO_SITUACAO_LANCAMENTO[s];
}

export type LancamentoFluxo = { tipo: TipoLancamento; status: StatusLancamento; valor: number; vencimento: Date; pagamento: Date | null };

export type LinhaFluxo = {
  mes: string; // AAAA-MM
  entradas: number;
  saidas: number;
  saldo: number;
  acumulado: number;
  entradasPrevistas: number;
  saidasPrevistas: number;
  acumuladoPrevisto: number;
};

const chaveMes = (d: Date) => d.toISOString().slice(0, 7);

/**
 * Fluxo de caixa mensal. Realizado = pagos/recebidos pela data do pagamento.
 * Previsto = pendentes pelo vencimento (vencidos de meses anteriores entram no primeiro mês).
 * Cancelados não entram. `saldoAnterior` é o realizado acumulado antes do período.
 */
export function fluxoDeCaixa(lancamentos: LancamentoFluxo[], meses: string[], saldoAnterior: number): LinhaFluxo[] {
  const base = new Map(meses.map((m) => [m, { e: 0, s: 0, ep: 0, sp: 0 }]));
  const primeiro = meses[0];
  for (const l of lancamentos) {
    if (l.status === "CANCELADO") continue;
    if (l.status === "PAGO" && l.pagamento) {
      const b = base.get(chaveMes(l.pagamento));
      if (b && l.tipo === "RECEITA") b.e += l.valor;
      else if (b) b.s += l.valor;
    } else if (l.status === "PENDENTE") {
      const m = chaveMes(l.vencimento) < primeiro ? primeiro : chaveMes(l.vencimento);
      const b = base.get(m);
      if (b && l.tipo === "RECEITA") b.ep += l.valor;
      else if (b) b.sp += l.valor;
    }
  }
  let acumulado = saldoAnterior;
  let previsto = saldoAnterior;
  return meses.map((m) => {
    const b = base.get(m)!;
    acumulado += b.e - b.s;
    previsto += b.e - b.s + b.ep - b.sp;
    return {
      mes: m,
      entradas: arred(b.e),
      saidas: arred(b.s),
      saldo: arred(b.e - b.s),
      acumulado: arred(acumulado),
      entradasPrevistas: arred(b.ep),
      saidasPrevistas: arred(b.sp),
      acumuladoPrevisto: arred(previsto),
    };
  });
}

function arred(n: number) {
  return Math.round(n * 100) / 100;
}

/** Categorias disponíveis: padrão + próprias ativas da empresa. */
export function categoriasDisponiveis(tipo: TipoLancamento, proprias: { tipo: TipoLancamento; nome: string; ativa: boolean }[]): string[] {
  const extras = proprias.filter((c) => c.tipo === tipo && c.ativa).map((c) => c.nome);
  return [...new Set([...CATEGORIAS[tipo], ...extras])];
}
