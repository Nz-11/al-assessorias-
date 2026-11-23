import type { Metadata } from "next";
import { exigirPerfil } from "@/lib/sessao";
import { resolverEscopo } from "@/lib/escopo";
import { ModuloEmBreve } from "@/components/modulo-em-breve";

export const metadata: Metadata = { title: "Ponto e jornada" };

export default async function Pagina({ searchParams }: PageProps<"/ponto">) {
  const usuario = await exigirPerfil("ADMIN", "ANALISTA");
  const { empresa } = await searchParams;
  const escopo = await resolverEscopo(usuario, empresa);
  return <ModuloEmBreve titulo="Ponto e jornada" etapa={5} escopo={escopo} />;
}
