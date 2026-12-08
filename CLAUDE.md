# CLAUDE.md — nataliegos

Instrucciones para Claude Code en este proyecto. Se suman a las reglas globales de `~/.claude/CLAUDE.md` (pensar antes de actuar, simplicidad, cambios quirúrgicos, verificar, efectos externos con confirmación, secretos fuera del chat). Si chocan, mandan las de este archivo.

## Proyecto

Coordinación de cumpleaños y regalos conjuntos con privacidad por diseño y sin custodiar dinero. Código abierto (AGPL v3), PWA. La fuente de verdad funcional es [docs/especificacion.md](docs/especificacion.md); este archivo no la duplica. Estado: MVP en andamiaje, sin funcionalidad de la spec todavía.

Alcance del MVP (spec, "Fases"): Identidad, Grupos y membresía, Eventos y RSVP, Regalos y botes (votación de opción; modelos Libre y Cuota igual), cifrado de aportaciones con recuperación de clave, purga automática, avisos por email, i18n es/en. Todo lo de Fase 2 en adelante queda fuera salvo petición expresa.

## Stack

- **Astro 7** (estático; Node ≥22.23.4) + **React 19** para islas interactivas · TypeScript estricto
- **Firebase** (proyecto propio de nataliegos, nunca el de otros proyectos): Hosting, y cuando toque, Auth, Firestore y Cloud Functions programadas para la purga
- **Tests**: Vitest · **CI/CD**: GitHub Actions → Firebase Hosting
- Decisión de stack y alojamiento tomada por Jorge el 2026-12-08: Firebase (Hosting y Cloud Functions) operado por Clica, que asume el coste. Recogido en la spec. Región de datos: Madrid (`europe-southwest1`) para Firestore y Functions. Avisos por email: Brevo. Acceso con Apple fuera del MVP. Cloud Functions exige plan Blaze (facturación aún desactivada, 2026-12-08). Google actúa como encargado de tratamiento: debe constar en el registro de actividades.

## Comandos

```bash
npm run dev       # localhost:4321
npm test          # Vitest una vez
npm run build     # astro check (tipos) + astro build → dist/
npm run preview   # sirve dist/
npm run deploy    # firebase deploy --only hosting
npm run release   # test + build + deploy
```

## Estructura

```
src/
  i18n/        # es.json, en.json (claves planas) + t(); única fuente de texto visible
  layouts/
  pages/
docs/especificacion.md
public/        # manifest.webmanifest, iconos
tests/
.github/workflows/   # ci.yml (PR y main), deploy.yml (main → Firebase)
```

## Reglas del dominio (innegociables, vienen de la spec)

Cualquier cambio que rompa una de estas se detiene y se plantea a Jorge antes de escribir código.

1. **La app no toca dinero.** Solo compromisos de aportación; ninguna pasarela de pago.
2. **Nadie traza quién paga qué.** Aportaciones cifradas en el dispositivo para el gestor; el servidor solo guarda texto cifrado. Un volcado de BD no debe revelar participante↔importe.
3. **Datos mínimos.** Del homenajeado: nombre de pila o alias, día y mes, tramo de edad. Nunca fotos, apellidos ni fecha completa.
4. **Sin terceros de rastreo.** Prohibido SDK de analítica, publicidad o errores que envíe datos personales (incluye Firebase Analytics/GA4: aquí **no** se usa, a diferencia de las landings). Solo SSO y envío de emails.
5. **Emails y teléfonos nunca en respuestas dirigidas a otros usuarios.**
6. **Caducidad por defecto** según la tabla de retención de la spec; la purga deja registro de recuentos, sin contenido.
7. **Logs**: 14 días, sin IP completa ni cuerpos de petición.
8. **Sin contraseñas.** SSO, enlace mágico, passkeys. Edad mínima 14 (configurable por país), sin fecha de nacimiento.

## Convenciones

- **i18n**: ningún texto visible en el código; todo por clave en `src/i18n/*.json`. Añadir una clave exige añadirla en `es` y `en` (el test lo comprueba). Importes en céntimos + código ISO 4217; regiones ISO 3166-2; fechas e importes con `Intl`.
- **CSS**: propiedades lógicas (`margin-inline`, `inline-size`…) por la preparación para RTL.
- **Seguridad**: reglas de Firestore y comprobaciones de rol/exclusión en servidor, nunca solo en cliente. Cada criterio de aceptación de la spec debe acabar con un test que lo cubra.
- **Simplicidad**: nada de Fase 2+ "por adelantar". Sin abstracciones que el MVP no necesite (la fuente de ideas de regalo intercambiable es Fase 3).

## Despliegue

