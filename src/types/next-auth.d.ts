import type { DefaultSession } from "next-auth";
import type { Perfil } from "@/generated/prisma/enums";

declare module "next-auth" {
  interface Session {
    user: { id: string; perfil: Perfil } & DefaultSession["user"];
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    id?: string;
    perfil?: Perfil;
  }
}
