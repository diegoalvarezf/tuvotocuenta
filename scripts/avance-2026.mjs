// Noche electoral: lee el avance de resultados del Congreso de la web oficial del Ministerio del Interior
// (resultados.29neleccionesgenerales.es) y lo convierte al formato de congreso-2023.json, por provincia.
// Después se publica con scripts/resultados-2026.mjs, que vuelve a comprobarlo.
//
// Uso: node scripts/avance-2026.mjs <salida.json> [carpeta con catalogo.json y avance.json ya descargados]
// Sin carpeta, descarga los dos ficheros. Con «--guardar <carpeta>» deja además copia de lo descargado.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import resultados2023 from '../src/data/congreso-2023.json' with { type: 'json' };
import escanos2026 from '../src/data/escanos-2026.json' with { type: 'json' };
import candidaturas2026 from '../src/data/candidaturas-2026.json' with { type: 'json' };
import { repartir } from '../src/lib/dhondt.ts';

export const WEB = 'https://resultados.29neleccionesgenerales.es';
const BASE = `${WEB}/backend-difu`;
// España (ámbito), Congreso (elección 2), datos de la noche (1), con el mapa de provincias (nivel 30)
const URL_AVANCE = `${BASE}/scope/data/getScopeData/00000000000000000000000b/1/2/1/1/30`;
const URL_CATALOGO = `${BASE}/nomenclator/getPartidosColorAgrup`;
const CONVOCATORIA = '11-26';

// La misma candidatura con las siglas escritas de otra forma en 2023: solo para la columna «vs. 2023».
// No incluye coaliciones distintas (Frente Amplio no es Sumar; PCPC no es Ahora Canarias-PCPC).
const SIGLAS_2023 = {
  'MUNDO+JUSTO': 'PUM+J',
  'EH BILDU': 'EH Bildu',
  JxCat: 'JxCAT - JUNTS',
  'FRENTE OBRERO': 'FO',
  FIA: 'F.I.A.',
  BNG: 'B.N.G.',
  'TERUEL EXISTE': 'EXISTE',
  'ELAK/PCTE': 'PCTE/ELAK',
};

