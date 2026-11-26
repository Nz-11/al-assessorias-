import { z } from "zod";
import { PRIORIDADES, TIPOS_SOLICITACAO } from "@/lib/solicitacoes";

export const schemaSolicitacao = z.object({
  empresaId: z.string().min(1, "Selecione a empresa."),
  tipo: z.enum(TIPOS_SOLICITACAO, "Selecione o tipo."),
  titulo: z.string().trim().min(5, "Resuma em pelo menos 5 caracteres.").max(120),
  descricao: z.string().trim().min(10, "Descreva com pelo menos 10 caracteres.").max(4000),
  prioridade: z.enum(PRIORIDADES),
});
export type DadosSolicitacao = z.infer<typeof schemaSolicitacao>;

export const schemaComentario = z.object({
  solicitacaoId: z.string().min(1),
  texto: z.string().trim().min(2, "Escreva a mensagem.").max(4000),
  interno: z.boolean(),
});

export const schemaStatusSolicitacao = z
  .object({
    id: z.string().min(1),
    status: z.enum(["EM_ANDAMENTO", "AGUARDANDO_CLIENTE", "CONCLUIDA", "REJEITADA"]),
    motivo: z.string().trim().max(1000),
  })
  .refine((d) => !["REJEITADA", "AGUARDANDO_CLIENTE"].includes(d.status) || d.motivo.length >= 3, {
    path: ["motivo"],
    message: "Explique o motivo para o cliente.",
  });

export const schemaResponsavel = z.object({ id: z.string().min(1), responsavelId: z.string() });