1. `npm test` y `npm run build` deben pasar.
2. Push a `main` → `deploy.yml` despliega a Firebase Hosting (solo si existe la variable `FIREBASE_PROJECT_ID`).
3. Configuración necesaria en GitHub: secret `FIREBASE_SERVICE_ACCOUNT` (JSON de cuenta de servicio con rol *Firebase Hosting Admin*) y variable `FIREBASE_PROJECT_ID`. Los secretos nunca se pegan en el chat ni en el repo.
4. Despliegues, borrados y cambios de permisos son efectos externos: confirmar con Jorge antes de ejecutarlos.

## No tocar sin revisión

- `docs/especificacion.md`: cambios de producto los decide Jorge; si el código y la spec divergen, se señala, no se "arregla" en silencio.
- `firebase.json` (cabeceras de seguridad y caché) y `.github/workflows/`.
- `LICENSE` (AGPL v3).

## Pendientes conocidos

- Proyecto Firebase `nataliegos` (nº 679584785418), Hosting en `nataliegos.web.app` desplegándose por CI. Firestore (default) creado en `europe-southwest1`, modo nativo, con reglas cerradas (`firestore.rules`, aún sin desplegar: la cuenta de CI solo tiene rol de Hosting). App web registrada: `1:679584785418:web:72d88f9e258d04700debf3`.
- Authentication activo (Google y enlace por email) y plan Blaze activo. Reglas de Firestore desplegadas a mano con `firebase deploy --only firestore:rules` (la cuenta de CI solo tiene rol de Hosting): **cada cambio de `firestore.rules` hay que desplegarlo así tras pasar `npm run test:rules`**.
- Acceso activado en producción con `PUBLIC_ENABLE_ACCOUNT=true` (deploy.yml y ci.yml). Política de privacidad publicada en `/privacidad/` y `/en/privacy/` (src/content/privacy.*.md): versión inicial, pendiente de revisión legal.
- Para probar reglas hace falta Java 21: `npm run test:rules` (emulador de Firestore). `npm run test:e2e` lanza un navegador real (Edge en local, Chromium en CI) contra los emuladores de Auth y Firestore y recorre alta, grupos, invitaciones, aprobación y expulsión. Si un emulador queda huérfano ("port taken"), cerrar el proceso java.
- Al cambiar `firestore.rules` o `firestore.indexes.json`: `npm run test:rules` y `npm run test:e2e`, y después `firebase deploy --only firestore:rules,firestore:indexes --project nataliegos`.
- Claves: cerrar sesión conserva la clave en el dispositivo (opción aparte para borrarla en equipos compartidos). Sin código de recuperación se puede "empezar de nuevo" (`resetKeys`): claves nuevas, `keyResetAt` en el perfil; lo cifrado con las claves antiguas se pierde. **Cuando se haga Botes: un bote abierto cuyo gestor tenga `keyResetAt` posterior a la apertura debe cancelarse y los participantes volver a comprometerse.**
- Módulos: Identidad hecho (src/lib/identity.ts, crypto.ts, Account.tsx). Grupos hecho con interfaz (src/components/Groups.tsx, páginas /grupos/ y /en/groups/): crear, invitar con QR y enlace, aprobar, expulsar, roles, salir, archivar. Faltan la purga a los 30 días tras archivar y el relevo si el último admin se va (ambos con Functions), y los hogares con varios tutores (Fase 2).
- Eventos y RSVP hecho (src/lib/events.ts, src/components/Events.tsx; reglas con invitación por persona: quien no tiene invitación, p. ej. el homenajeado en modo sorpresa, no accede ni por URL). Limitación: quien entra al grupo después no se invita solo; el creador usa «Invitar a quien falta» (una Function lo automatizaría). Avisos 7 d / 1 d requieren Functions + Brevo. Regalos y botes hecho (src/lib/pots.ts, src/components/GiftPot.tsx; votación de opción, modelos Libre y Cuota igual, sobres cifrados con sealEnvelope/openEnvelope en crypto.ts, purga al cerrar o cancelar). Límites: el bote no se cierra solo al llegar el plazo ni se cancela solo si el gestor sale del grupo (el gestor o un admin lo cancelan a mano; una Function lo automatizaría); el participante no ve su propio importe tras recargar; cuota igual se calcula con los miembros del grupo (sin el homenajeado), no con los invitados; sin ocultar el total al anfitrión; sin cuota votada, botes paralelos ni prioridad (Fase 2+).
- Service worker y iconos PNG (192/512) para instalabilidad PWA completa; hoy solo manifest + icono SVG (se hace en otro servicio).
- Tramos de importe: definidos USD y GBP (spec); otras monedas se añaden con el método de la spec.
- Política de privacidad (basada en la de Clica más lo de Google como encargado) y registro de actividades de tratamiento, exigidos por la spec.
