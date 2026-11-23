import type { Metadata } from "next";
import { exigirPerfil } from "@/lib/sessao";
import { resolverEscopo } from "@/lib/escopo";
import { ModuloEmBreve } from "@/components/modulo-em-breve";

export const metadata: Metadata = { title: "Alertas e prazos" };

export default async function Pagina({ searchParams }: PageProps<"/alertas">) {
  const usuario = await exigirPerfil("ADMIN", "ANALISTA");
  const { empresa } = await searchParams;
  const escopo = await resolverEscopo(usuario, empresa);
  return <ModuloEmBreve titulo="Alertas e prazos" etapa={6} escopo={escopo} />;
}
