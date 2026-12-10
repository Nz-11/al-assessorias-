"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Ban, Banknote, CheckCircle2, Download, FileSpreadsheet, Loader2, Plus, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Campo } from "@/components/form/campo";
import { DialogoConfirmacao } from "@/components/dialogo-confirmacao";
import { DialogoData } from "@/components/dialogo-data";
import { formatarData, formatarMoeda } from "@/lib/datas";
import { CAMPOS, CAMPOS_OBRIGATORIOS, ROTULO_CAMPO, type Amostra, type Campo as CampoPlanilha, type LinhaPrevia, type Mapeamento } from "@/lib/importacao-contas-pagar";
import {
  centavosParaTexto,
  CONDICOES,
  FORMAS,
  gerarParcelas,
  MAX_PARCELAS,
  paraCentavos,
  ROTULO_CONDICAO,
  ROTULO_FORMA,
  somarMesesIso,
  type Condicao,
  type Forma,
} from "@/lib/contas-pagar";
import { lerMoeda } from "@/lib/validacao/cadastros";
import { alterarStatusLancamento } from "../financeiro/actions";
import { cancelarNotaFornecedor, salvarNotaFornecedor } from "./actions";

type Empresa = { id: string; nome: string };
type Parcela = { vencimento: string; valor: string };

const centavos = (v: string) => {
  const n = lerMoeda(v);
  return Number.isFinite(n) ? paraCentavos(n) : NaN;
};

// ───────────── Nova nota (somente equipe) ─────────────

