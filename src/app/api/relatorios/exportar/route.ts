import type { NextRequest } from "next/server";
import { obterUsuarioAtual } from "@/lib/sessao";
import { nomeDoEscopo, resolverEscopo } from "@/lib/escopo";
import { hoje } from "@/lib/datas";
import { lerPeriodo, mesDeData } from "@/lib/periodo";
import { gerarRelatorio, relatorioCsv } from "@/lib/dal/relatorios";

/** Exporta o relatório do período em CSV, com o mesmo escopo de empresas da tela. */
export async function GET(req: NextRequest) {
  const usuario = await obterUsuarioAtual();
  if (!usuario) return new Response("Sessão expirada.", { status: 401 });
  const sp = req.nextUrl.searchParams;
  const escopo = await resolverEscopo(usuario, sp.get("empresa") ?? undefined);
  if (escopo.empresaIds.length === 0) return new Response("Nenhuma empresa no seu acesso.", { status: 404 });
  const { de, ate } = lerPeriodo(sp.get("de") ?? undefined, sp.get("ate") ?? undefined, mesDeData(hoje()));
  const r = await gerarRelatorio(escopo.empresaIds, de, ate);
  const nome = `relatorio-${r.periodo.de}${r.periodo.ate !== r.periodo.de ? `-a-${r.periodo.ate}` : ""}.csv`;
  return new Response(relatorioCsv(r, nomeDoEscopo(escopo)), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${nome}"`,
      "cache-control": "no-store",
    },
  });
}
