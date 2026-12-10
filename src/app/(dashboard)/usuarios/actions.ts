"use server";

import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import { acao, ErroNegocio } from "@/lib/acao";
import { db } from "@/lib/db";
import { registrarAuditoria } from "@/lib/auditoria";
import { schemaUsuario } from "@/lib/validacao/usuario";
import { enumAusenteNoBanco, unicoViolado } from "@/lib/erros-db";

const MSG_MIGRATION_COLABORADOR =
  "O perfil Colaborador depende da migration 20261210000000_perfil_colaborador, que ainda não foi aplicada no banco. Nada foi gravado.";

export const salvarUsuario = acao({ schema: schemaUsuario, perfis: ["ADMIN"] }, async (d, atual) => {
  const email = d.email.toLowerCase();
  const colaboradorPerfil = d.perfil === "COLABORADOR";
  // Colaborador não recebe acesso por empresa: só o vínculo com o próprio cadastro.
  const empresaIds = d.perfil === "ADMIN" || colaboradorPerfil ? [] : [...new Set(d.empresaIds)];

  if (d.id === atual.id && (d.perfil !== "ADMIN" || !d.ativo)) {
    throw new ErroNegocio("Você não pode remover seu próprio acesso de administrador.");
  }

  const duplicado = await db.usuario.findFirst({ where: { email, NOT: d.id ? { id: d.id } : undefined } });
  if (duplicado) return { ok: false as const, erro: "Já existe um usuário com este e-mail.", campos: { email: ["E-mail já cadastrado."] } };

  if (empresaIds.length) {
    const validas = await db.empresa.count({ where: { id: { in: empresaIds } } });
    if (validas !== empresaIds.length) throw new ErroNegocio("Empresa inválida na seleção.");
  }

  if (colaboradorPerfil) {
    const c = await db.colaborador.findUnique({ where: { id: d.colaboradorId }, select: { situacao: true } });
    if (!c) return { ok: false as const, erro: "Colaborador não encontrado.", campos: { colaboradorId: ["Colaborador não encontrado."] } };
    if (c.situacao === "DESLIGADO") return { ok: false as const, erro: "Colaborador desligado não pode receber acesso.", campos: { colaboradorId: ["Colaborador desligado."] } };
  }

  const senhaHash = d.senha ? await bcrypt.hash(d.senha, 12) : undefined;

  try {
    await db.$transaction(async (tx) => {
      const antes = d.id
        ? await tx.usuario.findUnique({
            where: { id: d.id },
            select: { nome: true, email: true, perfil: true, ativo: true, empresas: { select: { empresaId: true } } },
          })
        : null;
      if (d.id && !antes) throw new ErroNegocio("Usuário não encontrado.");
      // A tabela de vínculo só é tocada quando o perfil é ou era Colaborador (não existe antes da migration).
      const vinculoAntes = antes?.perfil === "COLABORADOR" ? await tx.usuarioColaborador.findUnique({ where: { usuarioId: d.id! }, select: { colaboradorId: true } }) : null;

      const dados = { nome: d.nome, email, perfil: d.perfil, ativo: d.ativo, ...(senhaHash ? { senhaHash } : {}) };
      const usuario = d.id
        ? await tx.usuario.update({ where: { id: d.id }, data: dados })
        : await tx.usuario.create({ data: { ...dados, senhaHash: senhaHash! } });

      await tx.usuarioEmpresa.deleteMany({ where: { usuarioId: usuario.id } });
      if (empresaIds.length) {
        await tx.usuarioEmpresa.createMany({ data: empresaIds.map((empresaId) => ({ usuarioId: usuario.id, empresaId })) });
      }

      if (colaboradorPerfil) {
        const ocupado = await tx.usuarioColaborador.findUnique({ where: { colaboradorId: d.colaboradorId }, select: { usuarioId: true } });
        if (ocupado && ocupado.usuarioId !== usuario.id) throw new ErroNegocio("Este colaborador já tem um usuário de acesso.");
        await tx.usuarioColaborador.upsert({
          where: { usuarioId: usuario.id },
          create: { usuarioId: usuario.id, colaboradorId: d.colaboradorId },
          update: { colaboradorId: d.colaboradorId },
        });
      } else if (vinculoAntes) {
        await tx.usuarioColaborador.delete({ where: { usuarioId: usuario.id } });
      }

      await registrarAuditoria(
        {
          usuarioId: atual.id,
          entidade: "Usuario",
          entidadeId: usuario.id,
          acao: d.id ? "ATUALIZAR" : "CRIAR",
          antes: antes ? { ...antes, empresas: antes.empresas.map((e) => e.empresaId), colaboradorId: vinculoAntes?.colaboradorId } : undefined,
          depois: { nome: d.nome, email, perfil: d.perfil, ativo: d.ativo, empresas: empresaIds, colaboradorId: colaboradorPerfil ? d.colaboradorId : undefined, senhaAlterada: !!senhaHash },
        },
        tx,
      );
    });
  } catch (e) {
    if (colaboradorPerfil && enumAusenteNoBanco(e)) throw new ErroNegocio(MSG_MIGRATION_COLABORADOR);
    if (colaboradorPerfil && unicoViolado(e)) throw new ErroNegocio("Este colaborador já tem um usuário de acesso.");
    throw e;
  }

  revalidatePath("/usuarios");
  return { ok: true as const, mensagem: d.id ? "Usuário atualizado." : "Usuário criado." };
});
