// Utilitários mínimos de XML para planilhas. Não há resolução de entidades externas:
// documentos com DOCTYPE/ENTITY são recusados (proteção contra XXE e "billion laughs").
import { ErroArquivo } from "./zip";

export function texto(bytes: Uint8Array): string {
  const s = new TextDecoder("utf-8").decode(bytes);
  if (/<!DOCTYPE|<!ENTITY/i.test(s.slice(0, 4096))) throw new ErroArquivo("Arquivo com declarações XML não permitidas.");
  return s;
}

export function decodificarEntidades(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|lt|gt|amp|quot|apos|nbsp);/g, (_, e: string) => {
    if (e[0] === "#") {
      const n = e[1] === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : "";
    }
    return ({ lt: "<", gt: ">", amp: "&", quot: '"', apos: "'", nbsp: " " } as Record<string, string>)[e];
  });
}

export function escaparXml(s: string): string {
  // Remove caracteres de controle inválidos em XML 1.0.
  return s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Valor de um atributo dentro de uma tag (ex.: attr('<c r="A1" t="s">', 'r')). */
export function atributo(tag: string, nome: string): string | null {
  const m = new RegExp(`\\s${nome}="([^"]*)"`).exec(tag);
  return m ? decodificarEntidades(m[1]) : null;
}
