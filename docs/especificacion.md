# nataliegos: especificación funcional v1

Versión 1, diciembre de 2026.

## Visión, alcance y principios

nataliegos coordina cumpleaños y regalos conjuntos en cualquier grupo de personas, con privacidad por diseño y sin custodiar dinero. Es un proyecto de código abierto, sin publicidad, sin rastreo y sin modelo de negocio en el núcleo.

**Alcance:** invitaciones y confirmación de asistencia, listas de ideas de regalo, votación de opciones y botes de aportación voluntaria. Sirve para cualquier edad, tipo de grupo, centro y ciudad.

**Fuera de alcance:** cobros y pagos dentro de la app, chat libre entre miembros, fotos y perfiles públicos.

### Principios no negociables

1. **La app no toca el dinero.** Registra compromisos de aportación. El pago se hace fuera (Bizum, transferencia o efectivo) y el gestor confirma la recepción. Así se evita el régimen de entidades de pago (PSD2).
2. **Nadie puede trazar quién paga qué.** Ni el grupo, ni el anfitrión, ni el operador del servidor. Solo el gestor del bote, en su dispositivo y mientras el bote está abierto.
3. **Datos mínimos.** De cada homenajeado se guardan solo su nombre de pila o un alias, el día y mes del cumpleaños y el tramo de edad. Nunca fotos ni la fecha de nacimiento completa.
4. **Grupos invisibles.** No hay buscador ni directorio público. A un grupo solo se entra por invitación y con la aprobación de un administrador.
5. **Contacto oculto.** Los emails y teléfonos no se muestran nunca a otros miembros.
6. **Caducidad por defecto.** Los datos de eventos y botes se purgan tras el cumpleaños. Los grupos se archivan al terminar su periodo.
7. **Analítica solo agregada.** Se mide por cierre de bote, con dimensiones gruesas y umbrales mínimos, sin identificadores.
8. **Transparencia.** Código abierto, esquema de métricas publicado y panel público de agregados.
9. **Extensible sin romper la privacidad.** La fuente de ideas de regalo es intercambiable. Un catálogo de tienda podría alimentarla sin acceder a datos de los participantes.

## Glosario y roles

Los roles se asignan por grupo y por evento: una misma persona puede ser administradora de un grupo, participante en un evento y gestora del bote en otro.

| Término | Definición |
| --- | --- |
| Grupo | Conjunto de participantes con un tipo: aula, trabajo, amigos, familia, equipo u otro. Tiene un periodo de vigencia. |
| Participante | Persona u hogar miembro de un grupo. Un hogar puede tener varios tutores con cuenta. |
| Homenajeado | Persona que cumple años. Puede tener cuenta o no, y puede ser menor. |
| Evento | Celebración de un cumpleaños, con fecha, lugar e invitados. |
| Opción de regalo | Idea concreta de regalo con categoría, precio estimado y enlace opcional. |
| Bote | Recaudación ligada a un evento, con modelo de aportación, objetivo, plazo y regla de sobrante. |
| Aportación | Compromiso de una cantidad por parte de un participante. |
| Centro | Etiqueta opcional del grupo (nombre y ciudad), sin verificar. |

| Rol | Ámbito | Quién lo ocupa | Qué hace |
| --- | --- | --- | --- |
| Administrador de grupo | Grupo | Creador del grupo y quienes él designe (mínimo 2 recomendado) | Aprueba altas, expulsa, archiva el grupo |
| Participante | Grupo | Cualquier miembro aprobado | Ve eventos, confirma asistencia, propone y vota opciones, aporta |
| Anfitrión | Evento | Homenajeado o su entorno (modo anfitrión) o quien crea el evento (modo sorpresa) | Crea el evento, gestiona invitados y lista de deseos |
| Gestor del bote | Bote | Un participante que no es anfitrión ni homenajeado | Propone modelo, confirma pagos, cierra el bote y compra |
| Invitado externo | Evento | Persona sin cuenta, con enlace de un solo uso | Solo confirma asistencia |
| Homenajeado | Evento | La persona que cumple años | En modo anfitrión, puede ser anfitrión si tiene 14 años o más; en modo sorpresa, queda excluido |

