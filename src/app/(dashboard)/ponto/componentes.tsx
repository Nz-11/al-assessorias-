"use client";

import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, Lock, LockOpen, Pencil, PlayCircle, Save } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Campo, aplicarErros } from "@/components/form/campo";
import { DialogoConfirmacao } from "@/components/dialogo-confirmacao";
import { cn } from "@/lib/utils";
import { schemaApuracao, schemaJornada, type DadosApuracao, type DadosJornada } from "@/lib/validacao/ponto";
import { abrirPeriodo, alterarJornada, alterarStatusPeriodo, salvarApuracao } from "./actions";

export function FormJornada({ valores, nome }: { valores: DadosJornada; nome: string }) {
  const [aberto, setAberto] = useState(false);
  const [pendente, iniciar] = useTransition();
  const form = useForm<DadosJornada>({ resolver: zodResolver(schemaJornada), defaultValues: valores });
  const { register, handleSubmit, formState, setError, reset } = form;
  const e = formState.errors;
  const enviar = handleSubmit((dados) =>
    iniciar(async () => {
      const r = await alterarJornada(dados);
      if (!r.ok) {
        aplicarErros(r.campos, setError);
        toast.error(r.erro);
        return;
      }
      toast.success(r.mensagem);
      setAberto(false);
    }),
  );
  return (
    <Dialog
      open={aberto}
      onOpenChange={(v) => {
        setAberto(v);
        if (v) reset(valores);
      }}
    >
      <DialogTrigger asChild>
        <Button size="sm" variant="ghost" aria-label={`Alterar jornada de ${nome}`}>
          <Pencil /> Alterar
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Alterar jornada</DialogTitle>
          <DialogDescription>{nome} · a mudança entra no histórico do colaborador.</DialogDescription>
        </DialogHeader>
        <form id="form-jornada" onSubmit={enviar} noValidate className="grid gap-4">
          <Campo id="j-jornada" rotulo="Horários de trabalho" erro={e.jornada?.message} dica="Ex.: seg a sex, 8h às 17h, 1h de intervalo">
            <Input id="j-jornada" aria-invalid={!!e.jornada} {...register("jornada")} />
          </Campo>
          <Campo id="j-horas" rotulo="Horas por semana" erro={e.jornadaSemanalHoras?.message}>
            <Input id="j-horas" inputMode="decimal" aria-invalid={!!e.jornadaSemanalHoras} {...register("jornadaSemanalHoras")} />
          </Campo>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => setAberto(false)}>
            Cancelar
          </Button>
          <Button type="submit" form="form-jornada" disabled={pendente}>
            {pendente && <Loader2 className="animate-spin" />}
            Salvar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function AbrirPeriodo({ empresaId, mes, rotulo }: { empresaId: string; mes: string; rotulo: string }) {
  const [pendente, iniciar] = useTransition();
  return (
    <Button
      disabled={pendente}
      onClick={() =>
        iniciar(async () => {
          const r = await abrirPeriodo({ empresaId, mes });
          if (r.ok) toast.success(r.mensagem);
          else toast.error(r.erro);
        })
      }
    >
      {pendente ? <Loader2 className="animate-spin" /> : <PlayCircle />} Abrir apuração de {rotulo}
    </Button>
  );
}

export function StatusPeriodo({ periodoId, fechado, podeReabrir }: { periodoId: string; fechado: boolean; podeReabrir: boolean }) {
  if (fechado && !podeReabrir) return null;
  return fechado ? (
    <DialogoConfirmacao
      gatilho={
        <Button variant="outline">
          <LockOpen /> Reabrir período
        </Button>
      }
      titulo="Reabrir período?"
      descricao="Os valores voltam a ser editáveis. A reabertura fica registrada na auditoria."
      rotuloConfirmar="Reabrir"
      executar={() => alterarStatusPeriodo({ periodoId, fechar: false })}
    />
  ) : (
    <DialogoConfirmacao
      gatilho={
        <Button variant="outline">
          <Lock /> Fechar período
        </Button>
      }
      titulo="Fechar período de apuração?"
      descricao="Os valores ficam bloqueados para edição. Só o administrador pode reabrir."
      rotuloConfirmar="Fechar período"
      executar={() => alterarStatusPeriodo({ periodoId, fechar: true })}
    />
  );
}

/** Linha editável da apuração de um colaborador. */
export function LinhaApuracao({ valores, nome, detalhe, saldo, bloqueado }: { valores: DadosApuracao; nome: string; detalhe: string; saldo: string; bloqueado: boolean }) {
  const [pendente, iniciar] = useTransition();
  const form = useForm<DadosApuracao>({ resolver: zodResolver(schemaApuracao), defaultValues: valores });
  const { register, handleSubmit, formState, setError, reset } = form;
  const e = formState.errors;
  const enviar = handleSubmit((dados) =>
    iniciar(async () => {
      const r = await salvarApuracao(dados);
      if (!r.ok) {
        aplicarErros(r.campos, setError);
        toast.error(r.erro);
        return;
      }
      toast.success(r.mensagem);
      reset(dados);
    }),
  );
  const campo = (nomeCampo: keyof DadosApuracao, rotulo: string, extra?: object) => (
    <label className="grid gap-0.5 text-xs text-muted-foreground">
      <span className="sm:sr-only">{rotulo}</span>
      <Input
        aria-label={`${rotulo} de ${nome}`}
        aria-invalid={!!e[nomeCampo]}
        title={e[nomeCampo]?.message}
        disabled={bloqueado}
        className={cn("tabular h-8 w-full text-right sm:w-20", e[nomeCampo] && "border-destructive")}
        {...register(nomeCampo, extra)}
      />
    </label>
  );
  return (
    <form onSubmit={enviar} noValidate className="grid grid-cols-2 items-end gap-2 border-b px-4 py-3 last:border-b-0 sm:grid-cols-[minmax(10rem,1fr)_repeat(5,5rem)_6rem_auto] sm:items-center">
      <div className="col-span-2 min-w-0 sm:col-span-1">
        <p className="truncate text-sm font-medium">{nome}</p>
        <p className="truncate text-xs text-muted-foreground">{detalhe}</p>
      </div>
      {campo("horasExtras50", "HE 50%")}
      {campo("horasExtras100", "HE 100%")}
      {campo("faltasDias", "Faltas (dias)", { valueAsNumber: true })}
      {campo("atrasos", "Atrasos")}
      {campo("bancoMovimento", "Banco (±)")}
      <div className="tabular text-right text-sm">
        <span className="text-xs text-muted-foreground sm:hidden">Saldo banco </span>
        {saldo}
      </div>
      {!bloqueado && (
        <Button type="submit" size="sm" variant={formState.isDirty ? "default" : "ghost"} disabled={pendente || !formState.isDirty} aria-label={`Salvar apuração de ${nome}`}>
          {pendente ? <Loader2 className="animate-spin" /> : <Save />}
          <span className="sm:hidden">Salvar</span>
        </Button>
      )}
      {Object.values(e)[0]?.message && <p className="col-span-full text-xs text-destructive">{Object.values(e)[0]?.message}</p>}
    </form>
  );
}
