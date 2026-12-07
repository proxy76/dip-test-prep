// Construiește public/data/q.json din fișierele content/*.md și validează grilele.
// Format în content/*.md:
//   @section <id> | <titlu scurt> | <titlu lung>
//   Q: enunț
//   + variantă corectă
//   - variantă greșită
//   E: explicație
// Rulare: node tools/build.mjs
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const dir = path.join(root, 'content');
const files = fs.readdirSync(dir).filter(f => f.endsWith('.md')).sort();

const sections = [];
const questions = [];
const errors = [];
const seen = new Set();

for (const f of files) {
  const lines = fs.readFileSync(path.join(dir, f), 'utf8').split(/\r?\n/);
  let sec = null, cur = null;
  const flush = (ln) => {
    if (!cur) return;
    const id = `${sec.id}-${String(cur.n).padStart(3, '0')}`;
    const nc = cur.c.length;
    if (cur.o.length !== 4) errors.push(`${f}:${ln} ${id}: ${cur.o.length} variante (trebuie 4)`);
    if (nc < 1 || nc > 3) errors.push(`${f}:${ln} ${id}: ${nc} corecte (trebuie 1-3)`);
    if (!cur.e) errors.push(`${f}:${ln} ${id}: lipsă explicație`);
    const key = cur.q.toLowerCase();
    if (seen.has(key)) errors.push(`${f}:${ln} ${id}: enunț duplicat`);
    seen.add(key);
    questions.push({ id, s: sec.id, q: cur.q, o: cur.o, c: cur.c, e: cur.e });
    cur = null;
  };
  lines.forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith('//')) return;
    if (line.startsWith('@section')) {
      flush(i);
      const [id, short, long] = line.slice(8).split('|').map(s => s.trim());
      sec = { id, t: short, d: long || short, n: 0 };
      sections.push(sec);
      return;
    }
    if (!sec) { errors.push(`${f}:${i + 1} conținut înainte de @section`); return; }
    if (line.startsWith('Q:')) { flush(i); sec.n++; cur = { n: sec.n, q: line.slice(2).trim(), o: [], c: [], e: '' }; return; }
    if (!cur) { errors.push(`${f}:${i + 1} linie în afara unei întrebări: ${line.slice(0, 40)}`); return; }
    if (line.startsWith('+ ') || line.startsWith('- ')) {
      if (line[0] === '+') cur.c.push(cur.o.length);
      cur.o.push(line.slice(2).trim());
    } else if (line.startsWith('E:')) cur.e = line.slice(2).trim();
    else if (cur.e) cur.e += ' ' + line; // continuare explicație
    else errors.push(`${f}:${i + 1} linie necunoscută: ${line.slice(0, 50)}`);
  });
  flush(lines.length);
}

const dist = { 1: 0, 2: 0, 3: 0 };
questions.forEach(q => dist[q.c.length] = (dist[q.c.length] || 0) + 1);

if (errors.length) {
  console.error(errors.join('\n'));
  console.error(`\n${errors.length} erori.`);
  process.exit(1);
}

const out = {
  v: Date.now().toString(36),
  sections: sections.map(s => ({ id: s.id, t: s.t, d: s.d })),
  questions,
};
fs.mkdirSync(path.join(root, 'public', 'data'), { recursive: true });
const json = JSON.stringify(out);
fs.writeFileSync(path.join(root, 'public', 'data', 'q.json'), json);

console.log(sections.map(s => `${s.id.padEnd(8)} ${String(s.n).padStart(3)}  ${s.t}`).join('\n'));
console.log(`\nTotal: ${questions.length} grile | 1 corectă: ${dist[1]} | 2 corecte: ${dist[2]} | 3 corecte: ${dist[3]}`);
console.log(`q.json: ${(json.length / 1024).toFixed(1)} KB`);
