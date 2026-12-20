// Define a senha de um usuário pelo terminal (ex.: primeira senha do Administrador Master).
// Uso no console do app no Shard Cloud: node scripts/definir-senha.js eric
import pg from 'pg';
import bcrypt from 'bcryptjs';
import { createInterface } from 'node:readline/promises';

const usuario = process.argv[2];
if (!usuario) { console.error('Uso: node scripts/definir-senha.js <usuario>'); process.exit(1); }
const rl = createInterface({ input: process.stdin, output: process.stdout });
const senha = await rl.question('Nova senha: ');
const senha2 = await rl.question('Repita a senha: ');
rl.close();
if (senha.length < 8 || senha !== senha2) { console.error('A senha precisa ter 8+ caracteres e as duas precisam ser iguais.'); process.exit(1); }
const db = new pg.Client({ connectionString: process.env.DATABASE_URL, options: '-c search_path=montagens' });
await db.connect();
const { rowCount } = await db.query('update usuarios set senha_hash = $1 where usuario = $2', [await bcrypt.hash(senha, 12), usuario.toLowerCase()]);
await db.end();
console.log(rowCount ? 'Senha definida.' : 'Usuário não encontrado.');
