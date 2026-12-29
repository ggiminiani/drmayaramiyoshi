# Ativar o painel central

## Configurar o projeto

1. Aplique [a migração SQL](supabase/migrations/20261229000100_painel_central.sql) no projeto da clínica. O script cria as tabelas, as funções e o bucket privado `bioimpedancia-laudos` em uma transação.
2. No Supabase Auth, habilite o login por e-mail e senha e desabilite o cadastro público. Defina o **Site URL** como o endereço HTTPS do painel central. Configure o envio de e-mails do Auth antes de usar convites e recuperação de senha.
3. Nos modelos **Invite user** e **Reset password**, use os links abaixo, respectivamente. O formulário do painel valida o token quando a pessoa escolhe a nova senha.

   ```html
   <a href="{{ .SiteURL }}?token_hash={{ .TokenHash }}&amp;type=invite">Definir minha senha</a>
   <a href="{{ .SiteURL }}?token_hash={{ .TokenHash }}&amp;type=recovery">Recuperar minha senha</a>
   ```

4. Gere o arquivo que será publicado no endereço HTTPS configurado. Use apenas a chave **Publishable key**, com prefixo `sb_publishable_`.

   ```powershell
   $env:SUPABASE_URL = 'https://REFERENCIA_DO_PROJETO.supabase.co'
   $env:SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_...'
   node empacotar.mjs --supabase
   ```

   A saída é `Bioimpedancia-Central.html`. A chave publicável identifica o projeto no navegador. O acesso aos registros exige um login e uma associação ativa à clínica.

5. Em **Authentication → Users**, crie ou convide cada usuário autorizado. Vincule o UUID do usuário no Auth ao perfil da clínica no SQL Editor.

   ```sql
   insert into public.bio_members (user_id, display_name, role)
   values ('UUID_DO_USUARIO', 'Nome exibido no prontuário', 'admin');
   ```

   Use `clinician` para a equipe que precisa do acesso clínico sem importar backups. Cada projeto representa uma clínica. As contas ativas da clínica compartilham suas fichas. Para revogar o acesso, coloque `active = false` na associação do usuário. O prontuário guarda o nome do profissional no momento do atendimento.

## Migrar do navegador

1. Abra o painel antigo no mesmo perfil do navegador em que os registros foram criados. Em cada perfil com dados, use **Baixar backup criptografado**. Guarde cada arquivo e a senha usada para abri-lo.
2. Entre no painel central com a conta administradora. Selecione **Importar backup local**, escolha um arquivo, informe a senha antiga e clique em **Conferir backup**. O painel abre a cópia localmente e mostra quantas fichas e PDFs encontrou.
3. Clique em **Importar para a clínica**. O painel envia os registros e PDFs, verifica a integridade dos arquivos e mostra o resultado por ficha. Repetir a importação mantém registros idênticos e pode acrescentar registros ainda ausentes. A importação usa os identificadores originais. Se dois arquivos trouxerem valores divergentes para o mesmo identificador, a ficha fica pendente para conferência. A ficha central existente e os backups de origem ficam disponíveis enquanto a divergência é resolvida.
4. Confira os totais, abra os históricos de avaliações e exames e baixe uma amostra dos PDFs na versão central. Preserve os arquivos legados até concluir a conferência. A opção **Prontuário** da versão central grava novas anamneses e retornos. O backup anterior só inclui dados persistidos no painel local e exclui atendimentos fictícios da demonstração.

## Recuperação em produção

Configure uma rotina de backup do PostgreSQL e uma cópia separada dos arquivos do bucket privado. O backup da base do Supabase cobre os metadados dos arquivos, enquanto o conteúdo de cada PDF precisa de sua própria cópia. Teste a recuperação de ambos em um ambiente separado antes de usar o painel para novos registros clínicos. [Backups do Supabase](https://supabase.com/docs/guides/platform/backups)
