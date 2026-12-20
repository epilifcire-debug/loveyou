# Montagens

Web app (PWA) para criar montagens: fogos que viram coração, a foto do casal, os nomes e frases. Toda montagem nasce privada; o dono pode publicar um link, deixar privada de novo ou apagar.

- **Servidor:** Node 22 + Express (`server.js`), que serve a API e as telas (`public/`).
- **Banco:** Postgres `efcsys` no Shard Cloud. O app cria e atualiza o schema `montagens` sozinho ao iniciar (`db/schema.sql`).
- **Fotos:** Cloudflare R2, num bucket privado. A foto é mostrada por um link temporário de 10 minutos.
- **Login:** feito pelo próprio app (senha com bcrypt, sessão em cookie httpOnly). "Esqueci a senha" envia um link por SMTP que vale por 1 hora.
- **Versão:** campo `version` do `package.json`; aparece abaixo de "by: efcsys" e no nome do cache do PWA.

## Variáveis de ambiente
Veja `.env.example`: `APP_URL`, `DATABASE_URL`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`. Em produção, cadastre-as no painel do Shard Cloud; nunca faça commit do `.env`.

## Publicar no Shard Cloud
1. **Cloudflare R2:** crie o bucket `montagens` (privado) e um token de API com permissão de leitura e escrita nesse bucket.
2. **E-mail:** crie uma caixa de e-mail (por exemplo `nao-responda@efcsys.com`) e preencha as variáveis `SMTP_*`.
3. **Shard Cloud:** crie uma Aplicação ligada a este repositório, usando o `Dockerfile`, com 512 MB de RAM. Cadastre as variáveis de ambiente e publique.
4. Confira se `/health` responde `ok`.
5. **Administrador Master:** o usuário `eric` (epilifcire@gmail.com) já é criado pelo `db/schema.sql`, sem senha. Defina a senha pela tela "Esqueci a senha" ou pelo console do app, com `node scripts/definir-senha.js eric`.

## Teste
```
TEST_URL=http://localhost:3999 DATABASE_URL=... npm test
```
O teste precisa do app rodando, com o banco e o R2 (ou um simulador S3 indicado em `R2_ENDPOINT`).

## Nova versão
Para lançar uma versão nova, aumente o `version` no `package.json` (v*.*.*). Quem estiver com o app aberto vê a tela "Nova versão disponível".
