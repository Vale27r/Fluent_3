import * as db from './db.js';
import { estado, dia, sumar } from './aprendizaje.js';
import { panelAudio, audioNuevo } from './audio.js';
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const plano = s => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const NIVELES = ['Básico','Intermedio','Avanzado'];
const opciones = (lista, v, vacio) => `<option value="">${vacio}</option>` + lista.map(o => `<option ${o === v ? 'selected' : ''}>${o}</option>`).join('');
const filtro = { q: '', nivel: '', repaso: '', ver: '' };
const REPASOS = { hoy: 'Para hoy o atrasadas', manana: 'Mañana', semana: 'En 2 a 7 días', despues: 'En más de 7 días', sin: 'Sin repaso programado' };
// Las fechas son texto AAAA-MM-DD, así que se pueden comparar directamente.
const EN_REPASO = {
  hoy: r => !!r && r <= dia(), manana: r => r === sumar(dia(), 1),
  semana: r => r > sumar(dia(), 1) && r <= sumar(dia(), 7), despues: r => r > sumar(dia(), 7), sin: r => !r };

export async function lista(vista) {
  const todas = (await db.listar()).sort((a, b) => b.creada - a.creada);
  return { html: `<h1>Colección</h1><a class="boton" href="#frase">Agregar frase</a>` + (todas.length ? `
    <input id="q" type="search" placeholder="Buscar frase o significado" aria-label="Buscar" value="${esc(filtro.q)}">
    <select id="nivel" aria-label="Nivel">${opciones(NIVELES, filtro.nivel, 'Todos los niveles')}</select>
    <select id="repaso" aria-label="Cuándo toca repasar"><option value="">Cualquier repaso</option>${Object.entries(REPASOS).map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select>
    <select id="ver" aria-label="Mostrar"><option value="">Ocultar lista</option><option value="todas">Todas las palabras</option></select>
    <p role="status" id="total"></p><div id="frases"></div>`
    : `<section class="panel"><h2>Tu colección está vacía</h2><p>Agrega una frase en inglés. Lo demás es opcional.</p></section>`),
  activar() {
    if (!todas.length) return;
    const q = s => vista.querySelector(s);
    for (const k in filtro) q('#' + k).value = filtro[k];
    const pintar = e => {
      // “Todas las palabras” quita los demás filtros, y usar otro filtro la desactiva.
      if (e?.target.id === 'ver') { if (e.target.value) for (const k of ['q', 'nivel', 'repaso']) q('#' + k).value = ''; }
      else if (e) q('#ver').value = '';
      for (const k in filtro) filtro[k] = q('#' + k).value;
      const t = plano(filtro.q.trim());
      const pedido = t || filtro.nivel || filtro.repaso || filtro.ver;
      const v = !pedido ? [] : todas.filter(f => (!t || plano(`${f.en} ${f.es}`).includes(t))
        && (!filtro.nivel || f.nivel === filtro.nivel)
        && (!filtro.repaso || EN_REPASO[filtro.repaso](f.proximoRepaso)));
      q('#total').textContent = !pedido ? `Tienes ${todas.length} guardadas. Busca o elige un filtro.` : v.length ? `${v.length} de ${todas.length}` : 'Ninguna frase coincide. Cambia la búsqueda o los filtros.';
      q('#frases').innerHTML = v.map(f => `<a class="panel frase" href="#frase/${f.id}"><h2 lang="en">${esc(f.en)}</h2><p>${esc(f.es)}</p>
        <small>${[estado(f), f.nivel].filter(Boolean).map(esc).join(', ')}</small></a>`).join('');
    };
    for (const k in filtro) q('#' + k).oninput = pintar;
    pintar();
  } };
}

export async function formulario(vista, id) {
  const f = id ? await db.leer(id) : {};
  if (!f) return { html: `<h1>Frase no encontrada</h1><a class="boton" href="#coleccion">Volver</a>` };
  const campo = (k, t) => `<label>${t}<input name="${k}" value="${esc(f[k])}"></label>`;
  const nivelYEnlace = `<label>Nivel<select name="nivel">${opciones(NIVELES, f.nivel, 'Sin definir')}</select></label>
    <label>Enlace<input name="link" inputmode="url" autocapitalize="none" autocomplete="off" placeholder="https://…" value="${esc(f.link)}"></label>`;
  return { html: `<h1>${id ? 'Editar frase' : 'Nueva frase'}</h1><form>
    <label>Frase en inglés<textarea name="en" lang="en" required>${esc(f.en)}</textarea></label>
    ${campo('es', 'Significado en español')}
    ${nivelYEnlace}
    ${id && db.enlace(f.link) ? `<a class="enlace" id="abrir" href="${esc(db.enlace(f.link))}" target="_blank" rel="noopener noreferrer">Abrir enlace ↗</a>` : ''}
    ${id ? '' : '<div id="nuevo"></div>'}
    <p role="alert" id="error"></p><button class="boton">Guardar frase</button></form>
    <a class="enlace" href="#coleccion">Cancelar</a>
    ${id ? '<div id="audio"></div>' : ''}
    ${id ? `<button class="peligro" id="borrar">Eliminar frase</button>` : ''}`,
  activar() {
    if (id) panelAudio(vista.querySelector('#audio'), id);
    const nuevo = id ? null : audioNuevo(vista.querySelector('#nuevo'));
    const form = vista.querySelector('form'), error = vista.querySelector('#error');
    form.onsubmit = async e => {
      e.preventDefault();
      const d = new FormData(form), dato = k => String(d.get(k) ?? '').trim();
      if (!dato('en')) { error.textContent = 'Escribe la frase en inglés.'; return; }
      if (nuevo?.ocupado) { error.textContent = 'Detén la grabación o espera a que cargue el audio.'; return; }
      const link = db.enlace(dato('link'));
      if (link === null) { error.textContent = 'El enlace no es válido. Usa una dirección web, por ejemplo https://ejemplo.com'; return; }
      const boton = form.querySelector('button:not([type])'); boton.disabled = true;
      try {
        const frase = { capas: [], historial: [], proximoRepaso: null, ...f,
          id: f.id ?? crypto.randomUUID(), creada: f.creada ?? Date.now(),
          ...Object.fromEntries(['en','es','nivel'].map(k => [k, dato(k)])),
          link };
        await db.guardarConAudio(frase, nuevo?.audio && { id: `${frase.id}:ref`, fraseId: frase.id, tipo: 'ref', ...nuevo.audio });
        location.hash = 'coleccion';
      } catch { boton.disabled = false; error.textContent = 'No se guardó. Libera espacio e inténtalo de nuevo.'; }
    };
    const b = vista.querySelector('#borrar');
    if (b) b.onclick = async () => {
      if (!b.dataset.seguro) { b.dataset.seguro = 1; b.textContent = 'Confirmar: eliminar para siempre'; return; }
      try { await db.borrar(f.id); location.hash = 'coleccion'; }
      catch { error.textContent = 'No se pudo eliminar. Inténtalo de nuevo.'; }
    };
  } };
}
