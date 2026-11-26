"use client";

import { useState, useTransition } from "react";
import { ArrowRight, Ban, BadgeCheck, Banknote, Loader2, Pencil } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DialogoConfirmacao } from "@/components/dialogo-confirmacao";
import { DialogoData } from "@/components/dialogo-data";
import { avancarEtapaRescisao, cancelarRescisao, concluirRescisao, informarValorRescisao, registrarPagamentoRescisao } from "../actions";

export function AvancarRescisao({ id, rotulo, bloqueio }: { id: string; rotulo: string; bloqueio?: string }) {
  const [pendente, iniciar] = useTransition();
  return (
    <Button
      disabled={pendente || !!bloqueio}
      title={bloqueio}
      onClick={() =>
        iniciar(async () => {
          const r = await avancarEtapaRescisao({ id });
          if (r.ok) toast.success(r.mensagem);
          else toast.error(r.erro);
        })
      }
    >
      {pendente ? <Loader2 className="animate-spin" /> : <ArrowRight />} {rotulo}
    </Button>
  );
}

export function InformarValor({ id, atual }: { id: string; atual: string }) {
  const [aberto, setAberto] = useState(false);
  const [valor, setValor] = useState(atual);
  const [pendente, iniciar] = useTransition();
  return (
    <Dialog
      open={aberto}
      onOpenChange={(v) => {
        setAberto(v);
        if (v) setValor(atual);
      }}
    >
      <DialogTrigger asChild>
        <Button size="sm" variant="outline">
          <Pencil /> {atual ? "Alterar valor" : "Informar valor"}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Valor líquido da rescisão</DialogTitle>
          <DialogDescription>Informe o valor calculado e conferido no sistema de folha. O AL Assessorias não calcula verbas rescisórias.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-1.5">
          <Label htmlFor="valor-resc">Valor (R$)</Label>
          <Input id="valor-resc" inputMode="decimal" placeholder="0,00" value={valor} onChange={(e) => setValor(e.target.value)} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setAberto(false)}>
            Voltar
          </Button>
          <Button
            disabled={pendente}
            onClick={() =>
              iniciar(async () => {
                const r = await informarValorRescisao({ id, valor });
                if (!r.ok) {
                  toast.error(r.campos?.valor?.[0] ?? r.erro);
                  return;
                }
                toast.success(r.mensagem);
                setAberto(false);
              })
            }
          >
            {pendente && <Loader2 className="animate-spin" />}
            Salvar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function RegistrarPagamento({ id, hojeIso }: { id: string; hojeIso: string }) {
  return (
    <DialogoData
      gatilho={
        <Button variant="outline">
          <Banknote /> Registrar pagamento
        </Button>
      }
      titulo="Registrar pagamento da rescisão"
      rotulo="Data do pagamento"
      inicial={hojeIso}
      max={hojeIso}
      rotuloConfirmar="Registrar"
      executar={(pagoEm) => registrarPagamentoRescisao({ id, pagoEm })}
    />
  );
}

export function ConcluirRescisao({ id, nome, bloqueio }: { id: string; nome: string; bloqueio?: string }) {
  if (bloqueio) {
    return (
      <Button disabled title={bloqueio}>
        <BadgeCheck /> Concluir desligamento
      </Button>
    );
  }
  return (
    <DialogoConfirmacao
      gatilho={
        <Button>
          <BadgeCheck /> Concluir desligamento
        </Button>
      }
      titulo="Concluir desligamento?"
      descricao={`${nome} passa a constar como desligado(a) na data do último dia. Férias programadas ainda não iniciadas são canceladas.`}
      rotuloConfirmar="Concluir"
      executar={() => concluirRescisao({ id })}
    />
  );
}

export function CancelarRescisao({ id, nome }: { id: string; nome: string }) {
  return (
    <DialogoConfirmacao
      gatilho={
        <Button variant="outline">
          <Ban /> Cancelar processo
        </Button>
      }
      titulo="Cancelar processo de desligamento?"
      descricao={`${nome} continua ativo(a). O processo fica registrado no histórico.`}
      rotuloConfirmar="Cancelar processo"
      destrutivo
      motivo={{ rotulo: "Motivo do cancelamento" }}
      executar={(motivo) => cancelarRescisao({ id, motivo })}
    />
  );
}