## Modelo de dominio

La jerarquía es Grupo > Participante > Evento > Opción de regalo y Bote > Aportación. Ninguna entidad guarda datos de contacto visibles para otros, y ninguna relaciona en claro un participante con un importe.

| Entidad | Campos principales | Relaciones | Notas de privacidad |
| --- | --- | --- | --- |
| Usuario | id, proveedor SSO, email (privado), nombre visible, tramo de edad declarado (14 o más) | Pertenece a uno o varios participantes | El email nunca se expone a otros usuarios |
| Grupo | id, nombre, tipo, centro (opcional), región, idioma, moneda, periodo de vigencia, estado | Tiene administradores y participantes | No es indexable ni buscable |
| Participante | id, grupo, alias visible ("Familia de Lucía", "Marta"), tipo (persona u hogar), estado (pendiente, aprobado, expulsado) | Agrupa uno o varios usuarios | El alias lo elige el propio participante |
| Homenajeado | id, nombre de pila o alias, día y mes, tramo de edad, es menor, tiene cuenta | Puede estar ligado a un participante | Sin foto, sin apellidos, sin año |
| Evento | id, grupo, homenajeado, modo (anfitrión o sorpresa), fecha, hora, lugar, lista de exclusión, estado | Tiene invitaciones, opciones y bote | En modo sorpresa, el homenajeado está en la lista de exclusión |
| Invitación | id, evento, participante o enlace externo, respuesta, número de asistentes | Pertenece a un evento | El enlace externo es de un solo uso y caduca |
| Opción de regalo | id, evento, título, categoría, precio estimado, enlace, origen (participante, anfitrión, catálogo, patrocinada), reservada | Recibe votos y aportaciones | El anfitrión solo ve si está reservada |
| Bote | id, evento, gestor, modelo de aportación, mecanismo de reparto, objetivo, techo, plazo, regla de sobrante, total publicado, estado | Tiene aportaciones y votos | El total lo publica el gestor |
| Aportación | id, bote, opción (en botes paralelos), sobre cifrado, estado (comprometida o confirmada) | Pertenece a un bote | Participante e importe van cifrados para el gestor |
| Voto | id, ámbito (modelo, cuota u opción), valor | Pertenece a un bote o evento | Anónimo: sin participante en claro, con control de voto único |

## Módulo Identidad

El acceso es solo con SSO o sin contraseña, y la cuenta exige la edad mínima de consentimiento digital del país (14 años en España).

**Requisitos**

- Inicio de sesión con Google (OIDC). Apple queda fuera del MVP, porque exige cuenta de Apple Developer, y pasa a la Fase 2.
- Alternativas: enlace mágico por email y passkeys. Nunca contraseñas.
- Declaración de edad mínima al registrarse: 14 años en España (LOPDGDD, art. 7), configurable por país. Sin fecha de nacimiento.
- Cada usuario genera en su dispositivo un par de claves para el cifrado de aportaciones. La clave privada nunca sale del dispositivo en claro. Para recuperarla tras perder el dispositivo, se guarda en el servidor una copia cifrada con una clave derivada de la passkey del usuario (extensión PRF de WebAuthn), que se sincroniza con su cuenta de Google o Apple. Como alternativa, una frase de recuperación que solo conoce el usuario.
- Nombre visible por grupo: un usuario puede llamarse distinto en cada grupo.
- Borrado de cuenta en un paso, con efecto en todos los grupos.

**Criterios de aceptación**

- [ ] Un usuario puede registrarse con Google o enlace mágico (y con Apple, desde la Fase 2) sin crear contraseña.
- [ ] Un usuario que declara una edad inferior a la mínima de su país no puede completar el registro.
- [ ] El email de un usuario no aparece en ninguna respuesta de la API dirigida a otro usuario.
- [ ] Al borrar la cuenta, sus participaciones quedan anonimizadas y sus claves revocadas en menos de 24 horas.
- [ ] Un usuario que pierde su dispositivo recupera su clave privada en uno nuevo con su passkey o su frase de recuperación, y el servidor nunca la ve en claro.

