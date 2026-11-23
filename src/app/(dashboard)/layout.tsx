import { Suspense } from "react";
import { CalendarDays } from "lucide-react";
import { exigirUsuario } from "@/lib/sessao";
import { resolverEscopo } from "@/lib/escopo";
import { menuDoPerfil, ROTULO_PERFIL } from "@/lib/perfis";
import { competenciaAtual, formatarCompetencia } from "@/lib/datas";
import { contarUrgentesPorEmpresa } from "@/lib/dal/alertas";
import { TODAS } from "@/lib/empresa-param";
import { Skeleton } from "@/components/ui/skeleton";
import { Logo } from "@/components/layout/logo";
import { MenuLateral } from "@/components/layout/menu-lateral";
import { MenuMovel } from "@/components/layout/barra-lateral";
import { AbasEmpresas } from "@/components/layout/abas-empresas";
import { MenuUsuario } from "@/components/layout/menu-usuario";

// A moldura é estática (prerenderizada); tudo que depende da sessão chega por streaming.
export default function DashboardLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="min-h-screen">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-sidebar-border bg-sidebar min-[900px]:flex">
        <div className="flex h-16 items-center border-b border-sidebar-border px-5">
          <Logo />
        </div>
        <div className="flex-1 overflow-y-auto p-3">
          <Suspense fallback={<MenuCarregando />}>
            <MenuDoUsuario />
          </Suspense>
        </div>
      </aside>

      <div className="flex min-h-screen flex-col min-[900px]:pl-64">
        <header className="sticky top-0 z-20 border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80">
          <Suspense fallback={<TopoCarregando />}>
            <Topo />
          </Suspense>
        </header>
        <main className="flex-1 px-4 py-6 sm:px-6">{children}</main>
      </div>
    </div>
  );
}

async function MenuDoUsuario() {
  const usuario = await exigirUsuario();
  return <MenuLateral itens={menuDoPerfil(usuario.perfil)} />;
}

async function Topo() {
  const usuario = await exigirUsuario();
  // Layouts não recebem searchParams: o escopo aqui vem do cookie e serve
  // só como aba padrão. Cada página resolve o escopo a partir de ?empresa=.
  const escopo = await resolverEscopo(usuario);
  const urgentes = await contarUrgentesPorEmpresa(escopo.empresas.map((e) => e.id));

  const abas = escopo.empresas.map((e) => ({
    id: e.id,
    nome: e.nomeFantasia,
    cor: e.corAba,
    urgentes: urgentes[e.id] ?? 0,
  }));
  const totalUrgentes = abas.reduce((s, a) => s + a.urgentes, 0);

  return (
    <>
      <div className="flex h-16 items-center gap-3 px-4 sm:px-6">
        <MenuMovel itens={menuDoPerfil(usuario.perfil)} />
        <div className="flex items-center gap-2 text-sm">
          <CalendarDays className="size-4 text-muted-foreground" />
          <span className="hidden text-muted-foreground sm:inline">Competência</span>
          <span className="font-medium">{formatarCompetencia(competenciaAtual())}</span>
        </div>
        <div className="ml-auto">
          <MenuUsuario nome={usuario.nome} email={usuario.email} perfil={ROTULO_PERFIL[usuario.perfil]} />
        </div>
      </div>
      {abas.length > 0 && (
        <div className="px-4 sm:px-6">
          <AbasEmpresas
            abas={abas}
            totalUrgentes={totalUrgentes}
            mostrarTodas={abas.length > 1}
            padrao={escopo.empresaId ?? TODAS}
          />
        </div>
      )}
    </>
  );
}

function MenuCarregando() {
  return (
    <div className="space-y-2 px-1">
      {Array.from({ length: 8 }, (_, i) => (
        <Skeleton key={i} className="h-8 bg-sidebar-accent" />
      ))}
    </div>
  );
}

function TopoCarregando() {
  return (
    <>
      <div className="flex h-16 items-center gap-3 px-4 sm:px-6">
        <Skeleton className="h-5 w-48" />
        <Skeleton className="ml-auto size-8 rounded-full" />
      </div>
      <div className="flex gap-4 px-4 pb-3 sm:px-6">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-5 w-28" />
        ))}
      </div>
    </>
  );
}
