"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { acao, ErroNegocio } from "@/lib/acao";
import { db } from "@/lib/db";
import { registrarAuditoria } from "@/lib/auditoria";
import { podeAcessarEmpresa } from "@/lib/escopo";
import { deIso } from "@/lib/datas";
import { sincronizarAlertasEmpresa } from "@/lib/alertas-geracao";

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