## Módulo Grupos y membresía

Un grupo solo crece por invitación y aprobación de un administrador; no existe forma de encontrarlo desde fuera.

**Requisitos**

- Crear grupo con nombre, tipo, región, idioma, moneda, centro opcional y periodo de vigencia (por defecto, un curso escolar o un año).
- Invitar mediante QR o enlace con código que caduca (por defecto, 7 días) y que el administrador puede revocar.
- Quien usa el código envía una solicitud con su alias. Un administrador la aprueba o la rechaza.
- Recomendar al menos 2 administradores. Si el último administrador sale, el grupo propone al participante más antiguo.
- Un participante puede ser un hogar: el primer tutor invita a los demás tutores del hogar sin pasar por aprobación.
- Expulsar a un participante elimina su acceso a eventos futuros y a botes abiertos.
- Archivar el grupo al final de su periodo: queda en solo lectura 30 días y después se purga.

**Criterios de aceptación**

- [ ] Un código caducado o revocado no permite enviar solicitudes.
- [ ] Una solicitud pendiente no da acceso a ningún evento ni opción de regalo.
- [ ] No existe ningún endpoint que liste grupos sin pertenencia previa.
- [ ] Un participante expulsado deja de ver el grupo en su siguiente petición.
- [ ] 30 días después del archivo no queda ningún dato del grupo salvo los agregados de analítica.

## Módulo Eventos y RSVP

Cada evento se crea en modo anfitrión o en modo sorpresa, y ese modo decide quién ve qué.

| Aspecto | Modo anfitrión | Modo sorpresa |
| --- | --- | --- |
| Quién lo crea | El homenajeado (con edad mínima) o su entorno | Cualquier participante, para un tercero |
| Homenajeado en la app | Puede estar y ser anfitrión | Puede no estar; si está, queda excluido |
| Lista de deseos | La publica el anfitrión | No hay; proponen los participantes |
| Lo que ve el anfitrión | Asistencia, opciones reservadas, total del bote (con 3 o más aportaciones), regalo final | Todo lo del evento salvo aportaciones individuales |
| Lo que ve el homenajeado | Igual que el anfitrión | Nada |

**Requisitos**

- Campos: homenajeado, fecha, hora, lugar (texto libre), invitados, mensaje opcional.
- Invitados: todo el grupo por defecto, con opción de elegir un subconjunto. Si se elige subconjunto, la app avisa de que los no invitados no verán el evento.
- Lista de exclusión: en modo sorpresa incluye al homenajeado y a los usuarios de su hogar. Los excluidos no ven el evento, no reciben avisos y no cuentan en ningún contador.
- Invitados externos: enlace de un solo uso que caduca el día del evento. Solo permite responder y dar un alias.
- Respuesta de asistencia: sí, no o quizá, con número de asistentes.
- Recordatorios configurables: 7 días y 1 día antes.

**Criterios de aceptación**

- [ ] En modo sorpresa, ninguna petición de un usuario excluido devuelve el evento, sus opciones ni su bote.
- [ ] Un participante no invitado no puede acceder al evento por URL directa.
- [ ] Un invitado externo no puede ver la lista de asistentes ni las opciones de regalo.
- [ ] Un menor sin la edad mínima nunca aparece como anfitrión.

## Módulo Regalos y botes

Los participantes deciden cómo se aporta y a qué opción va el dinero; el anfitrión no interviene y el servidor no puede leer ninguna aportación individual.

### Opciones de regalo

- Las proponen el anfitrión (lista de deseos, modo anfitrión) y cualquier participante (ambos modos).
- Cada opción lleva título, categoría de la lista cerrada, precio estimado y enlace opcional.
- La fuente de opciones es un módulo intercambiable: hoy entrada manual, en el futuro un catálogo externo.
- En modo anfitrión, una opción de la lista de deseos se marca como reservada cuando un bote la elige. El anfitrión ve la marca, nunca quién ni cuánto.

### Mecanismo de reparto entre opciones

