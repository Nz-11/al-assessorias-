"use server";

import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { acao, ErroNegocio } from "@/lib/acao";
import { db } from "@/lib/db";
import { registrarAuditoria } from "@/lib/auditoria";
import { podeAcessarEmpresa } from "@/lib/escopo";
import { deIso } from "@/lib/datas";
import { sincronizarAlertasEmpresa } from "@/lib/alertas-geracao";
import { colaboradorSemMudanca, MSG_COLABORADOR_MUDOU } from "@/lib/colaborador-servidor";
import { removerArquivoExcluido, statusStorage } from "@/lib/storage";

const schema = z.object({
  id: z.string().min(1),
  validade: z.string().refine((v) => v === "" || /^\d{4}-\d{2}-\d{2}$/.test(v), "Data inválida."),
  assinaturaPendente: z.boolean(),
});

/** Atualiza validade e assinatura de um documento (o arquivo em si não é alterado). */
export const atualizarDocumento = acao({ schema, perfis: ["ADMIN", "ANALISTA"] }, async (d, usuario) => {
  const doc = await db.documento.findUnique({ where: { id: d.id }, select: { id: true, empresaId: true, validade: true, assinaturaPendente: true } });
  if (!doc || !(await podeAcessarEmpresa(usuario, doc.empresaId))) throw new ErroNegocio("Documento não encontrado.");
  const dados = { validade: d.validade ? deIso(d.validade) : null, assinaturaPendente: d.assinaturaPendente };
  await db.$transaction(async (tx) => {
    // Confere a empresa na própria gravação: o documento pode ter sido movido por uma troca de empresa.
    const r = await tx.documento.updateMany({ where: { id: doc.id, empresaId: doc.empresaId }, data: dados });
    if (r.count === 0) throw new ErroNegocio("O documento foi movido ou removido. Atualize a página.");
    await registrarAuditoria({ usuarioId: usuario.id, empresaId: doc.empresaId, entidade: "Documento", entidadeId: doc.id, acao: "ATUALIZAR", antes: { validade: doc.validade, assinaturaPendente: doc.assinaturaPendente }, depois: dados }, tx);
  });
  await sincronizarAlertasEmpresa(doc.empresaId);
  revalidatePath("/", "layout");
  return { ok: true as const, mensagem: "Documento atualizado." };
});

const schemaExcluir = z.object({ id: z.string().min(1), senha: z.string().min(1, "Digite sua senha.").max(200) });

/**
 * Apaga um documento (registro e arquivo). Exige a senha de quem apaga. Bloqueado quando há
 * assinatura registrada: o documento assinado é a prova da assinatura. Pedidos de assinatura
 * pendentes, recusados ou cancelados são removidos junto.
 */
export const excluirDocumento = acao({ schema: schemaExcluir, perfis: ["ADMIN", "ANALISTA"] }, async (d, usuario) => {
  const doc = await db.documento.findUnique({
    where: { id: d.id },
    select: { id: true, empresaId: true, colaboradorId: true, solicitacaoId: true, storageKey: true, nome: true, tipo: true, validade: true, mimeType: true, tamanhoBytes: true, criadoEm: true, enviadoPorId: true },
  });
  if (!doc || !(await podeAcessarEmpresa(usuario, doc.empresaId))) throw new ErroNegocio("Documento não encontrado.");

  const u = await db.usuario.findUnique({ where: { id: usuario.id }, select: { senhaHash: true, ativo: true } });
  if (!u?.ativo || !(await bcrypt.compare(d.senha, u.senhaHash))) return { ok: false as const, erro: "Senha incorreta.", campos: { senha: ["Senha incorreta."] } };

  const status = await statusStorage();
  if (!status.ativo) throw new ErroNegocio(`Armazenamento indisponível: ${status.motivo} O arquivo não pode ser apagado agora.`);

  let removidosPedidos = 0;
  await db.$transaction(async (tx) => {
    // Documento de colaborador: a empresa não pode estar mudando (troca de empresa em andamento).
    if (doc.colaboradorId && !(await colaboradorSemMudanca(tx, doc.colaboradorId, { empresaId: doc.empresaId }, "compartilhado"))) {
      throw new ErroNegocio(MSG_COLABORADOR_MUDOU);
    }
    if ((await tx.assinaturaDocumento.count({ where: { documentoId: doc.id, status: "ASSINADO" } })) > 0) {
      throw new ErroNegocio("Este documento tem assinatura registrada e não pode ser apagado: ele é a prova da assinatura.");
    }
    removidosPedidos = (await tx.assinaturaDocumento.deleteMany({ where: { documentoId: doc.id, status: { not: "ASSINADO" } } })).count;
    // Confere empresa e arquivo na própria exclusão: o documento pode ter sido movido.
    const r = await tx.documento.deleteMany({ where: { id: doc.id, empresaId: doc.empresaId, storageKey: doc.storageKey } });
    if (r.count === 0) throw new ErroNegocio("O documento foi movido ou removido. Atualize a página.");
    await registrarAuditoria(
      {
        usuarioId: usuario.id,
        empresaId: doc.empresaId,
        entidade: "Documento",
        entidadeId: doc.id,
        acao: "EXCLUIR",
        antes: { nome: doc.nome, tipo: doc.tipo, colaboradorId: doc.colaboradorId, solicitacaoId: doc.solicitacaoId, validade: doc.validade, mimeType: doc.mimeType, tamanhoBytes: doc.tamanhoBytes, criadoEm: doc.criadoEm, enviadoPorId: doc.enviadoPorId, storageKey: doc.storageKey },
        depois: { pedidosDeAssinaturaRemovidos: removidosPedidos },
      },
      tx,
    );
  });

  // O registro já foi apagado: agora o arquivo. Se falhar, ele fica no Storage e avisamos.
  const arquivoRemovido = await removerArquivoExcluido(doc.storageKey);
  if (!arquivoRemovido) console.error("[documentos] registro excluído, arquivo ficou no Storage", doc.id);

  await sincronizarAlertasEmpresa(doc.empresaId);
  revalidatePath("/", "layout");
  return {
    ok: true as const,
    mensagem: arquivoRemovido
      ? "Documento apagado."
      : "Documento apagado da lista, mas o arquivo não pôde ser removido do armazenamento. Avise o administrador para removê-lo no Supabase.",
  };
});
