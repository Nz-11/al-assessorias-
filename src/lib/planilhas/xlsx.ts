// Leitura (primeira planilha) e escrita de arquivos .xlsx (Office Open XML).
// Fórmulas NUNCA são executadas: lê-se só o último valor calculado gravado no arquivo.
// Macros (.xlsm/vbaProject) e objetos externos são ignorados.
import { atributo, decodificarEntidades, escaparXml, texto } from "./xml";
import { ErroArquivo, escreverZip, lerZip } from "./zip";

export type Celula = string | number | boolean | null;

const LIMITE_LINHAS = 20000;
const LIMITE_COLUNAS = 100;

function colunaParaIndice(ref: string): number {
  const letras = /^[A-Z]+/.exec(ref)?.[0] ?? "A";
  let n = 0;
  for (const ch of letras) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

function textoDosRuns(xml: string): string {
  // Concatena <t> (inclusive de runs <r>), ignorando a guia fonética <rPh>.
  const semFonetica = xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, "");
  let r = "";
  for (const m of semFonetica.matchAll(/<t(?:\s[^>]*)?\/>|<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)) r += decodificarEntidades(m[1] ?? "");
  return r;
}

export function lerXlsx(buf: Uint8Array): Celula[][] {
  const zip = lerZip(buf);
  const pega = (nome: string) => zip.get(nome) ?? zip.get(nome.replace(/^\//, ""));
  const wb = pega("xl/workbook.xml");
  if (!wb) throw new ErroArquivo("Arquivo .xlsx sem planilha (xl/workbook.xml ausente).");
  const wbXml = texto(wb.ler());
  const primeira = /<sheet\b[^>]*>/.exec(wbXml)?.[0];
  if (!primeira) throw new ErroArquivo("O arquivo não contém planilhas.");
  const rid = atributo(primeira, "r:id");

  let caminho = "xl/worksheets/sheet1.xml";
  const rels = pega("xl/_rels/workbook.xml.rels");
  if (rels && rid) {
    const relXml = texto(rels.ler());
    for (const m of relXml.matchAll(/<Relationship\b[^>]*>/g)) {
      if (atributo(m[0], "Id") === rid) {
        const alvo = atributo(m[0], "Target") ?? "";
        caminho = alvo.startsWith("/") ? alvo.slice(1) : `xl/${alvo.replace(/^\.\//, "")}`;
      }
    }
  }
  const folha = pega(caminho);
  if (!folha) throw new ErroArquivo("Planilha não encontrada dentro do arquivo.");

  const compartilhadas: string[] = [];
  const sst = pega("xl/sharedStrings.xml");
  if (sst) for (const m of texto(sst.ler()).matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)) compartilhadas.push(textoDosRuns(m[1] ?? ""));

  const linhas: Celula[][] = [];
  const xml = texto(folha.ler());
  let proximaLinha = 0;
  for (const mr of xml.matchAll(/<row\b[^>]*\/>|<row\b([^>]*)>([\s\S]*?)<\/row>/g)) {
    const r = mr[1] ? Number(atributo(`<row ${mr[1]}>`, "r")) - 1 : proximaLinha;
    const idx = Number.isFinite(r) && r >= 0 ? r : proximaLinha;
    proximaLinha = idx + 1;
    if (idx >= LIMITE_LINHAS) throw new ErroArquivo(`A planilha passa de ${LIMITE_LINHAS} linhas.`);
    const linha: Celula[] = [];
    let proximaCol = 0;
    for (const mc of (mr[2] ?? "").matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const tag = `<c ${mc[1]}>`;
      const ref = atributo(tag, "r");
      const col = ref ? colunaParaIndice(ref) : proximaCol;
      proximaCol = col + 1;
      if (col >= LIMITE_COLUNAS) continue;
      const tipo = atributo(tag, "t");
      const corpo = mc[2] ?? "";
      const v = /<v>([\s\S]*?)<\/v>/.exec(corpo)?.[1];
      let valor: Celula = null;
      if (tipo === "s") valor = v !== undefined ? (compartilhadas[Number(v)] ?? "") : null;
      else if (tipo === "inlineStr") valor = textoDosRuns(/<is>([\s\S]*?)<\/is>/.exec(corpo)?.[1] ?? "");
      else if (tipo === "str") valor = v !== undefined ? decodificarEntidades(v) : null;
      else if (tipo === "b") valor = v === "1";
      else if (tipo === "e") valor = null;
      else if (v !== undefined) {
        const n = Number(v);
        valor = Number.isFinite(n) ? n : decodificarEntidades(v);
      }
      linha[col] = valor;
    }
    for (let i = 0; i < linha.length; i++) if (linha[i] === undefined) linha[i] = null;
    linhas[idx] = linha;
  }
  for (let i = 0; i < linhas.length; i++) if (!linhas[i]) linhas[i] = [];
  return linhas;
}

// ───────────── Escrita ─────────────

export type TipoColuna = "texto" | "numero" | "moeda" | "data" | "inteiro";
export type PlanilhaSaida = {
  nome: string;
  colunas: { titulo: string; tipo?: TipoColuna; largura?: number }[];
  linhas: (string | number | Date | null | undefined)[][];
};

const ESTILO: Record<TipoColuna | "cabecalho", number> = { texto: 0, cabecalho: 1, data: 2, moeda: 3, numero: 4, inteiro: 5 };

function nomeColuna(i: number): string {
  let s = "";
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

function nomePlanilha(nome: string, usados: Set<string>): string {
  let base = nome.replace(/[[\]:*?/\\]/g, " ").trim().slice(0, 31) || "Planilha";
  let n = 2;
  while (usados.has(base.toLowerCase())) base = `${base.slice(0, 27)} (${n++})`;
  usados.add(base.toLowerCase());
  return base;
}

/** Texto que começa com =, +, -, @ é gravado como texto puro (nunca vira fórmula). */
function celula(ref: string, v: string | number | Date | null | undefined, tipo: TipoColuna): string {
  if (v === null || v === undefined || v === "") return "";
  if (v instanceof Date) {
    const serial = v.getTime() / 86_400_000 + 25569;
    return `<c r="${ref}" s="${ESTILO.data}"><v>${serial}</v></c>`;
  }
  if (typeof v === "number" && Number.isFinite(v)) return `<c r="${ref}" s="${ESTILO[tipo === "texto" ? "numero" : tipo]}"><v>${v}</v></c>`;
  return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${escaparXml(String(v))}</t></is></c>`;
}

export function escreverXlsx(planilhas: PlanilhaSaida[]): Uint8Array {
  const enc = new TextEncoder();
  const usados = new Set<string>();
  const nomes = planilhas.map((p) => nomePlanilha(p.nome, usados));
  const arquivos: { nome: string; dados: Uint8Array }[] = [];

  arquivos.push({
    nome: "[Content_Types].xml",
    dados: enc.encode(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${planilhas
        .map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)
        .join("")}</Types>`,
    ),
  });
  arquivos.push({
    nome: "_rels/.rels",
    dados: enc.encode(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    ),
  });
  arquivos.push({
    nome: "xl/workbook.xml",
    dados: enc.encode(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${nomes
        .map((n, i) => `<sheet name="${escaparXml(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
        .join("")}</sheets></workbook>`,
    ),
  });
  arquivos.push({
    nome: "xl/_rels/workbook.xml.rels",
    dados: enc.encode(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${planilhas
        .map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`)
        .join("")}<Relationship Id="rId${planilhas.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    ),
  });
  // Estilos: 0 padrão, 1 cabeçalho em negrito, 2 data, 3 moeda, 4 número, 5 inteiro
  arquivos.push({
    nome: "xl/styles.xml",
    dados: enc.encode(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/><numFmt numFmtId="165" formatCode="#,##0.00"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEFEFEF"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="6"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="1" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs></styleSheet>`,
    ),
  });

  planilhas.forEach((p, i) => {
    const cols = p.colunas
      .map((c, j) => `<col min="${j + 1}" max="${j + 1}" width="${c.largura ?? Math.min(60, Math.max(c.tipo === "data" ? 14 : 10, c.titulo.length + 4))}" customWidth="1"/>`)
      .join("");
    const cab = `<row r="1">${p.colunas.map((c, j) => `<c r="${nomeColuna(j)}1" t="inlineStr" s="${ESTILO.cabecalho}"><is><t xml:space="preserve">${escaparXml(c.titulo)}</t></is></c>`).join("")}</row>`;
    const corpo = p.linhas
      .map((l, k) => `<row r="${k + 2}">${l.map((v, j) => celula(`${nomeColuna(j)}${k + 2}`, v, p.colunas[j]?.tipo ?? "texto")).join("")}</row>`)
      .join("");
    const ultimaCol = nomeColuna(Math.max(0, p.colunas.length - 1));
    const filtro = p.linhas.length > 0 ? `<autoFilter ref="A1:${ultimaCol}${p.linhas.length + 1}"/>` : "";
    arquivos.push({
      nome: `xl/worksheets/sheet${i + 1}.xml`,
      dados: enc.encode(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>${cols ? `<cols>${cols}</cols>` : ""}<sheetData>${cab}${corpo}</sheetData>${filtro}</worksheet>`,
      ),
    });
  });
  return escreverZip(arquivos);
}
