import type { NextAuthConfig } from "next-auth";
import type { Perfil } from "@/generated/prisma/enums";

// Configuração leve (sem Prisma/bcrypt) usada pelo proxy.
export const authConfig = {
  pages: { signIn: "/login" },
  session: { strategy: "jwt", maxAge: 60 * 60 * 10 }, // 10h (um expediente)
  trustHost: true,
  providers: [],
  callbacks: {
    jwt({ token, user }) {
      if (user) {
        token.id = user.id as string;
        token.perfil = (user as { perfil: Perfil }).perfil;
      }
      return token;
    },
    session({ session, token }) {
      session.user.id = token.id as string;
      session.user.perfil = token.perfil as Perfil;
      return session;
    },
  },
} satisfies NextAuthConfig;
