# loveyou

Web app (PWA) para criar montagens: fogos que viram coração, de 1 a 5 fotos do casal formadas pelas faíscas, os nomes, frases e uma música MP3 opcional (tenta tocar sozinha; se o navegador bloquear, começa no primeiro toque na tela). Toda montagem nasce privada; o dono pode publicar um link, deixar privada de novo ou apagar.

- **Servidor:** Node 26 + Express (`server.js`), que serve a API e as telas (`public/`).
- **Banco:** Postgres `efcsys` no Shard Cloud. O app cria e atualiza o schema `loveyou` sozinho ao iniciar (`db/schema.sql`).
- **Fotos:** guardadas no próprio Postgres (coluna `bytea`), como no sistema PCD. Sem serviço extra.
- **Login:** feito pelo próprio app (senha com bcrypt, sessão em cookie httpOnly). "Esqueci a senha" envia um link por SMTP que vale por 1 hora.
- **Versão:** campo `version` do `package.json`; aparece abaixo de "by: efcsys" e no nome do cache do PWA.

## Variáveis de ambiente
Veja `.env.example`: `APP_URL`, `DATABASE_URL`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`. Em produção, cadastre-as no painel do Shard Cloud; nunca faça commit do `.env`.

## Publicar no Shard Cloud
1. **E-mail:** crie uma caixa de e-mail (por exemplo `nao-responda@efcsys.com`) e preencha as variáveis `SMTP_*`.
2. **Shard Cloud:** crie uma Aplicação ligada a este repositório, usando o `Dockerfile`, com 512 MB de RAM. Cadastre as variáveis de ambiente e publique.
3. Confira se `/health` responde `ok`.
4. **Administrador Master:** o usuário `eric` (epilifcire@gmail.com) já é criado pelo `db/schema.sql`, sem senha. Defina a senha pela tela "Esqueci a senha" ou pelo console do app, com `node scripts/definir-senha.js eric`.

## Teste
```
TEST_URL=http://localhost:3999 DATABASE_URL=... npm test
```
O teste precisa do app rodando, com o banco.

## Nova versão
Para lançar uma versão nova, aumente o `version` no `package.json` (v*.*.*). Quem estiver com o app aberto vê a tela "Nova versão disponível".
