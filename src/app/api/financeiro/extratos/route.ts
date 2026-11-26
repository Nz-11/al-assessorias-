import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { obterUsuarioAtual, eEquipe } from "@/lib/sessao";
import { podeAcessarEmpresa } from "@/lib/escopo";
import { registrarAuditoria } from "@/lib/auditoria";
import { deIso, diasEntre } from "@/lib/datas";
import { estruturaFinanceira, MSG_ESTRUTURA_COMPLETA } from "@/lib/dal/financeiro";
import { ErroArquivo, lerPlanilha } from "@/lib/planilhas";
import { detectarMapeamento, interpretarExtrato, type Mapeamento } from "@/lib/extrato";

const resposta = (status: number, corpo: object) => Response.json(corpo, { status });
const erro = (status: number, mensagem: string) => resposta(status, { ok: false, erro: mensagem });

const DATA = /^\d{4}-\d{2}-\d{2}$/;
const schemaCampos = z.object({
  contaBancariaId: z.string().min(1),
  de: z.string().regex(DATA),
  ate: z.string().regex(DATA),
  acao: z.enum(["previa", "importar"]),
  mapeamento: z.string().optional(),
});
const schemaMapeamento = z.object({
  linhaCabecalho: z.number().int().min(0).max(1000),
  data: z.number().int().min(0).max(99),
  descricao: z.number().int().min(-1).max(99),
  documento: z.number().int().min(0).max(99).nullable(),
  valor: z.number().int().min(0).max(99).nullable(),
  credito: z.number().int().min(0).max(99).nullable(),
  debito: z.number().int().min(0).max(99).nullable(),
});

/**
 * Importação de extrato (multipart). acao=previa: só lê e devolve a prévia (nada é gravado).
 * acao=importar: relê o MESMO arquivo no servidor e grava apenas as linhas válidas e inéditas.
 */
