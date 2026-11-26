"use server";

import { revalidatePath } from "next/cache";
import { acao, ErroNegocio } from "@/lib/acao";
import { db } from "@/lib/db";
import { registrarAuditoria } from "@/lib/auditoria";
import { podeAcessarEmpresa } from "@/lib/escopo";
import { deIso, formatarData } from "@/lib/datas";
import { soDigitos } from "@/lib/validacao/documentos";
import { lerMoeda } from "@/lib/validacao/cadastros";
import { proximaMatricula, vinculoAtivoDoCpf } from "@/lib/colaborador-servidor";
import { enumAusenteNoBanco, MSG_MIGRATION_ETAPAS, unicoViolado } from "@/lib/erros-db";
import { CHECKLIST_PADRAO, ETAPAS_ABERTAS, eAberta, proximaEtapa, ROTULO_ETAPA_ADMISSAO } from "@/lib/admissoes";
import {
  schemaAdmissao,
  schemaCancelarAdmissao,
  schemaConcluirAdmissao,
  schemaIdAdmissao,
  schemaItemChecklist,
  schemaNovoItem,
} from "@/lib/validacao/admissoes";
import type { UsuarioAtual } from "@/lib/sessao";
import { sincronizarAlertasEmpresa } from "@/lib/alertas-geracao";

const EQUIPE = ["ADMIN", "ANALISTA"] as const;
const erroCampo = (campo: string, msg: string, erro = msg) => ({ ok: false as const, erro, campos: { [campo]: [msg] } });

function revalidar() {
  revalidatePath("/", "layout");
}

async function admissaoDoUsuario(usuario: UsuarioAtual, id: string) {
  const a = await db.admissao.findUnique({ where: { id }, include: { checklist: true } });
  if (!a || !(await podeAcessarEmpresa(usuario, a.empresaId))) throw new ErroNegocio("Admissão não encontrada.");
  return a;
}

export const salvarAdmissao = acao({ schema: schemaAdmissao, perfis: [...EQUIPE] }, async (d, usuario) => {
  if (!(await podeAcessarEmpresa(usuario, d.empresaId))) throw new ErroNegocio("Empresa fora do seu acesso.");
  const atual = d.id ? await admissaoDoUsuario(usuario, d.id) : null;
  if (atual && !eAberta(atual.etapa)) throw new ErroNegocio("Admissão encerrada não pode ser editada.");
  if (atual && atual.empresaId !== d.empresaId) throw new ErroNegocio("A empresa da admissão não pode ser alterada. Cancele e abra outra.");
  if (!atual) {
    const empresa = await db.empresa.findUnique({ where: { id: d.empresaId }, select: { ativa: true } });
    if (!empresa?.ativa) throw new ErroNegocio("Empresa inativa não aceita novas admissões.");
  }

  const cpf = soDigitos(d.cpf);
  // CPF duplicado: vínculo ativo na empresa ou outra admissão em andamento.
  const vinculo = await vinculoAtivoDoCpf(db, d.empresaId, cpf);
  if (vinculo) return erroCampo("cpf", `CPF já tem vínculo ativo nesta empresa: ${vinculo.nome}.`, "CPF com vínculo ativo.");
  const outra = await db.admissao.findFirst({
    where: { empresaId: d.empresaId, cpf, etapa: { in: [...ETAPAS_ABERTAS] }, NOT: atual ? { id: atual.id } : undefined },
    select: { nome: true },
  });
  if (outra) return erroCampo("cpf", `Já existe admissão em andamento para este CPF (${outra.nome}).`, "CPF com admissão em andamento.");

  const dados = {
    empresaId: d.empresaId,
    nome: d.nome,
    cpf,
    cargo: d.cargo,
    salario: lerMoeda(d.salario),
    dataPrevista: deIso(d.dataPrevista),
    jornada: d.jornada,
  };

  const id = await db.$transaction(async (tx) => {
    const r = atual
      ? await tx.admissao.update({ where: { id: atual.id }, data: dados })
      : await tx.admissao.create({
          data: {
            ...dados,
            checklist: {
              create: ETAPAS_ABERTAS.flatMap((etapa) => CHECKLIST_PADRAO[etapa].map((descricao) => ({ etapa, descricao }))),
            },
          },
        });
    const antes = atual ? { ...atual, checklist: undefined } : undefined;
    await registrarAuditoria(
      { usuarioId: usuario.id, empresaId: d.empresaId, entidade: "Admissao", entidadeId: r.id, acao: atual ? "ATUALIZAR" : "CRIAR", antes, depois: dados },
      tx,
    );
    return r.id;
  });

  await sincronizarAlertasEmpresa(d.empresaId);
  revalidar();
  return { ok: true as const, dados: { id }, mensagem: atual ? "Admissão atualizada." : "Admissão aberta com o checklist padrão." };
});

