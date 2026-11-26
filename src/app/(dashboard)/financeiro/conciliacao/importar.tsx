"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FileUp, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { StatusBadge, type Tom } from "@/components/status-badge";
import { formatarMoeda } from "@/lib/datas";
import { ROTULO_SITUACAO_LINHA, type LinhaExtrato, type Mapeamento } from "@/lib/extrato";

type Resumo = { total: number; contagem: Record<string, number>; creditos: number; debitos: number; arquivoRepetido: { em: string; nome: string } | null };
type Resposta =
  | { ok: false; erro: string }
  | { ok: true; precisaMapeamento: true; formato: string; amostra: string[][]; mensagem: string }
  | { ok: true; precisaMapeamento?: undefined; formato: string; mapeamento: Mapeamento; amostra: string[][]; resumo: Resumo; linhas: Omit<LinhaExtrato, "chave">[] }
  | { ok: true; importacaoId: string; mensagem: string };

const TOM: Record<LinhaExtrato["situacao"], Tom> = { VALIDA: "ok", ERRO: "critico", FORA_DO_PERIODO: "neutro", IGNORADA: "neutro", DUPLICADA_BANCO: "atencao" };
const NENHUMA = "__nenhuma";

export function ImportarExtrato({ contaId, contaNome, deIso, ateIso }: { contaId: string; contaNome: string; deIso: string; ateIso: string }) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [de, setDe] = useState(deIso);
  const [ate, setAte] = useState(ateIso);
  const [mapa, setMapa] = useState<Mapeamento | null>(null);
  const [amostra, setAmostra] = useState<string[][] | null>(null);
  const [mapeando, setMapeando] = useState(false);
  const [previa, setPrevia] = useState<{ resumo: Resumo; linhas: Omit<LinhaExtrato, "chave">[]; formato: string } | null>(null);
  const [pendente, iniciar] = useTransition();

  function reiniciar() {
    setArquivo(null);
    setMapa(null);
    setAmostra(null);
    setMapeando(false);
    setPrevia(null);
    setDe(deIso);
    setAte(ateIso);
  }

  function enviar(acao: "previa" | "importar", mapeamento: Mapeamento | null) {
    if (!arquivo) return toast.error("Selecione o arquivo do extrato.");
    const fd = new FormData();
    fd.set("contaBancariaId", contaId);
    fd.set("de", de);
    fd.set("ate", ate);
    fd.set("acao", acao);
    if (mapeamento) fd.set("mapeamento", JSON.stringify(mapeamento));
    fd.set("arquivo", arquivo);
    iniciar(async () => {
      let r: Resposta;
      try {
        r = (await (await fetch("/api/financeiro/extratos", { method: "POST", body: fd })).json()) as Resposta;
      } catch {
        toast.error("Falha de conexão. Tente novamente.");
        return;
      }
      if (!r.ok) {
        toast.error(r.erro);
        return;
      }
      if ("importacaoId" in r) {
        toast.success(r.mensagem);
        setAberto(false);
        reiniciar();
        router.refresh();
        return;
      }
      setAmostra(r.amostra);
      if (r.precisaMapeamento) {
        toast.info(r.mensagem);
        setMapeando(true);
        setMapa({ linhaCabecalho: 0, data: 0, descricao: 1, documento: null, valor: 2, credito: null, debito: null });
        setPrevia(null);
        return;
      }
      setMapa(r.mapeamento);
      setMapeando(false);
      setPrevia({ resumo: r.resumo, linhas: r.linhas, formato: r.formato });
    });
  }

  const colunas = amostra ? Math.max(1, ...amostra.map((l) => l.length)) : 0;
  const opcoesColuna = Array.from({ length: colunas }, (_, i) => ({ valor: String(i), rotulo: `Coluna ${i + 1}${amostra?.[mapa?.linhaCabecalho ?? 0]?.[i] ? ` · ${amostra[mapa?.linhaCabecalho ?? 0][i].slice(0, 24)}` : ""}` }));
  const seletor = (rotulo: string, chave: keyof Mapeamento, opcional = false) => (
    <div className="grid gap-1">
      <Label className="text-xs">{rotulo}</Label>
      <Select
        value={mapa?.[chave] === null || mapa?.[chave] === undefined || mapa?.[chave] === -1 ? NENHUMA : String(mapa[chave])}
        onValueChange={(v) => setMapa((m) => (m ? { ...m, [chave]: v === NENHUMA ? (chave === "descricao" ? -1 : null) : Number(v) } : m))}
      >
        <SelectTrigger className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {opcional && <SelectItem value={NENHUMA}>Nenhuma</SelectItem>}
          {opcoesColuna.map((o) => (
            <SelectItem key={o.valor} value={o.valor}>
              {o.rotulo}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
  const validas = previa?.resumo.contagem.VALIDA ?? 0;

  return (
    <Dialog
      open={aberto}
      onOpenChange={(v) => {
        setAberto(v);
        if (!v) reiniciar();
      }}
    >
      <DialogTrigger asChild>
        <Button>
          <FileUp /> Importar extrato
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>Importar extrato · {contaNome}</DialogTitle>
          <DialogDescription>Arquivos .xlsx, .xls ou .csv de até 5 MB. Fórmulas e macros não são executadas. Nada é gravado antes da confirmação.</DialogDescription>
        </DialogHeader>

        <div className="grid gap-3 sm:grid-cols-[1fr_10rem_10rem]">
          <div className="grid gap-1">
            <Label htmlFor="extrato-arquivo" className="text-xs">
              Arquivo
            </Label>
            <Input
              id="extrato-arquivo"
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={(e) => {
                setArquivo(e.target.files?.[0] ?? null);
                setPrevia(null);
                setAmostra(null);
                setMapa(null);
                setMapeando(false);
              }}
            />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="extrato-de" className="text-xs">
              Período de
            </Label>
            <Input id="extrato-de" type="date" value={de} onChange={(e) => setDe(e.target.value)} />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="extrato-ate" className="text-xs">
              até
            </Label>
            <Input id="extrato-ate" type="date" value={ate} onChange={(e) => setAte(e.target.value)} />
          </div>
        </div>

        {mapeando && amostra && mapa && (
          <div className="space-y-3 rounded-lg border p-3">
            <p className="text-sm font-medium">Indique as colunas do extrato</p>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="grid gap-1">
                <Label className="text-xs">Linha do cabeçalho</Label>
                <Input type="number" min={1} max={amostra.length} value={mapa.linhaCabecalho + 1} onChange={(e) => setMapa({ ...mapa, linhaCabecalho: Math.max(0, Number(e.target.value) - 1) })} />
              </div>
              {seletor("Data", "data")}
              {seletor("Descrição", "descricao")}
              {seletor("Documento", "documento", true)}
              {seletor("Valor (com sinal)", "valor", true)}
              {seletor("Crédito (se separado)", "credito", true)}
              {seletor("Débito (se separado)", "debito", true)}
            </div>
            <div className="max-h-48 overflow-auto rounded border text-xs">
              <table className="w-full">
                <tbody>
                  {amostra.slice(0, 15).map((l, i) => (
                    <tr key={i} className={i === mapa.linhaCabecalho ? "bg-muted font-medium" : undefined}>
                      <td className="tabular px-2 py-1 text-muted-foreground">{i + 1}</td>
                      {Array.from({ length: colunas }, (_, j) => (
                        <td key={j} className="max-w-40 truncate px-2 py-1">
                          {l[j] ?? ""}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {previa && (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2 text-xs">
              <StatusBadge tom="neutro">{previa.formato}</StatusBadge>
              {Object.entries(previa.resumo.contagem).map(([k, v]) => (
                <StatusBadge key={k} tom={TOM[k as LinhaExtrato["situacao"]]}>
                  {ROTULO_SITUACAO_LINHA[k as LinhaExtrato["situacao"]]}: {v}
                </StatusBadge>
              ))}
              <span className="tabular text-muted-foreground">
                Créditos {formatarMoeda(previa.resumo.creditos)} · Débitos {formatarMoeda(previa.resumo.debitos)}
              </span>
            </div>
            {previa.resumo.arquivoRepetido && (
              <p className="rounded-md bg-atencao-bg px-3 py-2 text-xs text-atencao">
                Este mesmo arquivo já foi importado nesta conta ({previa.resumo.arquivoRepetido.nome}). As linhas repetidas aparecem como “Já importada” e não serão gravadas de novo.
              </p>
            )}
            <div className="max-h-80 overflow-auto rounded border">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-muted">
                  <tr className="text-left">
                    <th className="px-2 py-1.5">Linha</th>
                    <th className="px-2 py-1.5">Data</th>
                    <th className="px-2 py-1.5">Descrição</th>
                    <th className="px-2 py-1.5 text-right">Valor</th>
                    <th className="px-2 py-1.5">Situação</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {previa.linhas.slice(0, 500).map((l) => (
                    <tr key={l.linha} className={l.situacao === "VALIDA" ? undefined : "text-muted-foreground"}>
                      <td className="tabular px-2 py-1">{l.linha}</td>
                      <td className="tabular px-2 py-1">{l.data ? l.data.split("-").reverse().join("/") : "—"}</td>
                      <td className="max-w-72 truncate px-2 py-1" title={l.descricao}>
                        {l.descricao}
                      </td>
                      <td className={`tabular px-2 py-1 text-right ${(l.valorCentavos ?? 0) < 0 ? "text-critico" : "text-ok"}`}>{l.valorCentavos === null ? "—" : formatarMoeda(l.valorCentavos / 100)}</td>
                      <td className="px-2 py-1">
                        <StatusBadge tom={TOM[l.situacao]}>{ROTULO_SITUACAO_LINHA[l.situacao]}</StatusBadge>
                        {(l.motivo || l.aviso) && <span className="block text-[11px]">{l.motivo ?? l.aviso}</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {previa.linhas.length > 500 && <p className="text-xs text-muted-foreground">Mostrando 500 de {previa.linhas.length} linhas.</p>}
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => setAberto(false)}>
            Cancelar
          </Button>
          {previa ? (
            <Button onClick={() => enviar("importar", mapa)} disabled={pendente || validas === 0}>
              {pendente && <Loader2 className="animate-spin" />}
              Confirmar importação de {validas} {validas === 1 ? "movimentação" : "movimentações"}
            </Button>
          ) : (
            <Button onClick={() => enviar("previa", mapeando ? mapa : null)} disabled={pendente || !arquivo || !de || !ate}>
              {pendente && <Loader2 className="animate-spin" />}
              {mapeando ? "Aplicar colunas e ver prévia" : "Ler arquivo e ver prévia"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
