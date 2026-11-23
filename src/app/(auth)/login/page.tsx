import { Suspense } from "react";
import type { Metadata } from "next";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Entrar" };

export default function LoginPage() {
  return (
    <main className="grid min-h-screen min-[900px]:grid-cols-[1fr_1.1fr]">
      <section className="hidden flex-col justify-between bg-sidebar p-10 text-sidebar-foreground min-[900px]:flex">
        <div className="flex items-center gap-3">
          <div className="grid size-10 place-items-center rounded-lg bg-sidebar-primary font-bold text-sidebar-primary-foreground">
            AL
          </div>
          <div className="leading-tight">
            <div className="font-semibold text-sidebar-accent-foreground">AL Assessorias</div>
            <div className="text-sm opacity-70">Departamento Pessoal</div>
          </div>
        </div>
        <div className="max-w-md space-y-3">
          <h2 className="text-2xl font-semibold text-balance text-sidebar-accent-foreground">
            Prazos, férias, admissões e rescisões de todas as empresas em um só lugar.
          </h2>
          <p className="text-sm opacity-75">Acesso restrito à equipe da AL Assessorias e às empresas clientes.</p>
        </div>
        <p className="text-xs opacity-60">Dados tratados conforme a LGPD (Lei 13.709/2018).</p>
      </section>

      <section className="flex items-center justify-center p-6">
        <div className="w-full max-w-sm space-y-6">
          <div className="space-y-1">
            <p className="text-sm font-medium text-primary min-[900px]:hidden">AL Assessorias · Departamento Pessoal</p>
            <h1 className="text-2xl font-semibold tracking-tight">Entrar</h1>
            <p className="text-sm text-muted-foreground">Use o e-mail e a senha cadastrados.</p>
          </div>
          <Suspense>
            <LoginForm />
          </Suspense>
        </div>
      </section>
    </main>
  );
}
