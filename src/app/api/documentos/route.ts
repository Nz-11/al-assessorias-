import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { obterUsuarioAtual } from "@/lib/sessao";
import { podeAcessarEmpresa } from "@/lib/escopo";
import { registrarAcessoArquivo, registrarAuditoria } from "@/lib/auditoria";
import { deIso } from "@/lib/datas";
import { MIME_PERMITIDOS, TAMANHO_MAXIMO } from "@/lib/documentos";
import { chaveDocumento, corpoExcedeLimite, enviarArquivo, mimeDeclaradoConfere, removerArquivoRecemEnviado, statusStorage, tipoReal } from "@/lib/storage";
import { schemaEnvioDocumento } from "@/lib/validacao/upload";
import { sincronizarAlertasEmpresa } from "@/lib/alertas-geracao";

class ColaboradorMudou extends Error {}

const erro = (status: number, mensagem: string, campos?: Record<string, string[]>) => Response.json({ ok: false, erro: mensagem, campos }, { status });

/** Envio de documento (multipart). Só funciona com o Storage configurado e bucket privado. */
export async function POST(req: Request) {
  // Mesma origem: impede envio a partir de outro site com a sessão do usuário.
  const origem = req.headers.get("origin");
  if (origem && new URL(origem).host !== req.headers.get("host")) return erro(403, "Origem não permitida.");

  const usuario = await obterUsuarioAtual();
  if (!usuario) return erro(401, "Sessão expirada. Entre novamente.");

  const status = await statusStorage();
  if (!status.ativo) return erro(503, `Envio indisponível: ${status.motivo}`);
  // Recusa antes de ler o corpo quando o tamanho declarado já passa do limite.
  if (corpoExcedeLimite(req, TAMANHO_MAXIMO)) return erro(413, "Arquivo acima de 10 MB.", { arquivo: ["Arquivo acima de 10 MB."] });

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return erro(400, "Envio inválido.");
  }
  const arquivo = form.get("arquivo");
  const campos = schemaEnvioDocumento.safeParse(Object.fromEntries([...form.entries()].filter(([k]) => k !== "arquivo")));
  if (!campos.success) return erro(400, "Verifique os campos destacados.", z.flattenError(campos.error).fieldErrors as Record<string, string[]>);
  const d = campos.data;
  if (!(arquivo instanceof File) || arquivo.size === 0) return erro(400, "Selecione o arquivo.", { arquivo: ["Selecione o arquivo."] });
  if (arquivo.size > TAMANHO_MAXIMO) return erro(400, "Arquivo acima de 10 MB.", { arquivo: ["Arquivo acima de 10 MB."] });

  if (!(await podeAcessarEmpresa(usuario, d.empresaId))) {
    await registrarAcessoArquivo({ usuarioId: usuario.id, empresaId: d.empresaId, entidade: "Documento", entidadeId: "-", operacao: "ACESSO_NEGADO", depois: { motivo: "envio para empresa fora do acesso" } }).catch((e) => console.error("[documentos] auditoria", e));
    return erro(403, "Empresa fora do seu acesso.");
  }
  if (d.colaboradorId) {
    const c = await db.colaborador.findUnique({ where: { id: d.colaboradorId }, select: { empresaId: true } });
    if (!c || c.empresaId !== d.empresaId) return erro(400, "Colaborador não pertence à empresa.");
  }
  if (d.solicitacaoId) {
    const s = await db.solicitacao.findUnique({ where: { id: d.solicitacaoId }, select: { empresaId: true } });
    if (!s || s.empresaId !== d.empresaId) return erro(400, "Solicitação não pertence à empresa.");
  }

  const bytes = new Uint8Array(await arquivo.arrayBuffer());
  const mime = tipoReal(bytes);
  if (!mime || !MIME_PERMITIDOS[mime]) return erro(400, "Formato não aceito. Envie PDF, JPG ou PNG.", { arquivo: ["Envie PDF, JPG ou PNG."] });
  if (!mimeDeclaradoConfere(arquivo.type, mime)) return erro(400, "O conteúdo do arquivo não corresponde ao formato informado.", { arquivo: ["Conteúdo não corresponde à extensão do arquivo."] });

  const extensao = MIME_PERMITIDOS[mime].toLowerCase();
  const chave = chaveDocumento(d.empresaId, d.colaboradorId || null, extensao, randomUUID());
  try {
    await enviarArquivo(chave, bytes.buffer as ArrayBuffer, mime);
  } catch (e) {
    console.error("[documentos] envio", e);
    return erro(502, "Não foi possível enviar o arquivo ao Storage. Nada foi gravado.");
  }

  const dados = {
    empresaId: d.empresaId,
    colaboradorId: d.colaboradorId || null,
    solicitacaoId: d.solicitacaoId || null,
    tipo: d.tipo,
    nome: d.nome,
    storageKey: chave,
    mimeType: mime,
    tamanhoBytes: arquivo.size,
    validade: d.validade ? deIso(d.validade) : null,
    assinaturaPendente: d.assinaturaPendente === "true",
    enviadoPorId: usuario.id,
  };
  let doc;
  try {
    doc = await db.$transaction(async (tx) => {
      if (dados.colaboradorId) {
        // Trava compartilhada: espera uma troca de empresa ou exclusão em curso e confere de novo
        // a empresa, para o documento não ficar gravado na empresa antiga do colaborador.
        const linha = await tx.$queryRaw<{ empresaId: string }[]>`SELECT "empresaId" FROM "Colaborador" WHERE "id" = ${dados.colaboradorId} FOR SHARE`;
        if (linha[0]?.empresaId !== dados.empresaId) throw new ColaboradorMudou();
      }
      const r = await tx.documento.create({ data: dados });
      await registrarAuditoria({ usuarioId: usuario.id, empresaId: d.empresaId, entidade: "Documento", entidadeId: r.id, acao: "CRIAR", depois: { ...dados, storageKey: undefined } }, tx);
      return r;
    });
  } catch (e) {
    // Sem registro no banco o arquivo ficaria órfão no bucket: desfaz o envio desta requisição.
    await removerArquivoRecemEnviado(chave);
    if (e instanceof ColaboradorMudou) return erro(409, "O colaborador mudou de empresa ou foi excluído durante o envio. O envio foi desfeito.");
    console.error("[documentos] gravação", e);
    return erro(500, "Não foi possível registrar o documento. O envio foi desfeito.");
  }

  await sincronizarAlertasEmpresa(d.empresaId);
  revalidatePath("/", "layout");
  return Response.json({ ok: true, id: doc.id, mensagem: "Documento enviado." });
}
