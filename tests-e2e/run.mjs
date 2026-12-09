// Prueba de extremo a extremo: navegador real (Edge) contra los emuladores de Auth y Firestore
// (con las reglas reales). Se ejecuta con `npm run test:e2e`.
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const OUT = 'dist-e2e';
const PROJECT = 'nataliegos';
const EDGE = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].find(existsSync);
// En local usa Edge; en CI (sin Edge) cae al Chromium que instala Playwright.
const EXECUTABLE = process.env.E2E_CHROME ?? EDGE;

// 1. Build con acceso activado y emuladores.
const build = spawnSync('npx', ['astro', 'build', '--outDir', OUT], {
  stdio: 'inherit',
  shell: true,
  env: { ...process.env, PUBLIC_ENABLE_ACCOUNT: 'true', PUBLIC_USE_EMULATORS: 'true' },
});
assert.equal(build.status, 0, 'el build de e2e falló');

// 2. Servidor estático (con URLs limpias).
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };
const server = createServer((req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
  let file = join(OUT, path);
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
  if (!existsSync(file)) {
    res.writeHead(404).end('not found');
    return;
  }
  res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
});
await new Promise((r) => server.listen(4410, '127.0.0.1', r));
const BASE = 'http://127.0.0.1:4410';

const browser = await chromium.launch({ ...(EXECUTABLE ? { executablePath: EXECUTABLE } : {}), headless: true });
const step = (m) => console.log('  ✓ ' + m);

function newPage(ctx) {
  return ctx.newPage().then((page) => {
    page.on('dialog', (d) => d.accept());
    page.on('pageerror', (e) => console.error('pageerror:', e.message));
    page.on('console', (m) => ['error', 'warning'].includes(m.type()) && console.error('console.' + m.type() + ':', m.text()));
    // Los canales largos de Firestore se abortan al navegar: es normal, no un fallo.
    page.on('requestfailed', (r) => r.failure()?.errorText !== 'net::ERR_ABORTED' && console.error('requestfailed:', r.url(), r.failure()?.errorText));
    return page;
  });
}

/** Pide el enlace de acceso y lo abre usando el emulador (sin buzón real). */
async function emailLogin(page, email, path = '/acceso/') {
  await page.goto(BASE + path);
  await page.getByLabel('Tu email').fill(email);
  await page.getByRole('button', { name: 'Enviarme el enlace' }).click();
  await page.getByText('Te hemos enviado un enlace').waitFor();
  const r = await fetch(`http://127.0.0.1:9099/emulator/v1/projects/${PROJECT}/oobCodes`);
  const codes = (await r.json()).oobCodes.filter((c) => c.email === email && c.requestType === 'EMAIL_SIGNIN');
  await page.goto(codes.at(-1).oobLink); // el emulador redirige a la app
}

/** Entra con enlace por email usando el emulador (sin buzón real) y completa el alta. */
async function onboard(ctx, email, alias, { path = '/acceso/' } = {}) {
  const page = await newPage(ctx);
  await emailLogin(page, email, path);

  await page.getByRole('heading', { name: 'Crea tu perfil' }).waitFor();
  await page.getByLabel('Cómo quieres que te vea tu grupo').fill(alias);
  await page.getByLabel(/Declaro tener al menos 14 años/).check();
  await page.getByRole('button', { name: 'Crear perfil' }).click();

  await page.getByRole('heading', { name: 'Guarda tu código de recuperación' }).waitFor();
  const code = (await page.locator('.acc-code').innerText()).trim();
  assert.match(code, /^([0-9A-Z]{4}-){7}[0-9A-Z]{4}$/, 'formato del código de recuperación');
  // Opción de enviarlo por email: mailto a su propia dirección, en español, con el código.
  const mailLink = page.getByRole('link', { name: 'Enviármelo por email' });
  assert.equal(await mailLink.getAttribute('target'), '_blank', 'el mailto se abre en pestaña nueva');
  assert.match((await mailLink.getAttribute('rel')) ?? '', /noopener/, 'sin acceso a la ventana de origen');
  const href = await mailLink.getAttribute('href');
  assert.ok(href.startsWith('mailto:' + encodeURIComponent(email)), 'mailto a su propio email');
  assert.ok(decodeURIComponent(href).includes(code), 'el email lleva el código');
  assert.ok(decodeURIComponent(href).includes('Tu código de recuperación de nataliegos'), 'asunto en español');
  await page.getByText(/Usas las mismas claves en todos tus dispositivos/).waitFor(); // aviso multidispositivo
  const cont = page.getByRole('button', { name: 'Continuar' });
  assert.equal(await cont.isDisabled(), true, 'no se puede continuar sin confirmar que lo ha guardado');
  await page.getByLabel('Lo he guardado en un lugar seguro').check();
  await cont.click();
  await page.getByRole('heading', { name: new RegExp('Hola, ' + alias) }).waitFor();
  return { page, code };
}

