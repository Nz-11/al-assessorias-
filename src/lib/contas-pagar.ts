// Regras de Contas a pagar (notas de fornecedor). Sem dependências de servidor: usado também no cliente.
import type { Tom } from "@/components/status-badge";

export const CONDICOES = ["A_VISTA", "PARCELADO"] as const;
export const FORMAS = ["BOLETO", "PIX", "CARTAO"] as const;
export type Condicao = (typeof CONDICOES)[number];
export type Forma = (typeof FORMAS)[number];

export const ROTULO_CONDICAO: Record<Condicao, string> = { A_VISTA: "À vista", PARCELADO: "Parcelado" };
export const ROTULO_FORMA: Record<Forma, string> = { BOLETO: "Boleto", PIX: "Pix", CARTAO: "Cartão" };

export const MAX_PARCELAS = 48;
export const CATEGORIA_FORNECEDORES = "Fornecedores";
export const ORIGEM_NOTA_FORNECEDOR = "NOTA_FORNECEDOR";

/** Situação de uma parcela para exibição (a fonte é o lançamento financeiro). */
export type SituacaoParcela = "PAGA" | "VENCIDA" | "A_VENCER" | "CANCELADA";

export const ROTULO_SITUACAO_PARCELA: Record<SituacaoParcela, string> = { PAGA: "Paga", VENCIDA: "Vencida", A_VENCER: "A vencer", CANCELADA: "Cancelada" };
export const TOM_SITUACAO_PARCELA: Record<SituacaoParcela, Tom> = { PAGA: "ok", VENCIDA: "critico", A_VENCER: "info", CANCELADA: "neutro" };

export function situacaoParcela(status: "PENDENTE" | "PAGO" | "CANCELADO", vencimento: Date, hoje: Date): SituacaoParcela {
  if (status === "PAGO") return "PAGA";
  if (status === "CANCELADO") return "CANCELADA";
  return vencimento < hoje ? "VENCIDA" : "A_VENCER";
}

/** Data ISO (aaaa-mm-dd) somando meses e preservando o dia (limitado ao último dia do mês). */
export function somarMesesIso(iso: string, meses: number): string {
  const [a, m, d] = iso.split("-").map(Number);
  const alvo = new Date(Date.UTC(a, m - 1 + meses, 1));
  const ultimo = new Date(Date.UTC(alvo.getUTCFullYear(), alvo.getUTCMonth() + 1, 0)).getUTCDate();
  alvo.setUTCDate(Math.min(d, ultimo));
  return alvo.toISOString().slice(0, 10);
}

/**
 * Divide o total em `n` parcelas mensais a partir do 1º vencimento. Valores em centavos;
 * a diferença de arredondamento fica na primeira parcela.
 */
export function gerarParcelas(totalCentavos: number, n: number, primeiroVencimento: string): { vencimento: string; centavos: number }[] {
  if (!Number.isInteger(totalCentavos) || totalCentavos <= 0 || !Number.isInteger(n) || n < 1) return [];
  const base = Math.floor(totalCentavos / n);
  const resto = totalCentavos - base * n;
  return Array.from({ length: n }, (_, i) => ({ vencimento: somarMesesIso(primeiroVencimento, i), centavos: base + (i === 0 ? resto : 0) }));
}

/** Reais (número) → centavos inteiros, sem erro de ponto flutuante. */
export const paraCentavos = (reais: number) => Math.round(reais * 100);

/** Centavos → texto editável "1234,56". */
export const centavosParaTexto = (c: number) => (c / 100).toFixed(2).replace(".", ",");
