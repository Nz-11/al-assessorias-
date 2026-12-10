"use server";

import bcrypt from "bcryptjs";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { acao, ErroNegocio } from "@/lib/acao";
import { db } from "@/lib/db";
import { registrarAuditoria } from "@/lib/auditoria";
import { podeAcessarEmpresa } from "@/lib/escopo";
import { deIso, hoje } from "@/lib/datas";
import { conferirArquivo, statusStorage } from "@/lib/storage";
import { ipDaRequisicao, TEXTO_ACEITE } from "@/lib/assinaturas";
import { podeAssinarDocumento, signatariosPossiveis } from "@/lib/assinaturas-servidor";
import { schemaAssinar, schemaCancelarAssinatura, schemaOpcoesAssinatura, schemaPedirAssinatura, schemaRecusar } from "@/lib/validacao/assinaturas";
import type { Prisma } from "@/generated/prisma/client";

const EQUIPE = ["ADMIN", "ANALISTA"] as const;
const SIGNATARIOS = ["CLIENTE", "COLABORADOR"] as const;

// Arquivo "use server": só funções assíncronas podem ser exportadas.
const MSG_MIGRATION =
  "A assinatura de documentos depende da migration 20261212000000_assinatura_documentos, que ainda não foi aplicada no banco. Nada foi gravado.";

function tabelaAusente(e: unknown): boolean {
  const p2021 = typeof e === "object" && e !== null && "code" in e && (e as { code: string }).code === "P2021";
  const msg = e instanceof Error ? e.message : String(e);
  return p2021 || (/AssinaturaDocumento|StatusAssinatura/.test(msg) && /does not exist|não existe/i.test(msg));
}

function revalidar() {
  revalidatePath("/assinaturas", "layout");
  revalidatePath("/documentos");
}

/** Mantém o selo "Assinatura pendente" do documento coerente com os pedidos em aberto. */
async function sincronizarPendencia(tx: Prisma.TransactionClient, documentoId: string) {
  const pendentes = await tx.assinaturaDocumento.count({ where: { documentoId, status: "PENDENTE" } });
  await tx.documento.update({ where: { id: documentoId }, data: { assinaturaPendente: pendentes > 0 }, select: { id: true } });
}

async function documentoDaEquipe(usuario: Parameters<typeof podeAcessarEmpresa>[0], documentoId: string) {
  const doc = await db.documento.findUnique({ where: { id: documentoId }, select: { id: true, nome: true, empresaId: true, colaboradorId: true, storageKey: true } });
  if (!doc || !(await podeAcessarEmpresa(usuario, doc.empresaId))) throw new ErroNegocio("Documento não encontrado.");
  return doc;
}

/** Pessoas que podem assinar o documento (para o diálogo da equipe). */
export const opcoesAssinatura = acao({ schema: schemaOpcoesAssinatura, perfis: [...EQUIPE] }, async (d, usuario) => {
  const doc = await documentoDaEquipe(usuario, d.documentoId);
  const opcoes = await signatariosPossiveis(doc);
  let pendentes: string[] = [];
  try {
    pendentes = (await db.assinaturaDocumento.findMany({ where: { documentoId: doc.id, status: "PENDENTE" }, select: { signatarioId: true } })).map((a) => a.signatarioId);
  } catch (e) {
    if (tabelaAusente(e)) throw new ErroNegocio(MSG_MIGRATION);
    throw e;
  }
  return { ok: true as const, dados: { opcoes: opcoes.map((o) => ({ ...o, jaPendente: pendentes.includes(o.id) })) } };
});

