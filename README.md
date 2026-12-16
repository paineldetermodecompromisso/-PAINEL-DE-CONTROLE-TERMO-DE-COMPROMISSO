# Painel de Controle — Termo de Compromisso

Migração do ecossistema institucional de controle de termos de compromisso das unidades prisionais do Estado do Maranhão.

## Aplicações

- **/unidades/** — interface operacional das unidades prisionais.
- **/admin/** — controle geral e supervisão.
- **Cloudflare Worker** — API, autenticação, autorização e regras de negócio.
- **Cloudflare D1** — banco relacional central.
- **Vercel** — entrega das interfaces e proxy same-origin da API.
- **GitHub** — versionamento e histórico de mudanças.

## Segurança

Não são versionadas senhas antigas, tokens, credenciais de planilhas ou segredos. As credenciais legadas dos arquivos Google Apps Script não são reutilizadas. Usuários e senhas deverão ser provisionados no novo sistema, com hashes PBKDF2, sessões seguras e permissões por função/unidade.

Dados pessoais sensíveis da antiga BASE_CADASTRO serão armazenados com criptografia de aplicação. Não importar dados reais até validação institucional de residência, tratamento, retenção, acesso e backup.

## Estado atual

- Esquema inicial D1 criado.
- 28 unidades cadastradas no catálogo inicial.
- Nenhum usuário, termo ou dado pessoal importado.
- Migração da interface e das funções de servidor em andamento.
- Nenhuma publicação de produção autorizada por este repositório.

## Estrutura

- `admin/` — interface de controle geral.
- `unidades/` — interface operacional.
- `shared/` — adaptador de compatibilidade do cliente.
- `api/` — proxy same-origin da API.
- `cloudflare/worker/` — API Worker.
- `database/migrations/` — migrações D1.
- `docs/` — documentação técnica e testes.
