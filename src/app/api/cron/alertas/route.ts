import { timingSafeEqual } from "node:crypto";
import { db } from "@/lib/db";
import { sincronizarAlertas } from "@/lib/alertas-geracao";

/**
 * Rotina diária de alertas (ex.: Vercel Cron às 6h). Exige o cabeçalho
 * Authorization: Bearer <CRON_SECRET>. Sem CRON_SECRET configurado, fica desativada.
 */
export async function GET(req: Request) {
  const segredo = process.env.CRON_SECRET;
  if (!segredo) return Response.json({ ok: false, erro: "CRON_SECRET não configurado." }, { status: 503 });
  const enviado = Buffer.from(req.headers.get("authorization") ?? "");
  const esperado = Buffer.from(`Bearer ${segredo}`);
  if (enviado.length !== esperado.length || !timingSafeEqual(enviado, esperado)) return Response.json({ ok: false }, { status: 401 });

  const empresas = await db.empresa.findMany({ where: { ativa: true }, select: { id: true } });
  const totais = { empresas: empresas.length, criados: 0, atualizados: 0, resolvidos: 0, falhas: 0 };
  for (const e of empresas) {
    try {
      const r = await sincronizarAlertas(e.id);
      totais.criados += r.criados;
      totais.atualizados += r.atualizados;
      totais.resolvidos += r.resolvidos;
    } catch (erro) {
      totais.falhas++;
      console.error("[cron alertas]", e.id, erro);
    }
  }
  return Response.json({ ok: totais.falhas === 0, ...totais });
}
