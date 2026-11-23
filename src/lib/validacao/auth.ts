import { z } from "zod";

export const schemaLogin = z.object({
  email: z.email("Informe um e-mail válido.").max(254),
  senha: z.string().min(1, "Informe a senha.").max(200),
});

export type DadosLogin = z.infer<typeof schemaLogin>;
