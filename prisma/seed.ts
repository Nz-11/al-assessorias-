// Seed de desenvolvimento (idempotente).
// Etapa 1: usuários de teste + 5 empresas.
// Etapa 2: ~50 colaboradores (com dependentes, histórico e afastamentos), obrigações e feriados.
// Rodar de novo não duplica nada: colaboradores só são criados para empresas que ainda não têm nenhum.
import { config } from "dotenv";
import bcrypt from "bcryptjs";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import type { Parentesco, SituacaoColaborador } from "../src/generated/prisma/enums";
import { digitosCnpj, digitosCpf } from "../src/lib/validacao/documentos";
import { feriadosNacionais, FERIADOS_ESTADUAIS } from "../src/lib/feriados";
import { OBRIGACOES_PADRAO } from "../src/lib/obrigacoes";

config({ path: ".env.local", quiet: true });
config({ quiet: true });

const senhaAdmin = process.env.SEED_ADMIN_PASSWORD;
const senhaTeste = process.env.SEED_SENHA_TESTE ?? senhaAdmin;
if (!senhaAdmin || senhaAdmin.length < 8) {
  throw new Error("Defina SEED_ADMIN_PASSWORD (mín. 8 caracteres) no .env.local antes de rodar o seed.");
}

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DIRECT_URL }) });

const cnpj = (raiz8: string) => {
  const base = raiz8 + "0001";
  return base + digitosCnpj(base);
};

const EMPRESAS = [
  { chave: "padaria", razaoSocial: "Padaria Pão Dourado Ltda", nomeFantasia: "Pão Dourado", cnpj: cnpj("12345678"), regime: "SIMPLES", cidade: "Campinas", uf: "SP", jornadaPadrao: "44h semanais (seg–sáb)", jornadaSemanalMin: 2640, sindicato: "Sindicato dos Trabalhadores em Panificação de Campinas", corAba: "#d97706" },
  { chave: "clinica", razaoSocial: "Clínica Vida Plena Serviços Médicos Ltda", nomeFantasia: "Clínica Vida Plena", cnpj: cnpj("23456789"), regime: "PRESUMIDO", cidade: "São Paulo", uf: "SP", jornadaPadrao: "40h semanais (seg–sex)", jornadaSemanalMin: 2400, sindicato: "SindSaúde-SP", corAba: "#0f766e" },
  { chave: "transportes", razaoSocial: "Rota Sul Transportes e Logística S.A.", nomeFantasia: "Rota Sul", cnpj: cnpj("34567890"), regime: "REAL", cidade: "Curitiba", uf: "PR", jornadaPadrao: "44h semanais (escala 6x1)", jornadaSemanalMin: 2640, sindicato: "SITRO Curitiba", corAba: "#2563eb" },
  { chave: "tech", razaoSocial: "Nuvem Azul Tecnologia Ltda", nomeFantasia: "Nuvem Azul", cnpj: cnpj("45678901"), regime: "PRESUMIDO", cidade: "Florianópolis", uf: "SC", jornadaPadrao: "40h semanais (seg–sex)", jornadaSemanalMin: 2400, sindicato: "SINDPD-SC", corAba: "#7c3aed" },
  { chave: "mercado", razaoSocial: "Mercado Bom Preço Comércio de Alimentos Ltda", nomeFantasia: "Bom Preço", cnpj: cnpj("56789012"), regime: "SIMPLES", cidade: "Belo Horizonte", uf: "MG", jornadaPadrao: "44h semanais (seg–sáb)", jornadaSemanalMin: 2640, sindicato: "Sindicato dos Comerciários de BH", corAba: "#16a34a" },
] as const;

type Chave = (typeof EMPRESAS)[number]["chave"];

// ───────────── Dados fictícios determinísticos ─────────────

