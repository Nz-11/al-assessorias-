"use client";

import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Campo, aplicarErros } from "@/components/form/campo";
import { schemaSalarioFamilia, type DadosSalarioFamilia } from "@/lib/validacao/cadastros";
import { salvarSalarioFamilia } from "./actions";

export function FormSalarioFamilia({ valores, proximoAno }: { valores?: DadosSalarioFamilia; proximoAno: number }) {
  const [aberto, setAberto] = useState(false);
  const [pendente, iniciar] = useTransition();
  const edicao = !!valores;

  const form = useForm<DadosSalarioFamilia>({
    resolver: zodResolver(schemaSalarioFamilia),
    defaultValues: valores ?? { anoOriginal: null, ano: proximoAno, cota: "", limiteRemuneracao: "", norma: "" },
  });
  const { register, handleSubmit, formState, setError, reset } = form;
  const e = formState.errors;

  const enviar = handleSubmit((dados) =>
    iniciar(async () => {
      const r = await salvarSalarioFamilia(dados);
      if (!r.ok) {
        aplicarErros(r.campos, setError);
        toast.error(r.erro);
        return;
      }
      toast.success(r.mensagem);
      setAberto(false);
      if (!edicao) reset();
    }),
  );

  return (
    <Dialog open={aberto} onOpenChange={setAberto}>
      <DialogTrigger asChild>
        {edicao ? (
          <Button variant="ghost" size="icon-sm" aria-label={`Editar ${valores.ano}`}>
            <Pencil />
          </Button>
        ) : (
          <Button>
            <Plus /> Novo ano
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{edicao ? `Salário-família ${valores.ano}` : "Novo ano de salário-família"}</DialogTitle>
          <DialogDescription>Valores da portaria interministerial publicada em janeiro.</DialogDescription>
        </DialogHeader>
        <form id="form-sf" onSubmit={enviar} noValidate className="grid gap-4 sm:grid-cols-2">
          <Campo id="ano" rotulo="Ano" erro={e.ano?.message} className="sm:col-span-2">
            <Input id="ano" type="number" className="sm:w-32" aria-invalid={!!e.ano} {...register("ano", { valueAsNumber: true })} />
          </Campo>
          <Campo id="cota" rotulo="Cota por dependente (R$)" erro={e.cota?.message}>
            <Input id="cota" inputMode="decimal" placeholder="67,54" aria-invalid={!!e.cota} {...register("cota")} />
          </Campo>
          <Campo id="limiteRemuneracao" rotulo="Limite de remuneração (R$)" erro={e.limiteRemuneracao?.message}>
            <Input
              id="limiteRemuneracao"
              inputMode="decimal"
              placeholder="1.980,38"
              aria-invalid={!!e.limiteRemuneracao}
              {...register("limiteRemuneracao")}
            />
          </Campo>
          <Campo id="norma" rotulo="Norma" erro={e.norma?.message} className="sm:col-span-2">
            <Input id="norma" placeholder="Portaria Interministerial MPS/MF nº …" {...register("norma")} />
          </Campo>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => setAberto(false)}>
            Cancelar
          </Button>
          <Button type="submit" form="form-sf" disabled={pendente}>
            {pendente && <Loader2 className="animate-spin" />}
            Salvar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
