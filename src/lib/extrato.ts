// Interpretação de extratos bancários importados (sem dependências de servidor).
// Recebe as linhas cruas da planilha e devolve movimentações normalizadas, com o motivo
// de cada linha recusada. Nada é estimado: linha sem data ou valor legível é recusada.
import type { Celula } from "@/lib/planilhas/xlsx";

export type Mapeamento = {
  linhaCabecalho: number; // índice (0) da linha de cabeçalho
  data: number;
  descricao: number;
  documento: number | null;
  valor: number | null; // valor com sinal
  credito: number | null;
  debito: number | null;
};

export type LinhaExtrato = {
  linha: number; // número da linha no arquivo (1 = primeira)
  data: string | null; // aaaa-mm-dd
  descricao: string;
  documento: string | null;
  valorCentavos: number | null; // + crédito / − débito
  situacao: "VALIDA" | "ERRO" | "FORA_DO_PERIODO" | "IGNORADA" | "DUPLICADA_BANCO";
  motivo?: string;
  /** Alerta que não impede a importação (ex.: linha idêntica a outra do mesmo arquivo). */
  aviso?: string;
  chave?: string;
};

const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
const textoCelula = (c: Celula | undefined) => (c === null || c === undefined ? "" : String(c).trim());

/** Procura a linha de cabeçalho nas primeiras 30 linhas e identifica as colunas. */
export function detectarMapeamento(linhas: Celula[][]): Mapeamento | null {
  for (let i = 0; i < Math.min(30, linhas.length); i++) {
    const cab = (linhas[i] ?? []).map((c) => semAcento(textoCelula(c)));
    const acha = (teste: (s: string) => boolean, exceto: number[] = []) => cab.findIndex((s, j) => s && !exceto.includes(j) && teste(s));
    const data = acha((s) => /^(data|dt|date)\b/.test(s) || s === "data lancamento" || s === "data movimento");
    if (data < 0) continue;
    const valor = acha((s) => /^(valor|montante|amount|vlr)\b/.test(s) && !/saldo/.test(s), [data]);
    const credito = acha((s) => /^(credito|entrada|entradas|creditos)\b/.test(s), [data]);
    const debito = acha((s) => /^(debito|saida|saidas|debitos)\b/.test(s), [data]);
    if (valor < 0 && (credito < 0 || debito < 0)) continue;
    const descricao = acha((s) => /descri|historico|lancamento|memo|detalhe|complemento/.test(s), [data, valor, credito, debito]);
    const documento = acha((s) => /^(documento|doc|n.? ?doc|numero|nr|num\.? ?doc|cheque|n.? documento)\b/.test(s), [data, valor, credito, debito, descricao]);
    return {
      linhaCabecalho: i,
      data,
      descricao: descricao >= 0 ? descricao : -1,
      documento: documento >= 0 ? documento : null,
      valor: valor >= 0 ? valor : null,
      credito: valor >= 0 ? null : credito,
      debito: valor >= 0 ? null : debito,
    };
  }
  return null;
}

/** Data de célula: número serial do Excel ou texto dd/mm/aaaa, dd/mm/aa, aaaa-mm-dd, dd-mm-aaaa, dd.mm.aaaa. */
export function lerData(c: Celula): string | null {
  const iso = (a: number, m: number, d: number) => {
    const dt = new Date(Date.UTC(a, m - 1, d));
    if (dt.getUTCFullYear() !== a || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d || a < 2000 || a > 2100) return null;
    return dt.toISOString().slice(0, 10);
  };
  if (typeof c === "number") {
    if (c < 36526 || c > 73051) return null; // 2000-01-01 a 2100-01-01
    const dt = new Date(Math.round((c - 25569) * 86_400_000));
    return dt.toISOString().slice(0, 10);
  }
  const s = textoCelula(c);
  let m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})(?:\s.*)?$/.exec(s);
  if (m) {
    const ano = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    return iso(ano, Number(m[2]), Number(m[1]));
  }
  m = /^(\d{4})-(\d{2})-(\d{2})(?:[T\s].*)?$/.exec(s);
  if (m) return iso(Number(m[1]), Number(m[2]), Number(m[3]));
  return null;
}

/**
 * Valor em centavos. Aceita número ou texto: "1.234,56", "-1.234,56", "1234.56", "(1.234,56)",
 * "R$ 1.234,56", "1.234,56 D" / "C", "1.234,56-". Devolve null se não for legível.
 */
