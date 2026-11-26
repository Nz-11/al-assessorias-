"use client";

import { useState, useTransition } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { CalendarPlus, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Campo, aplicarErros } from "@/components/form/campo";
import { deIso, formatarData } from "@/lib/datas";
import { prazosFerias } from "@/lib/ferias";
import { schemaFerias, type DadosFerias } from "@/lib/validacao/ferias";
import { programarFerias } from "./actions";

export type PeriodoOpcao = { inicio: string; fim: string; limite: string; saldo: number; abonoUsado: boolean; vencido: boolean };
export type ColaboradorFerias = { id: string; nome: string; empresa?: string; periodos: PeriodoOpcao[] };

const DATA_OK = /^\d{4}-\d{2}-\d{2}$/;

export function FormFerias({ colaboradores, colaboradorPadrao, gatilho }: { colaboradores: ColaboradorFerias[]; colaboradorPadrao?: string; gatilho?: React.ReactNode }) {
  const [aberto, setAberto] = useState(false);
  const [pendente, iniciar] = useTransition();
  const disponiveis = colaboradores.filter((c) => c.periodos.length > 0);
  const vazio = (colabId = colaboradorPadrao ?? ""): DadosFerias => {
    const c = colaboradores.find((x) => x.id === colabId);
    return { colaboradorId: colabId, periodoInicio: c?.periodos[0]?.inicio ?? "", inicio: "", dias: 30, abono: false, diasAbono: 0 };
  };
  const form = useForm<DadosFerias>({ resolver: zodResolver(schemaFerias), defaultValues: vazio() });
  const { register, control, handleSubmit, formState, setError, setValue, reset } = form;
  const e = formState.errors;
  const [colabId, periodoInicio, inicio, dias, abono, diasAbono] = useWatch({ control, name: ["colaboradorId", "periodoInicio", "inicio", "dias", "abono", "diasAbono"] });
  const colab = colaboradores.find((c) => c.id === colabId);
  const periodo = colab?.periodos.find((p) => p.inicio === periodoInicio);
  const prazos = periodo && DATA_OK.test(inicio) && dias >= 1 ? prazosFerias(deIso(inicio), dias, deIso(periodo.limite)) : null;

  const enviar = handleSubmit((dados) =>
    iniciar(async () => {
      const r = await programarFerias(dados);
      if (!r.ok) {
        aplicarErros(r.campos, setError);
        toast.error(r.campos ? Object.values(r.campos)[0]?.[0] ?? r.erro : r.erro);
        return;
      }
      toast.success(r.mensagem);
      setAberto(false);
      reset(vazio());
    }),
  );

  return (
    <Dialog
      open={aberto}
      onOpenChange={(v) => {
        setAberto(v);
        if (v) reset(vazio());
      }}
    >
      <DialogTrigger asChild>
        {gatilho ?? (
          <Button>
            <CalendarPlus /> Programar férias
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Programar férias</DialogTitle>
          <DialogDescription>Mínimo de 5 dias por período, até 3 períodos (um com 14 dias ou mais) e abono de até 1/3.</DialogDescription>
        </DialogHeader>
        {disponiveis.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">Nenhum colaborador com período aquisitivo completo e saldo de férias.</p>
        ) : (
          <form id="form-ferias" onSubmit={enviar} noValidate className="grid gap-4 sm:grid-cols-2">
            <Campo rotulo="Colaborador" erro={e.colaboradorId?.message} className="sm:col-span-2">
              <Controller
                control={control}
                name="colaboradorId"
                render={({ field }) => (
                  <Select
                    value={field.value}
                    onValueChange={(v) => {
                      field.onChange(v);
                      setValue("periodoInicio", colaboradores.find((c) => c.id === v)?.periodos[0]?.inicio ?? "");
                    }}
                  >
                    <SelectTrigger className="w-full" aria-invalid={!!e.colaboradorId}>
                      <SelectValue placeholder="Selecione" />
                    </SelectTrigger>
                    <SelectContent>
                      {disponiveis.map((c) => (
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
            <Campo rotulo="Período aquisitivo" erro={e.periodoInicio?.message} className="sm:col-span-2">
              <Controller
                control={control}
                name="periodoInicio"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange} disabled={!colab}>
                    <SelectTrigger className="w-full" aria-invalid={!!e.periodoInicio}>
                      <SelectValue placeholder="Selecione o colaborador primeiro" />
                    </SelectTrigger>
                    <SelectContent>
                      {colab?.periodos.map((p) => (
                        <SelectItem key={p.inicio} value={p.inicio}>
                          {formatarData(deIso(p.inicio))} a {formatarData(deIso(p.fim))} · saldo {p.saldo} dias{p.vencido ? " · vencido" : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </Campo>
            <Campo id="f-inicio" rotulo="Início do gozo" erro={e.inicio?.message}>
              <Input id="f-inicio" type="date" aria-invalid={!!e.inicio} {...register("inicio")} />
            </Campo>
            <Campo id="f-dias" rotulo="Dias de gozo" erro={e.dias?.message}>
              <Input id="f-dias" type="number" min={5} max={30} aria-invalid={!!e.dias} {...register("dias", { valueAsNumber: true })} />
            </Campo>
            <Campo rotulo="Abono pecuniário (vender dias)" erro={e.diasAbono?.message}>
              <Controller
                control={control}
                name="abono"
                render={({ field }) => (
                  <label className="flex h-8 items-center gap-2 text-sm">
                    <Switch
                      checked={field.value}
                      disabled={periodo?.abonoUsado}
                      onCheckedChange={(v) => {
                        field.onChange(v);
                        setValue("diasAbono", v ? Math.min(10, Math.max(0, (periodo?.saldo ?? 30) - dias)) : 0);
                      }}
                    />
                    {periodo?.abonoUsado ? "Já usado neste período" : field.value ? "Sim" : "Não"}
                  </label>
                )}
              />
            </Campo>
            {abono && (
              <Campo id="f-abono" rotulo="Dias de abono" erro={e.diasAbono?.message}>
                <Input id="f-abono" type="number" min={1} max={10} {...register("diasAbono", { valueAsNumber: true })} />
              </Campo>
            )}
            {prazos && (
              <div className="grid gap-1 rounded-lg bg-muted px-3 py-2 text-xs sm:col-span-2">
                <span>
                  Gozo até <strong className="tabular">{formatarData(prazos.fim)}</strong>
                  {periodo && ` · saldo após: ${periodo.saldo - dias - (abono ? diasAbono : 0)} dias`}
                </span>
                <span className="text-muted-foreground">
                  Aviso até {formatarData(prazos.dataLimiteAviso)} · pagamento até {formatarData(prazos.dataLimitePagamento)}
                </span>
                {prazos.emDobro && <span className="font-medium text-critico">Termina depois do limite concessivo ({formatarData(deIso(periodo!.limite))}): pagamento em dobro.</span>}
              </div>
            )}
          </form>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => setAberto(false)}>
            Cancelar
          </Button>
          {disponiveis.length > 0 && (
            <Button type="submit" form="form-ferias" disabled={pendente}>
              {pendente && <Loader2 className="animate-spin" />}
              Programar
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
