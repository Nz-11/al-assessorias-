import { redirect } from "next/navigation";
import { obterUsuarioAtual } from "@/lib/sessao";
import { paginaInicial } from "@/lib/perfis";

export default async function Inicio() {
  const usuario = await obterUsuarioAtual();
  redirect(usuario ? paginaInicial(usuario.perfil) : "/login");
}
