import { Construction } from "lucide-react";
import { CabecalhoPagina } from "@/components/cabecalho-pagina";
import type { Escopo } from "@/lib/escopo";

/** Placeholder de módulo ainda não entregue (já protegido por perfil e escopo). */
export function ModuloEmBreve({ titulo, etapa, escopo }: { titulo: string; etapa: number; escopo: Escopo }) {
  const empresa = escopo.todas
    ? "Todas as empresas"
    : (escopo.empresas.find((e) => e.id === escopo.empresaId)?.nomeFantasia ?? "—");

  return (
    <>
      <CabecalhoPagina titulo={titulo} descricao={`Empresa selecionada: ${empresa}`} />
      <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed bg-card px-6 py-16 text-center">
        <Construction className="size-8 text-muted-foreground" />
        <p className="font-medium">Módulo previsto para a etapa {etapa}</p>
        <p className="max-w-md text-sm text-muted-foreground">
          A rota já está protegida por perfil e respeita a empresa selecionada nas abas.
        </p>
      </div>
    </>
  );
}
