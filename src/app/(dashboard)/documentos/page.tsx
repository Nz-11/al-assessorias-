import type { Metadata } from "next";
import { exigirPerfil } from "@/lib/sessao";
import { resolverEscopo } from "@/lib/escopo";
import { ModuloEmBreve } from "@/components/modulo-em-breve";

export const metadata: Metadata = { title: "Documentos" };

export default async function Pagina({ searchParams }: PageProps<"/documentos">) {
  const usuario = await exigirPerfil("ADMIN", "ANALISTA", "CLIENTE");
  const { empresa } = await searchParams;
  const escopo = await resolverEscopo(usuario, empresa);
  return <ModuloEmBreve titulo="Documentos" etapa={5} escopo={escopo} />;
}
