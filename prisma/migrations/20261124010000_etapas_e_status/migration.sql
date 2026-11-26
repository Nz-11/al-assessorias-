-- ⚠️ PREPARADA, NÃO APLICADA. Aplicar somente com autorização (de preferência após o backup B1):
--    npm run db:migrate
--
-- Somente acrescenta valores a enums existentes. Não altera nem apaga dados.
-- Até ser aplicada, o sistema funciona normalmente; apenas as ações abaixo respondem
-- "aguarda a aplicação da migration" sem gravar nada:
--   • cancelar admissão        (EtapaAdmissao.CANCELADA)
--   • cancelar rescisão        (EtapaRescisao.CANCELADA)
--   • rejeitar solicitação     (StatusSolicitacao.REJEITADA)

ALTER TYPE "EtapaAdmissao" ADD VALUE IF NOT EXISTS 'CANCELADA';
ALTER TYPE "EtapaRescisao" ADD VALUE IF NOT EXISTS 'CANCELADA';
ALTER TYPE "StatusSolicitacao" ADD VALUE IF NOT EXISTS 'REJEITADA';