/** A equipe pede a assinatura de um documento a clientes e/ou ao colaborador. */
export const pedirAssinatura = acao({ schema: schemaPedirAssinatura, perfis: [...EQUIPE] }, async (d, usuario) => {
  const doc = await documentoDaEquipe(usuario, d.documentoId);
  if (d.prazo && deIso(d.prazo) < hoje()) return { ok: false as const, erro: "O prazo não pode estar no passado.", campos: { prazo: ["Data no passado."] } };
  const status = await statusStorage();
  if (!status.ativo) throw new ErroNegocio(`Armazenamento indisponível: ${status.motivo}`);

  const possiveis = new Set((await signatariosPossiveis(doc)).map((o) => o.id));
  const ids = [...new Set(d.signatarioIds)];
  if (ids.some((x) => !possiveis.has(x))) throw new ErroNegocio("Há uma pessoa sem acesso a este documento na seleção.");

  // O SHA-256 do arquivo neste momento: a assinatura só vale para este conteúdo.
  let hash: string;
  try {
    hash = (await conferirArquivo(doc.storageKey)).sha256;
  } catch (e) {
    console.error("[assinaturas] conferir arquivo", e);
    throw new ErroNegocio("Não foi possível ler o arquivo no armazenamento. Tente novamente.");
  }

  let criados = 0;
  try {
    await db.$transaction(async (tx) => {
      const jaPendentes = new Set((await tx.assinaturaDocumento.findMany({ where: { documentoId: doc.id, status: "PENDENTE", signatarioId: { in: ids } }, select: { signatarioId: true } })).map((a) => a.signatarioId));
      const novos = ids.filter((x) => !jaPendentes.has(x));
      if (novos.length === 0) throw new ErroNegocio("Todas as pessoas escolhidas já têm um pedido pendente para este documento.");
      await tx.assinaturaDocumento.createMany({
        data: novos.map((signatarioId) => ({ documentoId: doc.id, signatarioId, hashSolicitado: hash, solicitadoPorId: usuario.id, mensagem: d.mensagem || null, prazo: d.prazo ? deIso(d.prazo) : null })),
      });
      await sincronizarPendencia(tx, doc.id);
      await registrarAuditoria(
        { usuarioId: usuario.id, empresaId: doc.empresaId, entidade: "Documento", entidadeId: doc.id, acao: "ATUALIZAR", depois: { descricao: `Assinatura solicitada a ${novos.length} ${novos.length === 1 ? "pessoa" : "pessoas"}`, signatarios: novos, sha256: hash } },
        tx,
      );
      criados = novos.length;
    });
  } catch (e) {
    if (tabelaAusente(e)) throw new ErroNegocio(MSG_MIGRATION);
    throw e;
  }
  revalidar();
  return { ok: true as const, mensagem: criados === 1 ? "Pedido de assinatura enviado." : `Pedido enviado a ${criados} pessoas.` };
});

async function pedidoDoSignatario(usuarioId: string, id: string) {
  const a = await db.assinaturaDocumento.findUnique({
    where: { id },
    select: { id: true, status: true, signatarioId: true, hashSolicitado: true, documento: { select: { id: true, nome: true, empresaId: true, colaboradorId: true, storageKey: true } } },
  });
  if (!a || a.signatarioId !== usuarioId) throw new ErroNegocio("Pedido de assinatura não encontrado.");
  return a;
}

/** O signatário assina: aceite + senha + conferência do arquivo. */
export const assinarDocumento = acao({ schema: schemaAssinar, perfis: [...SIGNATARIOS] }, async (d, usuario) => {
  try {
    const a = await pedidoDoSignatario(usuario.id, d.id);
    if (a.status !== "PENDENTE") throw new ErroNegocio("Este pedido não está mais aguardando assinatura.");
    if (!(await podeAssinarDocumento(usuario, a.documento))) throw new ErroNegocio("Você não tem mais acesso a este documento.");

    const u = await db.usuario.findUnique({ where: { id: usuario.id }, select: { senhaHash: true, ativo: true } });
    if (!u?.ativo || !(await bcrypt.compare(d.senha, u.senhaHash))) {
      return { ok: false as const, erro: "Senha incorreta.", campos: { senha: ["Senha incorreta."] } };
    }

    let hash: string;
    try {
      hash = (await conferirArquivo(a.documento.storageKey)).sha256;
    } catch (e) {
      console.error("[assinaturas] conferir arquivo", e);
      throw new ErroNegocio("Não foi possível conferir o arquivo agora. Tente novamente em instantes.");
    }
    if (hash !== a.hashSolicitado) throw new ErroNegocio("O arquivo mudou depois do pedido de assinatura. Peça à AL Assessorias um novo pedido.");

    const h = await headers();
    const ip = ipDaRequisicao(h);
    const navegador = h.get("user-agent")?.slice(0, 300) ?? null;
    const agora = new Date();

    await db.$transaction(async (tx) => {
      const r = await tx.assinaturaDocumento.updateMany({ where: { id: a.id, status: "PENDENTE" }, data: { status: "ASSINADO", respondidoEm: agora, hashAssinado: hash, ip, navegador } });
      if (r.count === 0) throw new ErroNegocio("Este pedido mudou enquanto você assinava. Recarregue a página.");
      await sincronizarPendencia(tx, a.documento.id);
      await registrarAuditoria(
        {
          usuarioId: usuario.id,
          empresaId: a.documento.empresaId,
          entidade: "AssinaturaDocumento",
          entidadeId: a.id,
          acao: "STATUS",
          antes: { status: "PENDENTE" },
          depois: { status: "ASSINADO", documentoId: a.documento.id, sha256: hash, ip, navegador, aceite: TEXTO_ACEITE, em: agora.toISOString() },
        },
        tx,
      );
    });
    revalidar();
    return { ok: true as const, mensagem: "Documento assinado." };
  } catch (e) {
    if (tabelaAusente(e)) throw new ErroNegocio(MSG_MIGRATION);
    throw e;
  }
});

