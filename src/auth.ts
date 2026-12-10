import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { authConfig } from "@/auth.config";
import { db } from "@/lib/db";
import { schemaLogin } from "@/lib/validacao/auth";
import { registrarAuditoria } from "@/lib/auditoria";
import { colaboradorDoUsuario } from "@/lib/colaborador-acesso";

// Hash fixo para igualar o tempo de resposta quando o e-mail não existe.
const HASH_FALSO = bcrypt.hashSync("senha-inexistente", 12);

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      credentials: { email: {}, senha: {} },
      async authorize(credenciais) {
        const dados = schemaLogin.safeParse(credenciais);
        if (!dados.success) return null;

        const email = dados.data.email.toLowerCase();
        const usuario = await db.usuario.findUnique({ where: { email } });
        const ok = await bcrypt.compare(dados.data.senha, usuario?.senhaHash ?? HASH_FALSO);
        if (!usuario || !ok || !usuario.ativo) return null;
        // Colaborador só entra com o cadastro vinculado e não desligado.
        if (usuario.perfil === "COLABORADOR" && !(await colaboradorDoUsuario(usuario.id))) return null;

        await registrarAuditoria({
          usuarioId: usuario.id,
          entidade: "Usuario",
          entidadeId: usuario.id,
          acao: "LOGIN",
        });

        return { id: usuario.id, name: usuario.nome, email: usuario.email, perfil: usuario.perfil };
      },
    }),
  ],
});
