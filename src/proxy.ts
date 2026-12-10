import NextAuth from "next-auth";
import { NextResponse } from "next/server";
import { authConfig } from "@/auth.config";
import { paginaInicial, perfisDaRota } from "@/lib/perfis";
import { COOKIE_EMPRESA, PARAM_EMPRESA } from "@/lib/empresa-param";

const { auth } = NextAuth(authConfig);

const ROTAS_PUBLICAS = ["/login"];

// Checagem otimista (token). A autorização definitiva acontece no servidor
// (exigirPerfil / resolverEscopo) em cada página e ação.
export default auth((req) => {
  const { nextUrl } = req;
  const logado = !!req.auth?.user;
  const publica = ROTAS_PUBLICAS.includes(nextUrl.pathname);

  if (!logado && !publica) {
    const url = new URL("/login", nextUrl);
    if (nextUrl.pathname !== "/") url.searchParams.set("callbackUrl", nextUrl.pathname + nextUrl.search);
    return NextResponse.redirect(url);
  }
  if (logado && (publica || nextUrl.pathname === "/")) {
    return NextResponse.redirect(new URL(paginaInicial(req.auth?.user.perfil), nextUrl));
  }

  if (logado) {
    const perfis = perfisDaRota(nextUrl.pathname);
    if (perfis && req.auth?.user.perfil && !perfis.includes(req.auth.user.perfil)) {
      return NextResponse.redirect(new URL("/acesso-negado", nextUrl));
    }
  }

  // Empresa selecionada: URL é a fonte da verdade, cookie guarda a última escolha.
  if (logado && req.method === "GET") {
    const param = nextUrl.searchParams.get(PARAM_EMPRESA);
    const cookie = req.cookies.get(COOKIE_EMPRESA)?.value;

    if (!param && cookie) {
      const url = nextUrl.clone();
      url.searchParams.set(PARAM_EMPRESA, cookie);
      return NextResponse.redirect(url);
    }
    if (param && param !== cookie) {
      const res = NextResponse.next();
      res.cookies.set(COOKIE_EMPRESA, param, {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: 60 * 60 * 24 * 180,
      });
      return res;
    }
  }

  return NextResponse.next();
});

export const config = {
  // Ignora API, estáticos e imagens.
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|.*\\.(?:png|svg|jpg|ico|webp)$).*)"],
};
