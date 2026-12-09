// Usado só por `npm test` (node --test, fora do Next). `connection()` de "next/server" exige o
// escopo de uma requisição do Next; nos testes unitários ela é trocada por uma versão que só resolve.
// O comportamento real (prefetch/pré-renderização) é validado com `next build` + `next start`.
// Também resolve o alias "@/..." do tsconfig para src/, acrescentando a extensão .ts/.tsx.
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";
import { join } from "node:path";

const STUB_NEXT_SERVER = "data:text/javascript,export async function connection() {}";
const SRC = join(import.meta.dirname, "..", "src");

function resolverAlias(especificador) {
  const base = join(SRC, especificador.slice(2));
  for (const c of [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts")]) {
    if (existsSync(c) && !c.endsWith(SRC) && /\.(ts|tsx|js|mjs)$/.test(c)) return pathToFileURL(c).href;
  }
  return null;
}

registerHooks({
  resolve(especificador, contexto, proximo) {
    if (especificador === "next/server") return { url: STUB_NEXT_SERVER, shortCircuit: true };
    if (especificador.startsWith("@/")) {
      const url = resolverAlias(especificador);
      if (url) return { url, shortCircuit: true };
    }
    return proximo(especificador, contexto);
  },
});
