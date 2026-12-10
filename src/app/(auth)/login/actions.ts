"use server";

import { AuthError } from "next-auth";
import { signIn, signOut } from "@/auth";
import { schemaLogin } from "@/lib/validacao/auth";

export type EstadoLogin = { erro?: string };

/** Só aceita redirecionamentos internos (evita open redirect via callbackUrl). */
function destinoSeguro(url: unknown): string {
  if (typeof url !== "string" || !url.startsWith("/") || url.startsWith("//") || url.startsWith("/\\")) {
    return "/"; // o proxy leva à página inicial do perfil
  }
  return url;
}

export async function entrar(dados: unknown, callbackUrl?: string): Promise<EstadoLogin> {
  const validado = schemaLogin.safeParse(dados);
  if (!validado.success) return { erro: "Verifique os dados informados." };

  try {
    await signIn("credentials", {
      email: validado.data.email,
      senha: validado.data.senha,
      redirectTo: destinoSeguro(callbackUrl),
    });
    return {};
  } catch (e) {
    if (e instanceof AuthError) {
      return { erro: "E-mail ou senha inválidos, ou usuário inativo." };
    }
    throw e; // o redirect do Next é lançado como exceção e precisa seguir adiante
  }
}

export async function sair() {
  await signOut({ redirectTo: "/login" });
}