| Mecanismo | Funcionamiento | Cuándo conviene |
| --- | --- | --- |
| Votación (por defecto) | Cada participante vota una opción; la más votada se lleva el bote entero | Grupos pequeños y medianos |
| Botes paralelos | Cada opción tiene objetivo propio y cada participante elige a cuál aporta | Grupos grandes o gustos divididos |
| Por prioridad | Un único bote financia la opción 1; el excedente pasa a la 2, y así sucesivamente | Lista de deseos ordenada por el anfitrión |

En botes paralelos, la regla para las opciones que no alcanzan su objetivo se fija al abrir: se suman a la más financiada o se devuelve el dinero.

### Modelos de aportación

| Modelo | Regla | Lo que ve el grupo |
| --- | --- | --- |
| Libre | Cada uno aporta lo que quiere, con objetivo opcional | Total y número de aportaciones |
| Cuota igual | Precio dividido entre participantes; se recalcula si se suma alguien | Cuota y número de aportaciones |
| Cuota votada | Cada uno propone una cantidad anónima; gana la mediana (mínimo 3 votos) | Cuota resultante y número de aportaciones |
| Sugerida y libre | Se vota una cantidad orientativa; cada uno aporta más o menos | Cantidad sugerida, total y número |
| Techo (complemento) | Se vota un máximo por persona, combinable con cualquier modelo | El techo |

El gestor propone un modelo al abrir el bote. Los participantes lo confirman o votan otro en 48 horas. Sin votos, se aplica Libre.

### Ciclo de vida del bote

1. **Propuesto:** un participante que no es anfitrión ni homenajeado se ofrece como gestor y fija objetivo, plazo y regla de sobrante.
2. **Votación de modelo:** 48 horas para confirmar o cambiar el modelo y, si aplica, votar cuota u opción.
3. **Abierto:** los participantes se comprometen con un importe. Pagan fuera de la app.
4. **Confirmación:** el gestor marca cada aportación como recibida en su dispositivo.
5. **Cerrado:** al llegar el plazo o el objetivo. El gestor publica el total y la opción comprada.
6. **Purgado:** se borran los sobres cifrados y los votos. Queda el total y el registro de analítica.

Si el gestor abandona el grupo antes del cierre, el bote se cancela y los participantes reciben aviso para comprometerse de nuevo con otro gestor.

### Cifrado de aportaciones

- Al comprometerse, el dispositivo del participante cifra el sobre (alias, importe, opción) con la clave pública del gestor.
- El servidor guarda solo el texto cifrado y su estado. No puede calcular totales.
- El dispositivo del gestor descifra, calcula el total y lo publica firmado.
- El total se muestra al grupo solo a partir de 3 aportaciones.

### Votos anónimos

- MVP: el servidor registra que un participante ya ha votado en una tabla separada, y guarda el valor sin identificador. Los resultados se publican solo al cerrar la votación, para evitar correlaciones por tiempo.
- Fase 3: tokens de voto con firma ciega, de modo que ni siquiera el servidor pueda relacionar voto y votante.

**Criterios de aceptación**

- [ ] Un volcado completo de la base de datos no permite saber qué participante aportó qué importe.
- [ ] El anfitrión y el homenajeado no pueden ser gestores del bote de su evento.
- [ ] Con menos de 3 aportaciones, ninguna vista del grupo muestra el total.
- [ ] La cuota votada es la mediana de los votos y no se publica con menos de 3 votos.
- [ ] Tras el cierre, no queda ningún sobre cifrado ni voto individual.
- [ ] La regla de sobrante está fijada antes de la primera aportación y no se puede cambiar después.

## Módulo Notificaciones

Los avisos llegan por push y por email, nunca por SMS ni WhatsApp, y su contenido no revela datos de otros participantes.

**Requisitos**

- Canales: push (PWA) y email. Cada usuario elige canal y frecuencia por grupo: inmediato, resumen diario o silencio.
- Avisos: solicitud de alta pendiente (administradores), nuevo evento, recordatorio de evento, bote abierto, votación abierta y cerrada, bote cerrado.
- Los avisos respetan la lista de exclusión del evento.
- Los avisos llegan en el idioma de quien los recibe.
- El texto del aviso no incluye importes, nombres de aportantes ni datos del homenajeado más allá del alias.

