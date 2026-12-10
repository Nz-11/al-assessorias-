import { z } from "zod";

export const PERFIS = ["ADMIN", "ANALISTA", "CLIENTE", "COLABORADOR"] as const;

export const schemaUsuario = z
  .object({
    id: z.string().optional(),
    nome: z.string().trim().min(3, "Informe o nome completo.").max(120),
    email: z.email("E-mail inválido.").max(254),
    perfil: z.enum(PERFIS, "Selecione o perfil."),
    empresaIds: z.array(z.string()),
    /** Somente no perfil COLABORADOR: o cadastro do próprio funcionário. */
    colaboradorId: z.string().max(64),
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
    if (d.perfil === "COLABORADOR" && !d.colaboradorId) {
      ctx.addIssue({ code: "custom", path: ["colaboradorId"], message: "Selecione o colaborador." });
    }
    if ((d.perfil === "ANALISTA" || d.perfil === "CLIENTE") && d.empresaIds.length === 0) {
      ctx.addIssue({ code: "custom", path: ["empresaIds"], message: "Vincule pelo menos uma empresa." });
    }
  });

export type DadosUsuario = z.infer<typeof schemaUsuario>;
