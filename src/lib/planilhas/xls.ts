// Leitura da primeira planilha de arquivos .xls (BIFF8, Excel 97–2003) dentro de um
// contêiner OLE2/CFB. Somente valores: fórmulas não são executadas (usa-se o resultado
// gravado), macros e objetos são ignorados. Arquivos protegidos por senha são recusados.
import type { Celula } from "./xlsx";
import { ErroArquivo } from "./zip";

const FIM_CADEIA = 0xfffffffe;
const LIMITE_LINHAS = 20000;
const LIMITE_COLUNAS = 100;

function lerCfb(buf: Uint8Array, nomesFluxo: string[]): Uint8Array {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if (buf.length < 512 || dv.getUint32(0, true) !== 0xe011cfd0 || dv.getUint32(4, true) !== 0xe11ab1a1) {
    throw new ErroArquivo("Arquivo .xls inválido.");
  }
  const tamSetor = 1 << dv.getUint16(0x1e, true);
  const tamMini = 1 << dv.getUint16(0x20, true);
  if (tamSetor !== 512 && tamSetor !== 4096) throw new ErroArquivo("Arquivo .xls inválido (setor).");
  const setorDir = dv.getUint32(0x30, true);
  const corteMini = dv.getUint32(0x38, true);
  const setorMiniFat = dv.getUint32(0x3c, true);
  let setorDifat = dv.getUint32(0x44, true);
  const nDifat = dv.getUint32(0x48, true);
  const maxSetores = Math.ceil(buf.length / tamSetor) + 1;
  const off = (s: number) => (s + 1) * tamSetor;

  // Setores da FAT (cabeçalho + DIFAT encadeada)
  const setoresFat: number[] = [];
  for (let i = 0; i < 109; i++) {
    const s = dv.getUint32(0x4c + i * 4, true);
    if (s < maxSetores) setoresFat.push(s);
  }
  for (let k = 0; k < nDifat && setorDifat < maxSetores; k++) {
    const base = off(setorDifat);
    const n = tamSetor / 4 - 1;
    for (let i = 0; i < n; i++) {
      const s = dv.getUint32(base + i * 4, true);
      if (s < maxSetores) setoresFat.push(s);
    }
    setorDifat = dv.getUint32(base + n * 4, true);
  }
  const fat: number[] = [];
  for (const s of setoresFat) {
    const base = off(s);
    if (base + tamSetor > buf.length) break;
    for (let i = 0; i < tamSetor / 4; i++) fat.push(dv.getUint32(base + i * 4, true));
  }
  const cadeia = (ini: number, tabela: number[]) => {
    const r: number[] = [];
    const vistos = new Set<number>();
    for (let s = ini; s !== FIM_CADEIA && s < tabela.length; s = tabela[s]) {
      if (vistos.has(s) || r.length > tabela.length) throw new ErroArquivo("Arquivo .xls corrompido (cadeia circular).");
      vistos.add(s);
      r.push(s);
    }
    return r;
  };
  const lerCadeia = (ini: number, tamanho?: number) => {
    const setores = cadeia(ini, fat);
    const saida = new Uint8Array(setores.length * tamSetor);
    setores.forEach((s, i) => saida.set(buf.subarray(off(s), off(s) + tamSetor), i * tamSetor));
    return tamanho !== undefined ? saida.subarray(0, tamanho) : saida;
  };

  const dir = lerCadeia(setorDir);
  const ddv = new DataView(dir.buffer, dir.byteOffset, dir.byteLength);
  type Entrada = { nome: string; tipo: number; inicio: number; tamanho: number };
  const entradas: Entrada[] = [];
  for (let p = 0; p + 128 <= dir.length; p += 128) {
    const nLen = ddv.getUint16(p + 64, true);
    const nome = new TextDecoder("utf-16le").decode(dir.subarray(p, p + Math.max(0, nLen - 2)));
    entradas.push({ nome, tipo: dir[p + 66], inicio: ddv.getUint32(p + 116, true), tamanho: ddv.getUint32(p + 120, true) });
  }
  const raiz = entradas.find((e) => e.tipo === 5);
  const fluxo = entradas.find((e) => e.tipo === 2 && nomesFluxo.includes(e.nome));
  if (!fluxo) {
    if (entradas.some((e) => e.nome === "Book")) throw new ErroArquivo("Arquivo .xls muito antigo (Excel 5/95). Salve como .xlsx ou .csv.");
    if (entradas.some((e) => e.nome === "EncryptedPackage")) throw new ErroArquivo("Planilha protegida por senha. Remova a senha e envie novamente.");
    throw new ErroArquivo("Arquivo .xls sem planilha.");
  }
  if (fluxo.tamanho > 60 * 1024 * 1024) throw new ErroArquivo("Arquivo .xls grande demais.");
  if (fluxo.tamanho >= corteMini || !raiz) return lerCadeia(fluxo.inicio, fluxo.tamanho);

  // Fluxo pequeno: está no "mini stream"
  const miniFat: number[] = [];
  const mf = lerCadeia(setorMiniFat);
  const mdv = new DataView(mf.buffer, mf.byteOffset, mf.byteLength);
  for (let i = 0; i + 4 <= mf.length; i += 4) miniFat.push(mdv.getUint32(i, true));
  const mini = lerCadeia(raiz.inicio);
  const setores = cadeia(fluxo.inicio, miniFat);
  const saida = new Uint8Array(setores.length * tamMini);
  setores.forEach((s, i) => saida.set(mini.subarray(s * tamMini, (s + 1) * tamMini), i * tamMini));
  return saida.subarray(0, fluxo.tamanho);
}

