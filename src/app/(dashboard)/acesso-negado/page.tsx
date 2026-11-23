import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";

export const metadata = { title: "Acesso negado" };

export default function AcessoNegado() {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-24 text-center">
      <ShieldAlert className="size-10 text-critico" />
      <h1 className="text-xl font-semibold">Acesso negado</h1>
      <p className="max-w-sm text-sm text-muted-foreground">
        Seu perfil não tem permissão para acessar esta área. Se precisar, fale com o administrador da AL Assessorias.
      </p>
      <Button asChild variant="outline">
        <Link href="/visao-geral">Voltar para a visão geral</Link>
      </Button>
    </div>
  );
}
