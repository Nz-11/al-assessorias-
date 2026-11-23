import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import type { Perfil } from "@/generated/prisma/enums";

export type UsuarioAtual = {
  id: string;
  nome: string;
  email: string;
  perfil: Perfil;
  /** Empresas vinculadas (ANALISTA/CLIENTE). Para ADMIN é vazio: o admin vê todas. */
  empresaIds: string[];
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

  return {
    id: usuario.id,
    nome: usuario.nome,
    email: usuario.email,
    perfil: usuario.perfil,
    empresaIds: usuario.empresas.map((e) => e.empresaId),
  };
});

export async function exigirUsuario(): Promise<UsuarioAtual> {
  const usuario = await obterUsuarioAtual();
  if (!usuario) redirect("/login");
  return usuario;
}

export async function exigirPerfil(...perfis: Perfil[]): Promise<UsuarioAtual> {
  const usuario = await exigirUsuario();
  if (!perfis.includes(usuario.perfil)) redirect("/acesso-negado");
  return usuario;
}

export function eEquipe(usuario: Pick<UsuarioAtual, "perfil">) {
  return usuario.perfil === "ADMIN" || usuario.perfil === "ANALISTA";
}
