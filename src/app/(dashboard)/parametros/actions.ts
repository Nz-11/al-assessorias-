"use server";

import { revalidatePath } from "next/cache";
import { acao, ErroNegocio } from "@/lib/acao";
import { db } from "@/lib/db";
import { registrarAuditoria } from "@/lib/auditoria";
import { lerMoeda, schemaSalarioFamilia } from "@/lib/validacao/cadastros";

export const salvarSalarioFamilia = acao({ schema: schemaSalarioFamilia, perfis: ["ADMIN"] }, async (d, usuario) => {
  const dados = { cota: lerMoeda(d.cota), limiteRemuneracao: lerMoeda(d.limiteRemuneracao), norma: d.norma || null };

  await db.$transaction(async (tx) => {
    const antes = d.anoOriginal ? await tx.parametroSalarioFamilia.findUnique({ where: { ano: d.anoOriginal } }) : null;
    if (d.anoOriginal && !antes) throw new ErroNegocio("Parâmetro não encontrado.");
    if (d.anoOriginal !== d.ano) {
      const existe = await tx.parametroSalarioFamilia.findUnique({ where: { ano: d.ano } });
      if (existe) throw new ErroNegocio(`Já existem parâmetros para ${d.ano}. Edite a linha desse ano.`);
    }
    // Trocar o ano de uma linha = mover o registro (o ano é a chave).
    if (antes && d.anoOriginal !== d.ano) await tx.parametroSalarioFamilia.delete({ where: { ano: antes.ano } });
    await tx.parametroSalarioFamilia.upsert({
      where: { ano: d.ano },
      update: dados,
      create: { ano: d.ano, ...dados },
    });
    await registrarAuditoria(
      {
        usuarioId: usuario.id,
        entidade: "ParametroSalarioFamilia",
        entidadeId: String(d.ano),
        acao: antes ? "ATUALIZAR" : "CRIAR",
        antes,
        depois: { ano: d.ano, ...dados },
      },
      tx,
    );
  });

  revalidatePath("/parametros");
  return { ok: true as const, mensagem: `Salário-família ${d.ano} salvo.` };
});
