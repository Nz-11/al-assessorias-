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

// ───────────── Trava da linha do colaborador ─────────────
// Toda gravação ligada a um colaborador que lê empresaId/situação fora da transação deve, DENTRO
// da transação, travar a linha e conferir que nada mudou. A troca de empresa e a exclusão usam
// "exclusivo" (FOR UPDATE), que conflita com os outros dois modos: quem chegar depois espera o
// commit do outro e então vê o estado novo.
//   compartilhado (FOR SHARE)         → quem só cria/altera registros ligados (férias, ponto...)
//   alteracao     (FOR NO KEY UPDATE) → quem também altera a própria linha (situação, jornada...)
//   exclusivo     (FOR UPDATE)        → troca de empresa e exclusão

export type ModoTrava = "compartilhado" | "alteracao" | "exclusivo";
export type LinhaTravada = { empresaId: string; situacao: string };

type TxRaw = Pick<typeof db, "$queryRaw">;

/** Trava a linha até o fim da transação. null = o colaborador não existe mais. */
export async function travarColaborador(tx: TxRaw, id: string, modo: ModoTrava): Promise<LinhaTravada | null> {
  const linhas =
    modo === "exclusivo"
      ? await tx.$queryRaw<LinhaTravada[]>`SELECT "empresaId", "situacao"::text AS "situacao" FROM "Colaborador" WHERE "id" = ${id} FOR UPDATE`
      : modo === "alteracao"
        ? await tx.$queryRaw<LinhaTravada[]>`SELECT "empresaId", "situacao"::text AS "situacao" FROM "Colaborador" WHERE "id" = ${id} FOR NO KEY UPDATE`
        : await tx.$queryRaw<LinhaTravada[]>`SELECT "empresaId", "situacao"::text AS "situacao" FROM "Colaborador" WHERE "id" = ${id} FOR SHARE`;
  return linhas[0] ?? null;
}

export const MSG_COLABORADOR_MUDOU = "O cadastro do colaborador mudou durante a operação (troca de empresa, exclusão ou alteração de situação). Atualize a página e tente novamente.";

/**
 * Trava e confere empresa (e, se informada, situação) lidas antes da transação.
 * Devolve false quando mudaram: o chamador deve abortar a transação.
 */
export async function colaboradorSemMudanca(
  tx: TxRaw,
  id: string,
  esperado: { empresaId: string; situacao?: string },
  modo: Exclude<ModoTrava, "exclusivo">,
): Promise<boolean> {
  const linha = await travarColaborador(tx, id, modo);
  if (!linha || linha.empresaId !== esperado.empresaId) return false;
  return esperado.situacao === undefined || linha.situacao === esperado.situacao;
}
