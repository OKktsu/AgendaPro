# Publicação: Render, Vercel, Supabase e Brevo

## Decisões de arquitetura

| Tema               | Agora                                                   | Depois                                                 |
| ------------------ | ------------------------------------------------------- | ------------------------------------------------------ |
| Banco              | Um banco para todas as empresas (`shared`)              | Banco isolado, criado junto com a empresa              |
| API                | Render, imagem do `Dockerfile`                          |                                                        |
| Site               | Vercel, build estático                                  |                                                        |
| PostgreSQL         | Supabase, usado apenas como PostgreSQL                  |                                                        |
| Lembretes          | E-mail pela Brevo, enviados pela própria API            | Dispatcher + worker + Redis, já prontos, em plano pago |
| Preço e alterações | Preço gravado na reserva; histórico de quem mudou o quê |                                                        |

**Por que a API envia os lembretes:** o plano gratuito do Render não oferece worker. Com
`REMINDERS_IN_API=true`, a API consulta o banco a cada minuto e envia os lembretes vencidos, sem
Redis. A reserva do pedido no banco impede que dois processos enviem o mesmo lembrete ao mesmo tempo.

**Por que Brevo:** o Render gratuito bloqueia SMTP, então o envio precisa ser por API HTTPS, e a
Brevo aceita remetente verificado sem domínio próprio. Trocar de provedor afeta somente
`backend/src/queue/reminder-email.ts`.

**Banco por empresa, no futuro:** o modo `dedicated` já separa contas e dados por empresa, mas cada
banco ainda é preparado à mão. Falta criar o banco automaticamente no cadastro. Empresas do banco
compartilhado são copiadas por `backend/src/accounts/migrate-cli.ts`, incluindo reservas, lembretes
e histórico.

## 1. Supabase

1. Crie um projeto na região **East US (North Virginia), us-east-1**, a mesma do Render.
2. **Desative a Data API** do projeto. A aplicação não a usa, e ela poderia expor as tabelas,
   inclusive a de usuários, a quem tivesse a chave pública do projeto.
3. Em **Connect**, copie a conexão **Session pooler** (porta 5432). A conexão direta exige IPv6, e o
   Transaction pooler (6543) não serve para as migrations. Acrescente ao final:

   ```text
   ?sslmode=require&connection_limit=5&connect_timeout=15
   ```

   Use uma senha só com letras e números. Símbolos como `#`, `/` e `?` quebram o endereço, e a API
   para com `invalid port number`. Já `Can't reach database server` também aparece quando a senha
   está errada: confira os logs do pooler no Supabase.

   O serviço publicado usa o papel `agendapro_app`, dono apenas das tabelas da aplicação, em vez do
   `postgres`. Crie-o no **SQL Editor** antes da primeira publicação, trocando a senha:

   ```sql
   create extension if not exists btree_gist with schema extensions;
   create role agendapro_app login password 'TROQUE_ESTA_SENHA';
   grant connect on database postgres to agendapro_app;
   grant usage, create on schema public to agendapro_app;
   grant usage on schema extensions to agendapro_app;
   grant agendapro_app to postgres with inherit true, set true;
   ```

   No pooler, o usuário fica `agendapro_app.ID_DO_PROJETO`.

O projeto gratuito é pausado após cerca de uma semana com pouca atividade no banco.

## 2. Brevo

1. Crie a conta, cadastre o remetente e confirme o código recebido nele.
2. Gere uma **chave de API** (não a senha SMTP).
3. Se a conta restringir a API a IPs autorizados, desative essa restrição: o IP do Render muda.

Limites do plano gratuito: 300 e-mails por dia, somando todas as empresas. Com remetente de e-mail
gratuito (Gmail, por exemplo), a Brevo troca o endereço exibido por um dela, e a mensagem tem mais
chance de cair no spam. Um domínio próprio autenticado resolve os dois pontos.

## 3. Render

1. **New > Blueprint** e selecione este repositório. O `render.yaml` define o serviço.
2. Preencha as variáveis pedidas:

   | Variável           | Valor                                                               |
   | ------------------ | ------------------------------------------------------------------- |
   | `DATABASE_URL`     | Conexão do passo 1                                                  |
   | `CORS_ORIGIN`      | Endereço do site na Vercel, sem barra final (ajuste após o passo 4) |
   | `GOOGLE_CLIENT_ID` | Client ID do Google, ou vazio                                       |
   | `BREVO_API_KEY`    | Chave do passo 2, ou vazio                                          |
   | `EMAIL_FROM`       | Remetente do passo 2, ou vazio                                      |

   `JWT_SECRET` é gerado pelo Render. Sem as duas variáveis de e-mail, a API funciona e os lembretes
   ficam guardados no banco; preencher somente uma impede a API de iniciar.

3. Confira se `https://SEU-SERVICO.onrender.com/health` responde `ok`.

Cada inicialização aplica as migrations pendentes antes de abrir a API. Se uma falhar, a versão
nova não entra no ar.

### Manter a API acordada

O plano gratuito desliga a API após 15 minutos sem acesso. O próximo visitante espera cerca de um
minuto, e **nenhum lembrete sai enquanto ela está desligada**; os que ainda valem são enviados
quando ela volta. Para evitar isso, crie um monitor gratuito (UptimeRobot, cron-job.org) que acesse
`/health` a cada 10 minutos. As 750 horas gratuitas por mês são divididas entre todos os serviços da
conta e cobrem um único sempre ligado: com outros projetos no Render, elas podem acabar antes do fim
do mês.

### IP dos visitantes

O limite de 10 tentativas de login por minuto depende do IP correto. O `render.yaml` usa
`TRUST_PROXY=3`, valor medido no serviço publicado: com 1 aparece um IP interno do Render, com 2 o da
borda, e com 3 o do visitante, mesmo quando ele envia um `X-Forwarded-For` falso. O Render não
documenta esse número. Se ele mudar, acesse `/health` do seu navegador, compare o `remoteAddress` nos
logs com o seu IP público e pare no primeiro valor que mostrar o seu IP: acima dele, o visitante
consegue falsificar o próprio endereço.

### Recuperação de senha

Usa a mesma conta da Brevo, mesmo com `REMINDERS_IN_API=false`. O link do e-mail aponta para o
primeiro endereço de `CORS_ORIGIN`; sem ele ou sem as variáveis de e-mail, "Esqueci minha senha"
avisa que o recurso está indisponível. O link vale por 1 hora e uma única vez, com até 3 e-mails por
hora para cada conta. Trocar a senha não encerra sessões já abertas em outros aparelhos: elas
expiram em até 24 horas.

## 4. Vercel

1. Importe o repositório com **Root Directory** igual a `frontend`. O framework Vite é detectado.
2. Defina `VITE_API_URL` com o endereço da API no Render e, se usar Google,
   `VITE_GOOGLE_CLIENT_ID`. Alterar essas variáveis exige publicar de novo.
3. Copie o endereço final do site para `CORS_ORIGIN` no Render.
4. Para o login com Google, inclua esse endereço nas origens JavaScript autorizadas do Client ID.

## 5. Conferência

Cadastre uma empresa, um serviço, um profissional com expediente e um cliente com um e-mail seu.
Crie uma reserva para menos de 24 horas: o lembrete deve chegar em até dois minutos. No log da API
aparece `Lembrete <id>: sent.`; em falha, a coluna `lastError` de `ReminderOutbox` guarda o motivo.

Saia da conta e use **Esqueci minha senha**: o e-mail deve chegar, e o link deve abrir o seu site na
tela de nova senha.
