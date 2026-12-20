-- Montagens: schema próprio dentro do banco Postgres "efcsys" no Shard Cloud.
-- Idempotente: o servidor executa este arquivo a cada inicialização.

create schema if not exists montagens;
set search_path to montagens;

create table if not exists usuarios (
  id            bigint generated always as identity primary key,
  usuario       text not null unique check (usuario ~ '^[a-z0-9._-]{3,30}$'),
  email         text unique check (email is null or email = lower(email)),
  senha_hash    text,                       -- null até a primeira senha ser definida
  papel         text not null default 'usuario' check (papel in ('usuario', 'admin_master')),
  criado_em     timestamptz not null default now()
);

create table if not exists sessoes (
  token_hash    text primary key,           -- sha256 do token do cookie
  usuario_id    bigint not null references usuarios(id) on delete cascade,
  expira_em     timestamptz not null
);
create index if not exists sessoes_usuario_idx on sessoes(usuario_id);

create table if not exists redefinicoes_senha (
  token_hash    text primary key,           -- sha256 do token enviado por e-mail
  usuario_id    bigint not null references usuarios(id) on delete cascade,
  expira_em     timestamptz not null,
  usado_em      timestamptz
);

create table if not exists montagens (
  id            uuid primary key default gen_random_uuid(),
  usuario_id    bigint not null references usuarios(id) on delete cascade,
  nomes         text not null check (length(nomes) between 1 and 60),
  frases        text[] not null default '{}' check (cardinality(frases) <= 3),
  foto          bytea not null,             -- JPEG (até 5 MB), guardada no próprio banco
  publica       boolean not null default false,  -- toda montagem nasce privada
  slug          text unique,                -- gerado na primeira publicação
  criado_em     timestamptz not null default now()
);
create index if not exists montagens_usuario_idx on montagens(usuario_id, criado_em desc);

-- Administrador Master (primeiro admin). Sem senha: defina pelo "Esqueci a senha"
-- ou com: node scripts/definir-senha.js eric
insert into usuarios (usuario, email, papel)
values ('eric', 'epilifcire@gmail.com', 'admin_master')
on conflict (usuario) do update set papel = 'admin_master';
