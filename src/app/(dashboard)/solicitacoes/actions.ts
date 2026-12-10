"use server";

import { revalidatePath } from "next/cache";
import { acao, ErroNegocio } from "@/lib/acao";
import { db } from "@/lib/db";
import { registrarAuditoria } from "@/lib/auditoria";
import { podeAcessarEmpresa, podeVerSolicitacao } from "@/lib/escopo";
import { eEquipe, type UsuarioAtual } from "@/lib/sessao";
import { enumAusenteNoBanco, MSG_MIGRATION_ETAPAS } from "@/lib/erros-db";
import { ROTULO_STATUS_SOLICITACAO, TRANSICOES_EQUIPE } from "@/lib/solicitacoes";
import { schemaComentario, schemaResponsavel, schemaSolicitacao, schemaStatusSolicitacao } from "@/lib/validacao/solicitacoes";

const TODOS = ["ADMIN", "ANALISTA", "CLIENTE", "COLABORADOR"] as const;
const EQUIPE = ["ADMIN", "ANALISTA"] as const;

function revalidar() {
  revalidatePath("/solicitacoes", "layout");
  revalidatePath("/alertas");
  revalidatePath("/relatorios");
  revalidatePath("/visao-geral");
}

async function solicitacaoDoUsuario(usuario: UsuarioAtual, id: string) {
  const s = await db.solicitacao.findUnique({ where: { id } });
  if (!s || !(await podeVerSolicitacao(usuario, s))) throw new ErroNegocio("Solicitação não encontrada.");
  return s;
}

export const criarSolicitacao = acao({ schema: schemaSolicitacao, perfis: [...TODOS] }, async (d, usuario) => {
  // Colaborador abre solicitações só na empresa do próprio vínculo.
  const permitida = usuario.perfil === "COLABORADOR" ? usuario.colaborador?.empresaId === d.empresaId : await podeAcessarEmpresa(usuario, d.empresaId);
  if (!permitida) throw new ErroNegocio("Empresa fora do seu acesso.");
  const empresa = await db.empresa.findUnique({ where: { id: d.empresaId }, select: { ativa: true, analistaResponsavelId: true } });
  if (!empresa?.ativa) throw new ErroNegocio("Empresa inativa.");
  const id = await db.$transaction(async (tx) => {
    const s = await tx.solicitacao.create({
      data: { ...d, solicitanteId: usuario.id, responsavelId: empresa.analistaResponsavelId ?? null },
    });
    await registrarAuditoria({ usuarioId: usuario.id, empresaId: d.empresaId, entidade: "Solicitacao", entidadeId: s.id, acao: "CRIAR", depois: { ...d, descricao: undefined } }, tx);
    return s.id;
  });
  revalidar();
  return { ok: true as const, dados: { id }, mensagem: "Solicitação registrada." };
});

export const comentarSolicitacao = acao({ schema: schemaComentario, perfis: [...TODOS] }, async (d, usuario) => {
  const s = await solicitacaoDoUsuario(usuario, d.solicitacaoId);
  const equipe = eEquipe(usuario);
  if (d.interno && !equipe) throw new ErroNegocio("Somente a equipe registra notas internas.");
  if (s.status === "REJEITADA") throw new ErroNegocio("Solicitação rejeitada: abra uma nova se precisar.");
  // Resposta do cliente a um pedido de informação devolve a solicitação para a equipe.
  const retomar = !equipe && s.status === "AGUARDANDO_CLIENTE";
  await db.$transaction(async (tx) => {
    await tx.solicitacaoComentario.create({ data: { solicitacaoId: s.id, autorId: usuario.id, texto: d.texto, interno: d.interno } });
    if (retomar) {
      await tx.solicitacao.update({ where: { id: s.id }, data: { status: "EM_ANDAMENTO" } });
      await registrarAuditoria({ usuarioId: usuario.id, empresaId: s.empresaId, entidade: "Solicitacao", entidadeId: s.id, acao: "STATUS", antes: { status: s.status }, depois: { status: "EM_ANDAMENTO", motivo: "Resposta do cliente" } }, tx);
    } else {
      await tx.solicitacao.update({ where: { id: s.id }, data: { atualizadoEm: new Date() } });
    }
  });
  revalidar();
  return { ok: true as const, mensagem: d.interno ? "Nota interna registrada." : retomar ? "Resposta enviada à equipe." : "Mensagem registrada." };
});

export const alterarStatusSolicitacao = acao({ schema: schemaStatusSolicitacao, perfis: [...EQUIPE] }, async (d, usuario) => {
  const s = await solicitacaoDoUsuario(usuario, d.id);
  if (!TRANSICOES_EQUIPE[s.status].includes(d.status)) {
    throw new ErroNegocio(`Não é possível passar de “${ROTULO_STATUS_SOLICITACAO[s.status]}” para “${ROTULO_STATUS_SOLICITACAO[d.status]}”.`);
  }
  const texto = `Situação: ${ROTULO_STATUS_SOLICITACAO[s.status]} → ${ROTULO_STATUS_SOLICITACAO[d.status]}${d.motivo ? `. ${d.motivo}` : "."}`;
  try {
    await db.$transaction(async (tx) => {
      const r = await tx.solicitacao.updateMany({
        where: { id: s.id, status: s.status },
        data: { status: d.status, ...(s.responsavelId ? {} : { responsavelId: usuario.id }) },
      });
      if (r.count === 0) throw new ErroNegocio("A solicitação foi alterada por outra pessoa. Recarregue a página.");
      await tx.solicitacaoComentario.create({ data: { solicitacaoId: s.id, autorId: usuario.id, texto, interno: false } });
      await registrarAuditoria({ usuarioId: usuario.id, empresaId: s.empresaId, entidade: "Solicitacao", entidadeId: s.id, acao: "STATUS", antes: { status: s.status }, depois: { status: d.status, motivo: d.motivo || undefined } }, tx);
    });
  } catch (e) {
    if (enumAusenteNoBanco(e)) throw new ErroNegocio(MSG_MIGRATION_ETAPAS);
    throw e;
  }
  revalidar();
  return { ok: true as const, mensagem: `Solicitação: ${ROTULO_STATUS_SOLICITACAO[d.status].toLowerCase()}.` };
});

export const definirResponsavel = acao({ schema: schemaResponsavel, perfis: [...EQUIPE] }, async (d, usuario) => {
  const s = await solicitacaoDoUsuario(usuario, d.id);
  if (d.responsavelId) {
    const u = await db.usuario.findUnique({ where: { id: d.responsavelId }, select: { ativo: true, perfil: true, empresas: { where: { empresaId: s.empresaId }, select: { empresaId: true } } } });
    const valido = u?.ativo && (u.perfil === "ADMIN" || (u.perfil === "ANALISTA" && u.empresas.length > 0));
    if (!valido) throw new ErroNegocio("Responsável precisa ser da equipe com acesso a esta empresa.");
  }
  await db.$transaction(async (tx) => {
    await tx.solicitacao.update({ where: { id: s.id }, data: { responsavelId: d.responsavelId || null } });
    await registrarAuditoria({ usuarioId: usuario.id, empresaId: s.empresaId, entidade: "Solicitacao", entidadeId: s.id, acao: "ATUALIZAR", antes: { responsavelId: s.responsavelId }, depois: { responsavelId: d.responsavelId || null, descricao: "Responsável alterado" } }, tx);
  });
  revalidar();
  return { ok: true as const, mensagem: "Responsável atualizado." };
});
