import "server-only";
// Etapa de gravação da sincronização de alertas, separada do cálculo (alertas-geracao.ts) para
// rodar numa transação e ser testável sem banco.
import type { db } from "@/lib/db";
import type { TipoAlerta } from "@/generated/prisma/enums";

export type AlertaDesejado = {
  chave: string;
  tipo: TipoAlerta;
  titulo: string;
  descricao?: string;
  vencimento: Date;
  colaboradorId?: string;
  referenciaTipo?: string;
  referenciaId?: string;
};

export type AlertaExistente = {
  id: string;
  chave: string;
  status: string;
  titulo: string;
  descricao: string | null;
  vencimento: Date;
  tipo: string;
};

type TxAlertas = Pick<typeof db, "alerta" | "$queryRaw">;

/**
 * Grava a diferença entre os alertas desejados e os existentes, DENTRO de uma transação.
 * O cálculo foi feito antes, fora dela; por isso cada gravação confere o estado atual:
 *  - novos alertas de colaborador só são criados se ele ainda estiver nesta empresa. A linha fica
 *    travada (FOR SHARE) até o commit: uma troca de empresa ou exclusão em curso termina antes,
 *    e a que começar depois espera esta gravação;
 *  - atualizações e conclusões automáticas exigem que o alerta continue nesta empresa e PENDENTE
 *    (um alerta movido pela troca de empresa não é concluído pela empresa antiga).
 */
export async function gravarSincronizacao(
  tx: TxAlertas,
  empresaId: string,
  desejados: AlertaDesejado[],
  existentes: AlertaExistente[],
): Promise<{ criados: number; atualizados: number; resolvidos: number; descartados: number }> {
  const porChave = new Map(existentes.map((e) => [e.chave, e]));
  const chavesDesejadas = new Set(desejados.map((d) => d.chave));

  let novos = desejados.filter((d) => !porChave.has(d.chave));
  let descartados = 0;
  const ids = [...new Set(novos.flatMap((d) => (d.colaboradorId ? [d.colaboradorId] : [])))];
  if (ids.length) {
    const linhas = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "Colaborador" WHERE "id" = ANY(${ids}::text[]) AND "empresaId" = ${empresaId} ORDER BY "id" FOR SHARE`;
    const validos = new Set(linhas.map((l) => l.id));
    const antes = novos.length;
    novos = novos.filter((d) => !d.colaboradorId || validos.has(d.colaboradorId));
    descartados = antes - novos.length;
  }
  if (novos.length) {
    await tx.alerta.createMany({
      data: novos.map((d) => ({ ...d, empresaId, descricao: d.descricao ?? null })),
      skipDuplicates: true,
    });
  }

  let atualizados = 0;
  for (const d of desejados) {
    const e = porChave.get(d.chave);
    if (!e || e.status !== "PENDENTE") continue;
    if (e.titulo !== d.titulo || (e.descricao ?? undefined) !== d.descricao || e.vencimento.getTime() !== d.vencimento.getTime()) {
      const r = await tx.alerta.updateMany({
        where: { id: e.id, empresaId, status: "PENDENTE" },
        data: { titulo: d.titulo, descricao: d.descricao ?? null, vencimento: d.vencimento },
      });
      atualizados += r.count;
    }
  }

  let resolvidos = 0;
  const resolver = existentes.filter((e) => e.status === "PENDENTE" && e.tipo !== "OBRIGACAO" && !chavesDesejadas.has(e.chave));
  if (resolver.length) {
    const r = await tx.alerta.updateMany({
      where: { id: { in: resolver.map((e) => e.id) }, empresaId, status: "PENDENTE" },
      data: { status: "CONCLUIDO", concluidoEm: new Date(), concluidoPorId: null },
    });
    resolvidos = r.count;
  }
  return { criados: novos.length, atualizados, resolvidos, descartados };
}