export const recusarAssinatura = acao({ schema: schemaRecusar, perfis: [...SIGNATARIOS] }, async (d, usuario) => {
  try {
    const a = await pedidoDoSignatario(usuario.id, d.id);
    if (a.status !== "PENDENTE") throw new ErroNegocio("Este pedido não está mais aguardando assinatura.");
    const h = await headers();
    await db.$transaction(async (tx) => {
      const r = await tx.assinaturaDocumento.updateMany({ where: { id: a.id, status: "PENDENTE" }, data: { status: "RECUSADO", respondidoEm: new Date(), motivoRecusa: d.motivo, ip: ipDaRequisicao(h) } });
      if (r.count === 0) throw new ErroNegocio("Este pedido mudou. Recarregue a página.");
      await sincronizarPendencia(tx, a.documento.id);
      await registrarAuditoria({ usuarioId: usuario.id, empresaId: a.documento.empresaId, entidade: "AssinaturaDocumento", entidadeId: a.id, acao: "STATUS", antes: { status: "PENDENTE" }, depois: { status: "RECUSADO", motivo: d.motivo } }, tx);
    });
    revalidar();
    return { ok: true as const, mensagem: "Recusa registrada. A equipe foi avisada pelo sistema." };
  } catch (e) {
    if (tabelaAusente(e)) throw new ErroNegocio(MSG_MIGRATION);
    throw e;
  }
});

export const cancelarPedidoAssinatura = acao({ schema: schemaCancelarAssinatura, perfis: [...EQUIPE] }, async (d, usuario) => {
  try {
    const a = await db.assinaturaDocumento.findUnique({ where: { id: d.id }, select: { id: true, status: true, documento: { select: { id: true, empresaId: true } } } });
    if (!a || !(await podeAcessarEmpresa(usuario, a.documento.empresaId))) throw new ErroNegocio("Pedido de assinatura não encontrado.");
    if (a.status !== "PENDENTE") throw new ErroNegocio("Só pedidos pendentes podem ser cancelados.");
    await db.$transaction(async (tx) => {
      const r = await tx.assinaturaDocumento.updateMany({ where: { id: a.id, status: "PENDENTE" }, data: { status: "CANCELADO", respondidoEm: new Date(), motivoRecusa: d.motivo } });
      if (r.count === 0) throw new ErroNegocio("Este pedido mudou. Recarregue a página.");
      await sincronizarPendencia(tx, a.documento.id);
      await registrarAuditoria({ usuarioId: usuario.id, empresaId: a.documento.empresaId, entidade: "AssinaturaDocumento", entidadeId: a.id, acao: "STATUS", antes: { status: "PENDENTE" }, depois: { status: "CANCELADO", motivo: d.motivo } }, tx);
    });
    revalidar();
    return { ok: true as const, mensagem: "Pedido cancelado." };
  } catch (e) {
    if (tabelaAusente(e)) throw new ErroNegocio(MSG_MIGRATION);
    throw e;
  }
});
