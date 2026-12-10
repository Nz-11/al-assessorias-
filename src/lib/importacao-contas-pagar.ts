// Importação de notas de fornecedor por planilha (sem dependências de servidor).
// Uma linha por nota. Obrigatórios: fornecedor, valor total e vencimento. Nº da nota e forma de
// pagamento são opcionais (sem número = "S/N"; sem forma = forma padrão escolhida na tela).
// As colunas são reconhecidas pelo cabeçalho ou indicadas pelo usuário (mapeamento manual).
import type { Celula } from "@/lib/planilhas/xlsx";
import { lerData, lerValor } from "@/lib/extrato";
import { FORMAS, gerarParcelas, MAX_PARCELAS, type Condicao, type Forma } from "@/lib/contas-pagar";

export const MAX_LINHAS_IMPORTACAO = 300;
export const SEM_NUMERO = "S/N";

/** Colunas do modelo, na ordem. As marcadas com * são obrigatórias. */
export const COLUNAS_MODELO = [
  { titulo: "Fornecedor*", exemplo: "Papelaria Central Ltda" },
  { titulo: "Nº da nota", exemplo: "12345" },
  { titulo: "Valor total*", exemplo: 1500 },
  { titulo: "Vencimento*", exemplo: "1º vencimento, se parcelado" },
  { titulo: "Parcelas", exemplo: 3 },
  { titulo: "Forma de pagamento", exemplo: "Boleto, Pix ou Cartão" },
  { titulo: "Observação", exemplo: "" },
] as const;

export const CAMPOS = ["fornecedor", "numero", "valor", "vencimento", "parcelas", "forma", "observacao"] as const;
export type Campo = (typeof CAMPOS)[number];
export const CAMPOS_OBRIGATORIOS: readonly Campo[] = ["fornecedor", "valor", "vencimento"];
export const ROTULO_CAMPO: Record<Campo, string> = {
  fornecedor: "Fornecedor",
  numero: "Nº da nota",
  valor: "Valor total",
  vencimento: "Vencimento",
  parcelas: "Parcelas",
  forma: "Forma de pagamento",
  observacao: "Observação",
};

/** Coluna (índice 0) de cada campo; -1 ou ausente = não existe na planilha. */
export type Mapa = Partial<Record<Campo, number>>;

/** Mapeamento escolhido pelo usuário: linha do cabeçalho (índice 0; -1 = sem cabeçalho) e colunas. */
export type Mapeamento = { linhaCabecalho: number; colunas: Mapa };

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

/** Primeiras linhas da planilha, em texto, para o usuário indicar as colunas. */
export type Amostra = { linhas: string[][]; colunas: number; sugestao: Mapeamento };

export type ResultadoImportacao =
  | { mapeamento: Mapeamento; linhas: LinhaImportada[] }
  | { mapear: Amostra; motivo: string }
  | { erro: string };

const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
const texto = (c: Celula | undefined) => (c === null || c === undefined ? "" : String(c)).trim();

/** Qual campo uma célula de cabeçalho representa. */
function campoDoCabecalho(c: Celula): Campo | null {
  const s = semAcento(texto(c)).replace(/[*:]/g, "").replace(/\s+/g, " ");
  if (!s || s.length > 60) return null;
  if (s.includes("fornecedor") || s.includes("razao social") || s.includes("favorecido") || s.includes("beneficiario") || s === "emitente" || s === "credor") return "fornecedor";
  if (s.includes("parcela")) return "parcelas";
  if (s.includes("venc") || s === "data de pagamento" || s === "data pagamento") return "vencimento";
  if (s.includes("forma") || s.includes("meio de pagamento") || s === "pagamento" || s === "tipo de pagamento") return "forma";
  if (s.includes("obs") || s.includes("historico") || s.includes("descricao")) return "observacao";
  if (s.includes("valor") || s === "total" || s === "vlr" || s.startsWith("vlr")) return "valor";
  if (/^(n|no|n\.|nº|n°|num|numero|nf|nfe|nf-e|nota)\b/.test(s) || s.includes("nota") || s.includes("numero") || s.includes("documento")) return "numero";
  return null;
}

/** Procura o cabeçalho nas 20 primeiras linhas. null quando não reconhece as obrigatórias. */
export function detectarCabecalho(linhas: Celula[][]): Mapeamento | null {
  for (let i = 0; i < Math.min(20, linhas.length); i++) {
    const m: Mapa = {};
    (linhas[i] ?? []).forEach((c, j) => {
      const campo = campoDoCabecalho(c);
      if (campo && m[campo] === undefined) m[campo] = j;
    });
    if (CAMPOS_OBRIGATORIOS.every((c) => m[c] !== undefined)) return { linhaCabecalho: i, colunas: m };
  }
  return null;
}

export function lerForma(c: Celula | undefined): Forma | null {
  const s = semAcento(texto(c));
  if (!s) return null;
  if (s.includes("boleto")) return "BOLETO";
  if (s.includes("pix")) return "PIX";
  if (s.includes("cartao") || s.includes("credito") || s.includes("debito")) return "CARTAO";
  return null;
}

