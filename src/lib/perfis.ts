// Regras de perfil compartilhadas entre servidor, proxy e cliente (sem dependências de servidor).
import type { Perfil } from "@/generated/prisma/enums";

export const ROTULO_PERFIL: Record<Perfil, string> = {
  ADMIN: "Administrador",
  ANALISTA: "Analista de DP",
  CLIENTE: "Cliente",
  COLABORADOR: "Colaborador",
};

export type ItemMenu = {
  href: string;
  rotulo: string;
  icone: string; // nome do ícone lucide (resolvido no componente)
  perfis: Perfil[];
};

const TODOS: Perfil[] = ["ADMIN", "ANALISTA", "CLIENTE"];
const EQUIPE: Perfil[] = ["ADMIN", "ANALISTA"];

export const MENU: ItemMenu[] = [
  { href: "/visao-geral", rotulo: "Visão geral", icone: "LayoutDashboard", perfis: TODOS },
  { href: "/calendario", rotulo: "Calendário", icone: "CalendarDays", perfis: TODOS },
  { href: "/empresas", rotulo: "Empresas", icone: "Building2", perfis: EQUIPE },
  { href: "/colaboradores", rotulo: "Colaboradores", icone: "Users", perfis: TODOS },
  { href: "/admissoes", rotulo: "Admissões", icone: "UserPlus", perfis: EQUIPE },
  { href: "/ferias", rotulo: "Férias e afastamentos", icone: "Palmtree", perfis: TODOS },
  { href: "/ponto", rotulo: "Ponto e jornada", icone: "Clock", perfis: EQUIPE },
  { href: "/documentos", rotulo: "Documentos", icone: "FileText", perfis: TODOS },
  { href: "/rescisoes", rotulo: "Rescisões", icone: "UserMinus", perfis: EQUIPE },
  { href: "/alertas", rotulo: "Alertas e prazos", icone: "BellRing", perfis: EQUIPE },
  { href: "/meus-dados", rotulo: "Meus dados", icone: "IdCard", perfis: ["COLABORADOR"] },
  { href: "/solicitacoes", rotulo: "Solicitações", icone: "MessageSquare", perfis: [...TODOS, "COLABORADOR"] },
  { href: "/assinaturas", rotulo: "Assinaturas", icone: "FileSignature", perfis: [...TODOS, "COLABORADOR"] },
  { href: "/relatorios", rotulo: "Relatórios", icone: "BarChart3", perfis: TODOS },
  { href: "/financeiro", rotulo: "Financeiro", icone: "Wallet", perfis: TODOS }, // cliente: só a Gestão financeira, em leitura
  { href: "/contas-a-pagar", rotulo: "Contas a pagar", icone: "Receipt", perfis: TODOS },
  { href: "/usuarios", rotulo: "Usuários", icone: "ShieldCheck", perfis: ["ADMIN"] },
  { href: "/parametros", rotulo: "Parâmetros legais", icone: "SlidersHorizontal", perfis: ["ADMIN"] },
];

/** Primeira página depois do login. */
export function paginaInicial(perfil: Perfil | undefined): string {
  return perfil === "COLABORADOR" ? "/meus-dados" : "/visao-geral";
}

export function menuDoPerfil(perfil: Perfil): ItemMenu[] {
  return MENU.filter((i) => i.perfis.includes(perfil));
}

/** Sub-rotas mais restritas que o item de menu que as contém (conferidas antes do menu). */
const ROTAS_RESTRITAS: { prefixo: string; perfis: Perfil[] }[] = [
  { prefixo: "/financeiro/", perfis: EQUIPE }, // conciliação, notas fiscais e cadastros
];

/** Perfis autorizados para um caminho (prefixo). null = rota não mapeada (só exige login). */
export function perfisDaRota(pathname: string): Perfil[] | null {
  const restrita = ROTAS_RESTRITAS.find((r) => pathname.startsWith(r.prefixo));
  if (restrita) return restrita.perfis;
  const item = MENU.find((i) => pathname === i.href || pathname.startsWith(i.href + "/"));
  return item ? item.perfis : null;
}