export async function POST(req: Request) {
  const origem = req.headers.get("origin");
  if (origem && new URL(origem).host !== req.headers.get("host")) return erro(403, "Origem não permitida.");
  const usuario = await obterUsuarioAtual();
  if (!usuario) return erro(401, "Sessão expirada. Entre novamente.");
  if (!eEquipe(usuario)) return erro(403, "Você não tem permissão para esta ação.");
  if (!(await estruturaFinanceira()).completa) return erro(503, MSG_ESTRUTURA_COMPLETA);

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return erro(400, "Envio inválido.");
  }
  const campos = schemaCampos.safeParse(Object.fromEntries([...form.entries()].filter(([k]) => k !== "arquivo")));
  if (!campos.success) return erro(400, "Selecione a conta e o período.");
  const c = campos.data;
  if (c.ate < c.de) return erro(400, "O fim do período é anterior ao início.");
  if (diasEntre(deIso(c.de), deIso(c.ate)) > 400) return erro(400, "Período máximo de 13 meses por importação.");

  const conta = await db.contaBancaria.findUnique({ where: { id: c.contaBancariaId } });
  if (!conta || !(await podeAcessarEmpresa(usuario, conta.empresaId))) return erro(404, "Conta bancária não encontrada.");
  if (!conta.ativa) return erro(400, "Conta bancária desativada.");

  const arquivo = form.get("arquivo");
  if (!(arquivo instanceof File) || arquivo.size === 0) return erro(400, "Selecione o arquivo do extrato.");
  const bytes = new Uint8Array(await arquivo.arrayBuffer());
  const nome = arquivo.name.slice(0, 200);

  let lido;
  try {
    lido = lerPlanilha(bytes, nome);
  } catch (e) {
    if (e instanceof ErroArquivo) return erro(400, e.message);
    console.error("[extrato] leitura", e);
    return erro(400, "Não foi possível ler o arquivo. Confira se é um extrato em .xlsx, .xls ou .csv.");
  }

  let mapeamento: Mapeamento | null = null;
  if (c.mapeamento) {
    let bruto: unknown = null;
    try {
      bruto = JSON.parse(c.mapeamento);
    } catch {
      return erro(400, "Mapeamento de colunas inválido.");
    }
    const m = schemaMapeamento.safeParse(bruto);
    if (!m.success || (m.data.valor === null && (m.data.credito === null || m.data.debito === null))) return erro(400, "Mapeamento de colunas inválido.");
    mapeamento = m.data;
  } else mapeamento = detectarMapeamento(lido.linhas);

  const amostra = lido.linhas.slice(0, 40).map((l) => l.slice(0, 12).map((v) => (v === null ? "" : String(v).slice(0, 80))));
  if (!mapeamento) {
    return resposta(200, { ok: true, precisaMapeamento: true, formato: lido.formato, amostra, mensagem: "Não identificamos as colunas automaticamente. Indique quais colunas são data, descrição e valor." });
  }

  const arquivoHash = createHash("sha256").update(bytes).digest("hex");
  const chaveDe = (partes: string) => createHash("sha256").update(`${conta.id}|${partes}`).digest("hex");
  const linhas = interpretarExtrato(lido.linhas, mapeamento, { de: c.de, ate: c.ate }, chaveDe);

  // Duplicidade com o que já foi importado nesta conta
  const chaves = linhas.filter((l) => l.chave).map((l) => l.chave!);
  const existentes = new Set<string>();
  for (let i = 0; i < chaves.length; i += 1000) {
    const r = await db.movimentacaoBancaria.findMany({ where: { contaBancariaId: conta.id, chave: { in: chaves.slice(i, i + 1000) } }, select: { chave: true } });
    for (const x of r) existentes.add(x.chave);
  }
  for (const l of linhas) if (l.chave && existentes.has(l.chave) && (l.situacao === "VALIDA" || l.situacao === "FORA_DO_PERIODO")) Object.assign(l, { situacao: "DUPLICADA_BANCO", motivo: "Movimentação já importada nesta conta" });
  const arquivoRepetido = await db.importacaoExtrato.findFirst({ where: { contaBancariaId: conta.id, arquivoHash }, select: { criadoEm: true, arquivoNome: true } });

  const validas = linhas.filter((l) => l.situacao === "VALIDA");
  const contagem = linhas.reduce<Record<string, number>>((a, l) => ((a[l.situacao] = (a[l.situacao] ?? 0) + 1), a), {});
  const resumo = {
    total: linhas.length,
    contagem,
    creditos: validas.filter((l) => l.valorCentavos! > 0).reduce((s, l) => s + l.valorCentavos!, 0) / 100,
    debitos: validas.filter((l) => l.valorCentavos! < 0).reduce((s, l) => s + l.valorCentavos!, 0) / 100,
    arquivoRepetido: arquivoRepetido ? { em: arquivoRepetido.criadoEm, nome: arquivoRepetido.arquivoNome } : null,
  };

  if (c.acao === "previa") {
    return resposta(200, { ok: true, formato: lido.formato, mapeamento, amostra, resumo, linhas: linhas.slice(0, 1500).map((l) => ({ ...l, chave: undefined })) });
  }

  if (validas.length === 0) return erro(400, "Nenhuma movimentação nova e válida para importar.");
  const importacao = await db.$transaction(async (tx) => {
    const imp = await tx.importacaoExtrato.create({
      data: {
        empresaId: conta.empresaId,
        contaBancariaId: conta.id,
        arquivoNome: nome,
        arquivoHash,
        formato: lido.formato,
        periodoInicio: deIso(c.de),
        periodoFim: deIso(c.ate),
        totalLinhas: linhas.length,
        importadas: 0,
        duplicadas: contagem.DUPLICADA_BANCO ?? 0,
        ignoradas: linhas.length - validas.length,
        usuarioId: usuario.id,
      },
    });
    const r = await tx.movimentacaoBancaria.createMany({
      data: validas.map((l) => ({
        empresaId: conta.empresaId,
        contaBancariaId: conta.id,
        importacaoId: imp.id,
        linhaArquivo: l.linha,
        data: deIso(l.data!),
        descricao: l.descricao,
        documento: l.documento,
        valor: (l.valorCentavos! / 100).toFixed(2),
        chave: l.chave!,
      })),
      skipDuplicates: true, // corrida com outra importação simultânea
    });
    await tx.importacaoExtrato.update({ where: { id: imp.id }, data: { importadas: r.count, duplicadas: (contagem.DUPLICADA_BANCO ?? 0) + (validas.length - r.count) } });
    await registrarAuditoria(
      { usuarioId: usuario.id, empresaId: conta.empresaId, entidade: "ImportacaoExtrato", entidadeId: imp.id, acao: "CRIAR", depois: { conta: conta.nome, arquivo: nome, formato: lido.formato, periodo: `${c.de} a ${c.ate}`, importadas: r.count, total: linhas.length, arquivoHash } },
      tx,
    );
    return { id: imp.id, importadas: r.count };
  });

  revalidatePath("/financeiro", "layout");
  return resposta(200, { ok: true, importacaoId: importacao.id, mensagem: `${importacao.importadas} movimentações importadas. Nenhum lançamento foi alterado.` });
}