export function convertir(avance, catalogo) {
  const partidos = catalogo.elecciones.find((e) => e.eleccion === 2)?.convocatoria?.[CONVOCATORIA]?.partidos;
  if (!partidos) throw new Error(`El catálogo no trae las candidaturas del Congreso de ${CONVOCATORIA}`);
  if (avance.scope?.convocatoria !== CONVOCATORIA) throw new Error(`El avance es de la convocatoria ${avance.scope?.convocatoria}, no de ${CONVOCATORIA}`);
  if (avance.mapa?.length !== 52) throw new Error(`El avance trae ${avance.mapa?.length} provincias, no 52`);
  const avisos = [];
  const provincias = resultados2023.map((p23) => {
    const m = avance.mapa.find((x) => x.codigo === p23.id);
    if (!m) throw new Error(`Falta ${p23.nombre} (${p23.id}) en el avance`);
    const e = m.escrutinio;
    if (!e) throw new Error(`${p23.nombre}: sin escrutinio`);
    const escanos = escanos2026.find((x) => x.id === p23.id).escanos;
    if (e.cargos !== escanos) throw new Error(`${p23.nombre}: Interior reparte ${e.cargos} escaños y el Real Decreto dice ${escanos}`);
    const proclamadas = candidaturas2026.provincias.find((x) => x.id === p23.id).candidaturas.length;
    if (e.partidos.length !== proclamadas) avisos.push(`${p23.nombre}: Interior trae ${e.partidos.length} candidaturas y el BOE proclamó ${proclamadas}`);
    const candidaturas = e.partidos
      .map((q) => {
        const c = partidos[q.codigo];
        if (!c) throw new Error(`${p23.nombre}: candidatura ${q.codigo} sin nombre en el catálogo`);
        const antes = [c.siglas, SIGLAS_2023[c.siglas]].find((s) => s && p23.candidaturas.some((k) => k.siglas === s));
        return { siglas: c.siglas, nombre: c.nombre, grupo: c.agrupacion, votos: q.votos.pro, escanos: q.cargos.pro, ...(antes && antes !== c.siglas && { siglas2023: antes }) };
      })
      .sort((a, b) => b.votos - a.votos || a.siglas.localeCompare(b.siglas, 'es'));
    const suma = candidaturas.reduce((s, c) => s + c.votos, 0);
    if (suma !== e.votosPartidos.pro) avisos.push(`${p23.nombre}: las candidaturas suman ${suma} votos e Interior da ${e.votosPartidos.pro}`);
    if (suma + e.votosBlancos.pro !== e.votosValidos.pro) avisos.push(`${p23.nombre}: candidaturas + blancos = ${suma + e.votosBlancos.pro}, válidos ${e.votosValidos.pro}`);
    const repartidos = candidaturas.reduce((s, c) => s + c.escanos, 0);
    if (repartidos !== escanos) avisos.push(`${p23.nombre}: Interior ha asignado ${repartidos} de ${escanos} escaños (escrutado ${e.porcCensoNocheEscrutado.pro} %)`);
    else {
      // El reparto de Interior debe salir de aplicar D'Hondt a sus propios votos
      const calc = repartir(candidaturas.map((c, i) => ({ id: String(i), votos: c.votos })), escanos, e.votosValidos.pro);
      candidaturas.forEach((c, i) => {
        if (calc.get(String(i)) !== c.escanos) avisos.push(`${p23.nombre}, ${c.siglas}: Interior ${c.escanos} escaños, D'Hondt ${calc.get(String(i))}`);
      });
    }
    return { id: p23.id, nombre: p23.nombre, escanos, censo: m.censoNoche, votantes: e.votosTotales.pro, blanco: e.votosBlancos.pro, nulos: e.votosNulos.pro, votosValidos: e.votosValidos.pro, escrutado: e.porcCensoNocheEscrutado.pro, candidaturas };
  });
  // Total nacional: el que da Interior, con las candidaturas agrupadas (PSC, PSdeG… con el PSOE). Se cruza con las provincias.
  const n = avance.scope.escrutinio;
  const total = {
    censo: avance.scope.censoNoche,
    votantes: n.votosTotales.pro,
    blanco: n.votosBlancos.pro,
    nulos: n.votosNulos.pro,
    votosValidos: n.votosValidos.pro,
    // «00» es la fila con que Interior suma el resto de candidaturas: no es una candidatura y no puede tener escaños
    candidaturas: n.partidos
      .filter((q) => {
        if (q.codigo !== '00') return true;
        if (q.cargos.pro > 0) throw new Error('Total nacional: la fila «resto» (00) tiene escaños');
        return false;
      })
      .map((q) => {
        const c = partidos[q.codigo];
        if (!c) throw new Error(`Total nacional: candidatura ${q.codigo} sin nombre en el catálogo`);
        return { siglas: c.siglas, nombre: c.nombre, grupo: q.codigo, votos: q.votos.pro, escanos: q.cargos.pro };
      })
      .sort((a, b) => b.escanos - a.escanos || b.votos - a.votos || a.siglas.localeCompare(b.siglas, 'es')),
  };
  const porGrupo = new Map();
  for (const p of provincias) for (const c of p.candidaturas) porGrupo.set(c.grupo, (porGrupo.get(c.grupo) ?? 0) + c.escanos);
  for (const c of total.candidaturas) {
    if ((porGrupo.get(c.grupo) ?? 0) !== c.escanos) avisos.push(`Total nacional, ${c.siglas}: Interior da ${c.escanos} escaños y las provincias suman ${porGrupo.get(c.grupo) ?? 0}`);
  }
  const sumaTotal = total.candidaturas.reduce((x, c) => x + c.escanos, 0);
  if (sumaTotal !== 350) avisos.push(`Total nacional: ${sumaTotal} escaños asignados de 350`);
  return { provincias, total, avisos, escrutado: n.porcCensoNocheEscrutado.pro, hora: n.fecha.pro };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const g = args.indexOf('--guardar');
  const guardar = g >= 0 ? args.splice(g, 2)[1] : null;
  const [salida, carpeta] = args;
  if (!salida) {
    console.error('Uso: node scripts/avance-2026.mjs <salida.json> [carpeta con catalogo.json y avance.json] [--guardar <carpeta>]');
    process.exit(1);
  }
  const bajar = async (url) => {
    const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (tuvotocuenta; datos abiertos)' }, signal: AbortSignal.timeout(60000) });
    if (!r.ok) throw new Error(`${r.status} al leer ${url}`);
    return r.json();
  };
  const leer = (f) => JSON.parse(readFileSync(join(carpeta, f), 'utf8'));
  const catalogo = carpeta ? leer('catalogo.json') : await bajar(URL_CATALOGO);
  const avance = carpeta ? leer('avance.json') : await bajar(URL_AVANCE);
  if (guardar) {
    mkdirSync(guardar, { recursive: true });
    writeFileSync(join(guardar, 'catalogo.json'), JSON.stringify(catalogo));
    writeFileSync(join(guardar, 'avance.json'), JSON.stringify(avance));
  }
  const r = convertir(avance, catalogo);
  writeFileSync(salida, JSON.stringify({ total: r.total, provincias: r.provincias.map(({ escrutado, ...p }) => p) }, null, 2) + '\n');
  console.log(`Escrutado ${r.escrutado} % del censo (dato de Interior de ${r.hora})`);
  console.log(`Escaños: ${r.total.candidaturas.filter((c) => c.escanos > 0).map((c) => `${c.siglas} ${c.escanos}`).join(', ') || 'aún sin asignar'}`);
  const atrasadas = r.provincias.filter((p) => p.escrutado < r.escrutado - 10).map((p) => `${p.nombre} ${p.escrutado} %`);
  if (atrasadas.length) console.log(`Provincias atrasadas: ${atrasadas.join(', ')}`);
  if (r.avisos.length) console.log(`AVISOS (${r.avisos.length}):\n  ${r.avisos.slice(0, 40).join('\n  ')}`);
  console.log(`→ ${salida}\nSiguiente: node scripts/resultados-2026.mjs ${salida} ${r.escrutado} provisional ${WEB} "Ministerio del Interior, resultados provisionales"`);
}
