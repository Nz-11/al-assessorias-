"use server";

import { acao, ErroNegocio } from "@/lib/acao";
import { db } from "@/lib/db";
import { registrarAuditoria } from "@/lib/auditoria";
import { podeAcessarEmpresa } from "@/lib/escopo";
import { deIso } from "@/lib/datas";
import { CATEGORIAS } from "@/lib/financeiro";
import { lerMoeda } from "@/lib/validacao/cadastros";
import { schemaAlternar, schemaCategoria, schemaContaBancaria, schemaNomeSimples } from "@/lib/validacao/financeiro-extra";
import { EQUIPE, eUnico, exigirEmpresaAtiva, exigirEstruturaCompleta, revalidarFinanceiro } from "@/lib/financeiro-servidor";

const erroCampo = (campo: string, msg: string) => ({ ok: false as const, erro: msg, campos: { [campo]: [msg] } });

export const salvarContaBancaria = acao({ schema: schemaContaBancaria, perfis: [...EQUIPE] }, async (d, usuario) => {
  await exigirEstruturaCompleta();
  await exigirEmpresaAtiva(usuario, d.empresaId);
  const negativo = d.saldoInicial.trim().startsWith("-");
  const saldo = d.saldoInicial.trim() ? lerMoeda(d.saldoInicial.trim().replace(/^-/, "")) * (negativo ? -1 : 1) : 0;
  const dados = {
    nome: d.nome,
    banco: d.banco,
    agencia: d.agencia || null,
    numero: d.numero || null,
    saldoInicial: saldo.toFixed(2),
    dataSaldoInicial: d.dataSaldoInicial ? deIso(d.dataSaldoInicial) : null,
  };
  try {
    await db.$transaction(async (tx) => {
      const antes = d.id ? await tx.contaBancaria.findUnique({ where: { id: d.id } }) : null;
      if (d.id && (!antes || !(await podeAcessarEmpresa(usuario, antes.empresaId)))) throw new ErroNegocio("Conta não encontrada.");
      if (antes && antes.empresaId !== d.empresaId) throw new ErroNegocio("A empresa da conta não pode ser alterada.");
      const r = antes ? await tx.contaBancaria.update({ where: { id: antes.id }, data: dados }) : await tx.contaBancaria.create({ data: { ...dados, empresaId: d.empresaId } });
      await registrarAuditoria({ usuarioId: usuario.id, empresaId: d.empresaId, entidade: "ContaBancaria", entidadeId: r.id, acao: antes ? "ATUALIZAR" : "CRIAR", antes, depois: dados }, tx);
    });
  } catch (e) {
    if (eUnico(e)) return erroCampo("nome", "Já existe uma conta com esse nome nesta empresa.");
    throw e;
  }
  revalidarFinanceiro();
  return { ok: true as const, mensagem: d.id ? "Conta atualizada." : "Conta cadastrada." };
});

export const alternarContaBancaria = acao({ schema: schemaAlternar, perfis: [...EQUIPE] }, async (d, usuario) => {
  await exigirEstruturaCompleta();
  const c = await db.contaBancaria.findUnique({ where: { id: d.id } });
  if (!c || !(await podeAcessarEmpresa(usuario, c.empresaId))) throw new ErroNegocio("Conta não encontrada.");
  await db.$transaction(async (tx) => {
    await tx.contaBancaria.update({ where: { id: c.id }, data: { ativa: d.ativo } });
    await registrarAuditoria({ usuarioId: usuario.id, empresaId: c.empresaId, entidade: "ContaBancaria", entidadeId: c.id, acao: "STATUS", antes: { ativa: c.ativa }, depois: { ativa: d.ativo } }, tx);
  });
  revalidarFinanceiro();
  return { ok: true as const, mensagem: d.ativo ? "Conta reativada." : "Conta desativada (o histórico é mantido)." };
});

