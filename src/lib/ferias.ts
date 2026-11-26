// Regras de férias e afastamentos (sem dependências de servidor). Datas só-de-dia em UTC.
import type { StatusFerias, TipoAfastamento } from "@/generated/prisma/enums";
import type { Tom } from "@/components/status-badge";
import { somarDias } from "@/lib/datas";

export const STATUS_FERIAS = ["PROGRAMADA", "AVISADA", "PAGA", "EM_GOZO", "CONCLUIDA", "CANCELADA"] as const;
export const STATUS_FERIAS_ATIVOS = ["PROGRAMADA", "AVISADA", "PAGA", "EM_GOZO"] as const;

export const ROTULO_STATUS_FERIAS: Record<StatusFerias, string> = {
  PROGRAMADA: "Programada",
  AVISADA: "Aviso entregue",
  PAGA: "Paga",
  EM_GOZO: "Em gozo",
  CONCLUIDA: "Concluída",
  CANCELADA: "Cancelada",
};

export const TOM_STATUS_FERIAS: Record<StatusFerias, Tom> = {
  PROGRAMADA: "neutro",
  AVISADA: "info",
  PAGA: "info",
  EM_GOZO: "ok",
  CONCLUIDA: "neutro",
  CANCELADA: "neutro",
};

/** Próximo passo permitido a partir de cada status (fluxo linear). */
export const PROXIMO_STATUS_FERIAS: Partial<Record<StatusFerias, StatusFerias>> = {
  PROGRAMADA: "AVISADA",
  AVISADA: "PAGA",
  PAGA: "EM_GOZO",
  EM_GOZO: "CONCLUIDA",
};

export const ROTULO_ACAO_FERIAS: Partial<Record<StatusFerias, string>> = {
  AVISADA: "Registrar aviso entregue",
  PAGA: "Registrar pagamento",
  EM_GOZO: "Iniciar gozo",
  CONCLUIDA: "Registrar retorno",
};

export const TIPOS_AFASTAMENTO = ["ATESTADO", "INSS", "ACIDENTE_TRABALHO", "LICENCA_MATERNIDADE"] as const;

export const ROTULO_TIPO_AFASTAMENTO: Record<TipoAfastamento, string> = {
  ATESTADO: "Atestado médico",
  INSS: "Auxílio por incapacidade (INSS)",
  ACIDENTE_TRABALHO: "Acidente de trabalho",
  LICENCA_MATERNIDADE: "Licença-maternidade",
};

export function somarAnos(data: Date, anos: number): Date {
  const d = new Date(data);
  const dia = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCFullYear(d.getUTCFullYear() + anos);
  const ultimo = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(dia, ultimo));
  return d;
}

export type Periodo = { inicio: Date; fim: Date; limiteConcessivo: Date };

/** Períodos aquisitivos de 12 meses desde a admissão, até o que contém `ate`. */
export function periodosAquisitivos(admissao: Date, ate: Date): Periodo[] {
  const lista: Periodo[] = [];
  for (let k = 0; k < 80; k++) {
    const inicio = somarAnos(admissao, k);
    if (inicio > ate) break;
    const fim = somarDias(somarAnos(admissao, k + 1), -1);
    lista.push({ inicio, fim, limiteConcessivo: somarDias(somarAnos(admissao, k + 2), -1) });
  }
  return lista;
}

export type FeriasUsadas = { inicioPeriodo: Date; dias: number; diasAbono: number };

export type SaldoPeriodo = Periodo & { direito: number; usados: number; saldo: number };

/** Saldo de cada período concluído (12 meses completos até `hoje`). */
export function saldosPorPeriodo(admissao: Date, hoje: Date, ferias: FeriasUsadas[], direito = 30): SaldoPeriodo[] {
  return periodosAquisitivos(admissao, hoje)
    .filter((p) => p.fim < hoje)
    .map((p) => {
      const usados = ferias
        .filter((f) => f.inicioPeriodo.getTime() === p.inicio.getTime())
        .reduce((s, f) => s + f.dias + f.diasAbono, 0);
      return { ...p, direito, usados, saldo: Math.max(0, direito - usados) };
    });
}

export type ErroFerias = { campo: "inicio" | "dias" | "diasAbono"; mensagem: string };

/**
 * Valida uma programação de férias (CLT arts. 134, 143 e 145).
 * `outros` são os períodos já programados (não cancelados) do mesmo período aquisitivo.
 */
export function validarProgramacao(p: {
  periodo: Periodo;
  direito: number;
  inicio: Date;
  dias: number;
  diasAbono: number;
  outros: { dias: number; diasAbono: number }[];
  feriados: Set<string>;
}): ErroFerias | null {
  if (p.inicio <= p.periodo.fim) return { campo: "inicio", mensagem: "As férias só podem começar depois de completado o período aquisitivo." };
  if (p.dias < 5) return { campo: "dias", mensagem: "Cada período de férias tem no mínimo 5 dias." };
  if (p.diasAbono > Math.floor(p.direito / 3)) return { campo: "diasAbono", mensagem: `O abono é de no máximo 1/3 das férias (${Math.floor(p.direito / 3)} dias).` };
  if (p.diasAbono > 0 && p.outros.some((o) => o.diasAbono > 0)) return { campo: "diasAbono", mensagem: "O abono pecuniário já foi usado neste período aquisitivo." };
  const usados = p.outros.reduce((s, o) => s + o.dias + o.diasAbono, 0);
  const saldo = p.direito - usados;
  if (p.dias + p.diasAbono > saldo) return { campo: "dias", mensagem: `Saldo do período: ${saldo} dias.` };
  if (p.outros.length >= 3) return { campo: "dias", mensagem: "As férias podem ser divididas em no máximo 3 períodos." };
  const restante = saldo - p.dias - p.diasAbono;
  const temQuatorze = p.dias >= 14 || p.outros.some((o) => o.dias >= 14);
  if (!temQuatorze && (restante < 14 || p.outros.length === 2)) {
    return { campo: "dias", mensagem: "Um dos períodos precisa ter pelo menos 14 dias corridos." };
  }
  if (restante > 0 && restante < 5 && p.outros.length < 2) {
    return { campo: "dias", mensagem: `Sobrariam ${restante} dias, menos que o mínimo de 5 para outro período.` };
  }
  // Art. 134 §3º: não pode começar nos 2 dias que antecedem feriado ou o repouso semanal (domingo).
  for (const k of [1, 2]) {
    const d = somarDias(p.inicio, k);
    if (d.getUTCDay() === 0) return { campo: "inicio", mensagem: "Não pode começar nos 2 dias anteriores ao repouso semanal (sexta ou sábado)." };
    if (p.feriados.has(d.toISOString().slice(0, 10))) return { campo: "inicio", mensagem: "Não pode começar nos 2 dias anteriores a um feriado." };
  }
  return null;
}

/** Prazos legais derivados do início: aviso 30 dias antes (art. 135) e pagamento 2 dias antes (art. 145). */
export function prazosFerias(inicio: Date, dias: number, limiteConcessivo: Date) {
  const fim = somarDias(inicio, dias - 1);
  return {
    fim,
    dataLimiteAviso: somarDias(inicio, -30),
    dataLimitePagamento: somarDias(inicio, -2),
    emDobro: fim > limiteConcessivo,
  };
}
