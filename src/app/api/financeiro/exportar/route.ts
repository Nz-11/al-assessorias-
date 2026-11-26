import type { NextRequest } from "next/server";
import { eEquipe, obterUsuarioAtual } from "@/lib/sessao";
import { podeAcessarEmpresa, resolverEscopo } from "@/lib/escopo";
import { deIso, hoje } from "@/lib/datas";
import { db } from "@/lib/db";
import { estruturaFinanceira } from "@/lib/dal/financeiro";
import { nomesEmpresas, planilhasConciliacao, planilhasLancamentos, planilhasNotas } from "@/lib/dal/exportacoes";
import { escreverXlsx, type PlanilhaSaida } from "@/lib/planilhas/xlsx";
import type { SituacaoFinanceiraNota } from "@/lib/notas";

const DATA = /^\d{4}-\d{2}-\d{2}$/;
const TIPOS = ["lancamentos", "movimentacoes", "conciliacao", "divergencias", "notas"] as const;

const slug = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase()
    .slice(0, 40) || "empresa";

/** Exportações do Financeiro em Excel (.xlsx), organizadas por empresa e período. */
export async function GET(req: NextRequest) {
  const usuario = await obterUsuarioAtual();
  if (!usuario) return new Response("Sessão expirada.", { status: 401 });
  if (!eEquipe(usuario)) return new Response("Sem permissão.", { status: 403 });
  const sp = req.nextUrl.searchParams;
  const tipo = sp.get("tipo") as (typeof TIPOS)[number];
  const de = sp.get("de") ?? "";
  const ate = sp.get("ate") ?? "";
  if (!TIPOS.includes(tipo) || !DATA.test(de) || !DATA.test(ate) || ate < de) return new Response("Parâmetros inválidos.", { status: 400 });
  const estrutura = await estruturaFinanceira();
  if (!estrutura.lancamentos || (tipo !== "lancamentos" && !estrutura.completa)) return new Response("Estrutura do banco pendente para esta exportação.", { status: 503 });

  const inicio = deIso(de);
  const fim = deIso(ate);
  let planilhas: PlanilhaSaida[];
  let nomeEmpresa: string;
  let complemento = "";

  if (tipo === "movimentacoes" || tipo === "conciliacao" || tipo === "divergencias") {
    const contaId = sp.get("conta") ?? "";
    const conta = await db.contaBancaria.findUnique({ where: { id: contaId }, select: { empresaId: true } });
    if (!conta || !(await podeAcessarEmpresa(usuario, conta.empresaId))) return new Response("Conta bancária não encontrada.", { status: 404 });
    const r = await planilhasConciliacao(contaId, inicio, fim, usuario.nome, tipo === "divergencias");
    if (!r) return new Response("Conta bancária não encontrada.", { status: 404 });
    // "movimentacoes": só a lista importada; "conciliacao": resumo + resultado + lançamentos sem movimentação
    planilhas = tipo === "movimentacoes" ? [r.planilhas[0], r.planilhas[1]] : r.planilhas;
    nomeEmpresa = r.empresa;
    complemento = `_${slug(r.conta)}`;
  } else {
    const escopo = await resolverEscopo(usuario, sp.get("empresa") ?? undefined);
    if (escopo.empresaIds.length === 0) return new Response("Nenhuma empresa no seu acesso.", { status: 404 });
    const empresas = await nomesEmpresas(escopo.empresaIds);
    nomeEmpresa = escopo.todas ? "todas-as-empresas" : empresas[0].nomeFantasia;
    if (tipo === "lancamentos") {
      const base = (["vencimento", "competencia", "pagamento"] as const).find((b) => b === sp.get("base")) ?? "vencimento";
      planilhas = await planilhasLancamentos(empresas, inicio, fim, usuario.nome, hoje(), estrutura.completa ? base : base === "competencia" ? "vencimento" : base);
    } else {
      const t = sp.get("tipoNota");
      const s = sp.get("situacao");
      planilhas = await planilhasNotas(
        empresas,
        {
          de: inicio,
          ate: fim,
          tipo: t === "ENTRADA" || t === "SAIDA" ? t : undefined,
          situacao: s === "ATIVA" || s === "CANCELADA" ? s : undefined,
          financeiro: (sp.get("financeiro") || undefined) as SituacaoFinanceiraNota | undefined,
          busca: sp.get("busca")?.slice(0, 80) || undefined,
        },
        usuario.nome,
        hoje(),
      );
    }
  }

  const arquivo = escreverXlsx(planilhas);
  const nome = `${tipo}_${slug(nomeEmpresa)}${complemento}_${de}_a_${ate}.xlsx`;
  return new Response(arquivo as unknown as BodyInit, {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="${nome}"`,
      "cache-control": "no-store",
    },
  });
}
