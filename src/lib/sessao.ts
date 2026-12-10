import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import { colaboradorDoUsuario } from "@/lib/colaborador-acesso";
import type { Perfil } from "@/generated/prisma/enums";

export type UsuarioAtual = {
  id: string;
  nome: string;
  email: string;
  perfil: Perfil;
  /** Empresas vinculadas (ANALISTA/CLIENTE). Para ADMIN é vazio: o admin vê todas. COLABORADOR: sempre vazio. */
  empresaIds: string[];
  /** Somente no perfil COLABORADOR: o próprio cadastro. Nunca dá acesso à empresa inteira. */
  colaborador: { id: string; empresaId: string } | null;
};

/**
 * Lê a sessão e confirma no banco que o usuário existe e está ativo.
 * Perfil e vínculos vêm do banco (não do token), então mudanças valem na hora.
 */
export const obterUsuarioAtual = cache(async (): Promise<UsuarioAtual | null> => {
  const sessao = await auth();
  const id = sessao?.user?.id;
  if (!id) return null;

  const usuario = await db.usuario.findUnique({
    where: { id },
    select: {
      id: true,
      nome: true,
      email: true,
      perfil: true,
      ativo: true,
      empresas: { select: { empresaId: true } },
    },
  });
  if (!usuario || !usuario.ativo) return null;

  if (usuario.perfil === "COLABORADOR") {
    const colaborador = await colaboradorDoUsuario(usuario.id);
    if (!colaborador) return null;
    return { id: usuario.id, nome: usuario.nome, email: usuario.email, perfil: usuario.perfil, empresaIds: [], colaborador };
  }

  return {
    id: usuario.id,
    nome: usuario.nome,
    email: usuario.email,
    perfil: usuario.perfil,
    empresaIds: usuario.empresas.map((e) => e.empresaId),
    colaborador: null,
  };
});

export async function exigirUsuario(): Promise<UsuarioAtual> {
  const usuario = await obterUsuarioAtual();
  if (!usuario) redirect("/login");
  return usuario;
}

/** Usuário do perfil COLABORADOR, com o cadastro vinculado garantido. */
export async function exigirColaborador(): Promise<UsuarioAtual & { colaborador: { id: string; empresaId: string } }> {
  const usuario = await exigirPerfil("COLABORADOR");
  if (!usuario.colaborador) redirect("/acesso-negado");
  return usuario as UsuarioAtual & { colaborador: { id: string; empresaId: string } };
}

export async function exigirPerfil(...perfis: Perfil[]): Promise<UsuarioAtual> {
  const usuario = await exigirUsuario();
  if (!perfis.includes(usuario.perfil)) redirect("/acesso-negado");
  return usuario;
}

export function eEquipe(usuario: Pick<UsuarioAtual, "perfil">) {
  return usuario.perfil === "ADMIN" || usuario.perfil === "ANALISTA";
}
