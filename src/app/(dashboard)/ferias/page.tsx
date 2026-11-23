import type { Metadata } from "next";
import { exigirPerfil } from "@/lib/sessao";
import { resolverEscopo } from "@/lib/escopo";
import { ModuloEmBreve } from "@/components/modulo-em-breve";

export const metadata: Metadata = { title: "Férias e afastamentos" };

export default async function Pagina({ searchParams }: PageProps<"/ferias">) {
  const usuario = await exigirPerfil("ADMIN", "ANALISTA", "CLIENTE");
  const { empresa } = await searchParams;
  const escopo = await resolverEscopo(usuario, empresa);
  return <ModuloEmBreve titulo="Férias e afastamentos" etapa={4} escopo={escopo} />;
}
