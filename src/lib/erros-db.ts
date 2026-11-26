// Detecção de erros do banco que viram mensagens de negócio.

function texto(e: unknown): string {
  if (!e || typeof e !== "object") return String(e ?? "");
  const partes = [(e as { message?: string }).message, JSON.stringify((e as { meta?: unknown }).meta ?? {})];
  const causa = (e as { cause?: unknown }).cause;
  if (causa) partes.push(texto(causa));
  return partes.join(" ");
}

/** Valor de enum ainda não existe no banco (migration 20261124010000 não aplicada). */
export function enumAusenteNoBanco(e: unknown): boolean {
  return /invalid input value for enum/i.test(texto(e)) || /22P02/.test(texto(e));
}

/** Violação de índice único. */
export function unicoViolado(e: unknown): boolean {
  return typeof e === "object" && e !== null && "code" in e && (e as { code: string }).code === "P2002";
}

export const MSG_MIGRATION_ETAPAS =
  "Esta ação depende da migration 20261124010000_etapas_e_status, que ainda não foi aplicada no banco. Nada foi gravado.";