let failed = false;
try {
  console.log('Identidad y grupos de extremo a extremo');

  // Marta con el navegador en INGLÉS: la página española debe seguir en español.
  const marta = await browser.newContext({ locale: 'en-US' });
  const { page: pm } = await onboard(marta, 'marta@example.com', 'Marta');
  step('alta con enlace de email; el onboarding sale en español con el navegador en inglés');
  step('código de recuperación: formato, mailto a su email, y no se continúa sin confirmar');

  await pm.getByRole('link', { name: 'Ir a mis grupos' }).click();
  await pm.getByText('Todavía no estás en ningún grupo').waitFor();
  // País: se elige por nombre (no por código ISO), con España primero y seleccionada por defecto.
  const country = pm.getByLabel('País');
  assert.equal((await country.locator('option').first().innerText()).trim(), 'España');
  assert.equal(await country.inputValue(), 'ES');
  assert.equal(await country.locator('option').count(), 249);
  await country.selectOption({ label: 'Portugal' });
  assert.equal(await country.inputValue(), 'PT');
  await country.selectOption('ES');
  await pm.getByLabel('Nombre del grupo').fill('Clase 2.º A');
  await pm.getByRole('button', { name: 'Crear grupo' }).click();
  await pm.getByRole('heading', { name: 'Clase 2.º A' }).waitFor();
  await pm.getByText('Solo hay un administrador').waitFor();
  step('Marta crea el grupo y queda como administradora (aviso de un solo admin)');

  await pm.getByRole('button', { name: /Crear invitación/ }).click();
  await pm.locator('img.acc-qr').waitFor();
  const link = (await pm.locator('.acc-link').innerText()).trim();
  assert.match(link, /\/grupos\/\?c=[A-Za-z0-9_-]{22}$/, 'enlace de invitación con código de 128 bits');
  step('invitación con QR y enlace');

  // Ana solicita entrar.
  const ana = await browser.newContext({ locale: 'es-ES' });
  const { page: pa } = await onboard(ana, 'ana@example.com', 'Ana');
  await pa.goto(link);
  await pa.getByLabel('Tu alias en este grupo').fill('Ana (mamá de Leo)');
  await pa.getByRole('button', { name: 'Enviar solicitud' }).click();
  await pa.getByText('Solicitud enviada').waitFor();
  await pa.goto(BASE + '/grupos/');
  await pa.getByText('Solicitud pendiente de aprobación').waitFor();
  step('Ana solicita entrar y ve su solicitud como pendiente, sin acceso al grupo');

  // Marta aprueba.
  await pm.reload();
  await pm.getByRole('heading', { name: /Solicitudes pendientes/ }).waitFor();
  await pm.getByText('Ana (mamá de Leo)').waitFor();
  await pm.getByRole('button', { name: 'Aprobar' }).click();
  await pm.getByRole('heading', { name: 'Participantes (2)' }).waitFor();
  await pa.reload();
  await pa.getByRole('link', { name: 'Abrir' }).waitFor();
  step('Marta aprueba y Ana ya ve el grupo');

  // ---- Cumpleaños y RSVP.
  const gidEv = new URL(pm.url()).searchParams.get('g');
  const newBirthday = async (name, { surprise = false, linked = null } = {}) => {
    await pm.getByRole('button', { name: 'Crear cumpleaños' }).click();
    await pm.getByLabel('Homenajeado (nombre de pila o alias)').fill(name);
    if (linked) await pm.getByLabel('Tiene cuenta en este grupo').selectOption({ label: linked });
    if (surprise) await pm.getByLabel('Modo').selectOption({ label: 'Sorpresa: el homenajeado no lo ve' });
    await pm.getByLabel('Fecha y hora').fill('2037-06-01T18:00');
    await pm.getByLabel('Lugar').fill('Parque del Retiro');
    await pm.getByRole('button', { name: 'Crear cumpleaños' }).click();
    await pm.getByRole('link', { name: `Cumpleaños de ${name}` }).waitFor();
  };
  // Formulario vacío: avisa de qué falta, marca los obligatorios y no se queda mudo.
  await pm.getByRole('button', { name: 'Crear cumpleaños' }).click();
  await pm.getByText('Los campos con * son obligatorios.').waitFor();
  await pm.getByRole('button', { name: 'Crear cumpleaños' }).click();
  assert.equal(await pm.getByText('Este campo es obligatorio.').count(), 3, 'nombre, fecha y lugar avisan');
  assert.equal(await pm.locator('#ev-name').evaluate((el) => el === document.activeElement), true, 'el foco va al primer campo que falta');
  await pm.getByRole('button', { name: 'Cancelar', exact: true }).click();
  step('crear cumpleaños con campos vacíos: avisa de cuáles faltan y enfoca el primero');
  await newBirthday('Ana', { surprise: true, linked: 'Ana (mamá de Leo)' });
  await pa.goto(BASE + `/grupos/?g=${gidEv}`);
  await pa.getByText('Todavía no hay cumpleaños en este grupo').waitFor();
  const evId = new URL(await pm.getByRole('link', { name: 'Cumpleaños de Ana' }).evaluate((a) => a.href)).searchParams.get('e');
  await pa.goto(BASE + `/grupos/?g=${gidEv}&e=${evId}`);
  await pa.getByText('No tienes acceso a este cumpleaños').waitFor();
  step('modo sorpresa: la homenajeada no lo ve en su lista ni por URL directa');

  await newBirthday('Marta');
  await pa.goto(BASE + `/grupos/?g=${gidEv}`);
  await pa.getByRole('link', { name: 'Cumpleaños de Marta' }).click();
  await pa.getByRole('heading', { name: 'Cumpleaños de Marta' }).waitFor();
  await pa.getByLabel('Personas que vienen (contigo)').fill('2');
  await pa.getByRole('button', { name: 'Guardar respuesta' }).click();
  await pm.getByRole('link', { name: 'Cumpleaños de Marta' }).click();
  await pm.getByText(/Sí: 1 · Quizá: 0 · No: 0 · Sin responder: 1 · Personas: 2/).waitFor().catch(async () => {
    await pm.reload();
    await pm.getByText(/Sí: 1 · Quizá: 0 · No: 0 · Sin responder: 1 · Personas: 2/).waitFor();
  });
  step('RSVP: Ana responde que sí con 2 personas y la creadora ve el recuento');
  const evUrl = pm.url();
  const eidMarta = new URL(evUrl).searchParams.get('e');

  // ---- Regalo y bote: ideas, gestor, votación, aportación cifrada, cierre y purga.
  await pa.reload();
  await pa.getByRole('heading', { name: 'Cumpleaños de Marta' }).waitFor();
  await pa.getByRole('button', { name: 'Proponer una idea' }).click();
  await pa.getByRole('button', { name: 'Añadir idea' }).click();
  await pa.getByText('Este campo es obligatorio.').waitFor();
  await pa.getByText('Escribe un precio válido').waitFor();
  await pa.getByLabel('Qué regalar').fill('Lego');
  await pa.getByLabel('Precio estimado').fill('49,90');
  await pa.getByRole('button', { name: 'Añadir idea' }).click();
  await pa.getByText('Lego').first().waitFor();
  step('proponer una idea: avisa de lo que falta y la idea aparece con su precio');

  await pm.goto(evUrl);
  await pm.getByRole('button', { name: 'Ofrecerme como gestor del bote' }).click();
  await pm.getByLabel('Cómo se aporta').selectOption('equal');
  await pm.getByRole('button', { name: 'Proponer el bote' }).click();
  await pm.getByText('Escribe un objetivo válido').waitFor();
  await pm.getByText('Este campo es obligatorio.').waitFor(); // fecha límite
  await pm.getByLabel(/^Objetivo/).fill('60');
  await pm.getByText('Tocáis a 30,00').waitFor(); // 60 € entre 2 personas: "tocamos a tanto"
  await pm.getByText(/Lo que cuesta el regalo que queréis comprar/).waitFor();
  await pm.getByLabel('Fecha límite para aportar').fill('2037-06-01T18:00');
  await pm.getByRole('button', { name: 'Proponer el bote' }).click();
  await pm.getByText('Gestiona el bote: Marta').waitFor();
  step('Marta se ofrece como gestora (cuota igual, objetivo 60) con avisos de campos vacíos');

  await pa.reload();
  await pa.getByLabel('Votación de la idea de regalo').selectOption({ label: 'Lego' });
  await pa.getByRole('button', { name: 'Votar' }).click();
  await pa.getByText('Ya has votado').waitFor();
  step('Ana vota una idea y queda registrado que ya votó');

  // El plazo de votación es de 48 h: se adelanta con el emulador (token "owner" salta las reglas).
  const gidP = new URL(evUrl).searchParams.get('g');
  const docUrl = `http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents/groups/${gidP}/events/${eidMarta}`;
  const owner = { authorization: 'Bearer owner', 'content-type': 'application/json' };
  const patch = await fetch(`${docUrl}/pot/main?updateMask.fieldPaths=votingEndsAt`, {
    method: 'PATCH', headers: owner,
    body: JSON.stringify({ fields: { votingEndsAt: { timestampValue: new Date(Date.now() - 5000).toISOString() } } }),
  });
  assert.equal(patch.status, 200, 'se adelantó el fin de la votación');

  await pm.reload();
  await pm.getByRole('heading', { name: 'Resultado de la votación' }).waitFor();
  await pm.getByRole('button', { name: 'Abrir el bote con esta idea' }).click();
  await pm.getByText('Idea elegida: Lego').waitFor();
  step('terminada la votación, la gestora ve el resultado y abre el bote con la idea elegida');

  await pa.reload();
  await pa.getByText(/Tu cuota: 30,00/).waitFor(); // 60 € entre 2 personas
  await pa.getByRole('button', { name: 'Comprometerme' }).click();
  await pa.getByText('Te has comprometido').waitFor();
  step('Ana se compromete con su cuota; la aportación se cifra en su dispositivo');

  await pm.reload();
  await pm.getByText('Ana (mamá de Leo) · 30,00').waitFor(); // solo la gestora descifra alias e importe
  const stored = await (await fetch(`${docUrl}/pledges`, { headers: owner })).json();
  assert.equal(stored.documents.length, 1);
  assert.deepEqual(Object.keys(stored.documents[0].fields).sort(), ['sealed', 'status'], 'el servidor solo guarda texto cifrado y estado: ni autor ni importe');
  await pm.getByRole('button', { name: 'Marcar recibida' }).click();
  await pm.getByText('Recibida').first().waitFor();
  await pm.getByRole('button', { name: 'Cerrar el bote' }).click();
  await pm.getByText('Bote cerrado.').waitFor();
  await pm.getByText(/Con menos de 3 aportaciones no se publica el total/).waitFor();
  const after = await (await fetch(`${docUrl}/pledges`, { headers: owner })).json();
  assert.deepEqual(after, {}, 'tras cerrar no queda ningún sobre cifrado');
  step('la gestora descifra, marca recibida y cierra: sin total (menos de 3) y sin sobres en el servidor');

  await pm.goto(BASE + `/grupos/?g=${gidEv}`);

  // Revocar la invitación: el enlace deja de valer.
  await pm.getByRole('button', { name: 'Revocar' }).first().click();
  await pm.getByText('Revocada').waitFor();
  const luis = await browser.newContext({ locale: 'es-ES' });
  const { page: pl } = await onboard(luis, 'luis@example.com', 'Luis');
  await pl.goto(link);
  await pl.getByText('Este código no es válido').waitFor();
  step('invitación revocada: un tercero ya no puede usarla');

  // Un no miembro no accede al grupo por URL directa.
  const gid = new URL(pm.url()).searchParams.get('g');
  await pl.goto(BASE + `/grupos/?g=${gid}`);
  await pl.getByText('No tienes acceso a este grupo').waitFor();
  step('un no miembro no accede al grupo por URL directa');

  // Marta expulsa a Ana.
  await pm.getByRole('button', { name: 'Expulsar' }).click();
  await pm.getByRole('heading', { name: 'Participantes (1)' }).waitFor();
  await pa.goto(BASE + '/grupos/');
  await pa.getByText('Todavía no estás en ningún grupo').waitFor();
  await pa.goto(BASE + `/grupos/?g=${gid}`);
  await pa.getByText('No tienes acceso a este grupo').waitFor();
  step('Ana, expulsada, deja de ver el grupo');

  // Archivar.
  await pm.setViewportSize({ width: 420, height: 1100 });
  await pm.screenshot({ path: 'tests-e2e/out-detalle.png', fullPage: true }); // revisión visual manual
  await pm.getByRole('button', { name: 'Archivar grupo' }).click();
  await pm.getByText('Este grupo está archivado').waitFor();
  assert.equal(await pm.getByRole('button', { name: /Crear invitación/ }).count(), 0, 'sin acciones tras archivar');
  step('grupo archivado: solo lectura');

  // ---- Claves: volver a entrar, dispositivo nuevo, sin código ("empezar de nuevo").
  const pablo = await browser.newContext({ locale: 'es-ES' });
  const { page: pp, code: code1 } = await onboard(pablo, 'pablo@example.com', 'Pablo');

  // Cerrar sesión conserva la clave: al volver a entrar no hace falta el código.
  await pp.getByRole('button', { name: 'Cerrar sesión', exact: true }).click();
  // Esperar a que el cierre de sesión termine: navegar antes lo cortaría a medias (visto en CI).
  await pp.getByRole('heading', { name: 'Accede a nataliegos' }).waitFor();
  await emailLogin(pp, 'pablo@example.com');
  await pp.getByRole('heading', { name: 'Hola, Pablo' }).waitFor();
  step('cerrar sesión conserva la clave: al volver a entrar no pide el código');

  // Cerrar sesión borrando las claves (ordenador compartido): al volver sí lo pide.
  await pp.getByRole('button', { name: 'Cerrar sesión y borrar las claves de este dispositivo' }).click();
  await pp.getByRole('heading', { name: 'Accede a nataliegos' }).waitFor();
  await emailLogin(pp, 'pablo@example.com');
  await pp.getByRole('heading', { name: 'Este dispositivo no tiene tus claves' }).waitFor();
  step('cerrar sesión borrando las claves: al volver pide el código de recuperación');

  // Dispositivo nuevo y código incorrecto.
  await pp.getByLabel('Código de recuperación').fill('AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA');
  await pp.getByRole('button', { name: 'Restaurar claves' }).click();
  await pp.getByText('Ese código no es correcto').waitFor();
  // Con el código correcto sí se restaura.
  await pp.getByLabel('Código de recuperación').fill(code1.toLowerCase());
  await pp.getByRole('button', { name: 'Restaurar claves' }).click();
  await pp.getByRole('heading', { name: 'Hola, Pablo' }).waitFor();
  step('un código incorrecto se rechaza y el correcto restaura las claves');

  // Segundo dispositivo a la vez: mismo código, misma clave; los dos funcionan.
  const pabloB = await browser.newContext({ locale: 'es-ES' });
  const pb = await newPage(pabloB);
  await emailLogin(pb, 'pablo@example.com');
  await pb.getByText(/Es el mismo para todos tus dispositivos/).waitFor(); // explicado en la pantalla de restaurar
  await pb.getByLabel('Código de recuperación').fill(code1);
  await pb.getByRole('button', { name: 'Restaurar claves' }).click();
  await pb.getByRole('heading', { name: 'Hola, Pablo' }).waitFor();
  await pp.reload();
  await pp.getByRole('heading', { name: 'Hola, Pablo' }).waitFor();
  step('dos dispositivos a la vez con el mismo código y la misma clave');

  // Dispositivo nuevo SIN código: empezar de nuevo, con aviso de las implicaciones.
  const pablo2 = await browser.newContext({ locale: 'es-ES' });
  const p2 = await newPage(pablo2);
  await emailLogin(p2, 'pablo@example.com');
  await p2.getByRole('heading', { name: 'Este dispositivo no tiene tus claves' }).waitFor();
  await p2.getByRole('button', { name: 'No tengo mi código' }).click();
  await p2.getByRole('heading', { name: 'Empezar de nuevo con tus claves' }).waitFor();
  await p2.getByText(/dejará de poder abrirse/).waitFor();
  await p2.getByText(/volver a comprometerse/).waitFor();
  const start = p2.getByRole('button', { name: 'Empezar de nuevo' });
  assert.equal(await start.isDisabled(), true, 'no se puede empezar de nuevo sin aceptar las implicaciones');
  await p2.getByRole('button', { name: 'Volver' }).click(); // se puede cancelar
  await p2.getByRole('heading', { name: 'Este dispositivo no tiene tus claves' }).waitFor();
  await p2.getByRole('button', { name: 'No tengo mi código' }).click();
  await p2.getByLabel(/Entiendo que no podré recuperar/).check();
  await start.click();
  await p2.getByRole('heading', { name: 'Guarda tu código de recuperación' }).waitFor();
  const code2 = (await p2.locator('.acc-code').innerText()).trim();
  assert.notEqual(code2, code1, 'el código nuevo es distinto');
  await p2.getByLabel('Lo he guardado en un lugar seguro').check();
  await p2.getByRole('button', { name: 'Continuar' }).click();
  await p2.getByRole('heading', { name: 'Hola, Pablo' }).waitFor();
  step('sin código: aviso de implicaciones, confirmación obligatoria, cancelable y código nuevo');

  // Los otros dispositivos que tenían las claves antiguas lo detectan y piden el código nuevo.
  for (const dev of [pp, pb]) {
    await dev.reload();
    await dev.getByText('Tus claves se renovaron desde otro dispositivo').waitFor();
    await dev.getByRole('heading', { name: 'Este dispositivo no tiene tus claves' }).waitFor();
  }
  step('los otros dispositivos detectan que las claves se renovaron y piden el código nuevo');

  // Tras empezar de nuevo, el código antiguo ya no sirve y el nuevo sí (otro dispositivo).
  const pablo3 = await browser.newContext({ locale: 'es-ES' });
  const p3 = await newPage(pablo3);
  await emailLogin(p3, 'pablo@example.com');
  await p3.getByLabel('Código de recuperación').fill(code1);
  await p3.getByRole('button', { name: 'Restaurar claves' }).click();
  await p3.getByText('Ese código no es correcto').waitFor();
  await p3.getByLabel('Código de recuperación').fill(code2);
  await p3.getByRole('button', { name: 'Restaurar claves' }).click();
  await p3.getByRole('heading', { name: 'Hola, Pablo' }).waitFor();
  step('tras empezar de nuevo: el código antiguo deja de servir y el nuevo restaura');

  // La versión inglesa sale en inglés aunque el navegador esté en español.
  const en = await browser.newContext({ locale: 'es-ES' });
  const pe = await en.newPage();
  await pe.goto(BASE + '/en/access/');
  await pe.getByRole('heading', { name: 'Sign in to nataliegos' }).waitFor();
  step('la versión inglesa sale en inglés con el navegador en español');

  console.log('\nTodo correcto.');
} catch (e) {
  failed = true;
  console.error('\nFALLO:', e);
} finally {
  await browser.close();
  server.close();
}
process.exit(failed ? 1 : 0);
