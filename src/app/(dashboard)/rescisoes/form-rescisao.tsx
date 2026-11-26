"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Controller, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, UserMinus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Campo, aplicarErros } from "@/components/form/campo";
import { deIso, formatarData, paraIso, somarDias } from "@/lib/datas";
import { AVISOS, avisoAplicavel, diasAvisoSugeridos, prazoPagamentoRescisao, ROTULO_AVISO, ROTULO_TIPO_RESCISAO, TIPOS_RESCISAO } from "@/lib/rescisoes";
import { schemaRescisao, type DadosRescisao } from "@/lib/validacao/rescisoes";
import { abrirRescisao } from "./actions";

export type ColaboradorRescisao = { id: string; nome: string; empresa?: string; admissao: string; emExperiencia: boolean; fimExperiencia?: string };

const OK = /^\d{4}-\d{2}-\d{2}$/;

export function FormRescisao({ colaboradores, hojeIso, empresaParam }: { colaboradores: ColaboradorRescisao[]; hojeIso: string; empresaParam: string | null }) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [pendente, iniciar] = useTransition();
  const vazio: DadosRescisao = { colaboradorId: "", tipo: "SEM_JUSTA_CAUSA", avisoPrevio: "INDENIZADO", dataAviso: hojeIso, diasAviso: 30, ultimoDia: hojeIso, observacao: "" };
  const form = useForm<DadosRescisao>({ resolver: zodResolver(schemaRescisao), defaultValues: vazio });
  const { register, control, handleSubmit, formState, setError, setValue, reset, getValues } = form;
  const e = formState.errors;
  const [colabId, tipo, avisoPrevio, dataAviso, diasAviso, ultimoDia] = useWatch({ control, name: ["colaboradorId", "tipo", "avisoPrevio", "dataAviso", "diasAviso", "ultimoDia"] });
  const colab = colaboradores.find((c) => c.id === colabId);
  const temAviso = avisoAplicavel(tipo);

  // Sugestões (editáveis): dias de aviso pela Lei 12.506 e último dia conforme o aviso.
  function sugerir(mudanca: Partial<DadosRescisao>) {
    const v = { ...getValues(), ...mudanca };
    const c = colaboradores.find((x) => x.id === v.colaboradorId);
    if (!c) return;
    if (v.tipo === "TERMINO_EXPERIENCIA" && c.fimExperiencia) {
      setValue("ultimoDia", c.fimExperiencia);
      return;
    }
    if (!avisoAplicavel(v.tipo) || !OK.test(v.dataAviso)) return;
    const dias = diasAvisoSugeridos(v.tipo, deIso(c.admissao), deIso(v.dataAviso)) ?? 30;
    setValue("diasAviso", dias);
    if (v.avisoPrevio === "NAO_SE_APLICA") setValue("avisoPrevio", "INDENIZADO");
    // Trabalhado: até 30 dias de trabalho; indenizado: o contrato termina no dia do aviso.
    setValue("ultimoDia", v.avisoPrevio === "TRABALHADO" ? paraIso(somarDias(deIso(v.dataAviso), 29)) : v.dataAviso);
  }

  const enviar = handleSubmit((dados) =>
    iniciar(async () => {
      const r = await abrirRescisao(dados);
      if (!r.ok) {
        aplicarErros(r.campos, setError);
        toast.error(r.erro);
        return;
      }
      toast.success(r.mensagem);
      setAberto(false);
      reset(vazio);
      const q = empresaParam ? `?empresa=${encodeURIComponent(empresaParam)}` : "";
      router.push(`/rescisoes/${r.dados!.id}${q}`);
    }),
  );

  return (
    <Dialog
      open={aberto}
      onOpenChange={(v) => {
        setAberto(v);
        if (v) reset(vazio);
      }}
    >
      <DialogTrigger asChild>
        <Button>
          <UserMinus /> Abrir desligamento
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Abrir processo de desligamento</DialogTitle>
          <DialogDescription>O colaborador só passa a “Desligado” quando o processo for concluído. Os valores são calculados na folha e apenas informados aqui.</DialogDescription>
        </DialogHeader>
        {colaboradores.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">Nenhum colaborador disponível (ativos, sem afastamento, férias em gozo ou processo aberto).</p>
        ) : (
          <form id="form-rescisao" onSubmit={enviar} noValidate className="grid gap-4 sm:grid-cols-2">
            <Campo rotulo="Colaborador" erro={e.colaboradorId?.message} className="sm:col-span-2">
              <Controller
                control={control}
                name="colaboradorId"
                render={({ field }) => (
                  <Select
                    value={field.value}
                    onValueChange={(v) => {
                      field.onChange(v);
                      sugerir({ colaboradorId: v });
                    }}
                  >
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
            <Campo rotulo="Tipo de desligamento" erro={e.tipo?.message} className="sm:col-span-2">
              <Controller
                control={control}
                name="tipo"
                render={({ field }) => (
                  <Select
                    value={field.value}
                    onValueChange={(v) => {
                      field.onChange(v);
                      if (!avisoAplicavel(v as DadosRescisao["tipo"])) {
                        setValue("avisoPrevio", "NAO_SE_APLICA");
                        setValue("dataAviso", "");
                        setValue("diasAviso", null);
                      } else if (!getValues("dataAviso")) setValue("dataAviso", hojeIso);
                      sugerir({ tipo: v as DadosRescisao["tipo"] });
                    }}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {TIPOS_RESCISAO.filter((t) => t !== "TERMINO_EXPERIENCIA" || !colab || colab.emExperiencia).map((t) => (
                        <SelectItem key={t} value={t}>
                          {ROTULO_TIPO_RESCISAO[t]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </Campo>
            {temAviso && (
              <>
                <Campo rotulo="Aviso prévio" erro={e.avisoPrevio?.message}>
                  <Controller
                    control={control}
                    name="avisoPrevio"
                    render={({ field }) => (
                      <Select
                        value={field.value}
                        onValueChange={(v) => {
                          field.onChange(v);
                          sugerir({ avisoPrevio: v as DadosRescisao["avisoPrevio"] });
                        }}
                      >
                        <SelectTrigger className="w-full" aria-invalid={!!e.avisoPrevio}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {AVISOS.filter((a) => a !== "NAO_SE_APLICA").map((a) => (
                            <SelectItem key={a} value={a}>
                              {ROTULO_AVISO[a]}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  />
                </Campo>
                <Campo id="r-aviso" rotulo="Data do aviso" erro={e.dataAviso?.message}>
                  <Input id="r-aviso" type="date" aria-invalid={!!e.dataAviso} {...register("dataAviso", { onChange: (ev) => sugerir({ dataAviso: ev.target.value }) })} />
                </Campo>
                <Campo id="r-dias" rotulo="Dias de aviso" erro={e.diasAviso?.message} dica="Sugestão: 30 + 3 por ano completo (Lei 12.506), até 90.">
                  <Input id="r-dias" type="number" min={30} max={90} aria-invalid={!!e.diasAviso} {...register("diasAviso", { setValueAs: (v) => (v === "" || v === null ? null : Number(v)) })} />
                </Campo>
              </>
            )}
            <Campo id="r-ultimo" rotulo="Último dia do contrato" erro={e.ultimoDia?.message} dica={OK.test(ultimoDia) ? `Pagamento até ${formatarData(prazoPagamentoRescisao(deIso(ultimoDia)))}` : undefined}>
              <Input id="r-ultimo" type="date" aria-invalid={!!e.ultimoDia} {...register("ultimoDia")} />
            </Campo>
            {temAviso && avisoPrevio === "TRABALHADO" && diasAviso && diasAviso > 30 && (
              <p className="text-xs text-muted-foreground sm:col-span-2">Os {diasAviso - 30} dias além dos 30 trabalhados são indenizados no cálculo.</p>
            )}
            {OK.test(dataAviso) && OK.test(ultimoDia) && ultimoDia < dataAviso && <p className="text-xs text-destructive sm:col-span-2">O último dia é anterior ao aviso.</p>}
            <Campo id="r-obs" rotulo="Observação (opcional)" erro={e.observacao?.message} className="sm:col-span-2">
              <Textarea id="r-obs" rows={2} {...register("observacao")} />
            </Campo>
          </form>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => setAberto(false)}>
            Cancelar
          </Button>
          {colaboradores.length > 0 && (
            <Button type="submit" form="form-rescisao" disabled={pendente}>
              {pendente && <Loader2 className="animate-spin" />}
              Abrir processo
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