**Criterios de aceptación**

- [ ] Un usuario excluido de un evento no recibe ningún aviso relacionado con él.
- [ ] Ningún aviso contiene un importe individual.
- [ ] Un usuario en modo silencio no recibe avisos de ese grupo, salvo la cancelación de un bote en el que aportó.

## Módulo Privacidad y retención

Cada dato tiene una fecha de caducidad fijada en el diseño, y el usuario puede exportar o borrar lo suyo en cualquier momento.

| Dato | Se conserva hasta | Después |
| --- | --- | --- |
| Sobres cifrados de aportación | Cierre del bote | Borrado |
| Votos individuales | Cierre de la votación | Borrado; queda el resultado |
| Evento, invitaciones y opciones | 30 días después del cumpleaños | Borrado; queda el registro de analítica |
| Total del bote y opción comprada | 30 días después del cumpleaños | Borrado |
| Enlaces de invitado externo | Día del evento | Invalidado y borrado |
| Homenajeado | Archivo del grupo o borrado por su tutor | Borrado |
| Grupo y participantes | 30 días después del archivo | Borrado |
| Cuenta de usuario | Borrado por el usuario | Borrado en menos de 24 horas |
| Registros técnicos (logs) | 14 días, sin IP completa ni cuerpo de peticiones | Borrado |

**Requisitos**

- Exportación de los datos propios en formato legible (RGPD, art. 20).
- Borrado completo de un participante hogar por cualquiera de sus tutores, con aviso a los demás.
- Sin SDK de terceros de analítica, publicidad ni seguimiento de errores que envíe datos personales.
- Política de privacidad breve y legible, enlazada en cada pantalla de alta.
- Registro de actividades de tratamiento publicado junto al código.

**Criterios de aceptación**

- [ ] Un trabajo programado purga cada día los datos vencidos y deja registro del número de elementos borrados, sin contenido.
- [ ] La exportación de un usuario no incluye datos de otros participantes.
- [ ] Un análisis del tráfico de la app no muestra llamadas a dominios de terceros salvo los proveedores de SSO y de envío de avisos.

## Módulo Analítica agregada

Se emite un único registro de resumen por evento cerrado, sin ningún identificador, y solo se publican celdas con al menos 10 botes.

### Origen del registro

- Lo genera el dispositivo del gestor al cerrar el bote, porque es el único que conoce la distribución de aportaciones.
- Si el evento no tuvo bote, lo genera el servidor al purgar el evento.
- Se envía sin identificador de usuario, grupo, evento ni sesión, a un endpoint separado del resto de la API.
- El servidor acumula los registros y los procesa una vez al día en lote mezclado. Después de agregarlos, los borra.

### Campos del registro

| Campo | Valores |
| --- | --- |
| Mes | AAAA-MM |
| Región | Código ISO 3166-2 de la subdivisión (provincia en España) |
| Tipo de grupo | aula, trabajo, amigos, familia, equipo, otro |
| Tamaño del grupo | 2 a 5, 6 a 10, 11 a 20, 21 a 40, más de 40 |
| Modo | anfitrión, sorpresa |
| Edad del homenajeado | 0 a 3, 4 a 12, 13 a 17, 18 a 29, 30 a 49, 50 a 64, 65 o más |
| Hubo bote | sí, no |
| Modelo de aportación | libre, cuota igual, cuota votada, sugerida y libre; con o sin techo |
| Mecanismo de reparto | votación, paralelos, prioridad |
| Opciones propuestas | 1, 2 a 3, 4 o más |
| Categoría ganadora | lista cerrada |
| Aportaciones | 1 a 2, 3 a 5, 6 a 10, 11 a 20, más de 20 |
| Total del bote (tramos por moneda) | En EUR: menos de 50, 50 a 100, 100 a 200, 200 a 400, 400 a 800, más de 800 |
| Aportación media (tramos por moneda) | En EUR: menos de 5, 5 a 10, 10 a 20, 20 a 35, 35 a 50, 50 a 100, más de 100 |
| Dispersión | baja, media, alta (coeficiente de variación por debajo de 0,2, de 0,2 a 0,5, por encima de 0,5) |
| Resultado | completado, con sobrante, no alcanzado, cancelado |