/** PRNG com semente fixa: o mesmo seed gera sempre os mesmos dados. */
function mulberry32(semente: number) {
  let a = semente;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = mulberry32(20261123);
const inteiro = (min: number, max: number) => min + Math.floor(rnd() * (max - min + 1));
const escolher = <T,>(lista: readonly T[]) => lista[Math.floor(rnd() * lista.length)];

const NOMES_F = ["Ana", "Beatriz", "Camila", "Daniela", "Eduarda", "Fernanda", "Gabriela", "Helena", "Isabela", "Júlia", "Larissa", "Mariana", "Natália", "Patrícia", "Renata", "Sabrina", "Tatiane", "Vanessa", "Aline", "Bruna", "Priscila", "Luana"];
const NOMES_M = ["André", "Bruno", "Carlos", "Diego", "Eduardo", "Felipe", "Gustavo", "Henrique", "Igor", "João", "Leonardo", "Marcelo", "Nicolas", "Otávio", "Paulo", "Rodrigo", "Sérgio", "Thiago", "Vinícius", "Wagner", "Lucas", "Mateus"];
const SOBRENOMES = ["Silva", "Santos", "Oliveira", "Souza", "Rodrigues", "Ferreira", "Alves", "Pereira", "Lima", "Gomes", "Costa", "Ribeiro", "Martins", "Carvalho", "Almeida", "Lopes", "Soares", "Fernandes", "Vieira", "Barbosa", "Rocha", "Dias", "Nascimento", "Moreira", "Cardoso", "Teixeira"];
const RUAS = ["Rua das Acácias", "Av. Brasil", "Rua XV de Novembro", "Rua Sete de Setembro", "Av. Getúlio Vargas", "Rua São José", "Rua das Palmeiras", "Rua Rio Branco", "Av. Independência", "Rua Santa Rita"];

type Cargo = { cargo: string; cbo: string; departamento: string; faixa: [number, number] };

const CARGOS: Record<Chave, { qtd: number; cargos: Cargo[] }> = {
  padaria: {
    qtd: 10,
    cargos: [
      { cargo: "Padeiro", cbo: "848305", departamento: "Produção", faixa: [2300, 2900] },
      { cargo: "Confeiteiro", cbo: "848310", departamento: "Produção", faixa: [2200, 2800] },
      { cargo: "Atendente de balcão", cbo: "521140", departamento: "Atendimento", faixa: [1700, 1950] },
      { cargo: "Operador de caixa", cbo: "421125", departamento: "Atendimento", faixa: [1750, 2000] },
      { cargo: "Auxiliar de limpeza", cbo: "514320", departamento: "Serviços gerais", faixa: [1600, 1750] },
    ],
  },
  clinica: {
    qtd: 9,
    cargos: [
      { cargo: "Recepcionista", cbo: "422110", departamento: "Recepção", faixa: [2000, 2400] },
      { cargo: "Técnico de enfermagem", cbo: "322205", departamento: "Enfermagem", faixa: [2800, 3400] },
      { cargo: "Enfermeiro", cbo: "223505", departamento: "Enfermagem", faixa: [5200, 6500] },
      { cargo: "Auxiliar administrativo", cbo: "411010", departamento: "Administrativo", faixa: [2100, 2600] },
      { cargo: "Faturista", cbo: "413210", departamento: "Administrativo", faixa: [2600, 3200] },
    ],
  },
  transportes: {
    qtd: 13,
    cargos: [
      { cargo: "Motorista de caminhão", cbo: "782510", departamento: "Operação", faixa: [3300, 4200] },
      { cargo: "Ajudante de carga e descarga", cbo: "783225", departamento: "Operação", faixa: [1850, 2200] },
      { cargo: "Conferente", cbo: "414215", departamento: "Armazém", faixa: [2300, 2800] },
      { cargo: "Mecânico de veículos pesados", cbo: "914425", departamento: "Manutenção", faixa: [3500, 4500] },
      { cargo: "Analista de logística", cbo: "252505", departamento: "Administrativo", faixa: [4200, 5500] },
    ],
  },
  tech: {
    qtd: 8,
    cargos: [
      { cargo: "Desenvolvedor de software", cbo: "212405", departamento: "Engenharia", faixa: [6500, 11000] },
      { cargo: "Analista de suporte", cbo: "317210", departamento: "Suporte", faixa: [3200, 4200] },
      { cargo: "Designer de produto", cbo: "262410", departamento: "Produto", faixa: [5500, 8500] },
      { cargo: "Analista de RH", cbo: "252405", departamento: "Pessoas", faixa: [4200, 5500] },
    ],
  },
  mercado: {
    qtd: 10,
    cargos: [
      { cargo: "Operador de caixa", cbo: "421125", departamento: "Frente de loja", faixa: [1750, 2050] },
      { cargo: "Repositor", cbo: "521125", departamento: "Loja", faixa: [1700, 1950] },
      { cargo: "Açougueiro", cbo: "848505", departamento: "Açougue", faixa: [2300, 2900] },
      { cargo: "Fiscal de loja", cbo: "517330", departamento: "Frente de loja", faixa: [2100, 2500] },
      { cargo: "Encarregado de setor", cbo: "410105", departamento: "Loja", faixa: [2800, 3500] },
    ],
  },
};

let sequenciaCpf = 0;
function novoCpf(): string {
  // Base sequencial embaralhada → CPFs válidos, únicos e claramente fictícios.
  sequenciaCpf += 1;
  const base = String(100000000 + sequenciaCpf * 7919).slice(-9);
  return base + digitosCpf(base);
}

const utc = (a: number, m: number, d: number) => new Date(Date.UTC(a, m - 1, d));
const somarDias = (data: Date, dias: number) => new Date(data.getTime() + dias * 86_400_000);
const HOJE = (() => {
  const agora = new Date();
  return utc(agora.getUTCFullYear(), agora.getUTCMonth() + 1, agora.getUTCDate());
})();
const iso = (d: Date) => d.toISOString().slice(0, 10);

const redondo = (v: number) => Math.round(v / 10) * 10;

/** Limite do salário-família do ano corrente, lido da tabela de parâmetros (null = não cadastrado). */
let limiteSalarioFamilia: number | null = null;

type Plano = { situacao: SituacaoColaborador; diasAtras?: [number, number] };

/**
 * Distribuição por empresa: maioria ativa, alguns em experiência (admitidos nos últimos 80 dias,
 * para gerar prazos de 1º/2º período), um afastado e um desligado. A transportadora ganha uma
 * readmissão (mesmo CPF, novo vínculo).
 */
function planoDaEmpresa(qtd: number): Plano[] {
  const planos: Plano[] = [
    { situacao: "EXPERIENCIA", diasAtras: [20, 40] },
    { situacao: "EXPERIENCIA", diasAtras: [50, 85] },
    { situacao: "AFASTADO" },
    { situacao: "DESLIGADO" },
  ];
  while (planos.length < qtd) planos.push({ situacao: "ATIVO" });
  return planos;
}

async function semearColaboradores(empresaId: string, chave: Chave, analistaId: string) {
  const existentes = await db.colaborador.count({ where: { empresaId } });
  if (existentes > 0) return 0;

  const { qtd, cargos } = CARGOS[chave];
  const empresa = EMPRESAS.find((e) => e.chave === chave)!;
  let matricula = 1;
  let criados = 0;

  for (const plano of planoDaEmpresa(qtd)) {
    const feminino = rnd() < 0.5;
    const primeiro = escolher(feminino ? NOMES_F : NOMES_M);
    const nome = `${primeiro} ${escolher(SOBRENOMES)} ${escolher(SOBRENOMES)}`;
    const c = escolher(cargos);
    const salario = redondo(inteiro(c.faixa[0], c.faixa[1]));

    const desligado = plano.situacao === "DESLIGADO";
    const dataAdmissao = plano.diasAtras
      ? somarDias(HOJE, -inteiro(...plano.diasAtras))
      : somarDias(HOJE, -inteiro(desligado ? 500 : 200, 2600)); // ~7 meses a ~7 anos
    const nascimento = utc(inteiro(1968, 2004), inteiro(1, 12), inteiro(1, 28));
    const dataDesligamento = desligado ? somarDias(HOJE, -inteiro(chave === "transportes" ? 150 : 30, chave === "transportes" ? 200 : 120)) : null;
    // 45 + 45 é o mais comum; parte usa 30 + 60. Sempre somando 90 dias.
    const diasExperiencia1 = plano.situacao === "EXPERIENCIA" && rnd() < 0.3 ? 30 : 45;
    const diasExperiencia2 = 90 - diasExperiencia1;

    const col = await db.colaborador.create({
      data: {
        empresaId,
        matricula: String(matricula++).padStart(4, "0"),
        nome,
        cpf: novoCpf(),
        rg: String(inteiro(10_000_000, 59_999_999)),
        dataNascimento: nascimento,
        sexo: feminino ? "F" : "M",
        email: `${primeiro.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()}.${matricula}@exemplo.com.br`,
        telefone: `(${inteiro(11, 48)}) 9${inteiro(1000, 9999)}-${inteiro(1000, 9999)}`,
        endereco: `${escolher(RUAS)}, ${inteiro(10, 2500)} — ${empresa.cidade}/${empresa.uf}`,
        pis: String(inteiro(100_000_000, 199_999_999)) + String(inteiro(10, 99)),
        cargo: c.cargo,
        cbo: c.cbo,
        departamento: c.departamento,
        salario,
        dataAdmissao,
        jornada: empresa.jornadaPadrao,
        jornadaSemanalMin: empresa.jornadaSemanalMin,
        situacao: plano.situacao,
        diasExperiencia1,
        diasExperiencia2,
        dataDesligamento,
        historico: {
          create: [
            { data: dataAdmissao, tipo: "ADMISSAO", descricao: `Admissão como ${c.cargo}.`, usuarioId: analistaId },
            ...(desligado
              ? [{ data: dataDesligamento!, tipo: "DESLIGAMENTO", descricao: "Desligamento (pedido de demissão).", usuarioId: analistaId }]
              : []),
          ],
        },
      },
    });
    criados++;

    // Reajuste para quem tem mais de 1 ano de casa.
    if (!desligado && dataAdmissao < somarDias(HOJE, -400)) {
      const anterior = redondo(salario / 1.06);
      await db.historicoColaborador.create({
        data: {
          colaboradorId: col.id,
          data: somarDias(HOJE, -inteiro(60, 300)),
          tipo: "ALTERACAO_SALARIAL",
          descricao: `Reajuste salarial: R$ ${anterior.toLocaleString("pt-BR")} → R$ ${salario.toLocaleString("pt-BR")} (dissídio).`,
          usuarioId: analistaId,
        },
      });
    }

    // Dependentes para ~40% dos colaboradores.
    if (!desligado && rnd() < 0.4) {
      const deps: { nome: string; dataNascimento: Date; parentesco: Parentesco; deduzIrrf: boolean; salarioFamilia: boolean; cpf?: string }[] = [];
      if (rnd() < 0.5) {
        deps.push({ nome: `${escolher(feminino ? NOMES_M : NOMES_F)} ${escolher(SOBRENOMES)}`, dataNascimento: utc(inteiro(1970, 2000), inteiro(1, 12), inteiro(1, 28)), parentesco: "CONJUGE", deduzIrrf: false, salarioFamilia: false, cpf: novoCpf() });
      }
      const filhos = inteiro(1, 2);
      for (let i = 0; i < filhos; i++) {
        const nasc = utc(inteiro(2008, 2024), inteiro(1, 12), inteiro(1, 28));
        const menor14 = nasc > somarDias(HOJE, -14 * 365);
        deps.push({ nome: `${escolher([...NOMES_F, ...NOMES_M])} ${nome.split(" ").at(-1)}`, dataNascimento: nasc, parentesco: "FILHO", deduzIrrf: true, salarioFamilia: menor14 && limiteSalarioFamilia !== null && salario <= limiteSalarioFamilia, cpf: rnd() < 0.7 ? novoCpf() : undefined });
      }
      await db.dependente.createMany({ data: deps.map((d) => ({ ...d, colaboradorId: col.id })) });
    }

    if (plano.situacao === "AFASTADO") {
      const inicio = somarDias(HOJE, -inteiro(20, 60));
      await db.afastamento.create({
        data: {
          empresaId,
          colaboradorId: col.id,
          tipo: feminino ? "LICENCA_MATERNIDADE" : "INSS",
          inicio,
          retornoPrevisto: somarDias(inicio, feminino ? 120 : 60),
          exigeAsoRetorno: true,
          observacao: "Registro fictício do seed.",
        },
      });
      await db.historicoColaborador.create({
        data: { colaboradorId: col.id, data: inicio, tipo: "AFASTAMENTO", descricao: feminino ? "Início da licença-maternidade." : "Afastamento pelo INSS.", usuarioId: analistaId },
      });
    }

    // Readmissão: o desligado da transportadora volta com novo vínculo (mesmo CPF).
    if (desligado && chave === "transportes") {
      const readmissao = somarDias(HOJE, -25);
      {
        await db.colaborador.create({
          data: {
            empresaId,
            matricula: String(matricula++).padStart(4, "0"),
            nome: col.nome,
            cpf: col.cpf,
            rg: col.rg,
            dataNascimento: col.dataNascimento,
            sexo: col.sexo,
            email: col.email,
            telefone: col.telefone,
            endereco: col.endereco,
            pis: col.pis,
            cargo: col.cargo,
            cbo: col.cbo,
            departamento: col.departamento,
            salario: redondo(salario * 1.05),
            dataAdmissao: readmissao,
            jornada: col.jornada,
            jornadaSemanalMin: col.jornadaSemanalMin,
            situacao: "EXPERIENCIA",
            historico: { create: { data: readmissao, tipo: "ADMISSAO", descricao: `Readmissão como ${col.cargo} (vínculo anterior encerrado em ${iso(dataDesligamento!)}).`, usuarioId: analistaId } },
          },
        });
        criados++;
      }
    }
  }
  return criados;
}

async function semearObrigacoes(empresaId: string, chave: Chave) {
  const existentes = await db.obrigacaoConfig.count({ where: { empresaId } });
  if (existentes > 0) return 0;
  const lista = OBRIGACOES_PADRAO.map((o) => ({ ...o, empresaId }));
  if (chave === "transportes") {
    lista.push({ empresaId, tipo: "PERSONALIZADA", descricao: "Contribuição assistencial (SITRO)", regra: "DIA_FIXO", dia: 10, mes: null, ajuste: "POSTERGAR", sabadoDiaUtil: false });
  }
  await db.obrigacaoConfig.createMany({ data: lista });
  return lista.length;
}

async function semearFeriados() {
  const anos = [HOJE.getUTCFullYear(), HOJE.getUTCFullYear() + 1];
  const desejados = anos.flatMap((ano) => [
    ...feriadosNacionais(ano).map((f) => ({ ...f, uf: null as string | null })),
    ...FERIADOS_ESTADUAIS.map((f) => ({ data: utc(ano, f.mes, f.dia), nome: f.nome, uf: f.uf as string | null })),
  ]);

  // NULL não colide em índice único no Postgres: deduplicamos na aplicação.
  const atuais = await db.feriado.findMany({ where: { data: { gte: utc(anos[0], 1, 1), lte: utc(anos[1], 12, 31) } } });
  const chave = (d: Date, uf: string | null) => `${iso(d)}|${uf ?? ""}`;
  const ja = new Set(atuais.map((f) => chave(f.data, f.uf)));
  const novos = desejados.filter((f) => !ja.has(chave(f.data, f.uf)));
  if (novos.length) await db.feriado.createMany({ data: novos });
  return novos.length;
}

async function main() {
  const hashAdmin = await bcrypt.hash(senhaAdmin!, 12);
  const hashTeste = await bcrypt.hash(senhaTeste!, 12);

  const usuarios = {
    admin: await db.usuario.upsert({
      where: { email: "admin@alassessorias.com.br" },
      update: {},
      create: { nome: "Alessandra Lima", email: "admin@alassessorias.com.br", perfil: "ADMIN", senhaHash: hashAdmin },
    }),
    analista1: await db.usuario.upsert({
      where: { email: "carla@alassessorias.com.br" },
      update: {},
      create: { nome: "Carla Mendes", email: "carla@alassessorias.com.br", perfil: "ANALISTA", senhaHash: hashTeste },
    }),
    analista2: await db.usuario.upsert({
      where: { email: "rafael@alassessorias.com.br" },
      update: {},
      create: { nome: "Rafael Souza", email: "rafael@alassessorias.com.br", perfil: "ANALISTA", senhaHash: hashTeste },
    }),
    cliente1: await db.usuario.upsert({
      where: { email: "rh@paodourado.com.br" },
      update: {},
      create: { nome: "Marcos Oliveira", email: "rh@paodourado.com.br", perfil: "CLIENTE", senhaHash: hashTeste },
    }),
    cliente2: await db.usuario.upsert({
      where: { email: "dp@rotasul.com.br" },
      update: {},
      create: { nome: "Juliana Prado", email: "dp@rotasul.com.br", perfil: "CLIENTE", senhaHash: hashTeste },
    }),
  };

  const responsavel: Record<Chave, string> = {
    padaria: usuarios.analista1.id,
    clinica: usuarios.analista1.id,
    transportes: usuarios.analista2.id,
    tech: usuarios.analista2.id,
    mercado: usuarios.analista2.id,
  };

  const empresas = {} as Record<Chave, string>;
  for (const { chave, ...e } of EMPRESAS) {
    const r = await db.empresa.upsert({
      where: { cnpj: e.cnpj },
      update: {},
      create: { ...e, analistaResponsavelId: responsavel[chave] },
    });
    empresas[chave] = r.id;
  }

  const vinculos: [string, string][] = [
    [usuarios.analista1.id, empresas.padaria],
    [usuarios.analista1.id, empresas.clinica],
    [usuarios.analista2.id, empresas.transportes],
    [usuarios.analista2.id, empresas.tech],
    [usuarios.analista2.id, empresas.mercado],
    [usuarios.cliente1.id, empresas.padaria],
    // cliente com mais de uma empresa (grupo econômico fictício)
    [usuarios.cliente2.id, empresas.transportes],
    [usuarios.cliente2.id, empresas.mercado],
  ];
  await db.usuarioEmpresa.createMany({
    data: vinculos.map(([usuarioId, empresaId]) => ({ usuarioId, empresaId })),
    skipDuplicates: true,
  });

  const sf = await db.parametroSalarioFamilia.findUnique({ where: { ano: HOJE.getUTCFullYear() } });
  limiteSalarioFamilia = sf ? Number(sf.limiteRemuneracao) : null;
  if (!sf) console.warn(`Aviso: sem parâmetros de salário-família para ${HOJE.getUTCFullYear()}; nenhum dependente será marcado.`);

  let colaboradores = 0;
  let obrigacoes = 0;
  for (const { chave } of EMPRESAS) {
    colaboradores += await semearColaboradores(empresas[chave], chave, responsavel[chave]);
    obrigacoes += await semearObrigacoes(empresas[chave], chave);
  }
  const feriados = await semearFeriados();

  const totais = await Promise.all([db.colaborador.count(), db.obrigacaoConfig.count(), db.feriado.count()]);
  console.log(
    `Seed concluído. Criados agora: ${colaboradores} colaboradores, ${obrigacoes} obrigações, ${feriados} feriados.\n` +
      `Totais no banco: ${totais[0]} colaboradores, ${totais[1]} obrigações, ${totais[2]} feriados.`,
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