export const marcarItemChecklist = acao({ schema: schemaItemChecklist, perfis: [...EQUIPE] }, async (d, usuario) => {
  const item = await db.admissaoChecklistItem.findUnique({ where: { id: d.id }, select: { admissaoId: true, descricao: true } });
  if (!item) throw new ErroNegocio("Item não encontrado.");
  const a = await admissaoDoUsuario(usuario, item.admissaoId);
  if (!eAberta(a.etapa)) throw new ErroNegocio("Admissão encerrada.");
  await db.$transaction(async (tx) => {
    await tx.admissaoChecklistItem.update({
      where: { id: d.id },
      data: d.feito ? { feito: true, feitoPorId: usuario.id, feitoEm: new Date() } : { feito: false, feitoPorId: null, feitoEm: null },
    });
    await registrarAuditoria(
      { usuarioId: usuario.id, empresaId: a.empresaId, entidade: "Admissao", entidadeId: a.id, acao: "ATUALIZAR", depois: { item: item.descricao, feito: d.feito } },
      tx,
    );
  });
  revalidar();
  return { ok: true as const };
});

export const incluirItemChecklist = acao({ schema: schemaNovoItem, perfis: [...EQUIPE] }, async (d, usuario) => {
  const a = await admissaoDoUsuario(usuario, d.admissaoId);
  if (!eAberta(a.etapa)) throw new ErroNegocio("Admissão encerrada.");
  await db.$transaction(async (tx) => {
    await tx.admissaoChecklistItem.create({ data: { admissaoId: a.id, etapa: a.etapa, descricao: d.descricao } });
    await registrarAuditoria(
      { usuarioId: usuario.id, empresaId: a.empresaId, entidade: "Admissao", entidadeId: a.id, acao: "ATUALIZAR", depois: { itemIncluido: d.descricao, etapa: a.etapa } },
      tx,
    );
  });
  revalidar();
  return { ok: true as const, mensagem: "Item incluído na etapa atual." };
});

export const avancarEtapaAdmissao = acao({ schema: schemaIdAdmissao, perfis: [...EQUIPE] }, async (d, usuario) => {
  const a = await admissaoDoUsuario(usuario, d.id);
  if (!eAberta(a.etapa) || a.etapa === "CONTRATO_ESOCIAL") throw new ErroNegocio("Use “Concluir admissão” na última etapa.");
  const pendentes = a.checklist.filter((i) => i.etapa === a.etapa && !i.feito);
  if (pendentes.length) throw new ErroNegocio(`Conclua os ${pendentes.length} itens pendentes de “${ROTULO_ETAPA_ADMISSAO[a.etapa]}” antes de avançar.`);
  const nova = proximaEtapa(a.etapa)!;
  await db.$transaction(async (tx) => {
    // Atualização condicional: evita avançar duas vezes em cliques simultâneos.
    const r = await tx.admissao.updateMany({ where: { id: a.id, etapa: a.etapa }, data: { etapa: nova } });
    if (r.count === 0) throw new ErroNegocio("A admissão foi alterada por outra pessoa. Recarregue a página.");
    await registrarAuditoria({ usuarioId: usuario.id, empresaId: a.empresaId, entidade: "Admissao", entidadeId: a.id, acao: "STATUS", antes: { etapa: a.etapa }, depois: { etapa: nova } }, tx);
  });
  revalidar();
  return { ok: true as const, mensagem: `Admissão em “${ROTULO_ETAPA_ADMISSAO[nova]}”.` };
});