**Categorías de regalo:** libros y cómics; juguetes y juegos; material creativo y educativo; ropa y calzado; complementos y joyería; tecnología; experiencias y ocio; deporte y aire libre; hogar y decoración; belleza y cuidado personal; gastronomía y bebidas; tarjeta regalo; donación solidaria; otro.

### Tramos de importe por moneda

Cada moneda tiene sus propias tablas, que no se recalculan con el tipo de cambio una vez publicadas. Método para añadir una moneda: se multiplican los límites de EUR por el tipo de referencia del BCE del día de la alta y se redondean al entero más cercano si son menores de 10, o al múltiplo de 5 más cercano si no. La tabla resultante queda fijada en el esquema publicado.

Tipos de referencia del BCE del 2026-12-08 (unidades por 1 EUR): USD 1,0846 y GBP 0,8349. Fuente: https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml.

| Campo | EUR (base) | USD | GBP |
| --- | --- | --- | --- |
| Total del bote | menos de 50, 50 a 100, 100 a 200, 200 a 400, 400 a 800, más de 800 | menos de 55, 55 a 110, 110 a 215, 215 a 435, 435 a 870, más de 870 | menos de 40, 40 a 85, 85 a 165, 165 a 335, 335 a 670, más de 670 |
| Aportación media | menos de 5, 5 a 10, 10 a 20, 20 a 35, 35 a 50, 50 a 100, más de 100 | menos de 5, 5 a 10, 10 a 20, 20 a 40, 40 a 55, 55 a 110, más de 110 | menos de 4, 4 a 8, 8 a 15, 15 a 30, 30 a 40, 40 a 85, más de 85 |

El MVP solo publica analítica de EUR. USD y GBP quedan definidas para cuando haya grupos en esas monedas; el resto de monedas se añaden con el método anterior cuando haga falta.

### Reglas de publicación

- Umbral mínimo de 10 botes por celda. Por debajo, se sube de nivel: subdivisión, región, país.
- Privacidad diferencial opcional sobre los recuentos publicados (fase 3).
- Métricas de uso solo con contadores del servidor sin identidad: grupos creados, eventos creados, botes abiertos y cerrados, por mes.
- Panel público con los agregados y esquema publicado en el repositorio.

**Criterios de aceptación**

- [ ] Ningún registro de analítica contiene un identificador ni una marca de tiempo más fina que el mes.
- [ ] Ninguna celda publicada agrega menos de 10 botes.
- [ ] Los registros en bruto no existen más de 48 horas.

## Internacionalización y traducciones

La PWA nace preparada para cualquier idioma, moneda y país; el MVP sale en español e inglés.

**Requisitos**

- Ningún texto escrito en el código: todo pasa por claves de traducción con formato ICU MessageFormat, que resuelve plurales y concordancias.
- Idioma detectado del navegador, con cambio manual por usuario. Cada grupo tiene un idioma por defecto. Los avisos llegan en el idioma de quien los recibe.
- Fechas, horas, números e importes formateados con las APIs de localización del navegador.
- Importes guardados en unidades mínimas (céntimos) junto al código de moneda ISO 4217. Cada grupo fija su moneda.
- Regiones con códigos ISO 3166-2, no con códigos nacionales.
- Edad mínima de consentimiento digital configurable por país (en la UE va de 13 a 16 años; en España, 14).
- Categorías de regalo, tipos de grupo y modelos de aportación definidos como claves, nunca como texto.
- Sugerencias de medio de pago externo configurables por país (por ejemplo, Bizum en España o MB WAY en Portugal), solo como texto informativo.
- Diseño preparado para escritura de derecha a izquierda (propiedades CSS lógicas).
- Archivos de traducción en el repositorio, abiertos a traducciones de la comunidad mediante una plataforma libre como Weblate. Candidatos tras el MVP: asturiano, catalán, gallego, euskera, portugués y francés.

