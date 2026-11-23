"use client";

import { Suspense, useState } from "react";
import { Menu } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import type { ItemMenu } from "@/lib/perfis";
import { Logo } from "./logo";
import { MenuLateral } from "./menu-lateral";

/** Menu recolhível (< 900px). */
export function MenuMovel({ itens }: { itens: ItemMenu[] }) {
  const [aberto, setAberto] = useState(false);
  return (
    <Sheet open={aberto} onOpenChange={setAberto}>
      <SheetTrigger asChild>
        <Button variant="ghost" size="icon" className="min-[900px]:hidden" aria-label="Abrir menu">
          <Menu className="size-5" />
        </Button>
      </SheetTrigger>
      <SheetContent side="left" className="w-72 border-sidebar-border bg-sidebar p-0 text-sidebar-foreground">
        <SheetTitle className="sr-only">Menu</SheetTitle>
        <SheetDescription className="sr-only">Navegação entre os módulos</SheetDescription>
        <div className="flex h-16 items-center border-b border-sidebar-border px-5">
          <Logo />
        </div>
        <div className="overflow-y-auto p-3">
          <Suspense>
            <MenuLateral itens={itens} aoNavegar={() => setAberto(false)} />
          </Suspense>
        </div>
      </SheetContent>
    </Sheet>
  );
}
