import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { db } from "@/lib/db";
import type { UsuarioAtual } from "@/lib/sessao";
import { COOKIE_EMPRESA, TODAS } from "@/lib/empresa-param";

export type EmpresaAba = { id: string; nomeFantasia: string; corAba: string };

/** Empresas que o usuário pode ver (ADMIN: todas as ativas). */
export const empresasPermitidas = cache(async (usuario: UsuarioAtual): Promise<EmpresaAba[]> => {
  return db.empresa.findMany({
    where: usuario.perfil === "ADMIN" ? { ativa: true } : { ativa: true, id: { in: usuario.empresaIds } },
    select: { id: true, nomeFantasia: true, corAba: true },
    orderBy: { nomeFantasia: "asc" },
  });
});

export type Escopo = {
  /** Empresa selecionada, ou null quando "Todas as empresas". */
  empresaId: string | null;
  /** IDs efetivamente consultáveis nesta requisição. */
  empresaIds: string[];
  todas: boolean;
  empresas: EmpresaAba[];
};

/**
 * Resolve a empresa selecionada (?empresa= tem prioridade; depois o cookie)
 * e devolve o filtro já limitado às permissões do usuário.
 */
export async function resolverEscopo(usuario: UsuarioAtual, empresaParam?: string | string[]): Promise<Escopo> {
  const empresas = await empresasPermitidas(usuario);
  const ids = empresas.map((e) => e.id);

  let pedido = Array.isArray(empresaParam) ? empresaParam[0] : empresaParam;
  if (!pedido) pedido = (await cookies()).get(COOKIE_EMPRESA)?.value;

  if (pedido && pedido !== TODAS && ids.includes(pedido)) {
    return { empresaId: pedido, empresaIds: [pedido], todas: false, empresas };
  }
  if (ids.length === 1) {
    return { empresaId: ids[0], empresaIds: ids, todas: false, empresas };
  }
  return { empresaId: null, empresaIds: ids, todas: true, empresas };
}

/** Filtro Prisma por empresa para entidades com empresaId. */
export function whereEmpresa(escopo: Escopo) {
  return { empresaId: { in: escopo.empresaIds } };
}

/** Garante que o usuário pode operar na empresa informada (usar em toda mutação). */
export async function podeAcessarEmpresa(usuario: UsuarioAtual, empresaId: string): Promise<boolean> {
  if (usuario.perfil === "ADMIN") return true;
  if (usuario.perfil === "COLABORADOR") return false; // só os próprios dados, nunca a empresa
  return usuario.empresaIds.includes(empresaId);
}

/**
 * Solicitação visível ao usuário. COLABORADOR: só as que ele mesmo abriu, na empresa do vínculo.
 * Demais perfis: pela empresa.
 */
export async function podeVerSolicitacao(usuario: UsuarioAtual, s: { empresaId: string; solicitanteId: string }): Promise<boolean> {
  if (usuario.perfil === "COLABORADOR") return !!usuario.colaborador && s.solicitanteId === usuario.id && s.empresaId === usuario.colaborador.empresaId;
  return podeAcessarEmpresa(usuario, s.empresaId);
}

/** Nome da empresa selecionada ou "Todas as empresas". */
export function nomeDoEscopo(escopo: Escopo): string {
  if (escopo.todas) return escopo.empresas.length ? "Todas as empresas" : "Nenhuma empresa vinculada";
  return escopo.empresas.find((e) => e.id === escopo.empresaId)?.nomeFantasia ?? "—";
}
