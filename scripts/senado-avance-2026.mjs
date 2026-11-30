// Resultado provisional del Senado del 29 de noviembre: lo lee de la web oficial del Ministerio del Interior
// (resultados.29neleccionesgenerales.es) y lo guarda con el formato de senado-2023.json en src/data/senado-resultados-2026.json.
// Comprueba las 60 circunscripciones, los senadores de cada una, que cada candidato está entre los proclamados en el BOE
// y que los elegidos que marca Interior son los más votados (art. 166.1.b de la ley electoral).
//
// Uso: node scripts/senado-avance-2026.mjs [provisional|definitivo]

import { writeFileSync } from 'node:fs';
import senado2026 from '../src/data/senado-2026.json' with { type: 'json' };

export const WEB = 'https://resultados.29neleccionesgenerales.es';
const BASE = `${WEB}/backend-difu`;
const CONVOCATORIA = '11-26';
// España, Senado (elección 3), datos de la noche, con el mapa de provincias (nivel 30)
const URL_ESPANA = `${BASE}/scope/data/getScopeData/00000000000000000000000b/1/3/1/1/30`;
// En Baleares y Canarias se elige por islas: cada una es un ámbito propio (identificadores del nomenclátor de Interior)
const ISLAS = {
  '07': { Mallorca: '000000000000000000001c02', Menorca: '000000000000000000001c66', Eivissa: '000000000000000000001cca', Formentera: '000000000000000000001d2e' },
  35: { 'Gran Canaria': '000000000000000000008962', Lanzarote: '0000000000000000000089c6', Fuerteventura: '000000000000000000008a2a' },
  38: { Tenerife: '000000000000000000009646', 'La Palma': '0000000000000000000096aa', 'La Gomera': '00000000000000000000970e', 'El Hierro': '000000000000000000009772' },
};
const urlIsla = (id) => `${BASE}/scope/data/getScopeData/${id}/1/3/1/1/90`;

const plano = (t) => t.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/\([^)]*\)/g, ' ').replace(/[^a-zñ]+/g, ' ').trim();

