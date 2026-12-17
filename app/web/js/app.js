// La app: el arranque. Cada pantalla está en js/pantallas/ y se registra sola al importarse: pone en navegacion.js
// lo que hace al entrar y al salir (entrar['p-...'], salir['p-...']) y los botones de su parte de index.html.
// Por eso aquí se importan todas, aunque de casi ninguna se use nada.
import * as alm from './almacen.js';
import { ir } from './navegacion.js';
// las pantallas, en el orden en que se recorren (cada una registra lo suyo al importarse)
import { elegirRol } from './pantallas/inicio.js';
import './pantallas/camara_vista.js';
import './pantallas/camara_nivel.js';
import './pantallas/camara_marca.js';
import './pantallas/camara_kata.js';
import './pantallas/fin.js';
import { analizarVideo } from './pantallas/analizar.js';
import './pantallas/resultado.js';
import './pantallas/repeticion.js';
import './pantallas/grabaciones.js';
import './pantallas/datos.js';
import './pantallas/sensei_lista.js';
import './pantallas/sensei_calificar.js';
import './pantallas/admin.js';

// ============================================================================ arranque
async function arrancar() {
  alm.pedirAlmacenPersistente();
  const params = new URLSearchParams(location.search);
  ir('p-rol');
  // enlace directo para los senseis: entra como Sensei en Heian Shodan, a la lista de grabaciones por calificar
  if (params.has('sensei')) elegirRol('profesor', 'heian_shodan');
  if (params.has('admin')) ir('p-admin', { reemplazar: true });
  if (params.get('analizar')) analizarVideo(params.get('analizar'), params.get('analizar').split('/').pop());
}
arrancar();