**Criterios de aceptación**

- [ ] Una búsqueda en el código no encuentra textos visibles para el usuario fuera de los archivos de traducción.
- [ ] Cambiar el idioma no requiere recargar datos ni volver a iniciar sesión.
- [ ] Un grupo en Portugal muestra importes en euros con formato portugués y aplica la edad mínima portuguesa.
- [ ] Añadir un idioma nuevo solo requiere añadir un archivo de traducción.

## Matriz de permisos por rol

Nadie, salvo el gestor, ve aportaciones individuales, y ni siquiera el gestor las conserva tras el cierre.

| Acción o dato | Admin. grupo | Participante | Anfitrión | Gestor | Homenajeado (sorpresa) | Invitado externo | Operador servidor |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Aprobar altas | Sí | No | No | No | No | No | No |
| Ver lista de participantes (alias) | Sí | Sí | Sí | Sí | Sí | No | Cifrado en reposo |
| Ver email de otros | No | No | No | No | No | No | Solo para envío de avisos |
| Crear evento | Sí | Sí | Sí | Sí | No | No | No |
| Ver evento | Si invitado | Si invitado | Sí | Sí | No | Solo su invitación | Metadatos |
| Proponer opciones | Sí | Sí | Sí | Sí | No | No | No |
| Votar modelo, cuota u opción | Sí | Sí | No | Sí | No | No | No |
| Aportar | Sí | Sí | No | Sí | No | No | No |
| Ver total del bote (3 o más aportaciones) | Sí | Sí | Sí | Sí | No | No | Sí |
| Ver aportaciones individuales | No | Solo la suya | No | Sí, hasta el cierre | No | No | No |
| Ver quién ha votado qué | No | Solo lo suyo | No | No | No | No | No |
| Cerrar bote | No | No | No | Sí | No | No | No |

En modo anfitrión, el anfitrión ve el total del bote por defecto (con 3 o más aportaciones, como el resto del grupo). Los participantes pueden ocultárselo al abrir el bote; en ese caso ve únicamente el regalo final.

## Sostenibilidad y monetización prevista

El núcleo de nataliegos es gratuito y no se monetiza; el diseño deja previstas dos vías para empresas, que no se desarrollan hasta que alguien las pida.

### Vías previstas

| Vía | Qué ofrece | Quién paga | Cómo cobra |
| --- | --- | --- | --- |
| Instancia con marca propia | Logotipo, colores, dominio, idioma y catálogo de regalos precargado, alojamiento y mantenimiento | Empresas para su plantilla, cadenas de guarderías y colegios, jugueterías y librerías | Cuota anual por instancia; licencia comercial si no quieren publicar sus cambios (AGPL) |
| Catálogo de regalos patrocinado | Ideas de regalo de comercios, mostradas como sugerencias en la lista de opciones y en el buscador de ideas de regalo | Comercios y marcas | Patrocinio por categoría y región, o enlaces de afiliación |

### Reglas que ninguna vía puede romper

- La empresa nunca accede a datos de participantes, aportaciones ni votos. Solo ve los mismos agregados que el panel público, y en su instancia, el pedido final si el gestor compra en su tienda.
- Las sugerencias patrocinadas dependen solo del contexto del evento (categoría, tramo de edad y región), nunca del perfil ni del historial de nadie.
- Toda sugerencia patrocinada va marcada como tal y aparece después de las propuestas de los participantes y del anfitrión.
- El núcleo no custodia dinero en ninguna vía. Una instancia con marca puede conectar su propia pasarela de pago bajo su responsabilidad.

### Bases técnicas que el núcleo ya deja preparadas

- Configuración de marca por instancia: nombre, logotipo, colores, dominio e idioma por defecto, sin tocar el código.
- Fuente de opciones de regalo como interfaz intercambiable: entrada manual hoy, catálogo externo mañana.
- Campo de origen en cada opción de regalo (participante, anfitrión, catálogo, patrocinada) para aplicar las reglas de orden y etiquetado.
- Despliegue multiinstancia documentado: cada cliente, su propia instancia y su propia base de datos.

### Casos de uso para empresas

