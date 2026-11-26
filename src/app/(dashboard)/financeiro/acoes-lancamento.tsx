"use client";

import { useState, useTransition } from "react";
import { Ban, CheckCircle2, Loader2, MoreHorizontal, Pencil, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { DadosLancamento } from "@/lib/validacao/financeiro";
import { alterarStatusLancamento } from "./actions";
import { FormLancamento, type EmpresaOpcao, type ExtrasFinanceiro } from "./form-lancamento";

type Props = {
  lancamento: DadosLancamento & { id: string; status: "PENDENTE" | "PAGO" | "CANCELADO" };
  empresas: EmpresaOpcao[];
  hojeIso: string;
  extras?: ExtrasFinanceiro;
  /** Conciliado com o extrato: reabrir/cancelar exigem desfazer a conciliação antes. */
  conciliado?: boolean;
};

/** Menu de ações de um lançamento: editar, registrar pagamento, reabrir e cancelar. */
export function AcoesLancamento({ lancamento, empresas, hojeIso, extras = null, conciliado = false }: Props) {
  const [dialogo, setDialogo] = useState<null | "editar" | "pagar" | "cancelar">(null);
  const [dataPagamento, setDataPagamento] = useState(hojeIso);
  const [pendente, iniciar] = useTransition();
  const receita = lancamento.tipo === "RECEITA";

  if (lancamento.status === "CANCELADO") return null;

  function executar(acao: "PAGAR" | "REABRIR" | "CANCELAR") {
    iniciar(async () => {
      const r = await alterarStatusLancamento({ id: lancamento.id, acao, pagamento: acao === "PAGAR" ? dataPagamento : "" });
      if (!r.ok) {
        toast.error(r.campos?.pagamento?.[0] ?? r.erro);
        return;
      }
      toast.success(r.mensagem);
      setDialogo(null);
    });
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={`Ações de ${lancamento.descricao}`} disabled={pendente}>
            {pendente ? <Loader2 className="animate-spin" /> : <MoreHorizontal />}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => setDialogo("editar")}>
            <Pencil /> Editar
          </DropdownMenuItem>
          {lancamento.status === "PENDENTE" ? (
            <DropdownMenuItem onSelect={() => { setDataPagamento(hojeIso); setDialogo("pagar"); }}>
              <CheckCircle2 /> {receita ? "Registrar recebimento" : "Registrar pagamento"}
            </DropdownMenuItem>
          ) : conciliado ? null : (
            <DropdownMenuItem onSelect={() => executar("REABRIR")}>
              <RotateCcw /> Reabrir (voltar a pendente)
            </DropdownMenuItem>
          )}
          {!conciliado && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={() => setDialogo("cancelar")}>
                <Ban /> Cancelar lançamento
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <FormLancamento
        empresas={empresas}
        empresaPadrao={lancamento.empresaId}
        hojeIso={hojeIso}
        lancamento={lancamento}
        extras={extras}
        aberto={dialogo === "editar"}
        aoMudarAberto={(v) => setDialogo(v ? "editar" : null)}
      />

      <Dialog open={dialogo === "pagar"} onOpenChange={(v) => setDialogo(v ? "pagar" : null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{receita ? "Registrar recebimento" : "Registrar pagamento"}</DialogTitle>
            <DialogDescription>{lancamento.descricao}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-1.5">
            <Label htmlFor={`pg-${lancamento.id}`}>Data</Label>
            <Input id={`pg-${lancamento.id}`} type="date" value={dataPagamento} onChange={(ev) => setDataPagamento(ev.target.value)} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogo(null)}>
              Voltar
            </Button>
            <Button onClick={() => executar("PAGAR")} disabled={pendente || !dataPagamento}>
              {pendente && <Loader2 className="animate-spin" />}
              Confirmar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={dialogo === "cancelar"} onOpenChange={(v) => setDialogo(v ? "cancelar" : null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Cancelar lançamento?</DialogTitle>
            <DialogDescription>
              “{lancamento.descricao}” deixa de contar nos totais. O registro é mantido no histórico e não pode ser editado depois.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogo(null)}>
              Voltar
            </Button>
            <Button variant="destructive" onClick={() => executar("CANCELAR")} disabled={pendente}>
              {pendente && <Loader2 className="animate-spin" />}
              Cancelar lançamento
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
