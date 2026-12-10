// Importação de notas de fornecedor por planilha (sem dependências de servidor).
// Uma linha por nota. Nada é estimado: linha com campo obrigatório ilegível é recusada com o motivo.
import type { Celula } from "@/lib/planilhas/xlsx";
import { lerData, lerValor } from "@/lib/extrato";
import { gerarParcelas, MAX_PARCELAS, type Condicao, type Forma } from "@/lib/contas-pagar";

export const MAX_LINHAS_IMPORTACAO = 300;

/** Colunas do modelo, na ordem. As marcadas com * são obrigatórias. */
export const COLUNAS_MODELO = [
  { titulo: "Fornecedor*", exemplo: "Papelaria Central Ltda" },
  { titulo: "Nº da nota*", exemplo: "12345" },
  { titulo: "Valor total*", exemplo: 1500 },
  { titulo: "Vencimento*", exemplo: "1º vencimento, se parcelado" },
  { titulo: "Parcelas", exemplo: 3 },
  { titulo: "Forma de pagamento*", exemplo: "Boleto, Pix ou Cartão" },
  { titulo: "Observação", exemplo: "" },
] as const;

type Campo = "fornecedor" | "numero" | "valor" | "vencimento" | "parcelas" | "forma" | "condicao" | "observacao";

export type LinhaImportada = {
  linha: number; // número da linha na planilha (1 = primeira)
  fornecedor: string;
  numero: string;
  valorCentavos: number | null;
  vencimento: string | null;
  parcelas: number;
  condicao: Condicao;
  forma: Forma | null;
  observacao: string;
  erros: string[];
  parcelasGeradas: { vencimento: string; centavos: number }[];
};

/** Linha devolvida na prévia da importação. */
export type LinhaPrevia = {
  linha: number;
  fornecedor: string;
  numero: string;
  valor: number | null;
  vencimento: string | null;
  parcelas: number;
  forma: string | null;
  erros: string[];
};

export type ResultadoImportacao = { linhaCabecalho: number; linhas: LinhaImportada[] } | { erro: string };

const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
const texto = (c: Celula | undefined) => (c === null || c === undefined ? "" : typeof c === "number" ? (Number.isInteger(c) ? String(c) : String(c)) : String(c)).trim();

/** Qual campo uma célula de cabeçalho representa. */
function campoDoCabecalho(c: Celula): Campo | null {
  const s = semAcento(texto(c)).replace(/[*:]/g, "").replace(/\s+/g, " ");
  if (!s) return null;
  if (s.includes("fornecedor") || s.includes("razao social") || s === "emitente") return "fornecedor";
  if (s.includes("parcela")) return "parcelas";
  if (s.includes("venc")) return "vencimento";
  if (s.includes("forma") || s.includes("meio de pagamento") || s === "pagamento") return "forma";
  if (s.includes("condic")) return "condicao";
  if (s.includes("obs")) return "observacao";
  if (s.includes("valor")) return "valor";
  if (/^(n|no|n\.|nº|n°|num|numero|nf|nfe|nf-e|nota)\b/.test(s) || s.includes("nota") || s.includes("numero")) return "numero";
  return null;
}

export function lerForma(c: Celula | undefined): Forma | null {
  const s = semAcento(texto(c));
  if (!s) return null;
  if (s.includes("boleto")) return "BOLETO";
  if (s === "pix" || s.includes("pix")) return "PIX";
  if (s.includes("cartao") || s.includes("credito") || s.includes("debito")) return "CARTAO";
  return null;
}

/**
 * Interpreta as linhas cruas da planilha. Procura o cabeçalho nas 20 primeiras linhas
 * (precisa de Fornecedor, Valor e Vencimento) e valida cada linha seguinte.
 */
