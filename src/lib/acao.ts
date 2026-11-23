import "server-only";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import type { Perfil } from "@/generated/prisma/enums";
import { obterUsuarioAtual, type UsuarioAtual } from "@/lib/sessao";

export type Resultado<T = void> =
  | { ok: true; dados?: T; mensagem?: string }
  | { ok: false; erro: string; campos?: Record<string, string[]> };

/** Erro de regra de negócio: a mensagem é exibida ao usuário. */
export class ErroNegocio extends Error {}

/**
 * Envolve uma Server Action com: autenticação → perfil → validação Zod → execução.
 * A checagem de empresa e a auditoria ficam dentro de `fn`, pois dependem do registro.
 */
export function acao<S extends z.ZodType, T>(
  opcoes: { schema: S; perfis: Perfil[] },
  fn: (dados: z.infer<S>, usuario: UsuarioAtual) => Promise<T | Resultado<T>>,
) {
  return async (entrada: unknown): Promise<Resultado<T>> => {
    const usuario = await obterUsuarioAtual();
    if (!usuario) return { ok: false, erro: "Sessão expirada. Entre novamente." };
    if (!opcoes.perfis.includes(usuario.perfil)) return { ok: false, erro: "Você não tem permissão para esta ação." };

    const validado = opcoes.schema.safeParse(entrada);
    if (!validado.success) {
      return {
        ok: false,
        erro: "Verifique os campos destacados.",
        campos: z.flattenError(validado.error).fieldErrors as Record<string, string[]>,
      };
    }

    try {
      const r = await fn(validado.data, usuario);
      if (r && typeof r === "object" && "ok" in r) return r as Resultado<T>;
      return { ok: true, dados: r as T };
    } catch (e) {
      unstable_rethrow(e); // redirect()/notFound() do Next
      if (e instanceof ErroNegocio) return { ok: false, erro: e.message };
      console.error("[acao]", e);
      return { ok: false, erro: "Não foi possível concluir a operação. Tente novamente." };
    }
  };
}
