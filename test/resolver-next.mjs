// Usado só por `npm test` (node --test, fora do Next). `connection()` de "next/server" exige o
// escopo de uma requisição do Next; nos testes unitários ela é trocada por uma versão que só resolve.
// O comportamento real (prefetch/pré-renderização) é validado com `next build` + `next start`.
import { registerHooks } from "node:module";

const STUB_NEXT_SERVER = "data:text/javascript,export async function connection() {}";

registerHooks({
  resolve(especificador, contexto, proximo) {
    if (especificador === "next/server") return { url: STUB_NEXT_SERVER, shortCircuit: true };
    return proximo(especificador, contexto);
  },
});