export const concluirAdmissao = acao({ schema: schemaConcluirAdmissao, perfis: [...EQUIPE] }, async (d, usuario) => {
  const a = await admissaoDoUsuario(usuario, d.id);
  if (a.etapa !== "CONTRATO_ESOCIAL") throw new ErroNegocio("A admissão só pode ser concluída na etapa “Contrato e eSocial”.");
  const pendentes = a.checklist.filter((i) => !i.feito);
  if (pendentes.length) throw new ErroNegocio(`Ainda há ${pendentes.length} itens pendentes no checklist.`);

  const empresa = await db.empresa.findUnique({ where: { id: a.empresaId }, select: { ativa: true } });
  if (!empresa?.ativa) throw new ErroNegocio("Empresa inativa não aceita novas admissões.");
  const vinculo = await vinculoAtivoDoCpf(db, a.empresaId, a.cpf);
  if (vinculo) throw new ErroNegocio(`Este CPF já tem vínculo ativo nesta empresa (${vinculo.nome}). Verifique antes de concluir.`);

  let matricula = d.matricula;
  if (matricula) {
    const repetida = await db.colaborador.findFirst({ where: { empresaId: a.empresaId, matricula }, select: { nome: true } });
    if (repetida) return erroCampo("matricula", `Matrícula já usada por ${repetida.nome}.`, "Matrícula repetida.");
  }
  const dataAdmissao = deIso(d.dataAdmissao);
  const jornadaSemanalMin = Math.round(Number(d.jornadaSemanalHoras.replace(",", ".")) * 60);

  try {
    const colaboradorId = await db.$transaction(async (tx) => {
      if (!matricula) matricula = await proximaMatricula(tx, a.empresaId);
      const anterior = await tx.colaborador.findFirst({
        where: { empresaId: a.empresaId, cpf: a.cpf, situacao: "DESLIGADO" },
        orderBy: { dataDesligamento: "desc" },
        select: { dataDesligamento: true },
      });
      const col = await tx.colaborador.create({
        data: {
          empresaId: a.empresaId,
          matricula,
          nome: a.nome,
          cpf: a.cpf,
          cargo: a.cargo,
          salario: a.salario,
          dataAdmissao,
          jornada: a.jornada,
          jornadaSemanalMin,
          situacao: d.emExperiencia ? "EXPERIENCIA" : "ATIVO",
          diasExperiencia1: d.diasExperiencia1,
          diasExperiencia2: d.emExperiencia ? d.diasExperiencia2 : 0,
          historico: {
            create: {
              data: dataAdmissao,
              tipo: "ADMISSAO",
              usuarioId: usuario.id,
              descricao: anterior
                ? `Readmissão como ${a.cargo} pelo módulo de Admissões (vínculo anterior encerrado em ${formatarData(anterior.dataDesligamento)}).`
                : `Admissão como ${a.cargo} pelo módulo de Admissões.`,
            },
          },
        },
      });
      const r = await tx.admissao.updateMany({
        where: { id: a.id, etapa: "CONTRATO_ESOCIAL", colaboradorId: null },
        data: { etapa: "CONCLUIDA", colaboradorId: col.id },
      });
      if (r.count === 0) throw new ErroNegocio("A admissão foi alterada por outra pessoa. Recarregue a página.");
      await registrarAuditoria(
        { usuarioId: usuario.id, empresaId: a.empresaId, entidade: "Colaborador", entidadeId: col.id, acao: "CRIAR", depois: { origem: "admissao", admissaoId: a.id, cpf: a.cpf, matricula } },
        tx,
      );
      await registrarAuditoria(
        { usuarioId: usuario.id, empresaId: a.empresaId, entidade: "Admissao", entidadeId: a.id, acao: "STATUS", antes: { etapa: a.etapa }, depois: { etapa: "CONCLUIDA", colaboradorId: col.id } },
        tx,
      );
      return col.id;
    });
    await sincronizarAlertasEmpresa(a.empresaId);
    revalidar();
    return { ok: true as const, dados: { colaboradorId }, mensagem: "Admissão concluída e colaborador cadastrado." };
  } catch (e) {
    if (unicoViolado(e)) throw new ErroNegocio("Este CPF passou a ter vínculo ativo nesta empresa. Nada foi gravado.");
    throw e;
  }
});

export const cancelarAdmissao = acao({ schema: schemaCancelarAdmissao, perfis: [...EQUIPE] }, async (d, usuario) => {
  const a = await admissaoDoUsuario(usuario, d.id);
  if (!eAberta(a.etapa)) throw new ErroNegocio("Somente admissões em andamento podem ser canceladas.");
  try {
    await db.$transaction(async (tx) => {
      const r = await tx.admissao.updateMany({ where: { id: a.id, etapa: a.etapa }, data: { etapa: "CANCELADA" } });
      if (r.count === 0) throw new ErroNegocio("A admissão foi alterada por outra pessoa. Recarregue a página.");
      await registrarAuditoria(
        { usuarioId: usuario.id, empresaId: a.empresaId, entidade: "Admissao", entidadeId: a.id, acao: "STATUS", antes: { etapa: a.etapa }, depois: { etapa: "CANCELADA", motivo: d.motivo } },
        tx,
      );
    });
  } catch (e) {
    if (enumAusenteNoBanco(e)) throw new ErroNegocio(MSG_MIGRATION_ETAPAS);
    throw e;
  }
  await sincronizarAlertasEmpresa(a.empresaId);
  revalidar();
  return { ok: true as const, mensagem: "Admissão cancelada. O registro fica no histórico." };
});