export const criarCentroCusto = acao({ schema: schemaNomeSimples, perfis: [...EQUIPE] }, async (d, usuario) => {
  await exigirEstruturaCompleta();
  await exigirEmpresaAtiva(usuario, d.empresaId);
  try {
    await db.$transaction(async (tx) => {
      const r = await tx.centroCusto.create({ data: { empresaId: d.empresaId, nome: d.nome } });
      await registrarAuditoria({ usuarioId: usuario.id, empresaId: d.empresaId, entidade: "CentroCusto", entidadeId: r.id, acao: "CRIAR", depois: { nome: d.nome } }, tx);
    });
  } catch (e) {
    if (eUnico(e)) return erroCampo("nome", "Centro de custo já existe nesta empresa.");
    throw e;
  }
  revalidarFinanceiro();
  return { ok: true as const, mensagem: "Centro de custo criado." };
});

export const alternarCentroCusto = acao({ schema: schemaAlternar, perfis: [...EQUIPE] }, async (d, usuario) => {
  await exigirEstruturaCompleta();
  const c = await db.centroCusto.findUnique({ where: { id: d.id } });
  if (!c || !(await podeAcessarEmpresa(usuario, c.empresaId))) throw new ErroNegocio("Centro de custo não encontrado.");
  await db.$transaction(async (tx) => {
    await tx.centroCusto.update({ where: { id: c.id }, data: { ativo: d.ativo } });
    await registrarAuditoria({ usuarioId: usuario.id, empresaId: c.empresaId, entidade: "CentroCusto", entidadeId: c.id, acao: "STATUS", antes: { ativo: c.ativo }, depois: { ativo: d.ativo } }, tx);
  });
  revalidarFinanceiro();
  return { ok: true as const, mensagem: d.ativo ? "Centro de custo reativado." : "Centro de custo desativado." };
});

export const criarCategoria = acao({ schema: schemaCategoria, perfis: [...EQUIPE] }, async (d, usuario) => {
  await exigirEstruturaCompleta();
  await exigirEmpresaAtiva(usuario, d.empresaId);
  if (CATEGORIAS[d.tipo].some((c) => c.toLowerCase() === d.nome.toLowerCase())) return erroCampo("nome", "Essa categoria já existe entre as padrão.");
  try {
    await db.$transaction(async (tx) => {
      const r = await tx.categoriaFinanceira.create({ data: { empresaId: d.empresaId, tipo: d.tipo, nome: d.nome } });
      await registrarAuditoria({ usuarioId: usuario.id, empresaId: d.empresaId, entidade: "CategoriaFinanceira", entidadeId: r.id, acao: "CRIAR", depois: { tipo: d.tipo, nome: d.nome } }, tx);
    });
  } catch (e) {
    if (eUnico(e)) return erroCampo("nome", "Categoria já existe nesta empresa.");
    throw e;
  }
  revalidarFinanceiro();
  return { ok: true as const, mensagem: "Categoria criada." };
});

export const alternarCategoria = acao({ schema: schemaAlternar, perfis: [...EQUIPE] }, async (d, usuario) => {
  await exigirEstruturaCompleta();
  const c = await db.categoriaFinanceira.findUnique({ where: { id: d.id } });
  if (!c || !(await podeAcessarEmpresa(usuario, c.empresaId))) throw new ErroNegocio("Categoria não encontrada.");
  await db.$transaction(async (tx) => {
    await tx.categoriaFinanceira.update({ where: { id: c.id }, data: { ativa: d.ativo } });
    await registrarAuditoria({ usuarioId: usuario.id, empresaId: c.empresaId, entidade: "CategoriaFinanceira", entidadeId: c.id, acao: "STATUS", antes: { ativa: c.ativa }, depois: { ativa: d.ativo } }, tx);
  });
  revalidarFinanceiro();
  return { ok: true as const, mensagem: d.ativo ? "Categoria reativada." : "Categoria desativada (lançamentos antigos mantêm o nome)." };
});
