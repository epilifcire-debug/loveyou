// Gera e guarda no banco o vídeo de uma montagem: node video/gerar.mjs <id da montagem>
// Roda num processo separado do servidor (ver pedirVideo em server.js).
import pg from 'pg';
import { renderizar } from './renderizar.mjs';

const id = process.argv[2];
const db = new pg.Client({ connectionString: process.env.DATABASE_URL, options: '-c search_path=loveyou' });
await db.connect();
try {
  const { rows } = await db.query('select nomes, frases, cardinality(fotos) as total, musica from montagens where id = $1', [id]);
  if (!rows[0]) throw new Error('montagem não existe');
  const fotos = [];
  for (let n = 1; n <= rows[0].total; n++) fotos.push((await db.query('select fotos[$2::int] as f from montagens where id = $1', [id, n])).rows[0].f);
  const inicio = Date.now();
  const video = await renderizar({ nomes: rows[0].nomes, frases: rows[0].frases, fotos, musica: rows[0].musica });
  // Só guarda se ninguém trocou a música enquanto o vídeo era feito (aí outro vídeo já foi pedido).
  const musicaAgora = (await db.query('select md5(musica) as m from montagens where id = $1', [id])).rows[0]?.m ?? null;
  const musicaUsada = rows[0].musica ? (await db.query('select md5($1::bytea) as m', [rows[0].musica])).rows[0].m : null;
  if (musicaAgora === musicaUsada) {
    await db.query("update montagens set video = $2, video_estado = 'pronto' where id = $1", [id, video]);
    console.log(`loveyou: vídeo da montagem ${id} pronto (${(video.length / 1e6).toFixed(1)} MB, ${Math.round((Date.now() - inicio) / 1000)} s)`);
  }
} catch (e) {
  console.error(`loveyou: falhou o vídeo da montagem ${id}:`, e);
  await db.query("update montagens set video_estado = 'erro' where id = $1", [id]).catch(() => {});
  process.exitCode = 1;
} finally {
  await db.end();
}
