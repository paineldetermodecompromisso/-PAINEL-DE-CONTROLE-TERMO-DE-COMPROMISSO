# Painel de Controle — Termo de Compromisso

Migração do ecossistema institucional de controle de termos de compromisso das unidades prisionais do Estado do Maranhão.

## Áreas do sistema
- `/unidades/` — interface operacional das unidades prisionais.
- `/admin/` — Controle Geral, acompanhamento e indicadores.
- `/admin/usuarios/` — gestão de contas, perfis e escopo de acesso.
- `/setup/` — criação única do primeiro superadministrador.

## Arquitetura
- HTML/CSS/JavaScript originais preservados, com adaptador compatível para as chamadas `google.script.run`.
- Vercel para as interfaces estáticas e proxy same-origin das APIs.
- Cloudflare Worker para autenticação, autorização e regras de negócio.
- Cloudflare D1 para dados estruturados.
- GitHub para versionamento e histórico.

## Situação atual
- Banco D1 criado e com as 28 unidades iniciais.
- Worker publicado com binding D1 e rotina programada de recálculo por minuto.
- Telas Admin e Unidades adicionadas, com autenticação e camada de compatibilidade.
- Perfis `unit` e `operator` previstos por unidade; `operator` substitui a antiga senha Master compartilhada.
- Nenhum usuário, termo ou dado pessoal importado.
- Projeto Vercel criado, ainda sem implantação e sem conexão GitHub confirmada. A proteção SSO padrão também precisa ser revisada ou associada a um domínio institucional autorizado antes de liberar acesso externo.

## Segurança
Não reutilizar as senhas compartilhadas nem credenciais antigas do Google Apps Script. O primeiro superadministrador é criado uma única vez em `/setup/`, após configurar o segredo `BOOTSTRAP_TOKEN`. Usuários novos devem alterar a senha provisória no primeiro acesso. Dados sensíveis de cadastro são criptografados com AES-GCM e isolados por unidade.

Antes da publicação e de qualquer importação de dados reais, a SEAP precisa validar a localização do banco, o tratamento de dados pessoais, a retenção, o backup e os controles de acesso. O D1 atual foi provisionado na região reportada como `ENAM` (América do Norte).

## Configuração
Consulte [docs/IMPLEMENTATION.md](docs/IMPLEMENTATION.md) para variáveis de ambiente, segredos, bootstrap, perfis e testes obrigatórios.