export function interpretarPlanilhaContas(linhas: Celula[][]): ResultadoImportacao {
  let cabecalho = -1;
  let mapa: Partial<Record<Campo, number>> = {};
  for (let i = 0; i < Math.min(20, linhas.length); i++) {
    const m: Partial<Record<Campo, number>> = {};
    linhas[i].forEach((c, j) => {
      const campo = campoDoCabecalho(c);
      if (campo && m[campo] === undefined) m[campo] = j;
    });
    if (m.fornecedor !== undefined && m.valor !== undefined && m.vencimento !== undefined) {
      cabecalho = i;
      mapa = m;
      break;
    }
  }
  if (cabecalho < 0) return { erro: "Não encontrei o cabeçalho. A planilha precisa das colunas Fornecedor, Nº da nota, Valor total, Vencimento e Forma de pagamento (use o modelo)." };
  if (mapa.numero === undefined) return { erro: "Falta a coluna “Nº da nota”." };
  if (mapa.forma === undefined) return { erro: "Falta a coluna “Forma de pagamento”." };

  const dados = linhas.slice(cabecalho + 1).map((l, k) => ({ l, linha: cabecalho + 2 + k })).filter(({ l }) => l.some((c) => texto(c) !== ""));
  if (dados.length === 0) return { erro: "A planilha não tem nenhuma nota abaixo do cabeçalho." };
  if (dados.length > MAX_LINHAS_IMPORTACAO) return { erro: `No máximo ${MAX_LINHAS_IMPORTACAO} notas por importação. Divida a planilha.` };

  const vistas = new Map<string, number>();
  const resultado = dados.map(({ l, linha }): LinhaImportada => {
    const erros: string[] = [];
    const pega = (c: Campo) => (mapa[c] === undefined ? undefined : l[mapa[c]!]);

    const fornecedor = texto(pega("fornecedor")).replace(/\s+/g, " ").slice(0, 200);
    if (semAcento(fornecedor).startsWith("exemplo")) erros.push("Linha de exemplo do modelo: apague-a.");
    else if (fornecedor.length < 2) erros.push("Fornecedor vazio.");
    else if (fornecedor.length > 120) erros.push("Fornecedor com mais de 120 caracteres.");

    const numero = texto(pega("numero"));
    if (!numero) erros.push("Nº da nota vazio.");
    else if (numero.length > 30) erros.push("Nº da nota com mais de 30 caracteres.");

    const valorCentavos = lerValor(pega("valor") ?? null);
    if (valorCentavos === null) erros.push("Valor total ilegível.");
    else if (valorCentavos <= 0) erros.push("Valor total precisa ser maior que zero.");

    const vencimento = lerData(pega("vencimento") ?? null);
    if (!vencimento) erros.push("Vencimento ilegível (use dd/mm/aaaa).");

    let parcelas = 1;
    const p = pega("parcelas");
    if (texto(p) !== "") {
      const n = typeof p === "number" ? p : Number(texto(p).replace(/x$/i, "").trim());
      if (!Number.isInteger(n) || n < 1 || n > MAX_PARCELAS) erros.push(`Parcelas deve ser um número inteiro de 1 a ${MAX_PARCELAS}.`);
      else parcelas = n;
    }
    const cond = semAcento(texto(pega("condicao")));
    if (cond.includes("parcel") && parcelas < 2) erros.push("Condição “parcelado” com menos de 2 parcelas.");
    if (cond.includes("vista") && parcelas > 1) erros.push("Condição “à vista” com mais de uma parcela.");

    const forma = lerForma(pega("forma"));
    if (!forma) erros.push("Forma de pagamento deve ser Boleto, Pix ou Cartão.");

    const observacao = texto(pega("observacao")).slice(0, 500);

    const chave = `${semAcento(fornecedor)}|${numero}`;
    if (fornecedor && numero) {
      const anterior = vistas.get(chave);
      if (anterior) erros.push(`Nota repetida na planilha (linha ${anterior}).`);
      else vistas.set(chave, linha);
    }

    const parcelasGeradas = erros.length === 0 && valorCentavos && vencimento ? gerarParcelas(valorCentavos, parcelas, vencimento) : [];
    if (erros.length === 0 && parcelasGeradas.some((x) => x.centavos <= 0)) erros.push("Valor pequeno demais para o número de parcelas.");

    return { linha, fornecedor, numero, valorCentavos, vencimento, parcelas, condicao: parcelas > 1 ? "PARCELADO" : "A_VISTA", forma, observacao, erros, parcelasGeradas };
  });

  return { linhaCabecalho: cabecalho + 1, linhas: resultado };
}
