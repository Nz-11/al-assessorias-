import type { Metadata } from "next";
import { exigirPerfil } from "@/lib/sessao";
import { resolverEscopo } from "@/lib/escopo";
import { ModuloEmBreve } from "@/components/modulo-em-breve";

export const metadata: Metadata = { title: "Rescisões" };

export default async function Pagina({ searchParams }: PageProps<"/rescisoes">) {
  const usuario = await exigirPerfil("ADMIN", "ANALISTA");
  const { empresa } = await searchParams;
  const escopo = await resolverEscopo(usuario, empresa);
  return <ModuloEmBreve titulo="Rescisões" etapa={4} escopo={escopo} />;
}
