"use client";

import { useState, useTransition } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, Pencil, Plus, Trash2 } from "lucide-react";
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Campo, aplicarErros } from "@/components/form/campo";
import { PARENTESCOS, ROTULO_PARENTESCO } from "@/lib/rotulos";
import { formatarCpf } from "@/lib/validacao/documentos";
import { schemaDependente, type DadosDependente } from "@/lib/validacao/cadastros";
import { excluirDependente, salvarDependente } from "../actions";

export function FormDependente({ colaboradorId, dependente }: { colaboradorId: string; dependente?: DadosDependente }) {
  const [aberto, setAberto] = useState(false);
  const [pendente, iniciar] = useTransition();
  const edicao = !!dependente;

  const form = useForm<DadosDependente>({
    resolver: zodResolver(schemaDependente),
    defaultValues: dependente ?? {
      colaboradorId,
      nome: "",
      cpf: "",
      dataNascimento: "",
      parentesco: "FILHO",
      deduzIrrf: true,
      salarioFamilia: false,
    },
  });
  const { register, control, handleSubmit, formState, setError, reset } = form;
  const e = formState.errors;

  const enviar = handleSubmit((dados) =>
    iniciar(async () => {
      const r = await salvarDependente(dados);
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
          <Button variant="ghost" size="icon-sm" aria-label={`Editar ${dependente.nome}`}>
            <Pencil />
          </Button>
        ) : (
          <Button variant="outline" size="sm">
            <Plus /> Dependente
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{edicao ? "Editar dependente" : "Novo dependente"}</DialogTitle>
          <DialogDescription>Usado para dedução de IRRF e salário-família.</DialogDescription>
        </DialogHeader>
        <form id="form-dependente" onSubmit={enviar} noValidate className="grid gap-4 sm:grid-cols-2">
          <Campo id="dep-nome" rotulo="Nome" erro={e.nome?.message} className="sm:col-span-2">
            <Input id="dep-nome" aria-invalid={!!e.nome} {...register("nome")} />
          </Campo>
          <Campo rotulo="Parentesco" erro={e.parentesco?.message}>
            <Controller
              control={control}
              name="parentesco"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PARENTESCOS.map((p) => (
                      <SelectItem key={p} value={p}>
                        {ROTULO_PARENTESCO[p]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </Campo>
          <Campo id="dep-nasc" rotulo="Nascimento" erro={e.dataNascimento?.message}>
            <Input id="dep-nasc" type="date" aria-invalid={!!e.dataNascimento} {...register("dataNascimento")} />
          </Campo>
          <Campo id="dep-cpf" rotulo="CPF" erro={e.cpf?.message} dica="Opcional." className="sm:col-span-2">
            <Controller
              control={control}
              name="cpf"
              render={({ field }) => (
                <Input
                  id="dep-cpf"
                  inputMode="numeric"
                  aria-invalid={!!e.cpf}
                  value={formatarCpf(field.value)}
                  onChange={(ev) => field.onChange(formatarCpf(ev.target.value))}
                  onBlur={field.onBlur}
                />
              )}
            />
          </Campo>
          <Controller
            control={control}
            name="deduzIrrf"
            render={({ field }) => (
              <label className="flex items-center justify-between gap-3 rounded-md border px-3 py-2.5 text-sm">
                Deduz no IRRF
                <Switch checked={field.value} onCheckedChange={field.onChange} />
              </label>
            )}
          />
          <div className="grid gap-1">
            <Controller
              control={control}
              name="salarioFamilia"
              render={({ field }) => (
                <label className="flex items-center justify-between gap-3 rounded-md border px-3 py-2.5 text-sm">
                  Salário-família
                  <Switch checked={field.value} onCheckedChange={field.onChange} />
                </label>
              )}
            />
            {e.salarioFamilia && <p className="text-xs text-destructive">{e.salarioFamilia.message}</p>}
          </div>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => setAberto(false)}>
            Cancelar
          </Button>
          <Button type="submit" form="form-dependente" disabled={pendente}>
            {pendente && <Loader2 className="animate-spin" />}
            Salvar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ExcluirDependente({ id, colaboradorId, nome }: { id: string; colaboradorId: string; nome: string }) {
  const [aberto, setAberto] = useState(false);
  const [pendente, iniciar] = useTransition();
  return (
    <Dialog open={aberto} onOpenChange={setAberto}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={`Remover ${nome}`}>
          <Trash2 />
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Remover dependente?</DialogTitle>
          <DialogDescription>
            {nome} deixa de contar para IRRF e salário-família. A remoção fica registrada no histórico.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => setAberto(false)}>
            Cancelar
          </Button>
          <Button
            variant="destructive"
            disabled={pendente}
            onClick={() =>
              iniciar(async () => {
                const r = await excluirDependente({ id, colaboradorId });
                if (r.ok) {
                  toast.success(r.mensagem);
                  setAberto(false);
                } else toast.error(r.erro);
              })
            }
          >
            {pendente && <Loader2 className="animate-spin" />}
            Remover
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
