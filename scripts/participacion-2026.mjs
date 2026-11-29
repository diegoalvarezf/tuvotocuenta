// Jornada electoral: avances de participación (14:00 y 18:00) de la web oficial de resultados del Ministerio del Interior,
// nacional y por provincia, con el dato de 2023 a la misma hora que da la propia fuente.
//
// Uso: node scripts/participacion-2026.mjs

import { writeFileSync } from 'node:fs';
import resultados2023 from '../src/data/congreso-2023.json' with { type: 'json' };
import { WEB } from './avance-2026.mjs';

// España, Congreso (elección 2), datos del día (0), con el mapa de provincias (nivel 30)
const url = `${WEB}/backend-difu/scope/data/getScopeData/00000000000000000000000b/1/2/0/1/30`;
const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (tuvotocuenta; datos abiertos)' }, signal: AbortSignal.timeout(60000) });
if (!r.ok) throw new Error(`${r.status} al leer ${url}`);
const datos = await r.json();
if (datos.scope?.convocatoria !== '11-26') throw new Error(`Convocatoria inesperada: ${datos.scope?.convocatoria}`);
if (datos.mapa?.length !== 52) throw new Error(`Vienen ${datos.mapa?.length} provincias, no 52`);

// Solo los avances ya publicados (con mesas comunicadas)
const avances = (a) =>
  a.avances.avances
    .filter((x) => x.porcentajeMesas.pro > 0)
    .map((x) => {
      const antes = x.avancesAnt?.find((y) => y.convocatoria === '07-23');
      if (!(x.participacion.pro > 0 && x.participacion.pro < 100)) throw new Error(`Participación imposible a las ${x.hora}: ${x.participacion.pro}`);
      return { hora: x.hora, participacion: x.participacion.pro, mesas: x.porcentajeMesas.pro, ...(antes && { participacion2023: antes.participacion.pro }) };
    });

const nacional = avances(datos.scope);
if (nacional.length === 0) throw new Error('Interior aún no ha publicado ningún avance de participación');
const salida = {
  actualizado: new Date().toISOString(),
  fuente: { nombre: 'Ministerio del Interior, avances de participación', url: WEB },
  avances: nacional,
  provincias: resultados2023.map((p) => {
    const m = datos.mapa.find((x) => x.codigo === p.id);
    if (!m) throw new Error(`Falta ${p.nombre}`);
    return { id: p.id, avances: avances(m) };
  }),
};
writeFileSync('src/data/participacion-2026.json', JSON.stringify(salida, null, 2) + '\n');
for (const a of nacional) console.log(`${a.hora}: ${a.participacion} % (${a.participacion2023} % en 2023), con el ${a.mesas} % de las mesas`);
console.log('→ src/data/participacion-2026.json');
