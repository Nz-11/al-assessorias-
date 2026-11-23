import { z } from "zod";

export const PERFIS = ["ADMIN", "ANALISTA", "CLIENTE"] as const;

export const schemaUsuario = z
  .object({
    id: z.string().optional(),
    nome: z.string().trim().min(3, "Informe o nome completo.").max(120),
    email: z.email("E-mail inválido.").max(254),
    perfil: z.enum(PERFIS, "Selecione o perfil."),
    empresaIds: z.array(z.string()),
    ativo: z.boolean(),
    senha: z.string().max(200),
  })
  .superRefine((d, ctx) => {
    if (!d.id && d.senha.length < 8) {
      ctx.addIssue({ code: "custom", path: ["senha"], message: "Mínimo de 8 caracteres." });
    }
    if (d.id && d.senha.length > 0 && d.senha.length < 8) {
      ctx.addIssue({ code: "custom", path: ["senha"], message: "Mínimo de 8 caracteres (ou deixe em branco)." });
    }
    if (d.perfil !== "ADMIN" && d.empresaIds.length === 0) {
      ctx.addIssue({ code: "custom", path: ["empresaIds"], message: "Vincule pelo menos uma empresa." });
    }
  });

export type DadosUsuario = z.infer<typeof schemaUsuario>;
