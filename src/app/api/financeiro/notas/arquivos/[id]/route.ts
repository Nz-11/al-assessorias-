import type { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { eEquipe, obterUsuarioAtual } from "@/lib/sessao";
import { podeAcessarEmpresa } from "@/lib/escopo";
import { registrarAcessoArquivo } from "@/lib/auditoria";
import { estruturaFinanceira } from "@/lib/dal/financeiro";
import { chavePertenceAEmpresa, respostaDownload, statusStorage } from "@/lib/storage";

const naoEncontrado = () => new Response("Arquivo não encontrado.", { status: 404, headers: { "cache-control": "no-store" } });

/** Download de XML/PDF de nota: confere sessão, perfil e empresa, audita e entrega pelo servidor. */
export async function GET(_req: NextRequest, ctx: RouteContext<"/api/financeiro/notas/arquivos/[id]">) {
  const usuario = await obterUsuarioAtual();
  if (!usuario) return new Response("Sessão expirada.", { status: 401 });
  if (!eEquipe(usuario)) return new Response("Sem permissão.", { status: 403 });
  if (!(await estruturaFinanceira()).completa) return new Response("Estrutura pendente.", { status: 503 });
  const { id } = await ctx.params;
  const a = await db.notaFiscalArquivo.findUnique({ where: { id }, select: { id: true, empresaId: true, notaFiscalId: true, storageKey: true, nome: true, tipo: true } });
  if (!a) return naoEncontrado();
  if (!(await podeAcessarEmpresa(usuario, a.empresaId))) {
    await registrarAcessoArquivo({ usuarioId: usuario.id, empresaId: a.empresaId, entidade: "NotaFiscal", entidadeId: a.notaFiscalId, operacao: "ACESSO_NEGADO", depois: { arquivoId: a.id, motivo: "download de empresa fora do acesso" } }).catch((e) => console.error("[notas] auditoria", e));
    return naoEncontrado();
  }
  if (!chavePertenceAEmpresa(a.storageKey, a.empresaId)) {
    console.error("[notas] chave inconsistente com a empresa", a.id);
    return naoEncontrado();
  }
  const s = await statusStorage();
  if (!s.ativo) return new Response(`Download indisponível: ${s.motivo}`, { status: 503 });

  try {
    await registrarAcessoArquivo({ usuarioId: usuario.id, empresaId: a.empresaId, entidade: "NotaFiscal", entidadeId: a.notaFiscalId, operacao: "DOWNLOAD", depois: { arquivoId: a.id, nome: a.nome, tipo: a.tipo } });
  } catch (e) {
    console.error("[notas] auditoria do download", e);
    return new Response("Não foi possível registrar o acesso. Tente novamente.", { status: 503 });
  }

  try {
    const mime = a.tipo === "PDF" ? "application/pdf" : "application/xml";
    const nome = /\.(pdf|xml)$/i.test(a.nome) ? a.nome : `${a.nome}.${a.tipo.toLowerCase()}`;
    return await respostaDownload(a.storageKey, mime, nome);
  } catch (e) {
    console.error("[notas] download", e);
    return new Response("Não foi possível obter o arquivo.", { status: 502 });
  }
}
