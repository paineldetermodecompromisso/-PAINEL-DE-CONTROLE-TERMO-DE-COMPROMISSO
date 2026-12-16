# Documentação da migração

## Componentes

- `admin/index.html`: painel geral original, com a autenticação administrativa acrescentada antes de carregar os dados.
- `unidades/index.html`: interface original das unidades, com sessão validada no servidor.
- `admin/usuarios/index.html`: administração de usuários, perfis e escopo de unidades.
- `setup/index.html`: bootstrap único do primeiro superadministrador.
- `public/shared/gs-bridge.js`: mantém o contrato antigo `google.script.run.withSuccessHandler().withFailureHandler().metodo(...)`, encaminhando a chamada ao proxy da API.
- `api/compat/[method].js`: proxy same-origin do Vercel para o Worker.
- `api/auth/bootstrap.js`: proxy do primeiro acesso.
- `cloudflare/worker/worker.js`: autenticação, autorização, regras de negócio, operações de termos, transferências, auditoria e acesso ao D1.
- `database/migrations/`: estrutura e evolução do banco D1.

## Perfis e permissões

- `super_admin`: administração global, criação de administradores e supervisores.
- `admin`: administração geral de usuários e registros.
- `director`, `supervisor`, `sme`, `cme`: acesso ao Controle Geral limitado às unidades associadas em `user_unit_access`.
- `unit`: acesso operacional normal restrito à unidade associada à conta.
- `operator`: acesso operacional individual de tipo Master, restrito à unidade associada; substitui a senha Master compartilhada por uma credencial própria por unidade.

O formulário de login das unidades identifica a conta por unidade e senha, seguindo o desenho original. Por isso, há uma conta operacional ativa por unidade. Perfis de supervisão podem ser associados a várias unidades.

## Autenticação

- Senhas PBKDF2 com 310.000 iterações e salt individual.
- Sessão aleatória armazenada apenas como hash no D1.
- Cookie `HttpOnly; Secure; SameSite=Lax`, duração absoluta de 8 horas.
- Troca obrigatória de senha inicial (mínimo 14 caracteres).
- Limitação de tentativas de login.
- As operações são autorizadas no servidor, nunca apenas por ocultação de botões no navegador.

## Dados sensíveis

CPF, RG, TZPR, nome da mãe e nome do pai são serializados em payload e criptografados com AES-GCM antes do armazenamento. A chave `APP_ENCRYPTION_KEY` existe apenas como segredo do Worker. O cadastro é isolado por `(unit_code, matricula)`, pois a antiga BASE_CADASTRO era local a cada planilha de unidade.

## Rotina de status e arquivo operacional

O Worker tem um handler `scheduled` com Cron de um minuto (`*/1 * * * *`). Ele recalcula status com o fuso `America/Fortaleza` e arquiva na visão da unidade registros finalizados, sem removê-los do painel geral.

As datas de retorno seguem as regras originais:
- Falta de contato: 2 dias.
- Falta de equipamento: 15 dias.
- Ausência de sinal: 30 dias.

## Configuração necessária antes de liberar acessos

### Cloudflare Worker > Settings > Variables and Secrets

Configurar como **Secrets**, sem inserir valores no GitHub:
- `VERCEL_PROXY_SECRET`
- `APP_ENCRYPTION_KEY`
- `BOOTSTRAP_TOKEN`

### Vercel > Project Settings > Environment Variables

Configurar:
- `CF_WORKER_URL`: URL workers.dev do Worker.
- `WORKER_PROXY_SECRET`: exatamente o mesmo valor de `VERCEL_PROXY_SECRET`.

A chave de criptografia deve ser armazenada em cofre institucional e ter backup controlado. Se perdida, os payloads pessoais criptografados não poderão ser recuperados.

### Primeiro administrador

Depois de configurar os segredos, abrir `/setup/`, inserir o `BOOTSTRAP_TOKEN` e criar a conta inicial. O endpoint se bloqueia depois da primeira conta.

### Integração GitHub/Vercel

Conectar a conta GitHub à equipe Vercel e vincular o projeto `painel-termo-compromisso` ao repositório privado. Confirmar que o projeto publica a branch `main`. Não publicar uma implantação de produção antes dos testes de autenticação, isolamento de unidades, transferência, cálculo de prazo e documentos.

## Estado atual conhecido

- D1: banco `painel-termo-compromisso`, 28 unidades iniciais.
- Worker: publicado em `painel-termo-api.painel-termo-compromisso.workers.dev`, com binding D1 e Cron de 1 minuto.
- Usuários: nenhum cadastrado.
- Termos: nenhum importado.
- Dados pessoais: nenhum importado.
- Vercel: projeto shell criado, sem deploy; conexão GitHub ainda precisa ser autorizada pela conta.
- Localização de D1 reportada como `ENAM` (América do Norte); não carregar dados reais até validação institucional de residência e tratamento pela SEAP.

## Checklist de testes antes de produção

1. Primeiro superadministrador e login/logout.
2. Troca obrigatória de senha, expiração e invalidação da sessão.
3. Unidade A não consegue consultar ou modificar unidade B.
4. Supervisor só vê as unidades associadas.
5. Inserir/editar/excluir registro e impedir matrícula duplicada por unidade.
6. Conferir cálculo das datas e mudança automática de status.
7. Transferência atômica e histórico de origem/destino.
8. Admin: estatísticas, filtros, radar, calendário, PDF, exclusão autenticada.
9. Unidades: termo HTML/PDF, base cadastral criptografada e controle de inatividade.
10. Auditoria e revisão institucional LGPD/residência/backup.
