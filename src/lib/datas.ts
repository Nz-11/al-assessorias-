import { TZDate } from "@date-fns/tz";
import { format, startOfMonth } from "date-fns";
import { ptBR } from "date-fns/locale";

export const FUSO = "America/Sao_Paulo";

/** "Agora" no fuso de São Paulo. */
export function agora(): TZDate {
  return TZDate.tz(FUSO);
}

/** Competência atual (dia 1 do mês corrente em São Paulo). */
export function competenciaAtual(): Date {
  return startOfMonth(agora());
}

/** "Novembro/2026" */
export function formatarCompetencia(data: Date): string {
  const texto = format(data, "MMMM/yyyy", { locale: ptBR });
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

/**
 * Datas só-de-dia (@db.Date) chegam como UTC meia-noite; formatamos em UTC
 * para não "voltar um dia" ao converter para -03:00.
 */
export function formatarData(data: Date | null | undefined): string {
  if (!data) return "—";
  const d = new Date(data);
  const dia = String(d.getUTCDate()).padStart(2, "0");
  const mes = String(d.getUTCMonth() + 1).padStart(2, "0");
  return `${dia}/${mes}/${d.getUTCFullYear()}`;
}

/** Data e hora (timestamps) no fuso de São Paulo: dd/mm/aaaa hh:mm */
export function formatarDataHora(data: Date | null | undefined): string {
  if (!data) return "—";
  return format(new TZDate(data, FUSO), "dd/MM/yyyy HH:mm", { locale: ptBR });
}

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

export function formatarMoeda(valor: number | string | { toString(): string } | null | undefined): string {
  if (valor === null || valor === undefined) return "—";
  return brl.format(Number(valor.toString()));
}

/**
 * "Hoje" como data só-de-dia (UTC meia-noite do dia corrente em São Paulo),
 * no mesmo formato em que o Prisma devolve colunas @db.Date. Use para comparar prazos.
 */
export function hoje(): Date {
  const a = agora();
  return new Date(Date.UTC(a.getFullYear(), a.getMonth(), a.getDate()));
}

export function somarDias(data: Date, dias: number): Date {
  const d = new Date(data);
  d.setUTCDate(d.getUTCDate() + dias);
  return d;
}

/** Date (@db.Date) → "aaaa-mm-dd" para <input type="date">. */
export function paraIso(data: Date | null | undefined): string {
  if (!data) return "";
  return new Date(data).toISOString().slice(0, 10);
}

/** "aaaa-mm-dd" → Date em UTC meia-noite (formato das colunas @db.Date). */
export function deIso(valor: string): Date {
  const [a, m, d] = valor.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, d));
}

/** Diferença em dias inteiros entre duas datas só-de-dia (b − a). */
export function diasEntre(a: Date, b: Date): number {
  return Math.round((new Date(b).getTime() - new Date(a).getTime()) / 86_400_000);
}

/** Idade em anos completos numa data de referência. */
export function idade(nascimento: Date, ref: Date = hoje()): number {
  const n = new Date(nascimento);
  let anos = ref.getUTCFullYear() - n.getUTCFullYear();
  const antes =
    ref.getUTCMonth() < n.getUTCMonth() || (ref.getUTCMonth() === n.getUTCMonth() && ref.getUTCDate() < n.getUTCDate());
  if (antes) anos--;
  return anos;
}

/** Fim do 1º e do 2º período do contrato de experiência (o dia da admissão conta como 1º dia). */
export function fimExperiencia(admissao: Date, dias1: number, dias2: number) {
  const fim1 = somarDias(admissao, dias1 - 1);
  return { fim1, fim2: dias2 > 0 ? somarDias(fim1, dias2) : null };
}

/** Competência vinda do banco (@db.Date, UTC meia-noite) → "Novembro/2026", sem depender do fuso do servidor. */
export function formatarCompetenciaDb(data: Date): string {
  const d = new Date(data);
  return formatarCompetencia(new Date(d.getUTCFullYear(), d.getUTCMonth(), 15));
}

/** Competência atual no formato do banco (UTC meia-noite do dia 1). */
export function competenciaAtualDb(): Date {
  const a = agora();
  return new Date(Date.UTC(a.getFullYear(), a.getMonth(), 1));
}
