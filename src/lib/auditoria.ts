import "server-only";
import type { AcaoAuditoria, Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";

// Campos que nunca são gravados em claro no log.
const CAMPOS_SENSIVEIS = new Set(["senhaHash", "senha", "cpf", "rg", "cid", "pis"]);

function sanitizar(valor: unknown): Prisma.InputJsonValue | undefined {
  if (valor === undefined || valor === null) return undefined;
  return JSON.parse(
    JSON.stringify(valor, (chave, v) => (CAMPOS_SENSIVEIS.has(chave) && v ? "***" : v)),
  );
}

type Registro = {
  usuarioId?: string | null;
  empresaId?: string | null;
  entidade: string;
  entidadeId: string;
  acao: AcaoAuditoria;
  antes?: unknown;
  depois?: unknown;
};

type ClienteTx = Pick<typeof db, "auditLog">;

/** Grava uma entrada de auditoria. Aceita um cliente de transação para gravar junto com a alteração. */
export async function registrarAuditoria(r: Registro, tx: ClienteTx = db) {
  await tx.auditLog.create({
    data: {
      usuarioId: r.usuarioId ?? null,
      empresaId: r.empresaId ?? null,
      entidade: r.entidade,
      entidadeId: r.entidadeId,
      acao: r.acao,
      antes: sanitizar(r.antes),
      depois: sanitizar(r.depois),
    },
  });
}
