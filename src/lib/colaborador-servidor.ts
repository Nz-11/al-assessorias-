import "server-only";
import type { db } from "@/lib/db";

type Tx = Pick<typeof db, "colaborador">;

/** Próxima matrícula numérica livre da empresa ("0001", "0002"...). */
export async function proximaMatricula(tx: Tx, empresaId: string): Promise<string> {
  const usadas = await tx.colaborador.findMany({ where: { empresaId, matricula: { not: null } }, select: { matricula: true } });
  const maior = usadas.reduce((m, c) => Math.max(m, /^\d+$/.test(c.matricula!) ? Number(c.matricula) : 0), 0);
  return String(maior + 1).padStart(4, "0");
}

/** Vínculo não desligado do CPF na empresa (regra: um vínculo ativo por CPF/empresa). */
export async function vinculoAtivoDoCpf(tx: Tx, empresaId: string, cpf: string, excetoId?: string) {
  return tx.colaborador.findFirst({
    where: { empresaId, cpf, situacao: { not: "DESLIGADO" }, NOT: excetoId ? { id: excetoId } : undefined },
    select: { id: true, nome: true, matricula: true },
  });
}

type TxAudit = Pick<typeof db, "auditLog">;

/**
 * Situação do colaborador antes da última mudança automática (férias/afastamento),
 * lida da auditoria. Usada para saber se ele estava em experiência ao retornar.
 */
export async function situacaoAntesDaUltimaMudanca(tx: TxAudit, colaboradorId: string): Promise<string | null> {
  const log = await tx.auditLog.findFirst({
    where: { entidade: "Colaborador", entidadeId: colaboradorId, acao: "STATUS" },
    orderBy: { criadoEm: "desc" },
    select: { antes: true },
  });
  const antes = log?.antes as { situacao?: string } | null;
  return antes?.situacao ?? null;
}