export function NovaNotaFornecedor({ empresas, empresaPadrao, hojeIso }: { empresas: Empresa[]; empresaPadrao: string | null; hojeIso: string }) {
  const inicial = () => ({
    empresaId: empresaPadrao ?? (empresas.length === 1 ? empresas[0].id : ""),
    fornecedor: "",
    numero: "",
    valorTotal: "",
    condicao: "A_VISTA" as Condicao,
    formaPagamento: "BOLETO" as Forma,
    quantidade: "2",
    primeiroVencimento: hojeIso,
    observacao: "",
  });
  const [aberto, setAberto] = useState(false);
  const [f, setF] = useState(inicial);
  const [parcelas, setParcelas] = useState<Parcela[]>([{ vencimento: hojeIso, valor: "" }]);
  const [erros, setErros] = useState<Record<string, string>>({});
  const [pendente, iniciar] = useTransition();

  /** Recalcula as parcelas a partir do total, da quantidade e do 1º vencimento (descarta ajustes manuais). */
  function recalcular(prox: ReturnType<typeof inicial>) {
    const n = prox.condicao === "A_VISTA" ? 1 : Math.min(MAX_PARCELAS, Math.max(2, Number(prox.quantidade) || 2));
    const total = centavos(prox.valorTotal);
    if (!Number.isFinite(total) || total <= 0) {
      setParcelas(Array.from({ length: n }, (_, i) => ({ vencimento: somarMesesIso(prox.primeiroVencimento, i), valor: "" })));
      return;
    }
    setParcelas(gerarParcelas(total, n, prox.primeiroVencimento).map((p) => ({ vencimento: p.vencimento, valor: centavosParaTexto(p.centavos) })));
  }

  function mudar<K extends keyof ReturnType<typeof inicial>>(campo: K, valor: ReturnType<typeof inicial>[K], recalc = false) {
    const prox = { ...f, [campo]: valor };
    setF(prox);
    if (recalc) recalcular(prox);
  }

  const totalC = centavos(f.valorTotal);
  const somaC = parcelas.reduce((s, p) => s + (centavos(p.valor) || 0), 0);
  const diferenca = Number.isFinite(totalC) ? totalC - somaC : 0;

  function salvar() {
    iniciar(async () => {
      setErros({});
      const r = await salvarNotaFornecedor({
        empresaId: f.empresaId,
        fornecedor: f.fornecedor,
        numero: f.numero,
        valorTotal: f.valorTotal,
        condicao: f.condicao,
        formaPagamento: f.formaPagamento,
        parcelas,
        observacao: f.observacao,
      });
      if (!r.ok) {
        setErros(Object.fromEntries(Object.entries(r.campos ?? {}).map(([k, v]) => [k.split(".")[0], v?.[0] ?? ""])));
        toast.error(r.erro);
        return;
      }
      toast.success(r.mensagem);
      setAberto(false);
    });
  }

  return (
    <Dialog
      open={aberto}
      onOpenChange={(v) => {
        setAberto(v);
        if (v) {
          setF(inicial());
          setParcelas([{ vencimento: hojeIso, valor: "" }]);
          setErros({});
        }
      }}
    >
      <DialogTrigger asChild>
        <Button>
          <Plus /> Nova nota
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Lançar nota de fornecedor</DialogTitle>
          <DialogDescription>O cliente vê a nota em Contas a pagar. Cada parcela vira uma despesa no Financeiro interno.</DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 sm:grid-cols-2">
          {empresas.length > 1 && (
            <Campo rotulo="Empresa" erro={erros.empresaId} className="sm:col-span-2">
              <Select value={f.empresaId} onValueChange={(v) => mudar("empresaId", v)}>
                <SelectTrigger className="w-full" aria-invalid={!!erros.empresaId}>
                  <SelectValue placeholder="Selecione" />
                </SelectTrigger>
                <SelectContent>
                  {empresas.map((e) => (
                    <SelectItem key={e.id} value={e.id}>
                      {e.nome}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Campo>
          )}
          <Campo id="nf-fornecedor" rotulo="Fornecedor" erro={erros.fornecedor} className="sm:col-span-2">
            <Input id="nf-fornecedor" value={f.fornecedor} onChange={(e) => mudar("fornecedor", e.target.value)} aria-invalid={!!erros.fornecedor} />
          </Campo>
          <Campo id="nf-numero" rotulo="Nº da nota fiscal" erro={erros.numero}>
            <Input id="nf-numero" value={f.numero} onChange={(e) => mudar("numero", e.target.value)} aria-invalid={!!erros.numero} />
          </Campo>
          <Campo id="nf-total" rotulo="Valor total (R$)" erro={erros.valorTotal}>
            <Input id="nf-total" inputMode="decimal" placeholder="0,00" value={f.valorTotal} onChange={(e) => mudar("valorTotal", e.target.value, true)} aria-invalid={!!erros.valorTotal} />
          </Campo>
          <Campo rotulo="Condição" erro={erros.condicao}>
            <Select value={f.condicao} onValueChange={(v) => mudar("condicao", v as Condicao, true)}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CONDICOES.map((c) => (
                  <SelectItem key={c} value={c}>
                    {ROTULO_CONDICAO[c]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Campo>
          <Campo rotulo="Forma de pagamento" erro={erros.formaPagamento}>
            <Select value={f.formaPagamento} onValueChange={(v) => mudar("formaPagamento", v as Forma)}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {FORMAS.map((x) => (
                  <SelectItem key={x} value={x}>
                    {ROTULO_FORMA[x]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Campo>

          {f.condicao === "PARCELADO" && (
            <Campo id="nf-qtd" rotulo="Quantidade de parcelas">
              <Input id="nf-qtd" type="number" min={2} max={MAX_PARCELAS} value={f.quantidade} onChange={(e) => mudar("quantidade", e.target.value, true)} />
            </Campo>
          )}
          <Campo id="nf-venc" rotulo={f.condicao === "PARCELADO" ? "1º vencimento" : "Vencimento"}>
            <Input id="nf-venc" type="date" value={f.primeiroVencimento} onChange={(e) => mudar("primeiroVencimento", e.target.value, true)} />
          </Campo>

          {f.condicao === "PARCELADO" && parcelas.length > 1 && (
            <div className="grid gap-2 sm:col-span-2">
              <p className="text-sm font-medium">Parcelas</p>
              <p className="text-xs text-muted-foreground">Geradas mês a mês. Ajuste data ou valor de alguma, se precisar.</p>
              <ul className="grid max-h-64 gap-1.5 overflow-y-auto rounded-md border p-2">
                {parcelas.map((p, i) => (
                  <li key={i} className="grid grid-cols-[2.5rem_1fr_1fr] items-center gap-2">
                    <span className="text-xs text-muted-foreground">
                      {i + 1}/{parcelas.length}
                    </span>
                    <Input
                      type="date"
                      aria-label={`Vencimento da parcela ${i + 1}`}
                      value={p.vencimento}
                      onChange={(e) => setParcelas((l) => l.map((x, j) => (j === i ? { ...x, vencimento: e.target.value } : x)))}
                    />
                    <Input
                      inputMode="decimal"
                      aria-label={`Valor da parcela ${i + 1}`}
                      value={p.valor}
                      onChange={(e) => setParcelas((l) => l.map((x, j) => (j === i ? { ...x, valor: e.target.value } : x)))}
                    />
                  </li>
                ))}
              </ul>
              {Number.isFinite(totalC) && totalC > 0 && diferenca !== 0 && (
                <p className="text-xs text-destructive">
                  A soma das parcelas ({formatarMoeda(somaC / 100)}) está {diferenca > 0 ? "abaixo" : "acima"} do total em {formatarMoeda(Math.abs(diferenca) / 100)}.
                </p>
              )}
            </div>
          )}
          {erros.parcelas && <p className="text-xs text-destructive sm:col-span-2">{erros.parcelas}</p>}

          <Campo id="nf-obs" rotulo="Observação (opcional)" erro={erros.observacao} className="sm:col-span-2">
            <Textarea id="nf-obs" rows={2} value={f.observacao} onChange={(e) => mudar("observacao", e.target.value)} />
          </Campo>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => setAberto(false)}>
            Cancelar
          </Button>
          <Button onClick={salvar} disabled={pendente}>
            {pendente && <Loader2 className="animate-spin" />}
            Lançar nota
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ───────────── Importar planilha (somente equipe) ─────────────

const ROTULO_FORMA_TXT: Record<string, string> = ROTULO_FORMA;

export function ImportarNotas({ empresas, empresaPadrao }: { empresas: Empresa[]; empresaPadrao: string | null }) {
  const router = useRouter();
  const entrada = useRef<HTMLInputElement>(null);
  const [aberto, setAberto] = useState(false);
  const [empresaId, setEmpresaId] = useState(empresaPadrao ?? (empresas.length === 1 ? empresas[0].id : ""));
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [formaPadrao, setFormaPadrao] = useState<Forma>("BOLETO");
  const [mapeamento, setMapeamento] = useState<Mapeamento | null>(null);
  const [amostra, setAmostra] = useState<Amostra | null>(null);
  const [editandoColunas, setEditandoColunas] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [linhas, setLinhas] = useState<LinhaPrevia[] | null>(null);
  const [validas, setValidas] = useState(0);
  const [erro, setErro] = useState("");
  const [lendo, iniciarLeitura] = useTransition();
  const [importando, iniciarImportacao] = useTransition();

  function limpar() {
    setArquivo(null);
    setMapeamento(null);
    setAmostra(null);
    setEditandoColunas(false);
    setMotivo("");
    setLinhas(null);
    setValidas(0);
    setErro("");
    if (entrada.current) entrada.current.value = "";
  }

  type Resp =
    | { ok: true; linhas?: LinhaPrevia[]; validas?: number; mensagem?: string; mapeamento?: Mapeamento; amostra?: Amostra; mapear?: Amostra; motivo?: string }
    | { ok: false; erro: string };

  async function enviar(acao: "previa" | "importar", mapa: Mapeamento | null): Promise<Resp> {
    const fd = new FormData();
    fd.set("empresaId", empresaId);
    fd.set("acao", acao);
    fd.set("formaPadrao", formaPadrao);
    if (mapa) fd.set("mapeamento", JSON.stringify(mapa));
    if (arquivo) fd.set("arquivo", arquivo);
    const r = await fetch("/api/contas-a-pagar/importar", { method: "POST", body: fd });
    return (await r.json().catch(() => ({ ok: false, erro: "Resposta inválida do servidor." }))) as Resp;
  }

  function verPrevia(mapa: Mapeamento | null = mapeamento) {
    iniciarLeitura(async () => {
      setErro("");
      setLinhas(null);
      const r = await enviar("previa", mapa);
      if (!r.ok) {
        setErro(r.erro);
        return;
      }
      if (r.mapear) {
        // Colunas não reconhecidas: o usuário indica qual é qual.
        setAmostra(r.mapear);
        setMapeamento(r.mapear.sugestao);
        setMotivo(r.motivo ?? "");
        setEditandoColunas(true);
        return;
      }
      setMotivo("");
      setEditandoColunas(false);
      if (r.mapeamento) setMapeamento(r.mapeamento);
      if (r.amostra) setAmostra(r.amostra);
      setLinhas(r.linhas ?? []);
      setValidas(r.validas ?? 0);
    });
  }

  function importar() {
    iniciarImportacao(async () => {
      const r = await enviar("importar", mapeamento);
      if (!r.ok) {
        toast.error(r.erro);
        return;
      }
      toast.success(r.mensagem ?? "Notas importadas.");
      setAberto(false);
      limpar();
      router.refresh();
    });
  }

  function mudarColuna(campo: CampoPlanilha, valor: string) {
    setMapeamento((m) => ({ linhaCabecalho: m?.linhaCabecalho ?? 0, colunas: { ...(m?.colunas ?? {}), [campo]: Number(valor) } }));
    setLinhas(null);
  }

  const comErro = linhas ? linhas.length - validas : 0;
  const letra = (j: number) => (j < 26 ? String.fromCharCode(65 + j) : `${String.fromCharCode(64 + Math.floor(j / 26))}${String.fromCharCode(65 + (j % 26))}`);
  const tituloColuna = (j: number) => {
    if (!amostra) return letra(j);
    const cab = mapeamento && mapeamento.linhaCabecalho >= 0 ? amostra.linhas[mapeamento.linhaCabecalho]?.[j] : "";
    const exemplo = cab || amostra.linhas.find((l, i) => i > (mapeamento?.linhaCabecalho ?? -1) && l[j])?.[j] || "";
    return exemplo ? `${letra(j)} · ${exemplo}` : letra(j);
  };
  const faltaObrigatoria = !mapeamento || CAMPOS_OBRIGATORIOS.some((c) => (mapeamento.colunas[c] ?? -1) < 0);

  return (
    <Dialog
      open={aberto}
      onOpenChange={(v) => {
        setAberto(v);
        if (!v) limpar();
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline">
          <FileSpreadsheet /> Importar Excel
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Importar notas de uma planilha</DialogTitle>
          <DialogDescription>
            Uma linha por nota. Obrigatórios: fornecedor, valor e vencimento. Pode usar a sua própria planilha: se o app não reconhecer as colunas, você indica qual é qual.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4">
          <Button variant="link" className="h-auto justify-start p-0" asChild>
            <a href="/api/contas-a-pagar/modelo">
              <Download /> Baixar planilha modelo (.xlsx), opcional
            </a>
          </Button>
          <div className="grid gap-4 sm:grid-cols-3">
            {empresas.length > 1 && (
              <Campo rotulo="Empresa">
                <Select
                  value={empresaId}
                  onValueChange={(v) => {
                    setEmpresaId(v);
                    setLinhas(null);
                  }}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Selecione" />
                  </SelectTrigger>
                  <SelectContent>
                    {empresas.map((e) => (
                      <SelectItem key={e.id} value={e.id}>
                        {e.nome}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Campo>
            )}
            <Campo id="imp-arquivo" rotulo="Planilha (.xlsx, .xls ou .csv)">
              <Input
                id="imp-arquivo"
                ref={entrada}
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={(e) => {
                  setArquivo(e.target.files?.[0] ?? null);
                  setMapeamento(null);
                  setAmostra(null);
                  setEditandoColunas(false);
                  setMotivo("");
                  setLinhas(null);
                  setErro("");
                }}
              />
            </Campo>
            <Campo rotulo="Forma de pagamento padrão" dica="Usada quando a planilha não informa a forma.">
              <Select
                value={formaPadrao}
                onValueChange={(v) => {
                  setFormaPadrao(v as Forma);
                  setLinhas(null);
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {FORMAS.map((x) => (
                    <SelectItem key={x} value={x}>
                      {ROTULO_FORMA[x]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Campo>
          </div>
          {erro && <p className="text-sm text-destructive">{erro}</p>}

          {editandoColunas && amostra && mapeamento && (
            <div className="grid gap-3 rounded-md border p-3">
              {motivo && <p className="text-sm text-atencao">{motivo}</p>}
              <div className="max-h-48 overflow-auto rounded border">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-muted">
                    <tr>
                      <th className="px-2 py-1 text-left">Linha</th>
                      {Array.from({ length: amostra.colunas }, (_, j) => (
                        <th key={j} className="px-2 py-1 text-left">
                          {letra(j)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {amostra.linhas.slice(0, 8).map((l, i) => (
                      <tr key={i} className={i === mapeamento.linhaCabecalho ? "bg-info-bg font-medium" : undefined}>
                        <td className="px-2 py-1 text-muted-foreground">{i + 1}</td>
                        {l.map((c, j) => (
                          <td key={j} className="max-w-40 truncate px-2 py-1">
                            {c}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Campo rotulo="Linha do cabeçalho">
                  <Select
                    value={String(mapeamento.linhaCabecalho)}
                    onValueChange={(v) => {
                      setMapeamento((m) => ({ colunas: m?.colunas ?? {}, linhaCabecalho: Number(v) }));
                      setLinhas(null);
                    }}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="-1">Sem cabeçalho (notas desde a linha 1)</SelectItem>
                      {amostra.linhas.map((_, i) => (
                        <SelectItem key={i} value={String(i)}>
                          Linha {i + 1}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Campo>
                {CAMPOS.map((campo) => (
                  <Campo key={campo} rotulo={`${ROTULO_CAMPO[campo]}${CAMPOS_OBRIGATORIOS.includes(campo) ? " *" : ""}`}>
                    <Select value={String(mapeamento.colunas[campo] ?? -1)} onValueChange={(v) => mudarColuna(campo, v)}>
                      <SelectTrigger className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="-1">{CAMPOS_OBRIGATORIOS.includes(campo) ? "Escolha a coluna" : "Não tem na planilha"}</SelectItem>
                        {Array.from({ length: amostra.colunas }, (_, j) => (
                          <SelectItem key={j} value={String(j)}>
                            {tituloColuna(j)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Campo>
                ))}
              </div>
            </div>
          )}

          {linhas && (
            <div className="grid gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm">
                  <span className="font-medium text-ok">
                    {validas} {validas === 1 ? "nota pronta" : "notas prontas"} para importar
                  </span>
                  {comErro > 0 && (
                    <span className="text-destructive">
                      {" "}
                      · {comErro} {comErro === 1 ? "linha com erro será ignorada" : "linhas com erro serão ignoradas"}
                    </span>
                  )}
                </p>
                {amostra && (
                  <Button variant="link" size="sm" className="h-auto p-0" onClick={() => setEditandoColunas((v) => !v)}>
                    {editandoColunas ? "Fechar colunas" : "Ajustar colunas"}
                  </Button>
                )}
              </div>
              <div className="max-h-80 overflow-auto rounded-md border">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-muted text-left">
                    <tr>
                      <th className="px-2 py-1.5">Linha</th>
                      <th className="px-2 py-1.5">Fornecedor</th>
                      <th className="px-2 py-1.5">Nº</th>
                      <th className="px-2 py-1.5 text-right">Valor</th>
                      <th className="px-2 py-1.5">Vencimento</th>
                      <th className="px-2 py-1.5">Parc.</th>
                      <th className="px-2 py-1.5">Forma</th>
                      <th className="px-2 py-1.5">Situação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {linhas.map((l) => (
                      <tr key={l.linha} className={l.erros.length ? "bg-critico-bg/40" : undefined}>
                        <td className="px-2 py-1.5 text-muted-foreground">{l.linha}</td>
                        <td className="max-w-48 truncate px-2 py-1.5">{l.fornecedor || "—"}</td>
                        <td className="px-2 py-1.5">{l.numero || "—"}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{l.valor === null ? "—" : formatarMoeda(l.valor)}</td>
                        <td className="px-2 py-1.5">{l.vencimento ? formatarData(new Date(`${l.vencimento}T00:00:00Z`)) : "—"}</td>
                        <td className="px-2 py-1.5">{l.parcelas > 1 ? `${l.parcelas}x` : "À vista"}</td>
                        <td className="px-2 py-1.5">{l.forma ? ROTULO_FORMA_TXT[l.forma] : "—"}</td>
                        <td className="px-2 py-1.5">
                          {l.erros.length ? (
                            <span className="flex items-start gap-1 text-destructive">
                              <XCircle className="mt-0.5 size-3 shrink-0" />
                              {l.erros.join(" ")}
                            </span>
                          ) : (
                            <span className="flex items-center gap-1 text-ok">
                              <CheckCircle2 className="size-3" /> OK
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => setAberto(false)} disabled={importando}>
            Cancelar
          </Button>
          {linhas && validas > 0 && !editandoColunas ? (
            <Button onClick={importar} disabled={importando}>
              {importando && <Loader2 className="animate-spin" />}
              Importar {validas} {validas === 1 ? "nota" : "notas"}
            </Button>
          ) : (
            <Button onClick={() => verPrevia()} disabled={!arquivo || !empresaId || lendo || (editandoColunas && faltaObrigatoria)}>
              {lendo && <Loader2 className="animate-spin" />}
              Ver prévia
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ───────────── Pagamento e cancelamento (somente equipe) ─────────────

export function PagarParcela({ lancamentoId, rotulo, hojeIso }: { lancamentoId: string; rotulo: string; hojeIso: string }) {
  return (
    <DialogoData
      gatilho={
        <Button size="sm" variant="outline">
          <Banknote /> Registrar pagamento
        </Button>
      }
      titulo="Registrar pagamento"
      descricao={rotulo}
      rotulo="Data do pagamento"
      inicial={hojeIso}
      max={hojeIso}
      rotuloConfirmar="Registrar"
      executar={(pagamento) => alterarStatusLancamento({ id: lancamentoId, acao: "PAGAR", pagamento })}
    />
  );
}

export function CancelarNota({ id, rotulo }: { id: string; rotulo: string }) {
  return (
    <DialogoConfirmacao
      gatilho={
        <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive">
          <Ban /> Cancelar
        </Button>
      }
      titulo="Cancelar nota?"
      descricao={`${rotulo}. As parcelas pendentes também são canceladas no Financeiro. O cliente passa a ver a nota como cancelada.`}
      rotuloConfirmar="Cancelar nota"
      destrutivo
      motivo={{ rotulo: "Motivo do cancelamento" }}
      executar={(motivo) => cancelarNotaFornecedor({ id, motivo })}
    />
  );
}
