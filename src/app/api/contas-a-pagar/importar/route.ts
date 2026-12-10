import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { eEquipe, obterUsuarioAtual } from "@/lib/sessao";
import { podeAcessarEmpresa } from "@/lib/escopo";
import { registrarAuditoria } from "@/lib/auditoria";
import { estruturaFinanceira, MSG_ESTRUTURA_BASICA, tabelaFinanceiroAusente } from "@/lib/dal/financeiro";
import { ErroArquivo, EXTENSOES_PLANILHA, lerPlanilha, TAMANHO_MAXIMO_PLANILHA } from "@/lib/planilhas";
import { amostra, CAMPOS, interpretarPlanilhaContas, SEM_NUMERO, type LinhaImportada, type LinhaPrevia, type Mapeamento } from "@/lib/importacao-contas-pagar";
import { FORMAS } from "@/lib/contas-pagar";
import { chaveNota, criarNotaFornecedor, MSG_MIGRATION_CONTAS_PAGAR, notasJaLancadas, tabelaNotaAusente } from "@/lib/contas-pagar-servidor";

const resposta = (status: number, corpo: object) => Response.json(corpo, { status, headers: { "cache-control": "no-store" } });
const erro = (status: number, mensagem: string) => resposta(status, { ok: false, erro: mensagem });

const schemaCampos = z.object({
  empresaId: z.string().min(1).max(64),
  acao: z.enum(["previa", "importar"]),
  formaPadrao: z.enum(FORMAS).nullable(),
  mapeamento: z.string().max(2000).nullable(),
});
const indice = z.number().int().min(-1).max(99);
const schemaMapeamento = z.object({
  linhaCabecalho: z.number().int().min(-1).max(1000),
  colunas: z.object(Object.fromEntries(CAMPOS.map((c) => [c, indice.optional()])) as Record<(typeof CAMPOS)[number], z.ZodOptional<typeof indice>>),
});

const previa = (l: LinhaImportada, jaLancada: boolean): LinhaPrevia => ({
  linha: l.linha,
  fornecedor: l.fornecedor,
  numero: l.numero,
  valor: l.valorCentavos === null ? null : l.valorCentavos / 100,
  vencimento: l.vencimento,
  parcelas: l.parcelas,
  forma: l.forma,
  erros: jaLancada ? [...l.erros, "Nota já lançada para este fornecedor."] : l.erros,
});

/**
 * Importação de notas de fornecedor por planilha (multipart: empresaId, acao, arquivo). Somente a equipe.
 * acao=previa: lê e devolve cada linha com os erros (nada é gravado).
 * acao=importar: relê o MESMO arquivo e grava só as linhas válidas e ainda não lançadas, tudo numa transação.
 */
