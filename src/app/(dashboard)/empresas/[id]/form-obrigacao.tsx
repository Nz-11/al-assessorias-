"use client";

import { useState, useTransition } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Campo, aplicarErros } from "@/components/form/campo";
import { descreverRegra, ROTULO_AJUSTE } from "@/lib/obrigacoes";
import { schemaObrigacao, type DadosObrigacao } from "@/lib/validacao/cadastros";
import { salvarObrigacao } from "../actions";

const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
const REGRAS = { DIA_FIXO: "Dia fixo do mês seguinte", DIA_UTIL: "N-ésimo dia útil do mês seguinte", DATA_ANUAL: "Data anual" } as const;

export function FormObrigacao({ empresaId, obrigacao, padrao }: { empresaId: string; obrigacao?: DadosObrigacao; padrao?: boolean }) {
  const [aberto, setAberto] = useState(false);
  const [pendente, iniciar] = useTransition();
  const edicao = !!obrigacao;

  const form = useForm<DadosObrigacao>({
    resolver: zodResolver(schemaObrigacao),
    defaultValues: obrigacao ?? {
      empresaId,
      descricao: "",
      regra: "DIA_FIXO",
      dia: 10,
      mes: null,
      ajuste: "POSTERGAR",
      sabadoDiaUtil: false,
      ativa: true,
    },
  });
  const { register, control, handleSubmit, formState, setError, reset } = form;
  const e = formState.errors;
  const [regra, dia, mes, sabado] = useWatch({ control, name: ["regra", "dia", "mes", "sabadoDiaUtil"] });

  const enviar = handleSubmit((dados) =>
    iniciar(async () => {
      const r = await salvarObrigacao(dados);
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
          <Button variant="ghost" size="icon-sm" aria-label={`Editar ${obrigacao.descricao}`}>
            <Pencil />
          </Button>
        ) : (
          <Button variant="outline" size="sm">
            <Plus /> Obrigação personalizada
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{edicao ? "Editar obrigação" : "Nova obrigação"}</DialogTitle>
          <DialogDescription>
            {padrao
              ? "Obrigação legal padrão: ajuste o dia apenas se a empresa tiver regra específica (ex.: CCT)."
              : "Use para prazos próprios da empresa (contribuições sindicais, benefícios, etc.)."}
          </DialogDescription>
        </DialogHeader>

        <form id="form-obrigacao" onSubmit={enviar} noValidate className="grid gap-4 sm:grid-cols-2">
          <Campo id="descricao" rotulo="Descrição" erro={e.descricao?.message} className="sm:col-span-2">
            <Input id="descricao" aria-invalid={!!e.descricao} {...register("descricao")} />
          </Campo>
          <Campo rotulo="Regra de vencimento" className="sm:col-span-2">
            <Controller
              control={control}
              name="regra"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange} disabled={padrao}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(REGRAS).map(([v, r]) => (
                      <SelectItem key={v} value={v}>
                        {r}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </Campo>
          <Campo id="dia" rotulo={regra === "DIA_UTIL" ? "Dia útil (nº)" : "Dia"} erro={e.dia?.message}>
            <Input id="dia" type="number" min={1} max={31} aria-invalid={!!e.dia} {...register("dia", { valueAsNumber: true })} />
          </Campo>
          {regra === "DATA_ANUAL" ? (
            <Campo rotulo="Mês" erro={e.mes?.message}>
              <Controller
                control={control}
                name="mes"
                render={({ field }) => (
                  <Select value={field.value ? String(field.value) : ""} onValueChange={(v) => field.onChange(Number(v))}>
                    <SelectTrigger className="w-full" aria-invalid={!!e.mes}>
                      <SelectValue placeholder="Selecione" />
                    </SelectTrigger>
                    <SelectContent>
                      {MESES.map((m, i) => (
                        <SelectItem key={m} value={String(i + 1)}>
                          {m}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </Campo>
          ) : regra === "DIA_UTIL" ? (
            <Controller
              control={control}
              name="sabadoDiaUtil"
              render={({ field }) => (
                <label className="flex items-center justify-between gap-3 self-end rounded-md border px-3 py-2 text-sm">
                  Sábado conta como dia útil
                  <Switch checked={field.value} onCheckedChange={field.onChange} />
                </label>
              )}
            />
          ) : (
            <div />
          )}
          {regra !== "DIA_UTIL" && (
            <Campo rotulo="Se cair em fim de semana ou feriado" className="sm:col-span-2">
              <Controller
                control={control}
                name="ajuste"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {Object.entries(ROTULO_AJUSTE).map(([v, r]) => (
                        <SelectItem key={v} value={v}>
                          {r}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </Campo>
          )}
          <p className="rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground sm:col-span-2">
            {Number.isFinite(dia) ? descreverRegra({ regra, dia, mes, sabadoDiaUtil: sabado }) : "Informe o dia."}
          </p>
          <Controller
            control={control}
            name="ativa"
            render={({ field }) => (
              <label className="flex items-center justify-between gap-3 rounded-md border px-3 py-2.5 text-sm sm:col-span-2">
                <span>
                  <span className="block font-medium">Gerar prazos desta obrigação</span>
                  <span className="text-xs text-muted-foreground">Desative se a empresa não estiver sujeita a ela.</span>
                </span>
                <Switch checked={field.value} onCheckedChange={field.onChange} />
              </label>
            )}
          />
        </form>

        <DialogFooter>
          <Button variant="outline" onClick={() => setAberto(false)}>
            Cancelar
          </Button>
          <Button type="submit" form="form-obrigacao" disabled={pendente}>
            {pendente && <Loader2 className="animate-spin" />}
            Salvar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
