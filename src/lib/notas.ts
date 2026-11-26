// Regras do controle de notas fiscais (sem dependências de servidor).
// Apenas registro e acompanhamento: não há emissão nem transmissão à SEFAZ.
import type { SituacaoNotaFiscal, TipoNotaFiscal } from "@/generated/prisma/enums";
import type { Tom } from "@/components/status-badge";
import { cnpjValido, cpfValido, soDigitos } from "@/lib/validacao/documentos";

export const TIPOS_NOTA = ["ENTRADA", "SAIDA"] as const;
export const MODELOS_NOTA = ["NF-e", "NFS-e", "NFC-e", "CT-e", "Outro"] as const;

export const ROTULO_TIPO_NOTA: Record<TipoNotaFiscal, string> = { ENTRADA: "Recebida (entrada)", SAIDA: "Emitida (saída)" };
export const ROTULO_PARTE: Record<TipoNotaFiscal, string> = { ENTRADA: "Fornecedor", SAIDA: "Cliente" };
export const ROTULO_SITUACAO_NOTA: Record<SituacaoNotaFiscal, string> = { ATIVA: "Ativa", CANCELADA: "Cancelada" };

/** Situação financeira derivada dos lançamentos vinculados. */
export type SituacaoFinanceiraNota = "SEM_LANCAMENTO" | "PENDENTE" | "VENCIDA" | "PARCIAL" | "QUITADA" | "CANCELADA";

export const ROTULO_FIN_NOTA: Record<SituacaoFinanceiraNota, string> = {
  SEM_LANCAMENTO: "Sem lançamento",
  PENDENTE: "Pendente",
  VENCIDA: "Vencida",
  PARCIAL: "Lançada parcialmente",
  QUITADA: "Quitada",
  CANCELADA: "Cancelada",
};
export const TOM_FIN_NOTA: Record<SituacaoFinanceiraNota, Tom> = {
  SEM_LANCAMENTO: "neutro",
  PENDENTE: "atencao",
  VENCIDA: "critico",
  PARCIAL: "atencao",
  QUITADA: "ok",
  CANCELADA: "neutro",
};

export function situacaoFinanceira(
  nota: { situacao: SituacaoNotaFiscal; valorTotal: number },
  lancamentos: { status: "PENDENTE" | "PAGO" | "CANCELADO"; valor: number; vencimento: Date }[],
  hoje: Date,
): SituacaoFinanceiraNota {
  if (nota.situacao === "CANCELADA") return "CANCELADA";
  const ativos = lancamentos.filter((l) => l.status !== "CANCELADO");
  if (ativos.length === 0) return "SEM_LANCAMENTO";
  const pendentes = ativos.filter((l) => l.status === "PENDENTE");
  if (pendentes.some((l) => l.vencimento < hoje)) return "VENCIDA";
  if (pendentes.length > 0) return "PENDENTE";
  const total = Math.round(ativos.reduce((s, l) => s + l.valor, 0) * 100);
  return total >= Math.round(nota.valorTotal * 100) ? "QUITADA" : "PARCIAL";
}

export function documentoValido(v: string): boolean {
  const d = soDigitos(v);
  return d.length === 14 ? cnpjValido(d) : d.length === 11 ? cpfValido(d) : false;
}

export function formatarDocumento(v: string): string {
  const d = soDigitos(v);
  if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
  if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4");
  return v;
}

/** Chave de acesso (44 dígitos) com dígito verificador módulo 11. */
export function chaveAcessoValida(chave: string): boolean {
  const c = soDigitos(chave);
  if (c.length !== 44) return false;
  let soma = 0;
  let peso = 2;
  for (let i = 42; i >= 0; i--) {
    soma += Number(c[i]) * peso;
    peso = peso === 9 ? 2 : peso + 1;
  }
  const resto = soma % 11;
  const dv = resto < 2 ? 0 : 11 - resto;
  return dv === Number(c[43]);
}

/** Dados embutidos na chave: CNPJ do emitente, modelo, série e número. */
export function partesDaChave(chave: string) {
  const c = soDigitos(chave);
  return { cnpjEmitente: c.slice(6, 20), modelo: c.slice(20, 22), serie: String(Number(c.slice(22, 25))), numero: String(Number(c.slice(25, 34))) };
}

/** Confere a chave com os dados digitados. Devolve a primeira divergência encontrada. */
export function conferirChave(chave: string, d: { cnpjEmitente: string; serie: string; numero: string }): string | null {
  const p = partesDaChave(chave);
  const emit = soDigitos(d.cnpjEmitente);
  if (emit.length === 14 && p.cnpjEmitente !== emit) return "A chave de acesso pertence a outro CNPJ emitente.";
  if (String(Number(soDigitos(d.numero) || "0")) !== p.numero) return "O número da nota não confere com a chave de acesso.";
  if (d.serie && String(Number(soDigitos(d.serie) || "0")) !== p.serie) return "A série não confere com a chave de acesso.";
  return null;
}
