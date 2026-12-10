import type { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { obterUsuarioAtual } from "@/lib/sessao";
import { podeAcessarEmpresa, podeVerSolicitacao } from "@/lib/escopo";
import { podeAssinarDocumento } from "@/lib/assinaturas-servidor";
import { registrarAcessoArquivo } from "@/lib/auditoria";
import { MIME_PERMITIDOS } from "@/lib/documentos";
import { chavePertenceAEmpresa, respostaDownload, statusStorage } from "@/lib/storage";

const naoEncontrado = () => new Response("Documento não encontrado.", { status: 404, headers: { "cache-control": "no-store" } });

/**
 * Download: confere sessão e empresa, audita e entrega o arquivo pelo próprio servidor.
 * O navegador nunca recebe URL do Supabase. Documento de outra empresa responde 404
 * (não revela que existe) e fica registrado como acesso negado.
 */
export async function GET(_req: NextRequest, ctx: RouteContext<"/api/documentos/[id]">) {
  const usuario = await obterUsuarioAtual();
  if (!usuario) return new Response("Sessão expirada.", { status: 401 });
  const { id } = await ctx.params;
  const doc = await db.documento.findUnique({ where: { id }, select: { id: true, empresaId: true, colaboradorId: true, solicitacaoId: true, storageKey: true, nome: true, mimeType: true } });
  if (!doc) return naoEncontrado();

  // Colaborador: só anexos das solicitações que ele mesmo abriu.
  const anexoDoColaborador =
    usuario.perfil === "COLABORADOR" && doc.solicitacaoId
      ? await db.solicitacao.findUnique({ where: { id: doc.solicitacaoId }, select: { empresaId: true, solicitanteId: true } }).then((s) => (s && s.empresaId === doc.empresaId ? podeVerSolicitacao(usuario, s) : false))
      : false;
  // Colaborador: também documentos que lhe foram enviados para assinatura (e que continuam dele).
  const paraAssinar =
    usuario.perfil === "COLABORADOR" && !anexoDoColaborador
      ? await db.assinaturaDocumento
          .count({ where: { documentoId: doc.id, signatarioId: usuario.id } })
          .then(async (n) => n > 0 && (await podeAssinarDocumento(usuario, doc)))
          .catch(() => false)
      : false;
  if (!anexoDoColaborador && !paraAssinar && !(await podeAcessarEmpresa(usuario, doc.empresaId))) {
    await registrarAcessoArquivo({ usuarioId: usuario.id, empresaId: doc.empresaId, entidade: "Documento", entidadeId: doc.id, operacao: "ACESSO_NEGADO", depois: { motivo: "download de empresa fora do acesso" } }).catch((e) => console.error("[documentos] auditoria", e));
    return naoEncontrado();
  }
  if (!chavePertenceAEmpresa(doc.storageKey, doc.empresaId) || !MIME_PERMITIDOS[doc.mimeType]) {
    console.error("[documentos] chave ou tipo inconsistente com a empresa", doc.id);
    return naoEncontrado();
  }

  const status = await statusStorage();
  if (!status.ativo) return new Response(`Download indisponível: ${status.motivo}`, { status: 503 });

  // Sem registro de auditoria, sem download.
  try {
    await registrarAcessoArquivo({ usuarioId: usuario.id, empresaId: doc.empresaId, entidade: "Documento", entidadeId: doc.id, operacao: "DOWNLOAD", depois: { nome: doc.nome, colaboradorId: doc.colaboradorId } });
  } catch (e) {
    console.error("[documentos] auditoria do download", e);
    return new Response("Não foi possível registrar o acesso. Tente novamente.", { status: 503 });
  }

  try {
    const ext = MIME_PERMITIDOS[doc.mimeType].toLowerCase();
    return await respostaDownload(doc.storageKey, doc.mimeType, `${doc.nome}.${ext}`);
  } catch (e) {
    console.error("[documentos] download", e);
    return new Response("Não foi possível obter o arquivo.", { status: 502 });
  }
}
