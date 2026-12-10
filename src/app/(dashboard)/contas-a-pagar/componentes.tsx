"use client";

import { useState, useTransition } from "react";
import { Ban, Banknote, Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Campo } from "@/components/form/campo";
import { DialogoConfirmacao } from "@/components/dialogo-confirmacao";
import { DialogoData } from "@/components/dialogo-data";
import { formatarMoeda } from "@/lib/datas";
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
