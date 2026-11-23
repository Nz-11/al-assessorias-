-- CreateTable
CREATE TABLE "ParametroSalarioFamilia" (
    "ano" INTEGER NOT NULL,
    "cota" DECIMAL(10,2) NOT NULL,
    "limiteRemuneracao" DECIMAL(12,2) NOT NULL,
    "norma" TEXT,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ParametroSalarioFamilia_pkey" PRIMARY KEY ("ano")
);

-- ───────────── Regras adicionais ─────────────

ALTER TABLE "ParametroSalarioFamilia"
  ADD CONSTRAINT "ParametroSalarioFamilia_valores_check"
  CHECK ("ano" BETWEEN 2000 AND 2100 AND "cota" > 0 AND "limiteRemuneracao" > 0);

-- Valores de 2026 (Portaria Interministerial MPS/MF nº 13/2026). Vai junto com a migration
-- para que qualquer ambiente (inclusive produção) já nasça com o ano corrente.
INSERT INTO "ParametroSalarioFamilia" ("ano", "cota", "limiteRemuneracao", "norma", "atualizadoEm")
VALUES (2026, 67.54, 1980.38, 'Portaria Interministerial MPS/MF nº 13/2026', CURRENT_TIMESTAMP)
ON CONFLICT ("ano") DO NOTHING;
