// Entrada única para ler planilhas enviadas (CSV, XLSX, XLS e .xls salvo como HTML).
// O conteúdo é tratado como não confiável: só valores de células são lidos.
import { decodificarEntidades } from "./xml";
import { lerXls } from "./xls";
import { lerXlsx, type Celula } from "./xlsx";
import { ErroArquivo } from "./zip";

export { ErroArquivo };
export type { Celula };
export type FormatoPlanilha = "CSV" | "XLSX" | "XLS" | "HTML";

export const TAMANHO_MAXIMO_PLANILHA = 5 * 1024 * 1024;
export const EXTENSOES_PLANILHA = [".csv", ".xlsx", ".xls"];

/** Decodifica texto: UTF-8 (com ou sem BOM) ou, se inválido, Windows-1252 (comum em bancos). */
export function decodificarTexto(bytes: Uint8Array): string {
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return new TextDecoder("utf-8").decode(bytes.subarray(3));
  if ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff)) return new TextDecoder(bytes[0] === 0xff ? "utf-16le" : "utf-16be").decode(bytes.subarray(2));
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** CSV (RFC 4180) com detecção do separador: ponto e vírgula, vírgula ou tabulação. */
export function lerCsv(conteudo: string): Celula[][] {
  const amostra = conteudo.split(/\r?\n/).filter((l) => l.trim()).slice(0, 15);
  const contar = (sep: string) => amostra.map((l) => l.replace(/"[^"]*"/g, "").split(sep).length - 1);
  let separador = ";";
  let melhor = -1;
  for (const s of [";", ",", "\t"]) {
    const c = contar(s);
    const moda = c.sort((a, b) => a - b)[Math.floor(c.length / 2)] ?? 0;
    if (moda > melhor) {
      melhor = moda;
      separador = s;
    }
  }
  const linhas: Celula[][] = [];
  let linha: Celula[] = [];
  let campo = "";
  let aspas = false;
  for (let i = 0; i < conteudo.length; i++) {
    const ch = conteudo[i];
    if (aspas) {
      if (ch === '"') {
        if (conteudo[i + 1] === '"') {
          campo += '"';
          i++;
        } else aspas = false;
      } else campo += ch;
    } else if (ch === '"' && campo === "") aspas = true;
    else if (ch === separador) {
      linha.push(campo);
      campo = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && conteudo[i + 1] === "\n") i++;
      linha.push(campo);
      linhas.push(linha);
      if (linhas.length > 20000) throw new ErroArquivo("O arquivo passa de 20000 linhas.");
      linha = [];
      campo = "";
    } else campo += ch;
  }
  if (campo !== "" || linha.length) {
    linha.push(campo);
    linhas.push(linha);
  }
  return linhas.map((l) => l.map((c) => (typeof c === "string" ? c.trim() : c)));
}

/** Tabela HTML (vários bancos exportam ".xls" que na verdade é HTML). Scripts são descartados. */
export function lerTabelaHtml(conteudo: string): Celula[][] {
  const limpo = conteudo.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, "").replace(/<!--[\s\S]*?-->/g, "");
  const linhas: Celula[][] = [];
  for (const tr of limpo.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const celulas: Celula[] = [];
    for (const td of tr[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)) {
      celulas.push(decodificarEntidades(td[1].replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim());
    }
    linhas.push(celulas);
    if (linhas.length > 20000) throw new ErroArquivo("O arquivo passa de 20000 linhas.");
  }
  if (linhas.length === 0) throw new ErroArquivo("Nenhuma tabela encontrada no arquivo.");
  return linhas;
}

/** Lê o arquivo pelo conteúdo real (não só pela extensão) e devolve as linhas da primeira planilha. */
export function lerPlanilha(bytes: Uint8Array, nomeArquivo: string): { formato: FormatoPlanilha; linhas: Celula[][] } {
  const ext = /\.[^.]+$/.exec(nomeArquivo.toLowerCase())?.[0] ?? "";
  if (!EXTENSOES_PLANILHA.includes(ext)) throw new ErroArquivo("Formato não aceito. Envie .xlsx, .xls ou .csv.");
  if (bytes.length === 0) throw new ErroArquivo("Arquivo vazio.");
  if (bytes.length > TAMANHO_MAXIMO_PLANILHA) throw new ErroArquivo("Arquivo acima de 5 MB.");
  const zip = bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
  const ole = bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0;
  if (zip) {
    if (ext === ".csv") throw new ErroArquivo("O arquivo tem extensão .csv mas é uma planilha Excel. Renomeie para .xlsx.");
    return { formato: "XLSX", linhas: lerXlsx(bytes) };
  }
  if (ole) return { formato: "XLS", linhas: lerXls(bytes) };
  // Texto: binários desconhecidos são recusados
  const inicio = bytes.subarray(0, 4096);
  if (inicio.some((b) => b === 0)) throw new ErroArquivo("Conteúdo do arquivo não reconhecido como planilha.");
  const texto = decodificarTexto(bytes);
  if (/<table\b/i.test(texto.slice(0, 200_000)) || /<html\b/i.test(texto.slice(0, 2048))) return { formato: "HTML", linhas: lerTabelaHtml(texto) };
  if (ext === ".xlsx") throw new ErroArquivo("O arquivo não é um .xlsx válido.");
  return { formato: "CSV", linhas: lerCsv(texto) };
}