| Caso | Vía | Ejemplo |
| --- | --- | --- |
| Cumpleaños de la plantilla | Instancia con marca | Recursos humanos de una empresa de 200 personas da a cada equipo su espacio para organizar regalos, con catálogo de experiencias precargado |
| Red de guarderías | Instancia con marca | Una cadena ofrece nataliegos a las familias de sus centros con su imagen y normas de convivencia |
| Juguetería o librería de barrio | Catálogo patrocinado | La tienda aparece como sugerencia en eventos de su provincia para el tramo de 0 a 12 años, con recogida en tienda |
| Marca de experiencias | Catálogo patrocinado | Una empresa de escapadas aparece en la categoría Experiencias para homenajeados adultos |

## Validación, fases y decisiones

El MVP cubre el caso de la guardería completo; las fases siguientes añaden robustez criptográfica y escala sin cambiar el modelo.

### Casos de validación

| Caso | Configuración | Resultado esperado |
| --- | --- | --- |
| Guardería, 16 hogares y 2 externos | Modo anfitrión, aportación libre, votación de opción | Regalo comprado, nadie ve aportaciones ajenas |
| Compañero de oficina, 45 años | Modo sorpresa, homenajeado excluido, cuota igual con techo | El homenajeado no recibe ningún aviso |
| Abuela de 80 años sin app | Modo sorpresa, botes paralelos entre experiencia y álbum | La opción no financiada se suma a la otra |
| Adolescente de 15 años | Modo anfitrión con cuenta propia y lista de deseos | Ve opciones reservadas, no quién aporta |
| Niño de 10 años | Evento creado por su tutor | El niño no tiene cuenta |
| Grupo de amigos, 6 personas | Cuota votada | Mediana publicada con 3 o más votos |

### Fases

1. **MVP:** Identidad, Grupos y membresía, Eventos y RSVP, Regalos y botes con votación de opción y modelos Libre y Cuota igual, cifrado de aportaciones con recuperación de clave, purga automática, avisos por email, PWA preparada para internacionalización con español e inglés.
2. **Fase 2:** cuota votada, sugerida y libre, techo, botes paralelos y por prioridad, push, acceso con Apple, invitados externos, hogares con varios tutores, analítica agregada y panel público.
3. **Fase 3:** firma ciega para votos, privacidad diferencial, fuente de opciones intercambiable (catálogos externos), buscador y recomendador de ideas de regalo (cualquier miembro del grupo pide sugerencias indicando tramo de edad, intereses y presupuesto; las ideas propuestas se votan como el resto), traducciones adicionales de la comunidad y regla de edad por país.
4. **Fase 4 (prevista, sin desarrollar):** instancias con marca propia y catálogo de regalos patrocinado (productos patrocinados dentro del buscador y recomendador, marcados como tales y después de las ideas del grupo), según la sección de sostenibilidad. Solo se activa si una empresa lo solicita.

### Decisiones tomadas

| Decisión | Elección |
| --- | --- |
| Licencia | AGPL v3, con licencia comercial disponible para quien quiera una versión propia sin publicar sus cambios |
| Forma de entrega | PWA (web instalable) |
| Pérdida del dispositivo | La clave privada se recupera en un dispositivo nuevo sin que el servidor la vea en claro |
| Idiomas | Preparada para internacionalización desde el MVP |
| Total del bote para el anfitrión | En modo anfitrión lo ve por defecto (con 3 o más aportaciones); los participantes pueden ocultarlo al abrir el bote |
| Tramos de importe en la analítica | Tramos definidos por moneda, sin conversión con tipo de cambio. Los de EUR son los de la tabla; cada moneda nueva añade su tabla al esquema publicado |
| Alojamiento del servicio de referencia | Firebase (Hosting y Cloud Functions), operado por Clica, que asume el coste |
| Región de los datos | Madrid (`europe-southwest1`) para Firestore y Cloud Functions |
| Envío de avisos por email | Brevo |
| Acceso con Apple | Fuera del MVP (no hay cuenta de Apple Developer); Fase 2 |

### Decisiones abiertas

Ninguna por ahora.
