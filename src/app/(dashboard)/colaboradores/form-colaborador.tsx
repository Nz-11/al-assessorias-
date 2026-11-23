"use client";

import { useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Controller, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Campo, aplicarErros } from "@/components/form/campo";
import { deIso, fimExperiencia, formatarData } from "@/lib/datas";
import { formatarCpf } from "@/lib/validacao/documentos";
import { schemaColaborador, type DadosColaborador } from "@/lib/validacao/cadastros";
import { salvarColaborador } from "./actions";

type EmpresaOpcao = { id: string; nomeFantasia: string; jornadaPadrao: string; jornadaSemanalMin: number };

const DATA_OK = /^\d{4}-\d{2}-\d{2}$/;

export function FormColaborador({
  valores,
  empresas,
  voltarPara,
  situacaoBloqueada,
  empresaParam,
}: {
  valores: DadosColaborador;
  empresas: EmpresaOpcao[];
  voltarPara: string;
  /** Rótulo da situação quando ela é controlada por outro módulo (férias, afastamento). */
  situacaoBloqueada?: string;
  empresaParam: string | null;
}) {
  const router = useRouter();
  const [pendente, iniciar] = useTransition();
  const edicao = !!valores.id;

  const form = useForm<DadosColaborador>({ resolver: zodResolver(schemaColaborador), defaultValues: valores });
  const { register, control, handleSubmit, formState, setError, setValue } = form;
  const e = formState.errors;
  const [admissao, d1, d2, emExperiencia] = useWatch({
    control,
    name: ["dataAdmissao", "diasExperiencia1", "diasExperiencia2", "emExperiencia"],
  });

  const prazos =
    DATA_OK.test(admissao) && d1 > 0 && d2 >= 0 && d1 + d2 <= 90 ? fimExperiencia(deIso(admissao), d1, d2) : null;

  const enviar = handleSubmit((dados) =>
    iniciar(async () => {
      const r = await salvarColaborador(dados);
      if (!r.ok) {
        aplicarErros(r.campos, setError);
        toast.error(r.erro);
        return;
      }
      toast.success(r.mensagem);
      const q = empresaParam ? `?empresa=${encodeURIComponent(empresaParam)}` : "";
      router.push(`/colaboradores/${r.dados!.id}${q}`);
    }),
  );

  return (
    <form onSubmit={enviar} noValidate className="grid gap-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Vínculo</CardTitle>
          <CardDescription>Cada admissão é um vínculo. Readmissões geram um novo registro com o mesmo CPF.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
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
                    // Sugere a jornada padrão da empresa escolhida.
                    const emp = empresas.find((x) => x.id === v);
                    if (emp && !edicao) {
                      setValue("jornada", emp.jornadaPadrao);
                      setValue("jornadaSemanalHoras", String(emp.jornadaSemanalMin / 60).replace(".", ","));
                    }
                  }}
                >
                  <SelectTrigger className="w-full" aria-invalid={!!e.empresaId}>
                    <SelectValue placeholder="Selecione a empresa" />
                  </SelectTrigger>
                  <SelectContent>
                    {empresas.map((emp) => (
                      <SelectItem key={emp.id} value={emp.id}>
                        {emp.nomeFantasia}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </Campo>
          <Campo id="matricula" rotulo="Matrícula" erro={e.matricula?.message} dica={edicao ? undefined : "Em branco = próxima automática."}>
            <Input id="matricula" aria-invalid={!!e.matricula} {...register("matricula")} />
          </Campo>
          <Campo id="dataAdmissao" rotulo="Data de admissão" erro={e.dataAdmissao?.message}>
            <Input id="dataAdmissao" type="date" aria-invalid={!!e.dataAdmissao} {...register("dataAdmissao")} />
          </Campo>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Dados pessoais</CardTitle>
          <CardDescription>CPF, RG e PIS são dados sensíveis: aparecem mascarados nas listas e não vão em claro para o log.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Campo id="nome" rotulo="Nome completo" erro={e.nome?.message} className="sm:col-span-2">
            <Input id="nome" autoComplete="off" aria-invalid={!!e.nome} {...register("nome")} />
          </Campo>
          <Campo id="cpf" rotulo="CPF" erro={e.cpf?.message}>
            <Controller
              control={control}
              name="cpf"
              render={({ field }) => (
                <Input
                  id="cpf"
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
          <Campo id="rg" rotulo="RG" erro={e.rg?.message}>
            <Input id="rg" {...register("rg")} />
          </Campo>
          <Campo id="dataNascimento" rotulo="Nascimento" erro={e.dataNascimento?.message}>
            <Input id="dataNascimento" type="date" aria-invalid={!!e.dataNascimento} {...register("dataNascimento")} />
          </Campo>
          <Campo rotulo="Sexo">
            <Controller
              control={control}
              name="sexo"
              render={({ field }) => (
                <Select value={field.value || "_"} onValueChange={(v) => field.onChange(v === "_" ? "" : v)}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="_">Não informado</SelectItem>
                    <SelectItem value="F">Feminino</SelectItem>
                    <SelectItem value="M">Masculino</SelectItem>
                  </SelectContent>
                </Select>
              )}
            />
          </Campo>
          <Campo id="pis" rotulo="PIS/NIS" erro={e.pis?.message}>
            <Input id="pis" inputMode="numeric" aria-invalid={!!e.pis} {...register("pis")} />
          </Campo>
          <Campo id="telefone" rotulo="Telefone" erro={e.telefone?.message}>
            <Input id="telefone" type="tel" {...register("telefone")} />
          </Campo>
          <Campo id="email" rotulo="E-mail" erro={e.email?.message} className="sm:col-span-2">
            <Input id="email" type="email" aria-invalid={!!e.email} {...register("email")} />
          </Campo>
          <Campo id="endereco" rotulo="Endereço" erro={e.endereco?.message} className="sm:col-span-2">
            <Input id="endereco" {...register("endereco")} />
          </Campo>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Contrato</CardTitle>
          <CardDescription>Alterações de salário, cargo e jornada entram automaticamente no histórico.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Campo id="cargo" rotulo="Cargo" erro={e.cargo?.message} className="sm:col-span-2">
            <Input id="cargo" aria-invalid={!!e.cargo} {...register("cargo")} />
          </Campo>
          <Campo id="cbo" rotulo="CBO" erro={e.cbo?.message}>
            <Input id="cbo" inputMode="numeric" maxLength={7} aria-invalid={!!e.cbo} {...register("cbo")} />
          </Campo>
          <Campo id="departamento" rotulo="Setor / departamento" erro={e.departamento?.message}>
            <Input id="departamento" {...register("departamento")} />
          </Campo>
          <Campo id="salario" rotulo="Salário (R$)" erro={e.salario?.message}>
            <Input id="salario" inputMode="decimal" placeholder="2.350,00" aria-invalid={!!e.salario} {...register("salario")} />
          </Campo>
          <Campo id="jornada" rotulo="Jornada" erro={e.jornada?.message} className="sm:col-span-2">
            <Input id="jornada" aria-invalid={!!e.jornada} {...register("jornada")} />
          </Campo>
          <Campo id="jornadaSemanalHoras" rotulo="Horas semanais" erro={e.jornadaSemanalHoras?.message}>
            <Input id="jornadaSemanalHoras" inputMode="decimal" aria-invalid={!!e.jornadaSemanalHoras} {...register("jornadaSemanalHoras")} />
          </Campo>

          <div className="rounded-lg border p-4 sm:col-span-2 lg:col-span-4">
            <Controller
              control={control}
              name="emExperiencia"
              render={({ field }) => (
                <label className="flex items-center justify-between gap-3 text-sm">
                  <span>
                    <span className="block font-medium">Contrato de experiência</span>
                    <span className="text-xs text-muted-foreground">
                      {situacaoBloqueada
                        ? `Situação atual “${situacaoBloqueada}” é controlada pelo módulo correspondente.`
                        : "Até 90 dias somando o 1º período e uma única prorrogação (art. 445 e 451 da CLT)."}
                    </span>
                  </span>
                  <Switch checked={field.value} onCheckedChange={field.onChange} disabled={!!situacaoBloqueada} />
                </label>
              )}
            />
            {emExperiencia && !situacaoBloqueada && (
              <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <Campo id="diasExperiencia1" rotulo="1º período (dias)" erro={e.diasExperiencia1?.message}>
                  <Input id="diasExperiencia1" type="number" min={1} max={90} aria-invalid={!!e.diasExperiencia1} {...register("diasExperiencia1", { valueAsNumber: true })} />
                </Campo>
                <Campo id="diasExperiencia2" rotulo="Prorrogação (dias)" erro={e.diasExperiencia2?.message}>
                  <Input id="diasExperiencia2" type="number" min={0} max={89} aria-invalid={!!e.diasExperiencia2} {...register("diasExperiencia2", { valueAsNumber: true })} />
                </Campo>
                <div className="text-sm sm:col-span-2">
                  {prazos ? (
                    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
                      <dt className="text-muted-foreground">Fim do 1º período</dt>
                      <dd className="tabular font-medium">{formatarData(prazos.fim1)}</dd>
                      <dt className="text-muted-foreground">Fim da prorrogação</dt>
                      <dd className="tabular font-medium">{prazos.fim2 ? formatarData(prazos.fim2) : "Sem prorrogação"}</dd>
                    </dl>
                  ) : (
                    <p className="text-muted-foreground">Informe a admissão e períodos que somem até 90 dias.</p>
                  )}
                </div>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      <div className="flex justify-end gap-2">
        <Button variant="outline" asChild>
          <Link href={voltarPara}>Cancelar</Link>
        </Button>
        <Button type="submit" disabled={pendente}>
          {pendente && <Loader2 className="animate-spin" />}
          {edicao ? "Salvar alterações" : "Admitir colaborador"}
        </Button>
      </div>
    </form>
  );
}