export function lerValor(c: Celula): number | null {
  if (typeof c === "number") return Number.isFinite(c) ? Math.round(c * 100) : null;
  let s = textoCelula(c).replace(/\s+/g, " ");
  if (!s) return null;
  let negativo = false;
  if (/^\(.*\)$/.test(s)) {
    negativo = true;
    s = s.slice(1, -1);
  }
  const sufixo = /\s?([DC])$/i.exec(s);
  if (sufixo) {
    if (sufixo[1].toUpperCase() === "D") negativo = !negativo;
    s = s.slice(0, sufixo.index);
  }
  s = s.replace(/^R\$\s?/i, "").replace(/R\$/i, "").trim();
  if (s.endsWith("-")) {
    negativo = !negativo;
    s = s.slice(0, -1);
  }
  if (s.startsWith("-")) {
    negativo = !negativo;
    s = s.slice(1);
  } else if (s.startsWith("+")) s = s.slice(1);
  s = s.trim();
  let normal: string;
  if (s.includes(",") && s.includes(".")) normal = s.lastIndexOf(",") > s.lastIndexOf(".") ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  else if (s.includes(",")) normal = s.replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) normal = s.replace(/\./g, "");
  else normal = s;
  if (!/^\d+(\.\d+)?$/.test(normal)) return null;
  const centavos = Math.round(Number(normal) * 100);
  return negativo ? -centavos : centavos;
}

export function normalizarDescricao(s: string): string {
  return semAcento(s).replace(/\s+/g, " ");
}

/**
 * Converte as linhas em movimentações. `chaveDe` gera o identificador de duplicidade
 * (data, valor, descrição, documento e a ocorrência dentro do arquivo).
 */
export function interpretarExtrato(
  linhas: Celula[][],
  m: Mapeamento,
  periodo: { de: string; ate: string },
  chaveDe: (partes: string) => string,
): LinhaExtrato[] {
  const saida: LinhaExtrato[] = [];
  const ocorrencias = new Map<string, number>();
  for (let i = m.linhaCabecalho + 1; i < linhas.length; i++) {
    const l = linhas[i] ?? [];
    if (l.every((c) => textoCelula(c) === "")) continue;
    const descricao = m.descricao >= 0 ? textoCelula(l[m.descricao]).slice(0, 300) : "";
    const documento = m.documento !== null ? textoCelula(l[m.documento]).slice(0, 60) || null : null;
    const base = { linha: i + 1, descricao, documento };
    const data = lerData(l[m.data] ?? null);

    let valor: number | null;
    if (m.valor !== null) valor = lerValor(l[m.valor] ?? null);
    else {
      const cr = textoCelula(l[m.credito!]) ? lerValor(l[m.credito!] ?? null) : 0;
      const db = textoCelula(l[m.debito!]) ? lerValor(l[m.debito!] ?? null) : 0;
      valor = cr === null || db === null ? null : Math.abs(cr) - Math.abs(db);
    }

    if (/^saldo\b|saldo anterior|saldo do dia|saldo final|saldo disponivel/.test(normalizarDescricao(descricao))) {
      saida.push({ ...base, data, valorCentavos: valor, situacao: "IGNORADA", motivo: "Linha de saldo (não é movimentação)" });
      continue;
    }
    if (!data) {
      saida.push({ ...base, data: null, valorCentavos: valor, situacao: "ERRO", motivo: `Data ilegível: “${textoCelula(l[m.data])}”` });
      continue;
    }
    if (valor === null) {
      saida.push({ ...base, data, valorCentavos: null, situacao: "ERRO", motivo: "Valor ilegível" });
      continue;
    }
    if (valor === 0) {
      saida.push({ ...base, data, valorCentavos: 0, situacao: "IGNORADA", motivo: "Valor zero" });
      continue;
    }
    if (!descricao) {
      saida.push({ ...base, data, valorCentavos: valor, situacao: "ERRO", motivo: "Sem descrição" });
      continue;
    }
    const identidade = `${data}|${valor}|${normalizarDescricao(descricao)}|${documento ?? ""}`;
    const n = (ocorrencias.get(identidade) ?? 0) + 1;
    ocorrencias.set(identidade, n);
    const chave = chaveDe(`${identidade}|${n}`);
    if (data < periodo.de || data > periodo.ate) {
      saida.push({ ...base, data, valorCentavos: valor, situacao: "FORA_DO_PERIODO", motivo: "Data fora do período selecionado", chave });
      continue;
    }
    saida.push({
      ...base,
      data,
      valorCentavos: valor,
      situacao: "VALIDA",
      chave,
      aviso: n > 1 ? `Linha idêntica a outra deste arquivo (${n}ª ocorrência). Confira se não é repetição.` : undefined,
    });
  }
  return saida;
}

export const ROTULO_SITUACAO_LINHA: Record<LinhaExtrato["situacao"], string> = {
  VALIDA: "Será importada",
  ERRO: "Erro",
  FORA_DO_PERIODO: "Fora do período",
  IGNORADA: "Ignorada",
  DUPLICADA_BANCO: "Já importada",
};
