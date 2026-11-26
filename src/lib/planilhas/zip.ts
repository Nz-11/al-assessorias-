// Leitura e escrita de ZIP (formato do .xlsx) com zlib do Node, sem dependências.
// Arquivos enviados são tratados como não confiáveis: limites de tamanho evitam "zip bombs".
import { crc32, deflateRawSync, inflateRawSync } from "node:zlib";

export class ErroArquivo extends Error {}

const LIMITE_ENTRADA = 50 * 1024 * 1024; // 50 MB descompactados por arquivo interno
const LIMITE_TOTAL = 120 * 1024 * 1024;
const LIMITE_ENTRADAS = 2000;

export type EntradaZip = { nome: string; ler: () => Uint8Array };

/** Lê o diretório central e devolve as entradas (o conteúdo é descompactado sob demanda). */
export function lerZip(buf: Uint8Array): Map<string, EntradaZip> {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let fimDir = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      fimDir = i;
      break;
    }
  }
  if (fimDir < 0) throw new ErroArquivo("Arquivo .xlsx corrompido (estrutura ZIP não encontrada).");
  const total = dv.getUint16(fimDir + 10, true);
  const inicioDir = dv.getUint32(fimDir + 16, true);
  if (total > LIMITE_ENTRADAS || inicioDir === 0xffffffff) throw new ErroArquivo("Arquivo .xlsx em formato não suportado.");

  const mapa = new Map<string, EntradaZip>();
  let p = inicioDir;
  let somaDeclarada = 0;
  for (let k = 0; k < total; k++) {
    if (p + 46 > buf.length || dv.getUint32(p, true) !== 0x02014b50) throw new ErroArquivo("Arquivo .xlsx corrompido (diretório inválido).");
    const metodo = dv.getUint16(p + 10, true);
    const tamCompactado = dv.getUint32(p + 20, true);
    const tamOriginal = dv.getUint32(p + 24, true);
    const nLen = dv.getUint16(p + 28, true);
    const eLen = dv.getUint16(p + 30, true);
    const cLen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const nome = new TextDecoder().decode(buf.subarray(p + 46, p + 46 + nLen));
    p += 46 + nLen + eLen + cLen;
    if (tamOriginal > LIMITE_ENTRADA) throw new ErroArquivo("Arquivo .xlsx grande demais para importação.");
    somaDeclarada += tamOriginal;
    if (somaDeclarada > LIMITE_TOTAL) throw new ErroArquivo("Arquivo .xlsx grande demais para importação.");
    mapa.set(nome, {
      nome,
      ler: () => {
        if (local + 30 > buf.length || dv.getUint32(local, true) !== 0x04034b50) throw new ErroArquivo("Arquivo .xlsx corrompido (entrada inválida).");
        const ini = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
        const dados = buf.subarray(ini, ini + tamCompactado);
        if (metodo === 0) return dados;
        if (metodo !== 8) throw new ErroArquivo("Arquivo .xlsx com compactação não suportada.");
        try {
          return new Uint8Array(inflateRawSync(dados, { maxOutputLength: LIMITE_ENTRADA }));
        } catch {
          throw new ErroArquivo("Arquivo .xlsx corrompido ou grande demais.");
        }
      },
    });
  }
  return mapa;
}

/** Gera um ZIP (deflate) com os arquivos informados. */
export function escreverZip(arquivos: { nome: string; dados: Uint8Array }[]): Uint8Array {
  const partes: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  const agora = new Date();
  const hora = (agora.getHours() << 11) | (agora.getMinutes() << 5) | (agora.getSeconds() >> 1);
  const data = ((agora.getFullYear() - 1980) << 9) | ((agora.getMonth() + 1) << 5) | agora.getDate();
  for (const a of arquivos) {
    const nome = new TextEncoder().encode(a.nome);
    const comp = new Uint8Array(deflateRawSync(a.dados));
    const crc = crc32(a.dados) >>> 0;
    const lh = new Uint8Array(30 + nome.length);
    const l = new DataView(lh.buffer);
    l.setUint32(0, 0x04034b50, true);
    l.setUint16(4, 20, true);
    l.setUint16(6, 0x0800, true); // nomes em UTF-8
    l.setUint16(8, 8, true);
    l.setUint16(10, hora, true);
    l.setUint16(12, data, true);
    l.setUint32(14, crc, true);
    l.setUint32(18, comp.length, true);
    l.setUint32(22, a.dados.length, true);
    l.setUint16(26, nome.length, true);
    lh.set(nome, 30);
    const ch = new Uint8Array(46 + nome.length);
    const c = new DataView(ch.buffer);
    c.setUint32(0, 0x02014b50, true);
    c.setUint16(4, 20, true);
    c.setUint16(6, 20, true);
    c.setUint16(8, 0x0800, true);
    c.setUint16(10, 8, true);
    c.setUint16(12, hora, true);
    c.setUint16(14, data, true);
    c.setUint32(16, crc, true);
    c.setUint32(20, comp.length, true);
    c.setUint32(24, a.dados.length, true);
    c.setUint16(28, nome.length, true);
    c.setUint32(42, offset, true);
    ch.set(nome, 46);
    partes.push(lh, comp);
    central.push(ch);
    offset += lh.length + comp.length;
  }
  const tamCentral = central.reduce((s, x) => s + x.length, 0);
  const fim = new Uint8Array(22);
  const f = new DataView(fim.buffer);
  f.setUint32(0, 0x06054b50, true);
  f.setUint16(8, arquivos.length, true);
  f.setUint16(10, arquivos.length, true);
  f.setUint32(12, tamCentral, true);
  f.setUint32(16, offset, true);
  const todas = [...partes, ...central, fim];
  const saida = new Uint8Array(todas.reduce((s, x) => s + x.length, 0));
  let o = 0;
  for (const x of todas) {
    saida.set(x, o);
    o += x.length;
  }
  return saida;
}
