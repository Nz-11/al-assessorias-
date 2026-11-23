import "server-only";
import { db } from "@/lib/db";
import { hoje, somarDias } from "@/lib/datas";

/** Nº de alertas pendentes vencidos ou vencendo em até 3 dias, por empresa. */
export async function contarUrgentesPorEmpresa(empresaIds: string[]): Promise<Record<string, number>> {
  if (empresaIds.length === 0) return {};
  const grupos = await db.alerta.groupBy({
    by: ["empresaId"],
    where: {
      empresaId: { in: empresaIds },
      status: "PENDENTE",
      vencimento: { lte: somarDias(hoje(), 3) },
    },
    _count: { _all: true },
  });
  return Object.fromEntries(grupos.map((g) => [g.empresaId, g._count._all]));
}
