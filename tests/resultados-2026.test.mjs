// Si ya hay resultados del 29 de noviembre, deben cuadrar con los escaños del Real Decreto y con D'Hondt
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import escanos2026 from '../src/data/escanos-2026.json' with { type: 'json' };
import { repartir } from '../src/lib/dhondt.ts';

const ruta = new URL('../src/data/congreso-2026.json', import.meta.url);
const hay = existsSync(ruta);

test('resultados de 2026 coherentes con el Real Decreto y la ley D\'Hondt', { skip: !hay && 'aún no hay resultados de 2026' }, () => {
  const r = JSON.parse(readFileSync(ruta, 'utf8'));
  assert.equal(r.provincias.length, 52);
  assert.equal(r.provincias.reduce((s, p) => s + p.escanos, 0), 350);
  for (const p of r.provincias) {
    assert.equal(p.escanos, escanos2026.find((e) => e.id === p.id).escanos, p.nombre);
    // Los escaños oficiales pueden diferir del reparto con votos provisionales solo en los cambios declarados
    const cambios = (r.escanosOficiales?.cambios ?? []).filter((x) => x.provincia === p.id);
    for (const x of cambios) for (const s of [x.de, x.a]) assert.ok(p.candidaturas.some((c) => c.siglas === s), `${p.nombre}: ${s}`);
    const ajuste = (s) => cambios.filter((x) => x.a === s).length - cambios.filter((x) => x.de === s).length;
    const calc = repartir(p.candidaturas.map((c, i) => ({ id: String(i), votos: c.votos })), p.escanos, p.votosValidos);
    p.candidaturas.forEach((c, i) => assert.equal(calc.get(String(i)) + ajuste(c.siglas), c.escanos, `${p.nombre}, ${c.siglas}`));
  }
  // El total nacional, si está, reparte los 350 y coincide con la suma de las provincias por partido
  if (r.total) {
    assert.equal(r.total.candidaturas.reduce((s, c) => s + c.escanos, 0), 350);
    const porGrupo = new Map();
    for (const p of r.provincias) for (const c of p.candidaturas) porGrupo.set(c.grupo, (porGrupo.get(c.grupo) ?? 0) + c.escanos);
    for (const c of r.total.candidaturas) assert.equal(c.escanos, porGrupo.get(c.grupo) ?? 0, `total nacional, ${c.siglas}`);
  }
});

test('los avances de participación del 29N son coherentes: 52 provincias y porcentajes posibles', () => {
  const p = JSON.parse(readFileSync(new URL('../src/data/participacion-2026.json', import.meta.url), 'utf8'));
  assert.match(p.fuente.url, /^https:\/\//);
  assert.ok(p.avances.length >= 1 && p.avances.length <= 2);
  assert.equal(p.provincias.length, 52);
  for (const a of [...p.avances, ...p.provincias.flatMap((x) => x.avances)]) {
    assert.match(a.hora, /^(14|18):00$/);
    assert.ok(a.participacion > 0 && a.participacion < 100, `${a.hora}: ${a.participacion}`);
    assert.ok(a.mesas > 0 && a.mesas <= 100);
  }
  // La participación de las 18:00 no puede ser menor que la de las 14:00
  for (const x of [p, ...p.provincias]) if (x.avances.length === 2) assert.ok(x.avances[1].participacion >= x.avances[0].participacion);
});
