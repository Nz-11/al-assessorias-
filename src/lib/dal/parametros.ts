import "server-only";
import { db } from "@/lib/db";

export type SalarioFamilia = { ano: number; cota: number; limiteRemuneracao: number; norma: string | null };

/** Parâmetros de salário-família do ano (null se não cadastrados). */
export async function salarioFamiliaDoAno(ano: number): Promise<SalarioFamilia | null> {
  const p = await db.parametroSalarioFamilia.findUnique({ where: { ano } });
  return p ? { ano: p.ano, cota: Number(p.cota), limiteRemuneracao: Number(p.limiteRemuneracao), norma: p.norma } : null;
}
