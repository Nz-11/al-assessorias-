"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Campo, aplicarErros } from "@/components/form/campo";
import { formatarCpf } from "@/lib/validacao/documentos";
import { schemaAdmissao, type DadosAdmissao } from "@/lib/validacao/admissoes";
import { salvarAdmissao } from "./actions";

export type EmpresaAdmissao = { id: string; nome: string; jornadaPadrao: string };

export function FormAdmissao({
  empresas,
  empresaPadrao,
  hojeIso,
  admissao,
  empresaParam,
}: {
  empresas: EmpresaAdmissao[];
  empresaPadrao: string | null;
  hojeIso: string;
  admissao?: DadosAdmissao & { id: string };
  empresaParam: string | null;
}) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [pendente, iniciar] = useTransition();
  const edicao = !!admissao;
  const inicial = empresaPadrao ?? (empresas.length === 1 ? empresas[0].id : "");

  const vazio: DadosAdmissao = {
    empresaId: inicial,
    nome: "",
    cpf: "",
    cargo: "",
    salario: "",
    dataPrevista: hojeIso,
    jornada: empresas.find((e) => e.id === inicial)?.jornadaPadrao ?? "",
  };
  const form = useForm<DadosAdmissao>({ resolver: zodResolver(schemaAdmissao), defaultValues: admissao ?? vazio });
  const { register, control, handleSubmit, formState, setError, setValue, reset } = form;
  const e = formState.errors;

  const enviar = handleSubmit((dados) =>
    iniciar(async () => {
      const r = await salvarAdmissao(dados);
      if (!r.ok) {
        aplicarErros(r.campos, setError);
        toast.error(r.erro);
        return;
      }
      toast.success(r.mensagem);
      setAberto(false);
      if (!edicao) {
        reset(vazio);
        const q = empresaParam ? `?empresa=${encodeURIComponent(empresaParam)}` : "";
        router.push(`/admissoes/${r.dados!.id}${q}`);
      }
    }),
  );

  return (
    <Dialog open={aberto} onOpenChange={setAberto}>
      <DialogTrigger asChild>
        {edicao ? (
          <Button variant="outline">
            <Pencil /> Editar dados
          </Button>
        ) : (
          <Button>
            <Plus /> Nova admissão
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{edicao ? "Editar admissão" : "Nova admissão"}</DialogTitle>
          <DialogDescription>
            {edicao ? "Os dados são usados no cadastro do colaborador ao concluir." : "Abre o processo com o checklist padrão de documentos, exame e contrato."}
          </DialogDescription>
        </DialogHeader>
        <form id="form-admissao" onSubmit={enviar} noValidate className="grid gap-4 sm:grid-cols-2">
          {empresas.length > 1 && (
            <Campo rotulo="Empresa" erro={e.empresaId?.message} className="sm:col-span-2">
              <Controller
                control={control}
                name="empresaId"
                render={({ field }) => (
                  <Select
                    value={field.value}
                    disabled={edicao}
                    onValueChange={(v) => {
                      field.onChange(v);
                      const emp = empresas.find((x) => x.id === v);
                      if (emp && !edicao) setValue("jornada", emp.jornadaPadrao);
                    }}
                  >
                    <SelectTrigger className="w-full" aria-invalid={!!e.empresaId}>
                      <SelectValue placeholder="Selecione a empresa" />
                    </SelectTrigger>
                    <SelectContent>
                      {empresas.map((emp) => (
                        <SelectItem key={emp.id} value={emp.id}>
                          {emp.nome}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </Campo>
          )}
          <Campo id="adm-nome" rotulo="Nome completo" erro={e.nome?.message} className="sm:col-span-2">
            <Input id="adm-nome" autoComplete="off" aria-invalid={!!e.nome} {...register("nome")} />
          </Campo>
          <Campo id="adm-cpf" rotulo="CPF" erro={e.cpf?.message}>
            <Controller
              control={control}
              name="cpf"
              render={({ field }) => (
                <Input
                  id="adm-cpf"
                  inputMode="numeric"
                  placeholder="000.000.000-00"
                  aria-invalid={!!e.cpf}
                  value={formatarCpf(field.value)}
                  onChange={(ev) => field.onChange(formatarCpf(ev.target.value))}
                  onBlur={field.onBlur}
                />
              )}
            />
          </Campo>
          <Campo id="adm-data" rotulo="Início previsto" erro={e.dataPrevista?.message}>
            <Input id="adm-data" type="date" aria-invalid={!!e.dataPrevista} {...register("dataPrevista")} />
          </Campo>
          <Campo id="adm-cargo" rotulo="Cargo" erro={e.cargo?.message}>
            <Input id="adm-cargo" aria-invalid={!!e.cargo} {...register("cargo")} />
          </Campo>
          <Campo id="adm-salario" rotulo="Salário (R$)" erro={e.salario?.message}>
            <Input id="adm-salario" inputMode="decimal" placeholder="0,00" aria-invalid={!!e.salario} {...register("salario")} />
          </Campo>
          <Campo id="adm-jornada" rotulo="Jornada" erro={e.jornada?.message} dica="Ex.: seg a sex, 8h às 17h" className="sm:col-span-2">
            <Input id="adm-jornada" aria-invalid={!!e.jornada} {...register("jornada")} />
          </Campo>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => setAberto(false)}>
            Cancelar
          </Button>
          <Button type="submit" form="form-admissao" disabled={pendente}>
            {pendente && <Loader2 className="animate-spin" />}
            {edicao ? "Salvar" : "Abrir admissão"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