export async function POST(req: Request) {
  const origem = req.headers.get("origin");
  if (origem && new URL(origem).host !== req.headers.get("host")) return erro(403, "Origem não permitida.");
  const usuario = await obterUsuarioAtual();
  if (!usuario) return erro(401, "Sessão expirada. Entre novamente.");
  if (!eEquipe(usuario)) return erro(403, "Você não tem permissão para esta ação.");
  const { lancamentos, completa } = await estruturaFinanceira();
  if (!lancamentos) return erro(503, MSG_ESTRUTURA_BASICA);

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return erro(400, "Envio inválido.");
  }
  const campos = schemaCampos.safeParse({
    empresaId: form.get("empresaId"),
    acao: form.get("acao"),
    formaPadrao: form.get("formaPadrao") || null,
    mapeamento: form.get("mapeamento") || null,
  });
  if (!campos.success) return erro(400, "Selecione a empresa.");
  const { empresaId, acao, formaPadrao } = campos.data;
  let mapeamento: Mapeamento | undefined;
  if (campos.data.mapeamento) {
    let bruto: unknown = null;
    try {
      bruto = JSON.parse(campos.data.mapeamento);
    } catch {
      return erro(400, "Indicação de colunas inválida.");
    }
    const m = schemaMapeamento.safeParse(bruto);
    if (!m.success) return erro(400, "Indicação de colunas inválida.");
    mapeamento = m.data;
  }
  if (!(await podeAcessarEmpresa(usuario, empresaId))) return erro(404, "Empresa não encontrada.");
  const empresa = await db.empresa.findUnique({ where: { id: empresaId }, select: { ativa: true } });
  if (!empresa?.ativa) return erro(400, "Empresa inativa ou inexistente.");

  const arquivo = form.get("arquivo");
  if (!(arquivo instanceof File) || arquivo.size === 0) return erro(400, "Selecione a planilha.");
  if (arquivo.size > TAMANHO_MAXIMO_PLANILHA) return erro(400, "Planilha acima de 5 MB.");
  const nome = arquivo.name.slice(0, 200);
  if (!EXTENSOES_PLANILHA.some((x) => nome.toLowerCase().endsWith(x))) return erro(400, "Envie um arquivo .xlsx, .xls ou .csv.");

  let lido;
  try {
    lido = lerPlanilha(new Uint8Array(await arquivo.arrayBuffer()), nome);
  } catch (e) {
    if (e instanceof ErroArquivo) return erro(400, e.message);
    console.error("[contas-a-pagar] leitura da planilha", e);
    return erro(400, "Não foi possível ler a planilha. Confira se é .xlsx, .xls ou .csv.");
  }
  const r = interpretarPlanilhaContas(lido.linhas, { mapeamento, formaPadrao });
  if ("erro" in r) return erro(400, r.erro);
  // Colunas não reconhecidas: devolve a amostra para o usuário indicar (nada é gravado).
  if ("mapear" in r) return acao === "previa" ? resposta(200, { ok: true, mapear: r.mapear, motivo: r.motivo }) : erro(400, r.motivo);

  try {
    const ja = await notasJaLancadas(empresaId, r.linhas.filter((l) => l.numero !== SEM_NUMERO).map((l) => l.numero));
    const jaLancada = (l: LinhaImportada) => l.numero !== SEM_NUMERO && ja.has(chaveNota(l.fornecedor, l.numero));
    const linhas = r.linhas.map((l) => previa(l, jaLancada(l)));
    const validas = r.linhas.filter((l) => l.erros.length === 0 && !jaLancada(l));

    if (acao === "previa") return resposta(200, { ok: true, linhas, validas: validas.length, mapeamento: r.mapeamento, amostra: amostra(lido.linhas, r.mapeamento) });
    if (validas.length === 0) return erro(400, "Nenhuma linha válida para importar.");

    const ids = await db.$transaction(
      async (tx) => {
        const criados: string[] = [];
        for (const l of validas) {
          criados.push(
            await criarNotaFornecedor(
              tx,
              {
                empresaId,
                fornecedor: l.fornecedor,
                numero: l.numero,
                totalCentavos: l.valorCentavos!,
                condicao: l.condicao,
                formaPagamento: l.forma!,
                parcelas: l.parcelasGeradas,
                observacao: l.observacao,
              },
              usuario.id,
              completa,
              "PLANILHA",
            ),
          );
        }
        await registrarAuditoria(
          { usuarioId: usuario.id, empresaId, entidade: "NotaFornecedor", entidadeId: "importacao", acao: "CRIAR", depois: { descricao: `Importação de planilha: ${criados.length} notas`, arquivo: nome, ignoradas: r.linhas.length - criados.length } },
          tx,
        );
        return criados;
      },
      { timeout: 60_000, maxWait: 10_000 },
    );

    revalidatePath("/contas-a-pagar");
    revalidatePath("/financeiro", "layout");
    revalidatePath("/calendario");
    const ignoradas = r.linhas.length - ids.length;
    return resposta(200, { ok: true, importadas: ids.length, ignoradas, mensagem: `${ids.length} ${ids.length === 1 ? "nota importada" : "notas importadas"}${ignoradas ? `; ${ignoradas} ${ignoradas === 1 ? "linha ignorada" : "linhas ignoradas"}` : ""}.` });
  } catch (e) {
    if (tabelaNotaAusente(e)) return erro(503, MSG_MIGRATION_CONTAS_PAGAR);
    if (tabelaFinanceiroAusente(e)) return erro(503, MSG_ESTRUTURA_BASICA);
    console.error("[contas-a-pagar] importação", e);
    return erro(500, "Não foi possível importar. Nada foi gravado. Tente novamente.");
  }
}
