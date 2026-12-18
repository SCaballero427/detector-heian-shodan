import test from 'node:test';
import assert from 'node:assert/strict';
import { archivoDeResultado, tituloGrabacion } from '../web/js/nombre_grabacion.js';
import { resumenResultado } from '../web/js/compartir.js';
import { CONFIG } from '../web/js/config.js';

test('se conserva el nombre del archivo al guardar el resultado', () => {
  const resultado = { movimientos: [] };
  assert.equal(resumenResultado({ origen: 'archivo', nombre: 'KAGGLE_01.mp4', resultado }).archivo_origen, 'KAGGLE_01.mp4');
  assert.equal(resumenResultado({ origen: 'camara', nombre: 'otro', resultado }).archivo_origen, null);
});

test('el administrador usa el nombre disponible', () => {
  const archivo = archivoDeResultado({ archivo_origen: '  MAESTRO_01.mp4  ' });
  assert.equal(tituloGrabacion({ id: '123456789', archivo }), 'MAESTRO_01.mp4');
});

test('una grabación antigua sin nombre se distingue por su identificador', () => {
  for (const resultado of [null, {}, { archivo_origen: '' }, { archivo_origen: '  ' }, { archivo_origen: 12 }]) {
    const archivo = archivoDeResultado(resultado);
    assert.equal(archivo, null);
    assert.equal(tituloGrabacion({ id: '123456789', archivo }), 'Grabación 12345678');
  }
});

test('la lista conserva por separado el archivo y el usuario', async () => {
  const datos = [
    { id: '123456789', resultado: { archivo_origen: 'KAGGLE_01.mp4' }, perfiles: { nombre: 'Lote Heian externo' } },
    { id: '987654321', resultado: {}, perfiles: { nombre: 'Lote Heian externo' } },
  ];
  let campos = '';
  const consulta = {
    select(valor) { campos = valor; return this; },
    eq() { return this; },
    order() { return this; },
    limit() { return Promise.resolve({ data: datos, error: null }); },
  };
  const configuracionAnterior = { url: CONFIG.supabaseUrl, clave: CONFIG.supabaseClave };
  const ventanaAnterior = globalThis.window;
  try {
    CONFIG.supabaseUrl = 'https://example.invalid';
    CONFIG.supabaseClave = 'prueba';
    globalThis.window = { supabase: { createClient: () => ({ from: () => consulta }) } };
    const { listaParaEtiquetar } = await import('../web/js/nube.js');
    const lista = await listaParaEtiquetar('heian_shodan');
    assert.match(campos, /resultado/);
    assert.equal(lista[0].archivo, 'KAGGLE_01.mp4');
    assert.equal(lista[0].estudiante, 'Lote Heian externo');
    assert.equal(lista[1].archivo, null);
    assert.equal(tituloGrabacion(lista[1]), 'Grabación 98765432');
  } finally {
    CONFIG.supabaseUrl = configuracionAnterior.url;
    CONFIG.supabaseClave = configuracionAnterior.clave;
    if (ventanaAnterior === undefined) delete globalThis.window;
    else globalThis.window = ventanaAnterior;
  }
});