export function amostra(linhas: Celula[][], sugestao: Mapeamento): Amostra {
  const primeiras = linhas.slice(0, 15);
  const colunas = Math.min(30, Math.max(0, ...primeiras.map((l) => l.length)));
  return {
    linhas: primeiras.map((l) => Array.from({ length: colunas }, (_, j) => texto(l[j]).slice(0, 40))),
    colunas,
    sugestao,
  };
}

/** Sugestão quando não há cabeçalho reconhecível: o que der para adivinhar pela 1ª linha com conteúdo. */
function sugerir(linhas: Celula[][]): Mapeamento {
  const parcial: Mapa = {};
  for (let i = 0; i < Math.min(20, linhas.length); i++) {
    (linhas[i] ?? []).forEach((c, j) => {
      const campo = campoDoCabecalho(c);
      if (campo && parcial[campo] === undefined) parcial[campo] = j;
    });
    if (Object.keys(parcial).length >= 2) return { linhaCabecalho: i, colunas: parcial };
  }
  return { linhaCabecalho: 0, colunas: {} };
}

/**
 * Interpreta as linhas cruas da planilha. Sem `mapeamento`, tenta reconhecer o cabeçalho; se não
 * conseguir, devolve uma amostra para o usuário indicar as colunas. Com `mapeamento`, usa o informado.
 */
export function interpretarPlanilhaContas(linhas: Celula[][], opcoes: { mapeamento?: Mapeamento; formaPadrao?: Forma | null } = {}): ResultadoImportacao {
  if (linhas.every((l) => l.every((c) => texto(c) === ""))) return { erro: "A planilha está vazia." };

  const mapeamento = opcoes.mapeamento ?? detectarCabecalho(linhas);
  if (!mapeamento) return { mapear: amostra(linhas, sugerir(linhas)), motivo: "Não reconheci os nomes das colunas. Indique abaixo qual coluna é cada informação." };
  const faltando = CAMPOS_OBRIGATORIOS.filter((c) => mapeamento.colunas[c] === undefined || mapeamento.colunas[c]! < 0);
  if (faltando.length) return { mapear: amostra(linhas, mapeamento), motivo: `Indique a coluna de: ${faltando.map((c) => ROTULO_CAMPO[c]).join(", ")}.` };
  const col = (c: Campo) => (mapeamento.colunas[c] === undefined || mapeamento.colunas[c]! < 0 ? undefined : mapeamento.colunas[c]);
  const formaPadrao = opcoes.formaPadrao && (FORMAS as readonly string[]).includes(opcoes.formaPadrao) ? opcoes.formaPadrao : null;

  const inicio = mapeamento.linhaCabecalho + 1; // -1 (sem cabeçalho) começa na linha 0
  const dados = linhas
    .slice(inicio)
    .map((l, k) => ({ l, linha: inicio + 1 + k }))
    .filter(({ l }) => l.some((c) => texto(c) !== ""));
  if (dados.length === 0) return { erro: "Não há nenhuma nota abaixo do cabeçalho." };
  if (dados.length > MAX_LINHAS_IMPORTACAO) return { erro: `No máximo ${MAX_LINHAS_IMPORTACAO} notas por importação. Divida a planilha.` };

  const vistas = new Map<string, number>();
  const resultado = dados.map(({ l, linha }): LinhaImportada => {
    const erros: string[] = [];
    const pega = (c: Campo) => {
      const j = col(c);
      return j === undefined ? undefined : l[j];
    };

    const fornecedor = texto(pega("fornecedor")).replace(/\s+/g, " ").slice(0, 200);
    if (semAcento(fornecedor).startsWith("exemplo")) erros.push("Linha de exemplo do modelo: apague-a.");
    else if (fornecedor.length < 2) erros.push("Fornecedor vazio.");
    else if (fornecedor.length > 120) erros.push("Fornecedor com mais de 120 caracteres.");

    const numero = texto(pega("numero")) || SEM_NUMERO;
    if (numero.length > 30) erros.push("Nº da nota com mais de 30 caracteres.");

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

    const celulaForma = pega("forma");
    let forma: Forma | null = lerForma(celulaForma);
    if (!forma && texto(celulaForma) !== "") erros.push("Forma de pagamento deve ser Boleto, Pix ou Cartão.");
    else if (!forma) {
      forma = formaPadrao;
      if (!forma) erros.push("Sem forma de pagamento: escolha a forma padrão.");
    }

    const observacao = texto(pega("observacao")).slice(0, 500);

    // Repetição só é conferida quando há número de nota.
    if (fornecedor && numero !== SEM_NUMERO) {
      const chave = `${semAcento(fornecedor)}|${numero}`;
      const anterior = vistas.get(chave);
      if (anterior) erros.push(`Nota repetida na planilha (linha ${anterior}).`);
      else vistas.set(chave, linha);
    }

    const parcelasGeradas = erros.length === 0 && valorCentavos && vencimento ? gerarParcelas(valorCentavos, parcelas, vencimento) : [];
    if (erros.length === 0 && parcelasGeradas.some((x) => x.centavos <= 0)) erros.push("Valor pequeno demais para o número de parcelas.");

    return { linha, fornecedor, numero, valorCentavos, vencimento, parcelas, condicao: parcelas > 1 ? "PARCELADO" : "A_VISTA", forma, observacao, erros, parcelasGeradas };
  });

  return { mapeamento, linhas: resultado };
}