/** Leitor de texto Unicode do BIFF8 que atravessa registros CONTINUE. */
class LeitorSegmentos {
  private seg = 0;
  private pos = 0;
  constructor(private segs: Uint8Array[]) {}
  private atual() {
    while (this.seg < this.segs.length && this.pos >= this.segs[this.seg].length) {
      this.seg++;
      this.pos = 0;
    }
    if (this.seg >= this.segs.length) throw new ErroArquivo("Arquivo .xls corrompido (texto incompleto).");
    return this.segs[this.seg];
  }
  byte() {
    const s = this.atual();
    return s[this.pos++];
  }
  u16() {
    return this.byte() | (this.byte() << 8);
  }
  u32() {
    return (this.u16() | (this.u16() << 16)) >>> 0;
  }
  pular(n: number) {
    for (let i = 0; i < n; i++) this.byte();
  }
  string(): string {
    const cch = this.u16();
    const flags = this.byte();
    let largo = (flags & 1) === 1;
    const runs = flags & 8 ? this.u16() : 0;
    const ext = flags & 4 ? this.u32() : 0;
    let r = "";
    for (let i = 0; i < cch; i++) {
      if (this.pos >= this.segs[this.seg].length) {
        // Caracteres continuam no próximo CONTINUE, que recomeça com um byte de opções.
        this.seg++;
        this.pos = 0;
        if (this.seg >= this.segs.length) break;
        largo = (this.byte() & 1) === 1;
      }
      r += String.fromCharCode(largo ? this.u16() : this.byte());
    }
    this.pular(runs * 4 + ext);
    return r;
  }
}

function stringSimples(d: Uint8Array, p: number): string {
  const cch = d[p] | (d[p + 1] << 8);
  const largo = (d[p + 2] & 1) === 1;
  const ini = p + 3;
  return largo ? new TextDecoder("utf-16le").decode(d.subarray(ini, ini + cch * 2)) : Array.from(d.subarray(ini, ini + cch), (b) => String.fromCharCode(b)).join("");
}

function rk(v: number): number {
  let n: number;
  if (v & 2) n = v >> 2;
  else {
    const b = new DataView(new ArrayBuffer(8));
    b.setUint32(4, v & 0xfffffffc, true);
    n = b.getFloat64(0, true);
  }
  return v & 1 ? n / 100 : n;
}

