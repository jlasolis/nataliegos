# Registro de actividades de tratamiento (BORRADOR, RGPD art. 30)

> **Borrador sin revisión legal.** Origen: `docs/especificacion.md` y aviso legal de Clica. **[VERIFICAR]** marca datos que no constan en ninguna de las dos fuentes.

**Responsable:** Clica Online Soluciones S.L., CIF B87340477, hola@clicaonline.com. **DPD:** [VERIFICAR si existe].

**Encargados:** Google Cloud / Firebase (alojamiento, base de datos, funciones, autenticación), datos en Madrid (`europe-southwest1`) [VERIFICAR entidad y mecanismo de transferencia]. Brevo (envío de avisos por email) [VERIFICAR entidad, ubicación y contrato de encargado].

| # | Tratamiento | Finalidad | Interesados | Categorías de datos | Destinatarios | Plazo de supresión | Medidas de seguridad |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Cuentas de usuario | Acceso y gestión de la cuenta | Usuarios (14 años o más) | Email, nombre visible, proveedor SSO, declaración de edad mínima, copia cifrada de la clave privada | Google (encargado) | Borrado de cuenta + 24 h | Acceso sin contraseña; clave privada cifrada con clave derivada de passkey o frase del usuario |
| 2 | Grupos y participantes | Gestión de la pertenencia | Participantes | Alias, tipo, estado de solicitud | Google (encargado) | 30 días tras archivar el grupo | Grupos no indexables; acceso solo por invitación y aprobación |
| 3 | Eventos y homenajeados | Organizar cumpleaños | Homenajeados (incl. menores), invitados | Nombre de pila o alias, día y mes, tramo de edad, fecha, hora y lugar del evento, respuesta de asistencia | Google (encargado) | 30 días tras el cumpleaños | Reglas de acceso por rol y lista de exclusión en servidor |
| 4 | Botes y aportaciones | Registrar compromisos de aportación | Participantes | Sobre cifrado (alias, importe, opción) | Google (encargado), solo texto cifrado | Cierre del bote | Cifrado en dispositivo con clave pública del gestor; el servidor no puede leer importes |
| 5 | Votos | Decidir opción y modelo | Participantes | Valor del voto sin identificador; marca de "ya ha votado" en tabla separada | Google (encargado) | Cierre de la votación | Resultados publicados solo al cerrar |
| 6 | Avisos | Notificar eventos, votaciones y botes | Usuarios | Email, idioma, preferencias de aviso | Google (encargado); Brevo (encargado) | Borrado de cuenta | Contenido sin importes ni datos de terceros |
| 7 | Registros técnicos | Seguridad y diagnóstico | Usuarios | Registros sin IP completa ni cuerpo de peticiones | Google (encargado) | 14 días | Retención limitada [VERIFICAR contra registros de Google] |
| 8 | Analítica agregada | Panel público de transparencia | Ninguno (sin identificadores) | Registro por bote cerrado con dimensiones gruesas, sin marca de tiempo más fina que el mes | Público (solo celdas con 10 o más botes) | Registros en bruto: 48 h | Endpoint separado; procesado en lote mezclado |

## Pendientes de verificar antes de publicar

1. Entidad de Google Cloud contratada y condiciones de transferencia internacional (la región de datos ya es Madrid).
2. Contrato de encargado con Brevo y ubicación de sus servidores.
3. Si Firebase Hosting y Auth generan registros propios con IP que superen los 14 días de la spec.
4. Base jurídica definitiva de cada tratamiento y si procede evaluación de impacto (hay menores).
