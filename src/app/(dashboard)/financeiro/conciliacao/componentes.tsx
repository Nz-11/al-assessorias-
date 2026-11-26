"use client";

import { useMemo, useState, useTransition } from "react";
import { Link2, ListChecks, Loader2, Plus, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { formatarMoeda } from "@/lib/datas";
import { diasEntreIso } from "@/lib/conciliacao";
import { confirmarSugestoes, conciliarManual, criarLancamentoDaMovimentacao, reativarMovimentacao } from "./actions";

export type MovCliente = { id: string; data: string; descricao: string; valor: number };
export type LancCliente = { id: string; descricao: string; tipo: "RECEITA" | "DESPESA"; valor: number; status: string; dataRef: string; contaBancariaId: string | null };
export type Sugestao = { mov: MovCliente; lanc: LancCliente; criterio: string };

const brData = (iso: string) => iso.split("-").reverse().join("/");

function Opcoes({
  pendente,
  registrar,
  setRegistrar,
  semConta,
  vincular,
  setVincular,
}: {
  pendente: boolean;
  registrar: boolean;
  setRegistrar: (v: boolean) => void;
  semConta: boolean;
  vincular: boolean;
  setVincular: (v: boolean) => void;
}) {
  return (
    <div className="space-y-2 rounded-md border p-3 text-sm">
      <p className="text-xs font-medium text-muted-foreground">Alterações no lançamento (só se marcadas)</p>
      <label className={cn("flex items-start gap-2", !pendente && "opacity-60")}>
        <Checkbox checked={registrar} onCheckedChange={(v) => setRegistrar(v === true)} disabled={!pendente} className="mt-0.5" />
        <span>Registrar o pagamento/recebimento na data do extrato {pendente ? "(obrigatório para lançamento pendente)" : "(lançamento já pago)"}</span>
      </label>
      <label className={cn("flex items-start gap-2", !semConta && "opacity-60")}>
        <Checkbox checked={vincular} onCheckedChange={(v) => setVincular(v === true)} disabled={!semConta} className="mt-0.5" />
        <span>Vincular o lançamento a esta conta bancária {semConta ? "" : "(já vinculado)"}</span>
      </label>
    </div>
  );
}

export function ConciliarMov({ mov, candidatos, sugeridos }: { mov: MovCliente; candidatos: LancCliente[]; sugeridos: string[] }) {
  const [aberto, setAberto] = useState(false);
  const [lancId, setLancId] = useState(sugeridos[0] ?? "");
  const [aceitar, setAceitar] = useState(false);
  const [registrar, setRegistrar] = useState(true);
  const [vincular, setVincular] = useState(true);
  const [obs, setObs] = useState("");
  const [pendente, iniciar] = useTransition();
  // Só lançamentos do mesmo sentido; sugeridos primeiro, depois por proximidade de valor e data.
  const lista = useMemo(() => {
    const mesmoSentido = candidatos.filter((l) => (l.tipo === "RECEITA") === mov.valor > 0);
    const dist = (l: LancCliente) => Math.abs(Math.abs(mov.valor) - l.valor) * 1000 + Math.abs(diasEntreIso(l.dataRef, mov.data));
    return mesmoSentido.sort((a, b) => Number(sugeridos.includes(b.id)) - Number(sugeridos.includes(a.id)) || dist(a) - dist(b)).slice(0, 80);
  }, [candidatos, mov, sugeridos]);
  const escolhido = lista.find((l) => l.id === lancId);
  const difValor = escolhido ? Math.round((Math.abs(mov.valor) - escolhido.valor) * 100) / 100 : 0;
  const difDias = escolhido ? diasEntreIso(escolhido.dataRef, mov.data) : 0;
  const temDiferenca = !!escolhido && (difValor !== 0 || difDias !== 0);

  return (
    <Dialog
      open={aberto}
      onOpenChange={(v) => {
        setAberto(v);
        if (v) {
          setLancId(sugeridos[0] ?? "");
          setAceitar(false);
          setObs("");
        }
      }}
    >
      <DialogTrigger asChild>
        <Button size="sm" variant="outline">
          <Link2 /> Conciliar
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Conciliar movimentação</DialogTitle>
          <DialogDescription>
            {brData(mov.data)} · {mov.descricao} · <span className={mov.valor < 0 ? "text-critico" : "text-ok"}>{formatarMoeda(mov.valor)}</span>
          </DialogDescription>
        </DialogHeader>
        {lista.length === 0 ? (
          <p className="py-4 text-sm text-muted-foreground">Nenhum lançamento compatível (mesmo sentido, não conciliado, desta conta ou sem conta). Use “Criar lançamento”.</p>
        ) : (
          <div className="space-y-3">
            <div className="grid gap-1">
              <Label className="text-xs">Lançamento correspondente</Label>
              <Select value={lancId} onValueChange={setLancId}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Escolha o lançamento" />
                </SelectTrigger>
                <SelectContent>
                  {lista.map((l) => (
                    <SelectItem key={l.id} value={l.id}>
                      {sugeridos.includes(l.id) ? "★ " : ""}
                      {brData(l.dataRef)} · {l.descricao.slice(0, 40)} · {formatarMoeda(l.valor)} {l.status === "PENDENTE" ? "(pendente)" : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">★ = indicado pelos critérios automáticos.</p>
            </div>
            {escolhido && (
              <>
                <div className={cn("rounded-md px-3 py-2 text-xs", temDiferenca ? "bg-atencao-bg text-atencao" : "bg-ok-bg text-ok")}>
                  {temDiferenca
                    ? `Diferença: ${difValor !== 0 ? `valor ${formatarMoeda(difValor)}` : ""}${difValor !== 0 && difDias !== 0 ? " · " : ""}${difDias !== 0 ? `${Math.abs(difDias)} dia(s)` : ""}. O valor do lançamento não será alterado.`
                    : "Mesmo valor e mesma data."}
                </div>
                {temDiferenca && (
                  <label className="flex items-start gap-2 text-sm">
                    <Checkbox checked={aceitar} onCheckedChange={(v) => setAceitar(v === true)} className="mt-0.5" />
                    <span>Confirmo a conciliação mesmo com a diferença (fica registrada no histórico)</span>
                  </label>
                )}
                <Opcoes pendente={escolhido.status === "PENDENTE"} registrar={registrar} setRegistrar={setRegistrar} semConta={!escolhido.contaBancariaId} vincular={vincular} setVincular={setVincular} />
                <div className="grid gap-1">
                  <Label htmlFor="obs-conc" className="text-xs">
                    Observação (opcional)
                  </Label>
                  <Textarea id="obs-conc" rows={2} maxLength={500} value={obs} onChange={(e) => setObs(e.target.value)} />
                </div>
              </>
            )}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => setAberto(false)}>
            Voltar
          </Button>
          <Button
            disabled={pendente || !escolhido || (temDiferenca && !aceitar) || (escolhido?.status === "PENDENTE" && !registrar)}
            onClick={() =>
              iniciar(async () => {
                const r = await conciliarManual({ movimentacaoId: mov.id, lancamentoId: lancId, aceitarDiferenca: aceitar, registrarPagamento: registrar && escolhido?.status === "PENDENTE", vincularConta: vincular && !escolhido?.contaBancariaId, observacao: obs });
                if (!r.ok) {
                  toast.error(r.erro);
                  return;
                }
                toast.success(r.mensagem);
                setAberto(false);
              })
            }
          >
            {pendente && <Loader2 className="animate-spin" />}
            Conciliar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ConfirmarSugestoes({ contaId, sugestoes }: { contaId: string; sugestoes: Sugestao[] }) {
  const [aberto, setAberto] = useState(false);
  const [marcadas, setMarcadas] = useState<Set<string>>(new Set());
  const [registrar, setRegistrar] = useState(false);
  const [vincular, setVincular] = useState(true);
  const [pendente, iniciar] = useTransition();
  const temPendente = sugestoes.some((s) => marcadas.has(s.mov.id) && s.lanc.status === "PENDENTE");
  if (sugestoes.length === 0) {
    return (
      <Button variant="outline" disabled title="Nenhuma sugestão única no período">
        <ListChecks /> Revisar sugestões
      </Button>
    );
  }
  return (
    <Dialog
      open={aberto}
      onOpenChange={(v) => {
        setAberto(v);
        if (v) setMarcadas(new Set(sugestoes.filter((s) => s.lanc.status !== "PENDENTE").map((s) => s.mov.id)));
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline">
          <ListChecks /> Revisar {sugestoes.length} {sugestoes.length === 1 ? "sugestão" : "sugestões"}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Conciliação automática · revisar sugestões</DialogTitle>
          <DialogDescription>Somente correspondências únicas (mesmo valor, até 3 dias de diferença). Marque as que deseja confirmar.</DialogDescription>
        </DialogHeader>
        <ul className="divide-y rounded-md border text-sm">
          {sugestoes.map((s) => (
            <li key={s.mov.id}>
              <label className="flex items-start gap-3 px-3 py-2">
                <Checkbox
                  checked={marcadas.has(s.mov.id)}
                  onCheckedChange={(v) =>
                    setMarcadas((m) => {
                      const n = new Set(m);
                      if (v === true) n.add(s.mov.id);
                      else n.delete(s.mov.id);
                      return n;
                    })
                  }
                  className="mt-0.5"
                />
                <span className="grid flex-1 gap-0.5 sm:grid-cols-2 sm:gap-4">
                  <span>
                    <span className="block text-xs text-muted-foreground">Extrato · {brData(s.mov.data)}</span>
                    {s.mov.descricao} · <span className="tabular">{formatarMoeda(s.mov.valor)}</span>
                  </span>
                  <span>
                    <span className="block text-xs text-muted-foreground">
                      Lançamento · {brData(s.lanc.dataRef)} {s.lanc.status === "PENDENTE" && "· pendente"}
                    </span>
                    {s.lanc.descricao}
                    <span className="block text-xs text-muted-foreground">{s.criterio}</span>
                  </span>
                </span>
              </label>
            </li>
          ))}
        </ul>
        <Opcoes pendente={temPendente} registrar={registrar} setRegistrar={setRegistrar} semConta vincular={vincular} setVincular={setVincular} />
        <DialogFooter>
          <Button variant="outline" onClick={() => setAberto(false)}>
            Voltar
          </Button>
          <Button
            disabled={pendente || marcadas.size === 0}
            onClick={() =>
              iniciar(async () => {
                const pares = sugestoes.filter((s) => marcadas.has(s.mov.id)).map((s) => ({ movimentacaoId: s.mov.id, lancamentoId: s.lanc.id }));
                const r = await confirmarSugestoes({ contaBancariaId: contaId, pares, registrarPagamento: registrar, vincularConta: vincular });
                if (!r.ok) {
                  toast.error(r.erro);
                  return;
                }
                toast.success(r.mensagem);
                setAberto(false);
              })
            }
          >
            {pendente && <Loader2 className="animate-spin" />}
            Confirmar {marcadas.size}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function CriarLancamentoMov({ mov, categorias, centros }: { mov: MovCliente; categorias: string[]; centros: { id: string; nome: string }[] }) {
  const [aberto, setAberto] = useState(false);
  const [descricao, setDescricao] = useState(mov.descricao.slice(0, 160));
  const [categoria, setCategoria] = useState("");
  const [centro, setCentro] = useState("");
  const [pendente, iniciar] = useTransition();
  return (
    <Dialog open={aberto} onOpenChange={setAberto}>
      <DialogTrigger asChild>
        <Button size="sm" variant="ghost">
          <Plus /> Criar lançamento
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Criar lançamento a partir do extrato</DialogTitle>
          <DialogDescription>
            {mov.valor > 0 ? "Receita recebida" : "Despesa paga"} de {formatarMoeda(Math.abs(mov.valor))} em {brData(mov.data)}. O lançamento já nasce conciliado com esta movimentação.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1">
            <Label htmlFor="cl-desc" className="text-xs">
              Descrição
            </Label>
            <Input id="cl-desc" value={descricao} maxLength={160} onChange={(e) => setDescricao(e.target.value)} />
          </div>
          <div className="grid gap-1">
            <Label className="text-xs">Categoria</Label>
            <Select value={categoria} onValueChange={setCategoria}>
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Selecione" />
              </SelectTrigger>
              <SelectContent>
                {categorias.map((c) => (
                  <SelectItem key={c} value={c}>
                    {c}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {centros.length > 0 && (
            <div className="grid gap-1">
              <Label className="text-xs">Centro de custo (opcional)</Label>
              <Select value={centro || "__nenhum"} onValueChange={(v) => setCentro(v === "__nenhum" ? "" : v)}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__nenhum">Sem centro de custo</SelectItem>
                  {centros.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.nome}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setAberto(false)}>
            Voltar
          </Button>
          <Button
            disabled={pendente || !categoria || descricao.trim().length < 3}
            onClick={() =>
              iniciar(async () => {
                const r = await criarLancamentoDaMovimentacao({ movimentacaoId: mov.id, descricao, categoria, centroCustoId: centro });
                if (!r.ok) {
                  toast.error(r.erro);
                  return;
                }
                toast.success(r.mensagem);
                setAberto(false);
              })
            }
          >
            {pendente && <Loader2 className="animate-spin" />}
            Criar e conciliar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ReativarMov({ id }: { id: string }) {
  const [pendente, iniciar] = useTransition();
  return (
    <Button
      size="sm"
      variant="ghost"
      disabled={pendente}
      onClick={() =>
        iniciar(async () => {
          const r = await reativarMovimentacao({ movimentacaoId: id });
          if (r.ok) toast.success(r.mensagem);
          else toast.error(r.erro);
        })
      }
    >
      {pendente ? <Loader2 className="animate-spin" /> : <RotateCcw />} Reativar
    </Button>
  );
}
