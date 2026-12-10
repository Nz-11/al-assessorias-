import "server-only";
// Vínculo do perfil COLABORADOR (usado no login e na sessão; sem depender de "@/auth").
import { db } from "@/lib/db";

/**
 * Cadastro vinculado a um usuário COLABORADOR. null quando não há vínculo ou o vínculo
 * foi desligado: nesses casos o acesso deixa de valer.
 */
export async function colaboradorDoUsuario(usuarioId: string): Promise<{ id: string; empresaId: string } | null> {
  const v = await db.usuarioColaborador.findUnique({
    where: { usuarioId },
    select: { colaborador: { select: { id: true, empresaId: true, situacao: true } } },
  });
  if (!v || v.colaborador.situacao === "DESLIGADO") return null;
  return { id: v.colaborador.id, empresaId: v.colaborador.empresaId };
}
