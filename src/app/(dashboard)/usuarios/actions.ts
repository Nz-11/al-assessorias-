"use server";

import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import { acao, ErroNegocio } from "@/lib/acao";
import { db } from "@/lib/db";
import { registrarAuditoria } from "@/lib/auditoria";
import { schemaUsuario } from "@/lib/validacao/usuario";

export const salvarUsuario = acao({ schema: schemaUsuario, perfis: ["ADMIN"] }, async (d, atual) => {
  const email = d.email.toLowerCase();
  const empresaIds = d.perfil === "ADMIN" ? [] : [...new Set(d.empresaIds)];

  if (d.id === atual.id && (d.perfil !== "ADMIN" || !d.ativo)) {
    throw new ErroNegocio("Você não pode remover seu próprio acesso de administrador.");
  }

  const duplicado = await db.usuario.findFirst({ where: { email, NOT: d.id ? { id: d.id } : undefined } });
  if (duplicado) return { ok: false as const, erro: "Já existe um usuário com este e-mail.", campos: { email: ["E-mail já cadastrado."] } };

  if (empresaIds.length) {
    const validas = await db.empresa.count({ where: { id: { in: empresaIds } } });
    if (validas !== empresaIds.length) throw new ErroNegocio("Empresa inválida na seleção.");
  }

  const senhaHash = d.senha ? await bcrypt.hash(d.senha, 12) : undefined;

  await db.$transaction(async (tx) => {
    const antes = d.id
      ? await tx.usuario.findUnique({
          where: { id: d.id },
          select: { nome: true, email: true, perfil: true, ativo: true, empresas: { select: { empresaId: true } } },
        })
      : null;
    if (d.id && !antes) throw new ErroNegocio("Usuário não encontrado.");

    const dados = { nome: d.nome, email, perfil: d.perfil, ativo: d.ativo, ...(senhaHash ? { senhaHash } : {}) };
    const usuario = d.id
      ? await tx.usuario.update({ where: { id: d.id }, data: dados })
      : await tx.usuario.create({ data: { ...dados, senhaHash: senhaHash! } });

    await tx.usuarioEmpresa.deleteMany({ where: { usuarioId: usuario.id } });
    if (empresaIds.length) {
      await tx.usuarioEmpresa.createMany({ data: empresaIds.map((empresaId) => ({ usuarioId: usuario.id, empresaId })) });
    }

    await registrarAuditoria(
      {
        usuarioId: atual.id,
        entidade: "Usuario",
        entidadeId: usuario.id,
        acao: d.id ? "ATUALIZAR" : "CRIAR",
        antes: antes ? { ...antes, empresas: antes.empresas.map((e) => e.empresaId) } : undefined,
        depois: { nome: d.nome, email, perfil: d.perfil, ativo: d.ativo, empresas: empresaIds, senhaAlterada: !!senhaHash },
      },
      tx,
    );
  });

  revalidatePath("/usuarios");
  return { ok: true as const, mensagem: d.id ? "Usuário atualizado." : "Usuário criado." };
});
