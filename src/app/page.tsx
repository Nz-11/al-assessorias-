import { redirect } from "next/navigation";

// Estática de propósito (cacheComponents): não lê a sessão aqui. O proxy já leva o usuário
// logado de "/" (e de "/login") à página inicial do perfil; quem não está logado fica no login.
export default function Inicio() {
  redirect("/login");
}
