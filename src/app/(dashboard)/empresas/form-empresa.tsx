"use client";

import { useState, useTransition } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Check, Loader2, Pencil, Plus } from "lucide-react";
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
import { CORES_ABA, REGIMES, ROTULO_REGIME, UFS } from "@/lib/rotulos";
import { formatarCnpj } from "@/lib/validacao/documentos";
import { schemaEmpresa, type DadosEmpresa } from "@/lib/validacao/cadastros";
import { salvarEmpresa } from "./actions";

const SEM_ANALISTA = "__nenhum";

export function FormEmpresa({
  empresa,
  analistas,
  admin,
  variante = "icone",
}: {
  empresa?: DadosEmpresa;
  analistas: { id: string; nome: string }[];
  admin: boolean;
  variante?: "icone" | "botao";
}) {
  const [aberto, setAberto] = useState(false);
  const [pendente, iniciar] = useTransition();
  const edicao = !!empresa;

  const form = useForm<DadosEmpresa>({
    resolver: zodResolver(schemaEmpresa),
    defaultValues: empresa ?? {
      razaoSocial: "",
      nomeFantasia: "",
      cnpj: "",
      regime: "SIMPLES",
      cidade: "",
      uf: "SP",
      jornadaPadrao: "44h semanais (seg–sáb)",
      jornadaSemanalHoras: "44",
      sindicato: "",
      corAba: CORES_ABA[5],
      analistaResponsavelId: "",
      ativa: true,
    },
  });
  const { register, control, handleSubmit, formState, setError, reset } = form;
  const e = formState.errors;

  const enviar = handleSubmit((dados) =>
    iniciar(async () => {
      const r = await salvarEmpresa(dados);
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
          variante === "botao" ? (
            <Button variant="outline">
              <Pencil /> Editar cadastro
            </Button>
          ) : (
            <Button variant="ghost" size="icon-sm" aria-label={`Editar ${empresa.nomeFantasia}`}>
              <Pencil />
            </Button>
          )
        ) : (
          <Button>
            <Plus /> Nova empresa
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{edicao ? "Editar empresa" : "Nova empresa"}</DialogTitle>
          <DialogDescription>
            {edicao
              ? "Alterações valem para as próximas competências."
              : "A empresa já nasce com as obrigações padrão do DP (salários, eSocial, FGTS, DCTFWeb e 13º)."}
          </DialogDescription>
        </DialogHeader>

        <form id="form-empresa" onSubmit={enviar} noValidate className="grid gap-4 sm:grid-cols-2">
          <Campo id="razaoSocial" rotulo="Razão social" erro={e.razaoSocial?.message} className="sm:col-span-2">
            <Input id="razaoSocial" aria-invalid={!!e.razaoSocial} {...register("razaoSocial")} />
          </Campo>
          <Campo id="nomeFantasia" rotulo="Nome fantasia" erro={e.nomeFantasia?.message} dica="Aparece nas abas.">
            <Input id="nomeFantasia" aria-invalid={!!e.nomeFantasia} {...register("nomeFantasia")} />
          </Campo>
          <Campo id="cnpj" rotulo="CNPJ" erro={e.cnpj?.message}>
            <Controller
              control={control}
              name="cnpj"
              render={({ field }) => (
                <Input
                  id="cnpj"
                  inputMode="numeric"
                  placeholder="00.000.000/0000-00"
                  aria-invalid={!!e.cnpj}
                  value={formatarCnpj(field.value)}
                  onChange={(ev) => field.onChange(formatarCnpj(ev.target.value))}
                  onBlur={field.onBlur}
                />
              )}
            />
          </Campo>
          <Campo rotulo="Regime tributário" erro={e.regime?.message}>
            <Controller
              control={control}
              name="regime"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {REGIMES.map((r) => (
                      <SelectItem key={r} value={r}>
                        {ROTULO_REGIME[r]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </Campo>
          <div className="grid grid-cols-[1fr_6rem] gap-3">
            <Campo id="cidade" rotulo="Cidade" erro={e.cidade?.message}>
              <Input id="cidade" aria-invalid={!!e.cidade} {...register("cidade")} />
            </Campo>
            <Campo rotulo="UF" erro={e.uf?.message}>
              <Controller
                control={control}
                name="uf"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {UFS.map((uf) => (
                        <SelectItem key={uf} value={uf}>
                          {uf}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </Campo>
          </div>
          <Campo id="jornadaPadrao" rotulo="Jornada padrão" erro={e.jornadaPadrao?.message}>
            <Input id="jornadaPadrao" aria-invalid={!!e.jornadaPadrao} {...register("jornadaPadrao")} />
          </Campo>
          <Campo id="jornadaSemanalHoras" rotulo="Horas semanais" erro={e.jornadaSemanalHoras?.message} dica="Base para o cálculo de horas extras.">
            <Input id="jornadaSemanalHoras" inputMode="decimal" aria-invalid={!!e.jornadaSemanalHoras} {...register("jornadaSemanalHoras")} />
          </Campo>
          <Campo id="sindicato" rotulo="Sindicato (CCT)" erro={e.sindicato?.message} className="sm:col-span-2">
            <Input id="sindicato" placeholder="Opcional" {...register("sindicato")} />
          </Campo>

          <Campo rotulo="Cor da aba" erro={e.corAba?.message}>
            <Controller
              control={control}
              name="corAba"
              render={({ field }) => (
                <div role="radiogroup" aria-label="Cor da aba" className="flex flex-wrap gap-2">
                  {CORES_ABA.map((cor) => {
                    const sel = field.value.toLowerCase() === cor;
                    return (
                      <button
                        key={cor}
                        type="button"
                        role="radio"
                        aria-checked={sel}
                        aria-label={cor}
                        onClick={() => field.onChange(cor)}
                        className="grid size-7 place-items-center rounded-full ring-offset-2 ring-offset-background transition focus-visible:ring-2 focus-visible:ring-ring aria-checked:ring-2 aria-checked:ring-foreground/60"
                        style={{ backgroundColor: cor }}
                      >
                        {sel && <Check className="size-4 text-white" />}
                      </button>
                    );
                  })}
                </div>
              )}
            />
          </Campo>

          {admin && (
            <Campo rotulo="Analista responsável" dica="Ganha acesso à empresa automaticamente.">
              <Controller
                control={control}
                name="analistaResponsavelId"
                render={({ field }) => (
                  <Select
                    value={field.value || SEM_ANALISTA}
                    onValueChange={(v) => field.onChange(v === SEM_ANALISTA ? "" : v)}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={SEM_ANALISTA}>Sem responsável</SelectItem>
                      {analistas.map((a) => (
                        <SelectItem key={a.id} value={a.id}>
                          {a.nome}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </Campo>
          )}

          {admin && (
            <Controller
              control={control}
              name="ativa"
              render={({ field }) => (
                <label className="flex items-center justify-between gap-3 rounded-md border px-3 py-2.5 text-sm sm:col-span-2">
                  <span>
                    <span className="block font-medium">Empresa ativa</span>
                    <span className="text-xs text-muted-foreground">
                      Empresas inativas saem das abas e das listas, mas o histórico é mantido.
                    </span>
                  </span>
                  <Switch checked={field.value} onCheckedChange={field.onChange} />
                </label>
              )}
            />
          )}
        </form>

        <DialogFooter>
          <Button variant="outline" onClick={() => setAberto(false)}>
            Cancelar
          </Button>
          <Button type="submit" form="form-empresa" disabled={pendente}>
            {pendente && <Loader2 className="animate-spin" />}
            Salvar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
