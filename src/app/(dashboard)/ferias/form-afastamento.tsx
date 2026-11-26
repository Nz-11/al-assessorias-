"use client";

import { useState, useTransition } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { HeartPulse, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Campo, aplicarErros } from "@/components/form/campo";
import { diasEntre, deIso } from "@/lib/datas";
import { ROTULO_TIPO_AFASTAMENTO, TIPOS_AFASTAMENTO } from "@/lib/ferias";
import { schemaAfastamento, type DadosAfastamento } from "@/lib/validacao/ferias";
import { registrarAfastamento } from "./actions";

export type ColaboradorOpcao = { id: string; nome: string; empresa?: string };

export function FormAfastamento({ colaboradores, hojeIso }: { colaboradores: ColaboradorOpcao[]; hojeIso: string }) {
  const [aberto, setAberto] = useState(false);
  const [pendente, iniciar] = useTransition();
  const vazio: DadosAfastamento = { colaboradorId: "", tipo: "ATESTADO", inicio: hojeIso, retornoPrevisto: "", cid: "", numeroCat: "", exigeAsoRetorno: false, observacao: "" };
  const form = useForm<DadosAfastamento>({ resolver: zodResolver(schemaAfastamento), defaultValues: vazio });
  const { register, control, handleSubmit, formState, setError, setValue, reset } = form;
  const e = formState.errors;
  const [tipo, inicio, retorno] = useWatch({ control, name: ["tipo", "inicio", "retornoPrevisto"] });
  const duracao = /^\d{4}-\d{2}-\d{2}$/.test(inicio) && /^\d{4}-\d{2}-\d{2}$/.test(retorno) ? diasEntre(deIso(inicio), deIso(retorno)) : null;

  const enviar = handleSubmit((dados) =>
    iniciar(async () => {
      const r = await registrarAfastamento(dados);
      if (!r.ok) {
        aplicarErros(r.campos, setError);
        toast.error(r.erro);
        return;
      }
      toast.success(r.mensagem);
      setAberto(false);
      reset(vazio);
    }),
  );

  return (
    <Dialog open={aberto} onOpenChange={setAberto}>
      <DialogTrigger asChild>
        <Button variant="outline">
          <HeartPulse /> Registrar afastamento
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Registrar afastamento</DialogTitle>
          <DialogDescription>O colaborador passa a “Afastado” até o registro do retorno.</DialogDescription>
        </DialogHeader>
        <form id="form-afastamento" onSubmit={enviar} noValidate className="grid gap-4 sm:grid-cols-2">
          <Campo rotulo="Colaborador" erro={e.colaboradorId?.message} className="sm:col-span-2">
            <Controller
              control={control}
              name="colaboradorId"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger className="w-full" aria-invalid={!!e.colaboradorId}>
                    <SelectValue placeholder="Selecione" />
                  </SelectTrigger>
                  <SelectContent>
                    {colaboradores.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.nome}
                        {c.empresa && <span className="text-muted-foreground"> · {c.empresa}</span>}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </Campo>
          <Campo rotulo="Motivo" erro={e.tipo?.message} className="sm:col-span-2">
            <Controller
              control={control}
              name="tipo"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TIPOS_AFASTAMENTO.map((t) => (
                      <SelectItem key={t} value={t}>
                        {ROTULO_TIPO_AFASTAMENTO[t]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </Campo>
          <Campo id="a-inicio" rotulo="Início" erro={e.inicio?.message}>
            <Input id="a-inicio" type="date" max={hojeIso} aria-invalid={!!e.inicio} {...register("inicio")} />
          </Campo>
          <Campo id="a-retorno" rotulo="Retorno previsto (opcional)" erro={e.retornoPrevisto?.message} dica={duracao !== null && duracao > 0 ? `${duracao} dias de afastamento` : undefined}>
            <Input
              id="a-retorno"
              type="date"
              aria-invalid={!!e.retornoPrevisto}
              {...register("retornoPrevisto", {
                onChange: (ev) => {
                  // NR-7: afastamento de 30 dias ou mais por doença/acidente exige ASO de retorno.
                  const d = /^\d{4}-\d{2}-\d{2}$/.test(inicio) && ev.target.value ? diasEntre(deIso(inicio), deIso(ev.target.value)) : 0;
                  if (d >= 30 && tipo !== "LICENCA_MATERNIDADE") setValue("exigeAsoRetorno", true);
                },
              })}
            />
          </Campo>
          <Campo id="a-cid" rotulo="CID (opcional)" erro={e.cid?.message} dica="Dado sensível: visível só para a equipe.">
            <Input id="a-cid" autoComplete="off" {...register("cid")} />
          </Campo>
          {tipo === "ACIDENTE_TRABALHO" && (
            <Campo id="a-cat" rotulo="Número da CAT" erro={e.numeroCat?.message}>
              <Input id="a-cat" {...register("numeroCat")} />
            </Campo>
          )}
          <Campo rotulo="ASO de retorno">
            <Controller
              control={control}
              name="exigeAsoRetorno"
              render={({ field }) => (
                <label className="flex h-8 items-center gap-2 text-sm">
                  <Switch checked={field.value} onCheckedChange={field.onChange} /> {field.value ? "Exige" : "Não exige"}
                </label>
              )}
            />
          </Campo>
          <Campo id="a-obs" rotulo="Observação (opcional)" erro={e.observacao?.message} className="sm:col-span-2">
            <Textarea id="a-obs" rows={2} {...register("observacao")} />
          </Campo>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => setAberto(false)}>
            Cancelar
          </Button>
          <Button type="submit" form="form-afastamento" disabled={pendente}>
            {pendente && <Loader2 className="animate-spin" />}
            Registrar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
