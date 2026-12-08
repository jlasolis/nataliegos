# nataliegos

Regalos de cumpleaños en grupo, sin dramas y con privacidad por diseño.

## Qué es

Organizar un regalo de cumpleaños en grupo siempre es un marrón: chats interminables, botes en efectivo y alguien que acaba pagando de más. nataliegos es una aplicación de código abierto que lo resuelve para cualquier grupo y cualquier edad. Sirve igual para la clase de la guardería, la oficina o la familia, y también para organizar una sorpresa a alguien que ni siquiera usa la aplicación.

Los participantes proponen ideas de regalo, votan cuál se compra y deciden entre ellos cómo se aporta: lo que quiera cada uno, a partes iguales o una cantidad votada. Nadie, ni siquiera quien opera el servidor, puede saber quién ha puesto qué. La aplicación no toca el dinero, no rastrea, no tiene anuncios y borra los datos cuando pasa el cumpleaños.

## Principios

- **No custodia dinero.** Registra compromisos de aportación; el pago se hace fuera (Bizum, transferencia o efectivo).
- **Nadie puede trazar quién paga qué.** Las aportaciones se cifran en el dispositivo para el gestor del bote y se borran al cerrarlo.
- **Datos mínimos.** Del homenajeado solo se guardan su nombre de pila o un alias, el día y mes del cumpleaños y el tramo de edad.
- **Grupos invisibles.** Solo se entra por invitación y con la aprobación de un administrador.
- **Caducidad por defecto.** Eventos y botes se purgan tras el cumpleaños.
- **Analítica solo agregada.** Sin identificadores, con umbrales mínimos y panel público.

## Funcionalidades

- Grupos de cualquier tipo: aula, trabajo, amigos, familia, equipo.
- Eventos en modo anfitrión (lo organiza el homenajeado o su entorno) o en modo sorpresa (el homenajeado no ve nada).
- Varias opciones de regalo, propuestas por el anfitrión o por los participantes.
- Reparto por votación, botes paralelos o por prioridad.
- Modelos de aportación decididos por los participantes: libre, cuota igual, cuota votada, cantidad sugerida y techo por persona.
- Acceso con Google, Apple, enlace mágico o passkey. Sin contraseñas.
- Aplicación web instalable (PWA), preparada para cualquier idioma y moneda.

## Estado

En diseño. La especificación funcional completa está en [docs/especificacion.md](docs/especificacion.md).

| Fase | Contenido |
| --- | --- |
| MVP | Identidad, grupos, eventos, botes con votación y modelos Libre y Cuota igual, cifrado de aportaciones, purga automática, español e inglés |
| Fase 2 | Resto de modelos de aportación y de reparto, avisos push, invitados externos, analítica agregada |
| Fase 3 | Firma ciega para votos, privacidad diferencial, catálogos externos de regalos, más idiomas |
| Fase 4 (prevista) | Instancias con marca propia y catálogo de regalos patrocinado, solo bajo demanda |

## Para empresas

El núcleo es gratuito y no se monetiza. El diseño deja previstas dos vías para empresas que quieran usar nataliegos:

- **Instancia con marca propia:** logotipo, colores, dominio y catálogo de regalos precargado, con alojamiento y mantenimiento incluidos. Pensada para departamentos de recursos humanos, cadenas de guarderías y colegios, jugueterías y librerías.
- **Catálogo de regalos patrocinado:** sugerencias de comercios dentro de la lista de ideas, siempre marcadas como tales y basadas solo en el contexto del evento, nunca en el perfil de nadie.

Ninguna de las dos vías da acceso a datos de participantes, aportaciones ni votos. Los detalles están en la sección de sostenibilidad de la [especificación](docs/especificacion.md).

## Contribuir

Las contribuciones son bienvenidas. Antes de proponer un cambio, revisa los principios de la especificación: cualquier funcionalidad que los rompa queda fuera del proyecto. Las traducciones se gestionarán como archivos en el repositorio.

## Licencia

nataliegos se distribuye bajo la licencia [GNU Affero General Public License v3.0](LICENSE). Si ofreces una versión modificada como servicio, tienes que publicar su código fuente.

Para usar nataliegos en una versión propia sin publicar los cambios, existe la opción de una licencia comercial.
