// Avisos a la hora elegida y a las 23:45. No suenan con la app en pantalla ni si ya se cumplió la meta del día.
// Sin servidor dependen de que la app siga en segundo plano; para el resto está Google Calendar.
import * as db from './db.js';
import { dia } from './aprendizaje.js';
import { leer, delDia, sinMas, FALTAN } from './motivacion.js';
export const ULTIMA = '23:45';
const dos = n => String(n).padStart(2, '0');
const texto = (h, salvada) => h !== ULTIMA ? 'Es tu hora de practicar.'
  : `Quedan 15 minutos para terminar el día. ${salvada ? 'Tu racha está a salvo, solo te falta la meta.' : 'Practica y cuida tu racha.'}`;

export function calendario(hora) {
  const [h, m] = hora.split(':').map(Number), f = dia().replaceAll('-', ''), fin = h * 60 + m + 10;
  const fechas = `${f}T${dos(h)}${dos(m)}00/${f}T${fin > 1439 ? '235900' : `${dos(Math.floor(fin / 60))}${dos(fin % 60)}00`}`;
  return 'https://calendar.google.com/calendar/render?' + new URLSearchParams({ action: 'TEMPLATE', text: 'Practicar en FLUENT', details: texto(hora), dates: fechas, recur: 'RRULE:FREQ=DAILY' });
}

async function cumplida() {
  const meta = await db.leerAjuste('meta') ?? '5', p = delDia(await leer());
  return meta[0] === 'f' ? p.ids.length >= +meta.slice(1) : Math.floor(p.seg / 60) >= +meta;
}

let ocupado = false;
async function revisar() {
  if (ocupado || globalThis.Notification?.permission !== 'granted') return;
  ocupado = true;
  try {
    const hora = await db.leerAjuste('recordatorio');
    if (!hora) return;
    const d = new Date(), ahora = d.getHours() * 60 + d.getMinutes();
    for (const h of new Set([hora, ULTIMA])) {
      const [hh, mm] = h.split(':').map(Number), pasado = ahora - (hh * 60 + mm), clave = `${dia()} ${h}`;
      const enviados = await db.leerAjuste('avisados') ?? [];
      if (pasado < 0 || pasado > 10 || enviados.includes(clave)) continue;
      if (document.visibilityState !== 'visible' && !await cumplida()) {
        const sw = await navigator.serviceWorker.ready;
        // Sin frases por practicar, en lugar del recordatorio se pide agregar más (una vez al día).
        if (!sinMas(delDia(await leer()), await db.leerAjuste('meta') ?? '5', await db.listar()))
          await sw.showNotification('FLUENT', { body: texto(h, (await leer()).ultimo === dia()), icon: 'icon-192.png', tag: h });
        else if (!enviados.includes(`${dia()} agregar`)) {
          await sw.showNotification('FLUENT', { body: FALTAN, icon: 'icon-192.png', tag: 'agregar' });
          enviados.push(`${dia()} agregar`);
        }
      }
      await db.guardarAjuste('avisados', [...enviados, clave].slice(-4));
    }
  } catch (e) { console.warn('recordatorio', e); }
  finally { ocupado = false; }
}
export function iniciar() {
  revisar();
  setInterval(revisar, 20000);
  document.addEventListener('visibilitychange', revisar);
}

export async function panelRecordatorios(caja) {
  const hora = await db.leerAjuste('recordatorio') ?? '';
  const enlace = (h, t) => `<a class="enlace secundario" target="_blank" rel="noopener noreferrer" href="${calendario(h).replaceAll('&', '&amp;')}">${t}</a>`;
  caja.innerHTML = `<section class="panel"><h2>Recordatorios</h2><label>Hora de tu recordatorio<input type="time" id="hora" value="${hora}"></label>
    <p>También habrá un aviso a las 11:45 p. m.</p><button class="boton" id="activar">Guardar y activar</button><p role="status" id="estado"></p>
    ${hora ? `<p>Para que suene con la app cerrada, guarda estos eventos en tu calendario. El calendario avisa aunque ya hayas cumplido tu meta.</p>${enlace(hora, `Añadir las ${hora} al calendario`)}${enlace(ULTIMA, 'Añadir las 23:45 al calendario')}` : ''}</section>`;
  caja.querySelector('#activar').onclick = async () => {
    const nueva = caja.querySelector('#hora').value, estado = caja.querySelector('#estado');
    if (!nueva) { estado.textContent = 'Elige una hora.'; return; }
    await db.guardarAjuste('recordatorio', nueva);
    const permiso = globalThis.Notification ? await Notification.requestPermission() : 'denied';
    await panelRecordatorios(caja);
    caja.querySelector('#estado').textContent = permiso === 'granted' ? 'Recordatorio guardado y notificaciones activadas.' : 'Hora guardada, pero las notificaciones no están permitidas. Usa el calendario.';
    revisar();
  };
}
