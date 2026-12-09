"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { acao, ErroNegocio } from "@/lib/acao";
import { db } from "@/lib/db";
import { registrarAuditoria } from "@/lib/auditoria";
import { empresasPermitidas, podeAcessarEmpresa } from "@/lib/escopo";
import { sincronizarAlertas } from "@/lib/alertas-geracao";

const EQUIPE = ["ADMIN", "ANALISTA"] as const;

export const atualizarStatusAlerta = acao(
  {
    schema: z.object({ id: z.string().min(1), status: z.enum(["PENDENTE", "CONCLUIDO", "IGNORADO"]), motivo: z.string().trim().max(500) }),
    perfis: [...EQUIPE],
  },
  async (d, usuario) => {
    const a = await db.alerta.findUnique({ where: { id: d.id }, select: { id: true, empresaId: true, status: true, titulo: true } });
    if (!a || !(await podeAcessarEmpresa(usuario, a.empresaId))) throw new ErroNegocio("Alerta não encontrado.");
    if (a.status === d.status) return { ok: true as const, mensagem: "Nada mudou." };
    if (d.status === "IGNORADO" && d.motivo.length < 3) return { ok: false as const, erro: "Informe o motivo para ignorar.", campos: { motivo: ["Informe o motivo."] } };
    await db.$transaction(async (tx) => {
      // Confere empresa e status na própria gravação: o alerta pode ter sido movido (troca de
      // empresa do colaborador), removido (exclusão) ou alterado por outra pessoa.
      const r = await tx.alerta.updateMany({
        where: { id: a.id, empresaId: a.empresaId, status: a.status },
        data: d.status === "PENDENTE" ? { status: "PENDENTE", concluidoEm: null, concluidoPorId: null } : { status: d.status, concluidoEm: new Date(), concluidoPorId: usuario.id },
      });
      if (r.count === 0) throw new ErroNegocio("O alerta foi alterado, movido ou removido. Atualize a página.");
      await registrarAuditoria(
        { usuarioId: usuario.id, empresaId: a.empresaId, entidade: "Alerta", entidadeId: a.id, acao: "STATUS", antes: { status: a.status }, depois: { status: d.status, motivo: d.motivo || undefined } },
        tx,
      );
    });
    revalidatePath("/", "layout");
    return { ok: true as const, mensagem: d.status === "CONCLUIDO" ? "Alerta concluído." : d.status === "IGNORADO" ? "Alerta ignorado." : "Alerta reaberto." };
  },
);

/** Recalcula os alertas das empresas do acesso (ou de uma empresa). */
export const recalcularAlertas = acao({ schema: z.object({ empresaId: z.string() }), perfis: [...EQUIPE] }, async (d, usuario) => {
  const permitidas = (await empresasPermitidas(usuario)).map((e) => e.id);
  const alvo = d.empresaId ? [d.empresaId] : permitidas;
  if (d.empresaId && !permitidas.includes(d.empresaId)) throw new ErroNegocio("Empresa fora do seu acesso.");
  let criados = 0;
  let resolvidos = 0;
  for (const id of alvo) {
    const r = await sincronizarAlertas(id);
    criados += r.criados;
    resolvidos += r.resolvidos;
  }
  revalidatePath("/", "layout");
  return { ok: true as const, mensagem: `Alertas atualizados: ${criados} novos, ${resolvidos} resolvidos automaticamente.` };
});
