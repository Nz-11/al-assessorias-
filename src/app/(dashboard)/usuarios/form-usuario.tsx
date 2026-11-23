"use client";

import { useState, useTransition } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { ROTULO_PERFIL } from "@/lib/perfis";
import { PERFIS, schemaUsuario, type DadosUsuario } from "@/lib/validacao/usuario";
import { salvarUsuario } from "./actions";

type Empresa = { id: string; nomeFantasia: string };

function Erro({ msg }: { msg?: string }) {
  return msg ? <p className="text-xs text-destructive">{msg}</p> : null;
}

export function FormUsuario({ usuario, empresas }: { usuario?: Omit<DadosUsuario, "senha">; empresas: Empresa[] }) {
  const [aberto, setAberto] = useState(false);
  const [pendente, iniciar] = useTransition();
  const edicao = !!usuario;

  const form = useForm<DadosUsuario>({
    resolver: zodResolver(schemaUsuario),
    defaultValues: usuario
      ? { ...usuario, senha: "" }
      : { nome: "", email: "", perfil: "ANALISTA", empresaIds: [], ativo: true, senha: "" },
  });
  const { register, control, handleSubmit, formState, setError, reset } = form;
  const perfil = useWatch({ control, name: "perfil" });

  const enviar = handleSubmit((dados) =>
    iniciar(async () => {
      const r = await salvarUsuario(dados);
      if (!r.ok) {
        for (const [campo, msgs] of Object.entries(r.campos ?? {})) {
          setError(campo as keyof DadosUsuario, { message: msgs[0] });
        }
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
          <Button variant="ghost" size="icon-sm" aria-label={`Editar ${usuario.nome}`}>
            <Pencil />
          </Button>
        ) : (
          <Button>
            <Plus /> Novo usuário
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{edicao ? "Editar usuário" : "Novo usuário"}</DialogTitle>
          <DialogDescription>Analistas e clientes só enxergam as empresas vinculadas.</DialogDescription>
        </DialogHeader>

        <form id="form-usuario" onSubmit={enviar} noValidate className="grid gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor="nome">Nome</Label>
            <Input id="nome" aria-invalid={!!formState.errors.nome} {...register("nome")} />
            <Erro msg={formState.errors.nome?.message} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="email">E-mail</Label>
            <Input id="email" type="email" aria-invalid={!!formState.errors.email} {...register("email")} />
            <Erro msg={formState.errors.email?.message} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label>Perfil</Label>
              <Controller
                control={control}
                name="perfil"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {PERFIS.map((p) => (
                        <SelectItem key={p} value={p}>
                          {ROTULO_PERFIL[p]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="senha">{edicao ? "Nova senha" : "Senha"}</Label>
              <Input
                id="senha"
                type="password"
                autoComplete="new-password"
                placeholder={edicao ? "Manter a atual" : "Mínimo 8 caracteres"}
                aria-invalid={!!formState.errors.senha}
                {...register("senha")}
              />
              <Erro msg={formState.errors.senha?.message} />
            </div>
          </div>

          {perfil !== "ADMIN" && (
            <div className="grid gap-2">
              <Label>Empresas vinculadas</Label>
              <Controller
                control={control}
                name="empresaIds"
                render={({ field }) => (
                  <div className="grid max-h-44 gap-2 overflow-y-auto rounded-md border p-3 sm:grid-cols-2">
                    {empresas.length === 0 && (
                      <p className="text-sm text-muted-foreground">Nenhuma empresa cadastrada.</p>
                    )}
                    {empresas.map((e) => (
                      <label key={e.id} className="flex items-center gap-2 text-sm">
                        <Checkbox
                          checked={field.value.includes(e.id)}
                          onCheckedChange={(v) =>
                            field.onChange(v ? [...field.value, e.id] : field.value.filter((x) => x !== e.id))
                          }
                        />
                        {e.nomeFantasia}
                      </label>
                    ))}
                  </div>
                )}
              />
              <Erro msg={formState.errors.empresaIds?.message} />
            </div>
          )}

          <Controller
            control={control}
            name="ativo"
            render={({ field }) => (
              <label className="flex items-center justify-between rounded-md border px-3 py-2.5 text-sm">
                <span>
                  <span className="block font-medium">Acesso ativo</span>
                  <span className="text-xs text-muted-foreground">Usuários inativos não conseguem entrar.</span>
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
          <Button type="submit" form="form-usuario" disabled={pendente}>
            {pendente && <Loader2 className="animate-spin" />}
            Salvar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
