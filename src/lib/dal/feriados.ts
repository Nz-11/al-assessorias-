import "server-only";
import { db } from "@/lib/db";
import { criarFeriados, type Feriados } from "@/lib/obrigacoes";

/** Feriados nacionais + estaduais da UF, num intervalo de datas. */
export async function feriadosDaUf(uf: string, de: Date, ate: Date): Promise<Feriados> {
  const lista = await db.feriado.findMany({
    where: { data: { gte: de, lte: ate }, OR: [{ uf: null }, { uf }] },
    select: { data: true },
  });
  return criarFeriados(lista.map((f) => f.data));
}
