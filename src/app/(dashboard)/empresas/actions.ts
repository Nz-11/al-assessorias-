"use server";

import { revalidatePath } from "next/cache";
import { acao, ErroNegocio } from "@/lib/acao";
import { db } from "@/lib/db";
import { registrarAuditoria } from "@/lib/auditoria";
import { podeAcessarEmpresa } from "@/lib/escopo";
import { deIso } from "@/lib/datas";
import { OBRIGACOES_PADRAO } from "@/lib/obrigacoes";
import { soDigitos } from "@/lib/validacao/documentos";
import { schemaEmpresa, schemaFolha, schemaObrigacao } from "@/lib/validacao/cadastros";

const EQUIPE = ["ADMIN", "ANALISTA"] as const;

export const salvarEmpresa = acao({ schema: schemaEmpresa, perfis: [...EQUIPE] }, async (d, usuario) => {
  const admin = usuario.perfil === "ADMIN";
  if (!d.id && !admin) throw new ErroNegocio("Apenas administradores cadastram empresas.");
  if (d.id && !(await podeAcessarEmpresa(usuario, d.id))) throw new ErroNegocio("Empresa fora do seu acesso.");

  const cnpj = soDigitos(d.cnpj);
  const duplicada = await db.empresa.findFirst({ where: { cnpj, NOT: d.id ? { id: d.id } : undefined }, select: { id: true } });
  if (duplicada) return { ok: false as const, erro: "Já existe uma empresa com este CNPJ.", campos: { cnpj: ["CNPJ já cadastrado."] } };

  const analistaId = d.analistaResponsavelId || null;
  if (analistaId) {
    const ok = await db.usuario.count({ where: { id: analistaId, perfil: { in: ["ANALISTA", "ADMIN"] }, ativo: true } });
    if (!ok) throw new ErroNegocio("Analista responsável inválido.");
  }

  const dados = {
    razaoSocial: d.razaoSocial,
    nomeFantasia: d.nomeFantasia,
    cnpj,
    regime: d.regime,
    cidade: d.cidade,
    uf: d.uf,
    jornadaPadrao: d.jornadaPadrao,
    jornadaSemanalMin: Math.round(Number(d.jornadaSemanalHoras.replace(",", ".")) * 60),
    sindicato: d.sindicato || null,
    corAba: d.corAba.toLowerCase(),
    // Responsável e situação da empresa: só o administrador altera.
    ...(admin ? { analistaResponsavelId: analistaId, ativa: d.ativa } : {}),
  };

  const id = await db.$transaction(async (tx) => {
    const antes = d.id ? await tx.empresa.findUnique({ where: { id: d.id } }) : null;
    if (d.id && !antes) throw new ErroNegocio("Empresa não encontrada.");

    const empresa = d.id
      ? await tx.empresa.update({ where: { id: d.id }, data: dados })
      : await tx.empresa.create({ data: { ...dados, analistaResponsavelId: analistaId, ativa: d.ativa } });

    if (!d.id) {
      await tx.obrigacaoConfig.createMany({ data: OBRIGACOES_PADRAO.map((o) => ({ ...o, empresaId: empresa.id })) });
      // O analista responsável passa a enxergar a empresa.
      if (analistaId) {
        await tx.usuarioEmpresa.createMany({ data: [{ usuarioId: analistaId, empresaId: empresa.id }], skipDuplicates: true });
      }
    } else if (admin && analistaId && analistaId !== antes?.analistaResponsavelId) {
      await tx.usuarioEmpresa.createMany({ data: [{ usuarioId: analistaId, empresaId: empresa.id }], skipDuplicates: true });
    }

    await registrarAuditoria(
      { usuarioId: usuario.id, empresaId: empresa.id, entidade: "Empresa", entidadeId: empresa.id, acao: d.id ? "ATUALIZAR" : "CRIAR", antes, depois: dados },
      tx,
    );
    return empresa.id;
  });

  revalidatePath("/", "layout"); // abas e listas dependem do cadastro
  return { ok: true as const, dados: { id }, mensagem: d.id ? "Empresa atualizada." : "Empresa cadastrada com as obrigações padrão." };
});

export const salvarObrigacao = acao({ schema: schemaObrigacao, perfis: [...EQUIPE] }, async (d, usuario) => {
  if (!(await podeAcessarEmpresa(usuario, d.empresaId))) throw new ErroNegocio("Empresa fora do seu acesso.");

  const dados = {
    descricao: d.descricao,
    regra: d.regra,
    dia: d.dia,
    mes: d.regra === "DATA_ANUAL" ? d.mes : null,
    ajuste: d.regra === "DIA_UTIL" ? ("NENHUM" as const) : d.ajuste,
    sabadoDiaUtil: d.sabadoDiaUtil,
    ativa: d.ativa,
  };

  await db.$transaction(async (tx) => {
    const antes = d.id ? await tx.obrigacaoConfig.findFirst({ where: { id: d.id, empresaId: d.empresaId } }) : null;
    if (d.id && !antes) throw new ErroNegocio("Obrigação não encontrada.");
    const r = d.id
      ? await tx.obrigacaoConfig.update({ where: { id: d.id }, data: dados })
      : await tx.obrigacaoConfig.create({ data: { ...dados, empresaId: d.empresaId, tipo: "PERSONALIZADA" } });
    await registrarAuditoria(
      { usuarioId: usuario.id, empresaId: d.empresaId, entidade: "ObrigacaoConfig", entidadeId: r.id, acao: d.id ? "ATUALIZAR" : "CRIAR", antes, depois: dados },
      tx,
    );
  });

  revalidatePath(`/empresas/${d.empresaId}`);
  return { ok: true as const, mensagem: d.id ? "Obrigação atualizada." : "Obrigação criada." };
});

export const alterarStatusFolha = acao({ schema: schemaFolha, perfis: [...EQUIPE] }, async (d, usuario) => {
  if (!(await podeAcessarEmpresa(usuario, d.empresaId))) throw new ErroNegocio("Empresa fora do seu acesso.");
  const competencia = deIso(d.competencia);
  if (competencia.getUTCDate() !== 1) throw new ErroNegocio("Competência inválida.");

  await db.$transaction(async (tx) => {
    const antes = await tx.folhaCompetencia.findUnique({ where: { empresaId_competencia: { empresaId: d.empresaId, competencia } } });
    const folha = await tx.folhaCompetencia.upsert({
      where: { empresaId_competencia: { empresaId: d.empresaId, competencia } },
      update: { status: d.status },
      create: { empresaId: d.empresaId, competencia, status: d.status },
    });
    await registrarAuditoria(
      { usuarioId: usuario.id, empresaId: d.empresaId, entidade: "FolhaCompetencia", entidadeId: folha.id, acao: "STATUS", antes: antes ? { status: antes.status } : undefined, depois: { status: d.status, competencia: d.competencia } },
      tx,
    );
  });

  revalidatePath("/empresas");
  revalidatePath(`/empresas/${d.empresaId}`);
  return { ok: true as const, mensagem: "Status da folha atualizado." };
});