// Un ámbito de Interior (provincia o isla) → circunscripción con sus candidatos ordenados por votos
export function circunscripcion(ambito, proclamada, partidos, etiqueta) {
  const e = ambito.escrutinio;
  if (e.cargos !== proclamada.escanos) throw new Error(`${etiqueta}: Interior da ${e.cargos} senadores y el BOE ${proclamada.escanos}`);
  const candidatos = [];
  for (const p of e.partidos) {
    // Fila «resto» de Interior: sin candidatos ni elegidos
    if (p.codigo === '00' && !p.candidatos?.length && !p.cargos.pro) continue;
    const siglas = partidos[p.codigo]?.siglas;
    if (!siglas) throw new Error(`${etiqueta}: candidatura ${p.codigo} sin siglas en el catálogo`);
    for (const k of p.candidatos ?? []) {
      candidatos.push({ nombre: [k.nombre, k.apellido1, k.apellido2].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim(), siglas, votos: k.votos.pro, elegido: k.cargo === true });
    }
  }
  candidatos.sort((a, b) => b.votos - a.votos || a.nombre.localeCompare(b.nombre, 'es'));
  const avisos = [];
  // Los mismos candidatos que proclamó el BOE
  const boe = proclamada.candidaturas.flatMap((k) => k.candidatos);
  if (candidatos.length !== boe.length) throw new Error(`${etiqueta}: ${candidatos.length} candidatos en Interior y ${boe.length} en el BOE`);
  const nombresBoe = new Set(boe.map(plano));
  for (const c of candidatos) if (!nombresBoe.has(plano(c.nombre))) avisos.push(`${etiqueta}: «${c.nombre}» no coincide letra a letra con ningún nombre del BOE`);
  // Los elegidos son los más votados
  const elegidos = candidatos.filter((c) => c.elegido);
  if (elegidos.length !== proclamada.escanos) throw new Error(`${etiqueta}: ${elegidos.length} elegidos para ${proclamada.escanos} puestos`);
  if (candidatos.slice(0, proclamada.escanos).some((c) => !c.elegido)) throw new Error(`${etiqueta}: los elegidos no son los más votados`);
  const ultimo = candidatos[proclamada.escanos - 1];
  const primeroFuera = candidatos[proclamada.escanos];
  if (primeroFuera && primeroFuera.votos === ultimo.votos) avisos.push(`${etiqueta}: empate a votos entre el último elegido y el primero que queda fuera`);
  return {
    circ: {
      isla: proclamada.isla,
      escanos: proclamada.escanos,
      censo: ambito.censoNoche,
      votantes: e.votosTotales.pro,
      blanco: e.votosBlancos.pro,
      nulos: e.votosNulos.pro,
      escrutado: e.porcCensoNocheEscrutado.pro,
      candidatos,
    },
    avisos,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const estado = process.argv[2] ?? 'provisional';
  if (!['provisional', 'definitivo'].includes(estado)) throw new Error('Uso: node scripts/senado-avance-2026.mjs [provisional|definitivo]');
  const bajar = async (url) => {
    const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (tuvotocuenta; datos abiertos)' }, signal: AbortSignal.timeout(60000) });
    if (!r.ok) throw new Error(`${url}: ${r.status}`);
    return r.json();
  };
  const catalogo = await bajar(`${BASE}/nomenclator/getPartidosColorAgrup`);
  const partidos = catalogo.elecciones.find((e) => e.eleccion === 3)?.convocatoria?.[CONVOCATORIA]?.partidos;
  if (!partidos) throw new Error(`El catálogo no trae las candidaturas del Senado de ${CONVOCATORIA}`);
  const espana = await bajar(URL_ESPANA);
  if (espana.scope?.convocatoria !== CONVOCATORIA) throw new Error(`El avance es de la convocatoria ${espana.scope?.convocatoria}`);
  if (espana.mapa?.length !== 52) throw new Error(`El avance trae ${espana.mapa?.length} provincias, no 52`);

  const avisos = [];
  const provincias = [];
  for (const p of senado2026.provincias) {
    const circunscripciones = [];
    for (const proclamada of p.circunscripciones) {
      let ambito;
      if (proclamada.isla) {
        const id = ISLAS[p.id]?.[proclamada.isla];
        if (!id) throw new Error(`Isla sin identificador: ${proclamada.isla}`);
        ambito = (await bajar(urlIsla(id))).scope;
        if (plano(ambito.nombre) !== plano(proclamada.isla)) throw new Error(`Se pidió ${proclamada.isla} y Interior devuelve ${ambito.nombre}`);
      } else {
        ambito = espana.mapa.find((x) => x.codigo === p.id);
        if (!ambito) throw new Error(`Falta la provincia ${p.id}`);
      }
      const r = circunscripcion(ambito, proclamada, partidos, `${p.id} ${proclamada.isla ?? ambito.nombre}`);
      circunscripciones.push(r.circ);
      avisos.push(...r.avisos);
    }
    provincias.push({ id: p.id, circunscripciones });
  }
  const circs = provincias.flatMap((p) => p.circunscripciones);
  const elegidos = circs.flatMap((c) => c.candidatos.filter((k) => k.elegido));
  if (circs.length !== 60) throw new Error(`${circs.length} circunscripciones, no 60`);
  if (elegidos.length !== espana.scope.escrutinio.cargos) throw new Error(`${elegidos.length} elegidos y Interior da ${espana.scope.escrutinio.cargos}`);
  // El total por candidatura que da Interior para España coincide con la suma de las circunscripciones
  const porSiglas = new Map();
  for (const k of elegidos) porSiglas.set(k.siglas, (porSiglas.get(k.siglas) ?? 0) + 1);
  for (const p of espana.scope.escrutinio.partidos.filter((x) => x.cargos.pro > 0)) {
    const agrupadas = Object.entries(partidos).filter(([, v]) => String(v.agrupacion ?? '') === String(p.codigo) || false).map(([, v]) => v.siglas);
    const siglas = new Set([partidos[p.codigo]?.siglas, ...agrupadas]);
    const suma = [...porSiglas].filter(([s]) => siglas.has(s)).reduce((t, [, n]) => t + n, 0);
    if (suma !== p.cargos.pro) avisos.push(`Total nacional de ${partidos[p.codigo]?.siglas}: Interior ${p.cargos.pro}, suma de circunscripciones ${suma}`);
  }

  const escrutado = espana.scope.escrutinio.porcCensoNocheEscrutado.pro;
  const salida = {
    escrutado,
    provisional: estado === 'provisional',
    actualizado: espana.scope.escrutinio.fecha.pro,
    // Total por candidatura tal como lo agrupa Interior para toda España
    total: espana.scope.escrutinio.partidos
      .filter((x) => x.cargos.pro > 0)
      .map((x) => ({ siglas: partidos[x.codigo].siglas, senadores: x.cargos.pro }))
      .sort((a, b) => b.senadores - a.senadores),
    fuente: { nombre: `Ministerio del Interior, resultados ${estado === 'provisional' ? 'provisionales' : 'definitivos'}`, url: WEB },
    provincias,
  };
  writeFileSync(new URL('../src/data/senado-resultados-2026.json', import.meta.url), JSON.stringify(salida, null, 1) + '\n');
  console.log(`Senado: ${circs.length} circunscripciones, ${elegidos.length} elegidos, escrutado ${escrutado} % (${estado})`);
  console.log([...porSiglas].sort((a, b) => b[1] - a[1]).map(([s, n]) => `${s} ${n}`).join(', '));
  const atrasadas = circs.filter((c) => c.escrutado < 99).map((c) => `${c.isla ?? c.candidatos[0].nombre} ${c.escrutado} %`);
  if (atrasadas.length) console.log(`Por debajo del 99 %: ${atrasadas.length} circunscripciones (mínimo ${Math.min(...circs.map((c) => c.escrutado))} %)`);
  if (avisos.length) console.log(`AVISOS (${avisos.length}):\n- ${avisos.join('\n- ')}`);
}
