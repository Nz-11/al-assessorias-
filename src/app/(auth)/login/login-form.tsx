"use client";

import { useState, useTransition } from "react";
import { useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { schemaLogin, type DadosLogin } from "@/lib/validacao/auth";
import { entrar } from "./actions";

export function LoginForm() {
  const callbackUrl = useSearchParams().get("callbackUrl") ?? undefined;
  const [erro, setErro] = useState<string>();
  const [pendente, iniciar] = useTransition();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<DadosLogin>({ resolver: zodResolver(schemaLogin), defaultValues: { email: "", senha: "" } });

  const enviar = handleSubmit((dados) => {
    setErro(undefined);
    iniciar(async () => {
      const r = await entrar(dados, callbackUrl);
      if (r?.erro) setErro(r.erro);
    });
  });

  return (
    <form onSubmit={enviar} noValidate className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="email">E-mail</Label>
        <Input
          id="email"
          type="email"
          autoComplete="username"
          autoFocus
          aria-invalid={!!errors.email}
          {...register("email")}
        />
        {errors.email && <p className="text-xs text-destructive">{errors.email.message}</p>}
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="senha">Senha</Label>
        <Input
          id="senha"
          type="password"
          autoComplete="current-password"
          aria-invalid={!!errors.senha}
          {...register("senha")}
        />
        {errors.senha && <p className="text-xs text-destructive">{errors.senha.message}</p>}
      </div>
      {erro && (
        <p role="alert" className="rounded-md bg-critico-bg px-3 py-2 text-sm text-critico">
          {erro}
        </p>
      )}
      <Button type="submit" className="h-10 w-full" disabled={pendente}>
        {pendente && <Loader2 className="size-4 animate-spin" />}
        Entrar
      </Button>
    </form>
  );
}