export function lerXls(buf: Uint8Array): Celula[][] {
  const wb = lerCfb(buf, ["Workbook"]);
  const dv = new DataView(wb.buffer, wb.byteOffset, wb.byteLength);
  const registro = (p: number) => ({ tipo: dv.getUint16(p, true), tam: dv.getUint16(p + 2, true) });

  // Globais: versão, senha, SST e posição da primeira planilha
  let p = 0;
  let inicioPlanilha = -1;
  const sst: string[] = [];
  let primeiro = true;
  while (p + 4 <= wb.length) {
    const { tipo, tam } = registro(p);
    const d = wb.subarray(p + 4, p + 4 + tam);
    if (primeiro) {
      if (tipo !== 0x0809 || (d[0] | (d[1] << 8)) !== 0x0600) throw new ErroArquivo("Arquivo .xls em versão não suportada. Salve como .xlsx ou .csv.");
      primeiro = false;
    }
    if (tipo === 0x002f) throw new ErroArquivo("Planilha protegida por senha. Remova a senha e envie novamente.");
    if (tipo === 0x0085 && inicioPlanilha < 0 && d[5] === 0) inicioPlanilha = (d[0] | (d[1] << 8) | (d[2] << 16) | (d[3] << 24)) >>> 0;
    if (tipo === 0x00fc) {
      const segs = [d.subarray(8)];
      let q = p + 4 + tam;
      while (q + 4 <= wb.length && registro(q).tipo === 0x003c) {
        const t = registro(q).tam;
        segs.push(wb.subarray(q + 4, q + 4 + t));
        q += 4 + t;
      }
      const unicas = (d[4] | (d[5] << 8) | (d[6] << 16) | (d[7] << 24)) >>> 0;
      const leitor = new LeitorSegmentos(segs);
      for (let i = 0; i < unicas && i < 2_000_000; i++) {
        try {
          sst.push(leitor.string());
        } catch {
          break;
        }
      }
    }
    if (tipo === 0x000a) break; // fim dos globais
    p += 4 + tam;
  }
  if (inicioPlanilha < 0 || inicioPlanilha >= wb.length) throw new ErroArquivo("Arquivo .xls sem planilha de dados.");

  const linhas: Celula[][] = [];
  const definir = (lin: number, col: number, v: Celula) => {
    if (lin >= LIMITE_LINHAS) throw new ErroArquivo(`A planilha passa de ${LIMITE_LINHAS} linhas.`);
    if (col >= LIMITE_COLUNAS) return;
    (linhas[lin] ??= [])[col] = v;
  };
  p = inicioPlanilha;
  let formulaTexto: { lin: number; col: number } | null = null;
  while (p + 4 <= wb.length) {
    const { tipo, tam } = registro(p);
    const d = wb.subarray(p + 4, p + 4 + tam);
    const ddv = new DataView(d.buffer, d.byteOffset, d.byteLength);
    const lin = tam >= 4 ? ddv.getUint16(0, true) : 0;
    const col = tam >= 4 ? ddv.getUint16(2, true) : 0;
    switch (tipo) {
      case 0x00fd: // LABELSST
        definir(lin, col, sst[ddv.getUint32(6, true)] ?? "");
        break;
      case 0x0203: // NUMBER
        definir(lin, col, ddv.getFloat64(6, true));
        break;
      case 0x027e: // RK
        definir(lin, col, rk(ddv.getUint32(6, true)));
        break;
      case 0x00bd: {
        // MULRK
        const ultima = ddv.getUint16(tam - 2, true);
        for (let c = col, q = 4; c <= ultima && q + 6 <= tam - 2; c++, q += 6) definir(lin, c, rk(ddv.getUint32(q + 2, true)));
        break;
      }
      case 0x0204: // LABEL
        definir(lin, col, stringSimples(d, 6));
        break;
      case 0x0205: // BOOLERR
        definir(lin, col, d[7] === 0 ? d[6] === 1 : null);
        break;
      case 0x0006: {
        // FORMULA: somente o resultado gravado; a expressão é ignorada
        if (ddv.getUint16(12, true) === 0xffff) {
          if (d[6] === 0) formulaTexto = { lin, col };
          else if (d[6] === 1) definir(lin, col, d[8] === 1);
          else definir(lin, col, null);
        } else definir(lin, col, ddv.getFloat64(6, true));
        break;
      }
      case 0x0207: // STRING (resultado de fórmula de texto)
        if (formulaTexto) definir(formulaTexto.lin, formulaTexto.col, stringSimples(d, 0));
        formulaTexto = null;
        break;
    }
    if (tipo === 0x000a) break;
    p += 4 + tam;
  }
  for (let i = 0; i < linhas.length; i++) {
    const l = (linhas[i] ??= []);
    for (let j = 0; j < l.length; j++) if (l[j] === undefined) l[j] = null;
  }
  return linhas;
}
