import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import type { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { eEquipe, obterUsuarioAtual } from "@/lib/sessao";
import { podeAcessarEmpresa } from "@/lib/escopo";
import { registrarAuditoria } from "@/lib/auditoria";
import { estruturaFinanceira, MSG_ESTRUTURA_COMPLETA } from "@/lib/dal/financeiro";
import { chaveNota, corpoExcedeLimite, enviarArquivo, removerArquivoRecemEnviado, statusStorage, tipoReal } from "@/lib/storage";
import { soDigitos } from "@/lib/validacao/documentos";

const erro = (status: number, mensagem: string) => Response.json({ ok: false, erro: mensagem }, { status });
const LIMITE = 5 * 1024 * 1024;

/** Anexa o XML ou o PDF de uma nota. O XML é conferido (sem DTD/entidades) e, se houver chave, comparado à da nota. */
export async function POST(req: NextRequest, ctx: RouteContext<"/api/financeiro/notas/[id]/arquivos">) {
  const origem = req.headers.get("origin");
  if (origem && new URL(origem).host !== req.headers.get("host")) return erro(403, "Origem não permitida.");
  const usuario = await obterUsuarioAtual();
  if (!usuario) return erro(401, "Sessão expirada. Entre novamente.");
  if (!eEquipe(usuario)) return erro(403, "Você não tem permissão para esta ação.");
  if (!(await estruturaFinanceira()).completa) return erro(503, MSG_ESTRUTURA_COMPLETA);
  const status = await statusStorage();
  if (!status.ativo) return erro(503, `Envio indisponível: ${status.motivo}`);

  const { id } = await ctx.params;
  const nota = await db.notaFiscal.findUnique({ where: { id }, select: { id: true, empresaId: true, chaveAcesso: true, numero: true } });
  if (!nota || !(await podeAcessarEmpresa(usuario, nota.empresaId))) return erro(404, "Nota fiscal não encontrada.");

  if (corpoExcedeLimite(req, LIMITE)) return erro(413, "Arquivo acima de 5 MB.");
  const form = await req.formData().catch(() => null);
  const arquivo = form?.get("arquivo");
  if (!(arquivo instanceof File) || arquivo.size === 0) return erro(400, "Selecione o arquivo.");
  if (arquivo.size > LIMITE) return erro(400, "Arquivo acima de 5 MB.");
  const bytes = new Uint8Array(await arquivo.arrayBuffer());

  let tipo: "XML" | "PDF";
  let mime: string;
  if (tipoReal(bytes) === "application/pdf") {
    tipo = "PDF";
    mime = "application/pdf";
  } else {
    let texto: string;
    try {
      texto = new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^﻿/, "").trimStart();
    } catch {
      return erro(400, "Envie o PDF ou o XML da nota.");
    }
    if (!texto.startsWith("<")) return erro(400, "Envie o PDF ou o XML da nota.");
    if (/<!DOCTYPE|<!ENTITY/i.test(texto)) return erro(400, "XML com declarações não permitidas (DTD/entidades).");
    const chaveXml = /<chNFe>(\d{44})<\/chNFe>/.exec(texto)?.[1] ?? /Id="(?:NFe|CTe|NFCe)(\d{44})"/.exec(texto)?.[1];
    if (chaveXml && nota.chaveAcesso && soDigitos(chaveXml) !== nota.chaveAcesso) return erro(400, "A chave de acesso do XML é diferente da chave cadastrada na nota.");
    tipo = "XML";
    mime = "application/xml";
  }

  const chave = chaveNota(nota.empresaId, nota.id, tipo.toLowerCase(), randomUUID());
  try {
    await enviarArquivo(chave, bytes.buffer as ArrayBuffer, mime);
  } catch (e) {
    console.error("[notas] envio", e);
    return erro(502, "Não foi possível enviar o arquivo ao Storage. Nada foi gravado.");
  }
  try {
    await db.$transaction(async (tx) => {
      const a = await tx.notaFiscalArquivo.create({
        data: { empresaId: nota.empresaId, notaFiscalId: nota.id, tipo, nome: arquivo.name.slice(0, 120), storageKey: chave, tamanhoBytes: arquivo.size, enviadoPorId: usuario.id },
      });
      await registrarAuditoria({ usuarioId: usuario.id, empresaId: nota.empresaId, entidade: "NotaFiscal", entidadeId: nota.id, acao: "ATUALIZAR", depois: { arquivo: a.nome, tipo, descricao: `Arquivo ${tipo} anexado` } }, tx);
    });
  } catch (e) {
    console.error("[notas] gravação", e);
    await removerArquivoRecemEnviado(chave);
    return erro(500, "Não foi possível registrar o arquivo. O envio foi desfeito.");
  }
  revalidatePath("/financeiro/notas");
  return Response.json({ ok: true, mensagem: `${tipo} anexado.` });
}
