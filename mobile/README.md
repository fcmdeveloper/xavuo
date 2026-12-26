# XAVUO para iOS y Android

**Cliente experimental sin auditoría.** Testnet es la red inicial. Los laboratorios, el faucet, la gestión de grupos, los respaldos en XRPL y la creación de líneas de confianza siguen en Testnet. La compilación normal permite consultar direcciones públicas de Mainnet. La firma en Mainnet queda desactivada por defecto.

## Cambiar de billetera

Si tienes varias billeteras en la misma red, toca la flecha junto a tu avatar o al título de **Mi identidad**. La marca ✓ indica la billetera activa. Elige otra por su nombre y dirección para abrir sus mensajes. Tocar el avatar sigue abriendo tu perfil.

El selector muestra solo billeteras de la red actual y excluye las direcciones de consulta de NFT. Para elegir otra red o añadir una billetera, ve a **Ajustes → Red y billeteras**.

## Pagos en el chat · Testnet

### Enviar directamente

En un chat directo, toca el icono de recibo junto a **⋮** y elige **Enviar pago**. El destinatario queda fijado al contacto verificado. Elige XRP o RLUSD, indica el importe y un concepto opcional. Pulsa **Revisar pago**, comprueba la red, las direcciones, el activo y la comisión, y autoriza con PIN o biometría. Para pagar una solicitud pendiente, abre su propia tarjeta. Un envío independiente deja las solicitudes intactas.

Un pago directo usa un solo Payment con el importe elegido más la comisión de red, sin coste de transporte adicional. La etiqueta pública XVP1 identifica el tipo de Memo. El concepto viaja cifrado y firmado junto con el activo, el importe y la secuencia. El comprobante se reconstruye en ambos chats a partir de esa misma transacción validada y del importe realmente entregado. Si se interrumpe la conexión, vuelve al recibo para comprobar el hash pendiente. El cliente no repite el envío automáticamente.

### Solicitar un pago

1. Abre un chat directo con un contacto verificado. Toca el icono de recibo junto a **⋮** o entra en **⋮ → Pagos en el chat → Solicitar pago**.
2. Elige XRP o RLUSD, introduce un importe positivo con hasta seis decimales y añade un concepto opcional de hasta 80 caracteres. La vigencia empieza al validarse la solicitud y puede ser de cinco minutos, una hora, 24 horas o siete días. Las solicitudes anteriores de un minuto conservan su plazo original. Revisa la cuenta y el coste antes de confirmar.
3. Quien recibe la solicitud puede tocar la tarjeta y elegir **Revisar pago**. Revisa el activo, el importe, las direcciones y la comisión. Pagar requiere PIN o biometría incluso con el envío inmediato de mensajes activado. Para RLUSD ambas cuentas necesitan una línea de confianza con el [emisor de Testnet publicado por Ripple](https://docs.ripple.com/products/stablecoin/developer-resources/rlusd-on-the-xrpl). Se comprueba el saldo del pagador y la capacidad de recepción.
4. Abre la misma tarjeta para ver el estado y el comprobante. Si la conexión se interrumpe, usa **Actualizar estado del pago**. La comprobación consulta el historial sin volver a enviar fondos.

El candado bajo el editor indica que el contenido del chat directo se cifra de extremo a extremo. El teléfono cifra cada mensaje con una clave aleatoria y protege una copia de esa clave para cada participante. Compara la huella de tu contacto por un canal de confianza. Quien disponga de las claves de mensajería podrá recuperar el contenido histórico.

La solicitud viaja como un mensaje cifrado y firmado de tipo XV04. Su envío cuesta 1 drop de transporte más la comisión. La liquidación es otro [Payment](https://xrpl.org/docs/references/protocol/transactions/types/payment) por el importe exacto. Cada operación admite hasta 100 drops de comisión. Las cuentas, las fechas, los importes transferidos y las comisiones son públicos. Al pagar, el campo público `InvoiceID` enlaza el pago con el hash de la solicitud. El concepto sigue cifrado.

### Verificación y límites

El cliente reconstruye la solicitud original y revisa el historial al preparar el pago y después de autenticar. Si faltan datos, la solicitud ya venció o consta como pagada, detiene la firma. Guarda el hash pendiente antes de enviar. El comprobante exige una transacción validada correcta, firma y hash válidos, referencia exacta, direcciones en sentido inverso y cantidad entregada exacta en el activo solicitado. Rechaza [pagos parciales](https://xrpl.org/docs/concepts/payment-types/partial-payments) y otros emisores. Muestra el hash, ledger, fecha y comisión.

La vigencia y la prevención de duplicados se aplican en el cliente. Un pago firmado a tiempo puede validarse fuera de plazo y queda identificado como tal. Evita confirmar simultáneamente desde varios dispositivos con la misma billetera. Si el resultado sigue pendiente, verifica el historial antes de iniciar otra transferencia.

### Saldo y líneas de confianza

Para recargar una dirección de Testnet con XRP, el [faucet de XRPL](https://xrpl.org/resources/dev-tools/xrp-faucets) ofrece **Refill wallet**. El [faucet de RLUSD](https://tryrlusd.com/faq) requiere una billetera compatible conectada para XRPL nativo. XAVUO carece de ese conector. Mantén las frases de la billetera fuera del sitio web.

En **Mi identidad → Líneas de confianza**, el límite indica cuánto saldo estás dispuesto a mantener por pagos de ese activo y emisor. El campo es obligatorio. Abrir la línea deja el saldo a cero hasta recibir tokens.

En Testnet, **Cerrar línea** permite revisar una línea ordinaria sin saldo y poner su límite a cero mediante un [TrustSet](https://xrpl.org/docs/references/protocol/transactions/types/trustset) público. Se requiere PIN o biometría. La app vuelve a comprobar el estado y la comisión antes de firmar y consulta la línea tras la validación. Una línea puede permanecer en [XRPL](https://xrpl.org/docs/references/protocol/ledger-data/ledger-entry-types/ripplestate) por los ajustes del otro participante. El cliente excluye configuraciones especiales como Default Ripple activo, congelación local o calidades personalizadas. No se garantiza liberar una reserva.

### Validación en Testnet

En iPhone y Android se confirmaron una solicitud pagada en XRP, un pago directo en XRP con el mismo hash en ambos comprobantes y el vencimiento de una solicitud sin opción de pago. La prueba física del vencimiento utilizó la versión anterior de un minuto. Las pruebas locales cubren además pagos directos en ambos activos con respuestas de red simuladas, recuperación tras pérdida de respuesta, alteraciones de importe y cierre de líneas de saldo cero. También comprueban que si la red ya refleja un depósito al terminar la autenticación, se cancela el cierre antes de firmar. El estado del ledger aún puede cambiar entre la última consulta y la validación.

Con dos cuentas efímeras se validaron cuatro operaciones con 40 drops de comisión total. La solicitud de XRP se registró en el ledger 819736 y el pago de 2 drops en el 819741. Ambos participantes obtuvieron el mismo comprobante. El cliente bloqueó el segundo intento, el pago de la solicitud de RLUSD del 819745 sin línea de confianza y el de la solicitud del 819749 tras vencer. La liquidación de RLUSD se verificó con transacciones firmadas y respuestas simuladas en pruebas locales. Falta validarla con saldo del emisor en Testnet.

Las pruebas de `mobile/test/invoices.test.ts` son locales. El laboratorio `mobile/lab/invoices-testnet.mjs` requiere autorización independiente y la opción explícita `--testnet-2-accounts-4-operations`. Utiliza el faucet y publica transacciones.

## Recuperar una billetera

Selecciona la red original. Bajo el logo, Testnet aparece en dorado y Mainnet en verde. La pantalla bloqueada oculta la red del perfil.

- **Billetera nueva · 24 + 12** recupera fondos y claves de mensajería. Comprueba la dirección y la huella de chat originales antes de guardar. Otras 12 palabras válidas conservan la dirección y generan otra huella. La dirección por sí sola no verifica la mensajería.
- **Solo fondos · 24 palabras** recupera una billetera nueva para recibir y transferir activos sin generar claves de chat o de bóveda. Para completar la recuperación, pulsa **Activar mensajería**. Vuelve a introducir las 24 palabras y añade las 12 originales, ya que la app no conserva las frases.
- **Billetera anterior · 24 + 12** conserva el método anterior. Ambas frases son imprescindibles incluso para los fondos. Usar el método nuevo daría otra dirección. No se modifican las cuentas existentes.

El teclado interno evita la autocorrección del sistema. Teclea al menos dos letras y toca la palabra inglesa exacta. Si todavía no aparece, escribe más letras. **Revisar palabras** permite corregir una posición sin descartar las demás. Se comprueba el formato de cada frase solicitada. Compara la dirección resultante con la que guardaste. Otra combinación válida podría abrir una billetera distinta.

Este recorrido también se usa al importar una copia sin claves por archivo o Wi-Fi, al activar perfiles antiguos y al comprobar la recuperación de un chat. Cada billetera importada empieza en la primera palabra. Las copias con claves conservan su propio flujo de autenticación.

En Android la ventana usa [FLAG_SECURE](https://developer.android.com/security/fraud-prevention/activities#flag_secure). En iPhone mantén pulsada la tarjeta para ver cada palabra al anotarla. Durante la creación y recuperación, XAVUO cubre la pantalla cuando iOS [detecta grabación o duplicación](https://developer.apple.com/documentation/swiftui/protecting-sensitive-content-when-screen-sharing). El [aviso de captura](https://developer.apple.com/documentation/uikit/uiapplication/userdidtakescreenshotnotification) llega después de tomarla. Puede haberse guardado contenido visible. Evita fotografiar, grabar o compartir tus palabras.

## Si olvidas el PIN

Prueba la biometría si ya estaba habilitada. Si logras entrar, conserva un respaldo antes de continuar. **¿Olvidaste tu PIN?** permite empezar desde cero. Para borrar hay que escribir la palabra de confirmación, aceptar el aviso y verificar el bloqueo del teléfono. El PIN anterior no se revela ni se recupera.

Esta acción irreversible elimina el almacén local de **todas** las billeteras, sus claves, historiales y notas, la configuración de acceso y los avisos locales. Se conservan las copias exportadas fuera de la app. No se envían operaciones a XRPL. Los fondos, cuentas, ofertas y transacciones previas permanecen en la red. Sin un respaldo con claves y su contraseña, conserva las dos frases de cada billetera para el acceso completo. Las 24 palabras solas solo recuperan fondos en las nuevas. Las frases solas no reconstruyen los datos locales. El proceso no garantiza borrado forense.

## Copias y migración

En **Ajustes → Copias y migración** o desde la bienvenida se puede recibir una copia. El origen debe estar desbloqueado y requiere una nueva autenticación. **Incluir claves privadas** está desactivado inicialmente y abarca todas las billeteras de ambas redes. Si lo activas, quien abra la copia puede firmar y gastar. El origen conserva el acceso. Si lo dejas apagado, cada entrada solicita las palabras según su tipo. Solo las copias de perfiles de solo fondos admiten 24. Los perfiles completos y anteriores exigen las dos frases. Se comprueban la dirección y, cuando existe, la huella antes de incorporar cada entrada.

- **Guardar copia cifrada** genera un archivo .xavuo. Elige una contraseña exclusiva y aleatoria de al menos 16 caracteres. No se puede restablecer. El proveedor de archivos puede sincronizarlo en la nube. Elige almacenamiento local para evitarlo. En Android vuelve a desbloquear tras usar el selector y toca **Abrir copia elegida** si hace falta.
- **Recibir por Wi-Fi** muestra un QR público de un solo uso durante tres minutos. En el origen selecciona **Enviar a otro teléfono**. Usa la misma Wi-Fi privada con comunicación IPv4 entre equipos y permite acceso local y cámara. Coteja el código en persona antes de enviar. Tras la entrega, compara el segundo código antes de importar. Cancela si no coinciden. Mantén ambos equipos en primer plano. El transporte no usa XRPL ni un servidor externo.
- El destino conserva las billeteras existentes. Se omiten coincidencias por red y cuenta, sin mezclar sus historiales. Una instalación nueva define su propio PIN y recupera idioma, tema, movimiento y vibración. En una instalación existente prevalecen los ajustes globales locales. Los contactos, preferencias de billetera, chats, espacios, archivos de lectura MLS y las bóvedas con sus versiones viajan cifrados. Las contraseñas de bóveda siguen siendo necesarias. No se copian frases, PIN, biometría, envío inmediato, permisos de avisos ni sesiones MLS activas. Vuelve a vincular MLS. Resuelve primero las operaciones pendientes.
- El formato versión 1 usa AES-256-GCM por billetera con HKDF-SHA256 y vincula red, dirección, huella y, para perfiles nuevos, tipo de recuperación. Las entradas anteriores conservan los datos autenticados originales. El archivo cifra también el conjunto con PBKDF2-HMAC-SHA256 de 600.000 iteraciones, sal de 32 bytes y nonce de 12 bytes. El transporte local usa JWE compacto ECDH-ES+A256KW con X25519 efímero y A256GCM. Se limita el paquete a 1.600.000 bytes y se comprueba el tamaño combinado antes de guardar en el almacén de 1 MiB. Conserva las frases originales fuera del teléfono. El mecanismo sigue pendiente de auditoría.

## Transferencias y regalos

Abre **Mi identidad → Enviar y recibir**. El QR de recepción contiene la dirección clásica sin etiqueta ni red. Comprueba la red en los dos equipos. En Testnet también está el faucet en el saldo. Para fondear desde otra billetera de XAVUO, abre la de origen y elige el destino en **Mis billeteras**. Solo aparecen las de la misma red. El depósito inicial de XRP debe cubrir la [reserva base](https://xrpl.org/docs/concepts/accounts/reserves).

- Los [pagos](https://xrpl.org/docs/references/protocol/transactions/types/payment) permiten XRP y tokens de líneas con saldo positivo. Verifica importe, emisor, destino y etiqueta. Se exige una línea compatible con margen suficiente al recibir tokens, salvo devolución al emisor. Se excluyen conversiones, pagos parciales, MPT y rutas que requieran comisión de emisor.
- **Regalar un NFT** crea una [oferta de venta dirigida](https://xrpl.org/docs/references/protocol/transactions/types/nftokencreateoffer) de 0 XRP sin fecha de caducidad. El propietario conserva el NFT hasta la aceptación. En **Buscar regalos por remitente** indica su dirección para consultar y [aceptar](https://xrpl.org/docs/references/protocol/transactions/types/nftokenacceptoffer). **Mis regalos enviados** permite cancelar una oferta abierta. Las ofertas abiertas al público y las compras no están disponibles. Se presupone conservadoramente una reserva incremental al aceptar o crear una oferta.
- Revisa cada operación y autentícate con biometría si está activa o con el PIN, incluso con el bloqueo automático desactivado. Se vuelven a comprobar red, datos, secuencia, reserva y comisión (máximo 100 drops). La confirmación rápida de chat no se aplica. Un cambio de condiciones requiere otra revisión. Los importes, direcciones, etiquetas y operaciones NFT quedan públicos. Una operación fallida validada puede consumir comisión.
- El cliente persiste el hash antes del único intento de envío. En caso de interrupción, usa **Comprobar transacción**. Solo consulta y coteja el resultado validado o verifica expiración con cobertura suficiente. Una respuesta provisional no acredita la entrega.

### Comprobación en XRPL Testnet

Con dos cuentas efímeras se validaron nueve operaciones. El cliente firmó y reconcilió el pago de XRP, la devolución al emisor y las cuatro operaciones de regalo. Un laboratorio local creó la línea, emitió el token ficticio XVT y acuñó el NFT. El laboratorio sustituyó el diálogo de autorización por un consentimiento acotado a esas cuentas. Este ensayo no evalúa la biometría ni usa fondos reales.

| Operación | Hash en Testnet |
| --- | --- |
| 1 drop | `898188266DA9D33C50FA6C55784422EB99B16AA893515683D2B164431AB0EACC` |
| Línea XVT | `706FF076CE5AAA3EFAEEB42BADCAE39E3322765ABBADA4C5658CA7B012EE5FD8` |
| Emisión de 2 XVT | `296E6E5CFF1BF29878739211A5D93FCDC65E4FC6BFA759FA3BC8303219285908` |
| Devolución de 1 XVT | `C8996E9B512E9160FCA6037A6748EF079580919A78D63BE0468F2F7ABD441BA2` |
| Creación del NFT | `EF298056F3EB08E3A7FB632B33E80E02F7E87AA3B16E104FA8426041F11587AA` |
| Primera oferta dirigida | `130697C750C133D2AD8CA9CE1C899A6E4C11B522B6D557B40928A67FBEE4AF0A` |
| Cancelación | `AAD0F8040F54CB4B60B7DD784F81AB7E884850E85BD194A905C3A20B09CFB7E1` |
| Segunda oferta dirigida | `F47E929F753AF1FBA899B4831B0037836CE82603A0E5BF81D7BE3ACAABE1CF1B` |
| Aceptación | `7C0E6EADAA55DAD86A371E742AE8368CF766B8B4F0F175C6696931D2F62B066E` |

Una lectura posterior de `account_nfts` confirmó el mismo identificador en la cuenta de destino. Las operaciones entre dos titulares de un token con un emisor distinto se cubrieron con respuestas simuladas.

### Eliminar una billetera del dispositivo

En **Ajustes → Red y billeteras → ⋮** puedes respaldar solo la billetera elegida o seleccionar **Eliminar del dispositivo**. Verifica la dirección completa y la red. La consulta muestra el saldo total en XRP, incluidos los fondos reservados, las líneas de confianza con saldo positivo y los NFT. Si una consulta falla, se exige que reconozcas el riesgo de activos sin verificar. Si hay operaciones pendientes, se advierte que perderás el seguimiento local. Una operación enviada puede validarse después. Para crear la copia, resuelve antes las operaciones pendientes.

El respaldo opcional de una sola billetera nunca inicia la eliminación. Para restaurar el acceso completo necesitas ambas frases originales o una copia con las claves privadas y su contraseña. Las frases por sí solas no recuperan los datos exclusivos de este equipo. Las contraseñas de bóveda siguen siendo necesarias.

Tras aceptar el aviso, la app exige una verificación nueva por PIN o biometría. Se reescribe el almacén cifrado sin esa billetera y sus datos locales. Se conservan las demás, el PIN y los ajustes generales. Si eliminas la activa, queda seleccionada otra de la misma red si existe. Si era la última de esa red, puedes crear o recuperar una billetera sin cambiar de red. No se emite ninguna transacción [AccountDelete](https://xrpl.org/docs/references/protocol/transactions/types/accountdelete) ni se alteran las copias exportadas, otros dispositivos ni las conversaciones almacenadas por otros perfiles. La eliminación lógica no garantiza el borrado forense del almacenamiento.

## Creación y recuperación

La primera identidad y **Ajustes → Red y billeteras → Crear billetera** usan el mismo recorrido. Solo se presenta la palabra actual al anotar. Repasar una frase reinicia su comprobación. Cancelar descarta el alta sin cambiar las billeteras existentes. El alta se interrumpe si XAVUO se bloquea. Nunca compartas las palabras ni hagas capturas.

En billeteras nuevas, XAVUO deriva dos raíces mediante [BIP39](https://github.com/bitcoin/bips/blob/master/bip-0039.mediawiki). La primera usa la semilla de 24 palabras con passphrase vacía. **Quien tenga las 24 puede gastar los fondos.** La segunda combina las 24 con la passphrase original de 12. Las 12 por sí solas no descifran mensajes. HKDF-SHA256 separa red y función con `XAVUO/{testnet,mainnet}/v3/{transport,sign,box}`. La primera raíz produce los 16 bytes de la semilla XRPL Ed25519. La segunda produce las claves de firma y cifrado de mensajería. Es una derivación específica de XAVUO. Otra aplicación podría mostrar una dirección diferente.

Los perfiles y respaldos sin indicador de recuperación mantienen el método v2 con las dos frases para todas las claves. Las tarjetas de contacto y las huellas mantienen su formato v2 para ambas generaciones. El PIN y la biometría controlan el acceso local. Recuperar claves no reconstruye contactos, archivos de lectura MLS ni otros datos exclusivos del teléfono. Conserva la copia cifrada y las contraseñas adicionales de las bóvedas.

## Conexiones y privacidad

Al tocar la marca, **Quiénes somos → Conexiones y privacidad** distingue el perfil cifrado en el teléfono de la información publicada en XRPL. XAVUO no opera servidores propios ni guarda una copia central de tus datos. No integra publicidad ni analítica. El panel detalla los nodos públicos, las pasarelas IPFS para NFT, el faucet opcional y las consultas de avisos locales de Testnet. Muestra los destinos y los datos que pueden ver.

## Enviar varios mensajes seguidos

En chats y canales puedes escribir y enviar otro texto mientras XRPL valida el anterior. **Preparando envío…** indica que se está preparando la operación. **En cola** indica que el texto sigue sin firmar. Se conserva el orden dentro de cada conversación. Hay espacio para hasta 32 textos en espera por billetera, sujeto al tamaño disponible en el almacén. Los borradores que no envías quedan fuera de la cola.

Cada texto en cola se guarda en el perfil cifrado de esa billetera. Tras bloquear o cerrar la aplicación, abre el chat o canal correspondiente para reanudar. Los textos sin firmar se quedan en ese dispositivo y no se incluyen en las copias portátiles. Un aviso de error de guardado significa que el texto sigue solo en memoria. Las operaciones ya firmadas conservan su hash y pasan a **Esperando validación**. La retirada de la cola y el guardado de la transacción firmada se hacen juntos, antes de enviarla a XRPL.

### Mensajes directos largos y envío inmediato

Hasta 712 bytes UTF-8 se conserva el formato habitual. De 713 a 4.776 bytes se envían de dos a ocho transacciones en la misma red, con hasta 600 bytes de texto por parte. Se necesita una versión compatible en los dos extremos. Cada parte es un Payment de 1 drop al contacto más hasta 100 drops de comisión. El máximo por texto es 808 drops. El editor indica el número de partes y el tope de gasto.

El identificador aleatorio, la huella SHA-256 del texto completo, el índice y el número de partes viajan dentro de cada sobre XV04 cifrado y firmado. Las transacciones son independientes. Si se interrumpe el envío, las partes ya validadas permanecen en XRPL. La cola cifrada comprueba el historial antes de firmar la parte siguiente. El chat muestra el texto cuando se ha verificado el conjunto, con un único indicador de lectura asociado a la última parte numerada. Desde el menú se puede consultar cada transacción. Los textos largos no admiten edición. Los grupos conservan su formato anterior.

En Testnet se respeta la preferencia de confirmación. En Mainnet cada firma requiere confirmación por defecto. Para enviar textos directos de inmediato, entra en **Configuración de la billetera → Mensajes con un toque** y autoriza con PIN o biometría. Un campo vacío habilita el envío sin límite diario. Si indicas un número, se cuentan las transacciones firmadas en este dispositivo por día UTC, incluidas las que no llegan a validarse. El contador se guarda antes del envío y sobrevive a la desactivación. Al reactivar, la autorización anterior no sirve para textos en cola. Los permisos no se exportan. Los recibos automáticos conservan su contador independiente y los pagos, NFT y cambios de cuenta siguen requiriendo confirmación.

El laboratorio independiente `mobile/lab/multipart-testnet.mjs` requiere autorización explícita y dos cuentas efímeras. Con un texto sintético de 1.500 bytes se validaron tres pagos en Testnet de 1 drop y 10 de comisión cada uno. Se reconstruyó un único mensaje tras repetir la lectura del historial. Las pruebas del modo privado de Mainnet se ejecutan con conexiones simuladas.

Ante una cancelación de la firma o un fallo de preparación la cola de esa conversación se detiene. Desde la burbuja puedes reintentar o descartar el texto pendiente. Las entregas de grupo comprueban los destinatarios, los permisos y el modo de cifrado antes de firmar. Los lotes parcialmente entregados mantienen su flujo de reanudación.

## Red y billeteras

En **Ajustes → Red y billeteras** selecciona una sola red y una identidad. Una red vacía permite añadir una cuenta. El cambio cierra el chat y conserva por separado los contactos, la cola, las claves, el saldo consultado, el historial y las preferencias de cada billetera. Una operación ya enviada puede validarse aunque cambies de red. Se reconcilia al volver. Las cuentas inactivas no se consultan. Los avisos de fondo solo funcionan en Testnet. La interfaz identifica la red activa aunque el identificador nativo de desarrollo siga siendo el de Testnet.

- Una dirección clásica por sí sola no identifica la red. **Mi identidad → Billeteras NFT** guarda referencias de consulta asociadas a la red elegida. La lista se consulta al abrir una dirección y no concede derechos de avatar, acceso ni firma. Sin billetera activa se puede consultar desde el selector.
- La compilación privada permite elegir la red al crear o recuperar una identidad XAVUO. Cada billetera nueva usa palabras propias. Es necesario conservar las dos frases de cada una. No introduzcas semillas de otras aplicaciones. Los dominios de derivación, huella y cifrado separan las redes. Los códigos de contacto llevan el prefijo `xavuo-tn-v2` o `xavuo-mn-v2`. Compara la huella con el contacto por un medio independiente.
- La creación es local y gratuita. La activación de Mainnet requiere XRP real. Permite enviar saldo disponible. La reserva permanece en la cuenta y no se ofrece eliminarla. Los eventos de contacto y recibos manuales exigen confirmar cada gasto. En la compilación privada se pueden autorizar por separado los textos directos y los recibos automáticos para una billetera concreta. La app comprueba red, destinatario, saldo estimado por encima de la reserva y comisión. Cada entrega de mensajería usa 1 drop y hasta 100 drops de comisión. No hay reenvío automático. Un pago fallido incluido en el ledger puede cobrar comisión.
- Mainnet admite mensajes directos, contactos, notas locales, NFT y consultas de saldo, actividad y líneas. La app mantiene el bloqueo mientras haya claves de Mainnet en cualquier perfil. Las identidades comparten el mismo almacén local cifrado y el mismo desbloqueo del dispositivo. La separación de datos es lógica. Una persona que desbloquee la app puede cambiar de billetera.
- El lector comprueba la red 1 o 0, la frescura y la cobertura mediante [server_info](https://xrpl.org/docs/references/http-websocket-apis/public-api-methods/server-info-methods/server_info) en [nodos públicos XRPL](https://xrpl.org/docs/tutorials/public-servers). El nodo ve la IP y las consultas. El ledger publica direcciones, horas, importes, comisiones y Memos cifrados. El primer inicio y el logo de XAVUO muestran el recorrido de un mensaje directo.
- El indicador de compilación privada se resuelve al empaquetar con Metro. Su ausencia deshabilita la firma real. No es una barrera contra quien modifique el código. Ninguna compilación está aprobada para distribución. Las pruebas automatizadas del flujo de gasto usan conexiones simuladas y material efímero.

El resto de los ensayos y las instrucciones de envío de este documento corresponden a Testnet. Usa identidades desechables y mensajes sintéticos.

## Probar el cliente

La pantalla de bienvenida presenta el símbolo aprobado, la marca y el acceso para crear o recuperar identidad. Toca la marca de la cabecera para abrir **Acerca de XAVUO** y consultar la red. En ajustes se puede cambiar el idioma (inglés, español o alemán), el tema, las vibraciones y el movimiento. Se respeta la reducción de movimiento del sistema.

1. Crea una identidad de prueba. Se generan dos secretos independientes de 24 y 12 palabras. Anota y comprueba las 24 palabras de la semilla en orden. En otra hoja anota y comprueba las 12 de la passphrase. La app propone cuatro opciones para cada posición. Un error mantiene la posición hasta corregirla. Al terminar, establece un PIN local de seis dígitos.
2. Abre el perfil para ver la dirección de transporte y la huella. La recuperación desde una instalación limpia deriva los mismos datos de identidad. Compara la huella con tu copia de confianza antes de crear el perfil.
3. En Mensajes puedes abrir una conversación cifrada. En Grupos puedes crear un grupo o una comunidad. Notas abre las bóvedas privadas. Contactos muestra las identidades vinculadas. Desde **Contactos → ⋮ → Alias privado** o tocando el nombre en el chat, puedes asignar o quitar un alias por billetera. Los alias anteriores vuelven a mostrarse si siguen guardados. Se incluyen en la copia cifrada, nunca en la tarjeta ni en el perfil enviado. La búsqueda admite alias, nombre compartido y dirección.
4. Bloquea el cliente, reinicia y comprueba que el contenido local solo reaparezca tras autenticarte con tu PIN o la biometría que hayas activado. Si olvidas el PIN, revisa **¿Olvidaste tu PIN?** sin confirmar el borrado durante esta prueba.

## Acceso, avisos y saldo

- El bloqueo está activo de forma predeterminada. En **Ajustes → Seguridad → Bloqueo automático** puedes elegir 1, 2, 5, 10, 15 o 30 minutos de inactividad, o **Nunca**. Tocar, deslizar y escribir reinician el plazo. La sincronización automática no lo reinicia. Con el bloqueo activo, incluso si eliges Nunca, la app vuelve a bloquearse al pasar a segundo plano.
- En instalaciones sin claves reales, **Desactivar bloqueo** requiere aceptar el aviso de riesgo e introducir el PIN actual. Cualquiera con acceso al teléfono desbloqueado podrá abrir el perfil, leer chats y firmar operaciones. El perfil sigue cifrado en disco. Para abrirlo automáticamente, iOS guarda una copia de la clave local en Keychain limitada a ese equipo desbloqueado. Android guarda una copia cifrada con una clave de Android Keystore. Al desactivar el bloqueo se desactiva también la biometría de la app. Conserva tu PIN. Al volver a activar el bloqueo o tocar **Bloquear ahora**, se elimina el acceso automático y vuelve a regir ese PIN. Las contraseñas adicionales de las bóvedas se mantienen.
- Activar el acceso biométrico requiere autenticarte con el sistema. Cualquier biometría admitida y registrada en ese dispositivo podría abrir tu perfil. Usa el PIN si cambia el registro biométrico y vuelve a configurar el acceso.
- **Ajustes → Seguridad → Cambiar PIN** pide el PIN vigente y dos veces uno distinto. Vuelve a proteger el perfil con una nueva clave local. Si usas biometría, autoriza el acceso del sistema. Se verifica la escritura antes de retirar la credencial anterior. La dirección, las claves de mensajería y las contraseñas de bóveda se conservan.
- La [protección de iOS](https://developer.apple.com/documentation/security/secaccesscontrolcreateflags/biometrycurrentset) guarda una copia de la clave local en Keychain, ligada al dispositivo y al conjunto biométrico. En [Android](https://developer.android.com/identity/sign-in/biometric-auth) una clave AES-GCM de Android Keystore requiere autenticación biométrica por uso para abrir la copia envuelta. El identificador local de cada perfil separa las credenciales. El bloqueo local protege todas las billeteras de la instalación. El código usa las claves en la memoria de la app durante la sesión. No garantiza su borrado completo en memoria gestionada.
- El emisor cifra cada texto con una clave aleatoria y la envuelve para ambas identidades. Una clave privada firma el mensaje. Otra firma localmente la transacción XRPL. Las claves públicas permiten verificar las firmas. Solo la transacción firmada con el Memo cifrado sale hacia el nodo por WebSocket. Los secretos de transporte permiten firmar operaciones en la cuenta de prueba.
- En Testnet, la confirmación de cada texto indica la ruta **Ajustes → Chats → Mensajes con un toque**. Esta opción permite enviar texto directo o de canal al pulsar la flecha. En cada entrega el destinatario recibe 1 drop de prueba y la comisión de red tiene un tope de 100 drops. El cliente guarda la transacción antes del envío. El ajuste no autoriza recibos, cambios de acceso, perfiles, respaldos, reintentos ni líneas de confianza.
- Los contadores por chat y de la pestaña **Mensajes** son locales. El primer recorrido fija la referencia. Se cuentan textos directos nuevos autenticados de contactos verificados. La búsqueda, las ediciones y el historial antiguo quedan fuera. Ver los mensajes recientes del chat los marca localmente como leídos. De forma predeterminada, leer no genera transacciones. Los canales tienen contadores separados por espacio y canal.
- Con la biometría activa, la app solicita la huella o Face ID al entrar y al regresar del segundo plano. Cancelar permite usar el PIN o reintentar manualmente. La acción **Bloquear ahora** y el bloqueo por tiempo mantienen la app bloqueada hasta una acción del usuario. El símbolo permanece quieto durante la autenticación. La animación de éxito espera a que la app vuelva a estar visible y respeta la reducción de movimiento. Tras el desbloqueo biométrico de iOS, la transición está programada para 640 ms en total o 150 ms con movimiento reducido. Estas cifras excluyen el reconocimiento del sistema y la apertura del perfil.
- **Sonido con XAVUO abierta**, **Notificaciones e icono** y **Avisos en segundo plano** se activan por separado en Ajustes. El último también activa las notificaciones. Elige **Sin sonido**, **Cascada**, **Latido** o **Destello**. Toca un tono para escucharlo y guardarlo. El modo silencioso y los controles del sistema pueden impedir la reproducción. Los avisos en segundo plano usan el sonido del sistema si está habilitado. Consulta los [derechos y archivos de audio](AUDIO.md). Solo en compilaciones de depuración, para comprobar el permiso del sistema sin enviar nada, toca **Probar avisos** y sal a la pantalla inicial del teléfono. Tras siete segundos busca un aviso de prueba y el indicador del icono. Desbloquea XAVUO para quitar la prueba. En Android el proceso debe seguir vivo para la demostración y el [lanzador puede mostrar un punto](https://developer.android.com/develop/ui/views/notifications/badges). El botón de ajustes del sistema permite revisar permisos.
- El control opcional de segundo plano permite guardar fuera del perfil cifrado la dirección pública de Testnet, el último ledger consultado, el recuento, un texto genérico y la preferencia de sonido. El nodo podrá ver la IP y la cuenta. Al desactivarlo se elimina la configuración local de consulta. La consulta no carga claves de sesión ni envía transacciones.
- [iOS](https://developer.apple.com/documentation/backgroundtasks/choosing-background-strategies-for-your-app) y [Android](https://developer.android.com/reference/android/app/job/JobScheduler) deciden cuándo conceder tiempo de ejecución. La consulta abre un WebSocket breve hacia un nodo de Testnet, comprueba la red y examina hasta 50 transacciones recientes. Busca operaciones validadas con el formato XV03 o con el formato XV04 de 947 bytes sin descifrar mensajes. El segundo formato también incluye solicitudes de contacto, cambios de perfil, ediciones y otros eventos de grupo. El recuento es provisional y puede incluir desconocidos, contactos bloqueados o datos que se descarten después. El aviso es genérico. Solo la sincronización desbloqueada autentica el contenido y actualiza el recuento definitivo. Puede haber retrasos u omisiones, especialmente si el sistema restringe la batería o se fuerza el cierre. La prueba local de siete segundos comprueba la presentación de notificaciones, no la ejecución de estas consultas.
- **Mi identidad** solicita por WebSocket el saldo y la [reserva estimada](https://xrpl.org/docs/concepts/accounts/reserves) de la cuenta en un mismo ledger validado. El disponible descuenta la reserva estimada antes de la próxima comisión. La sección de uso suma los envíos de transporte de 1 drop del historial local, incluidos eventos y publicaciones, con las comisiones conocidas. Los respaldos AccountSet y las operaciones ajenas a ese historial quedan fuera. Volver a consultar el historial permite completar comisiones antiguas si el nodo conserva esas transacciones.

- Bajo el disponible, **≈ mensajes directos** indica cuántos envíos completos permite el saldo tras restar la reserva. Se divide en drops enteros por el coste de una entrega, 1 drop más la [comisión de la red](https://xrpl.org/docs/references/http-websocket-apis/public-api-methods/server-info-methods/fee) al consultar. Toca el indicador para ver el cálculo o desliza hacia abajo para actualizarlo. La cifra puede variar y no descuenta operaciones pendientes. En grupos cada destinatario consume una entrega. Si la comisión no está disponible o supera el límite de 100 drops, se conserva el saldo sin mostrar una cifra especulativa.

### Billetera de Testnet

En **Mi identidad → Actividad en XRPL** puedes consultar [account_tx](https://xrpl.org/docs/references/http-websocket-apis/public-api-methods/account-methods/account_tx), filtrar las páginas cargadas y revisar cada operación, sus Memos en hexadecimal y el JSON. La consulta conserva el nodo y el intervalo de ledgers de la primera página. El historial disponible depende del nodo. Para pagos validados, el valor entregado procede de los [metadatos](https://xrpl.org/docs/references/protocol/transactions/metadata). Las direcciones, las comisiones y los datos cifrados son públicos.

**Líneas de confianza** consulta [account_lines](https://xrpl.org/docs/references/http-websocket-apis/public-api-methods/account-methods/account_lines). **Recibir RLUSD** fija el [emisor de Ripple para XRPL Testnet](https://docs.ripple.com/products/stablecoin/developer-resources/rlusd-on-the-xrpl). Para otra moneda revisa el emisor y el límite. Abrir una línea requiere revisar y confirmar un [TrustSet](https://xrpl.org/docs/references/protocol/transactions/types/trustset). La app calcula de forma conservadora una reserva adicional y limita la comisión a 100 drops. La operación es pública y no transfiere tokens. La firma con billeteras externas queda fuera de esta versión.

### Al salir de la app

Con **Avisos en segundo plano** activado, la app intenta terminar la sincronización mediante una suscripción WebSocket breve a la cuenta pública. Al recibir una señal validada vuelve a consultar el historial. La escucha termina al encontrar actividad nueva, al volver a la app o al agotarse el tiempo disponible, con un máximo previsto de 20 segundos. El sistema puede interrumpirla antes. Después solo quedan las consultas diferidas. No hay un servicio de escucha permanente.

En las pruebas físicas de `baf6cbb` se confirmó en ambos equipos la solicitud biométrica al volver, el símbolo quieto y la animación de éxito una sola vez. La prueba local de avisos funcionó. Los mensajes reales aparecieron al desbloquear, sin aviso previo. Este resultado motivó añadir la escucha breve.

Con la versión `a99c454`, el iPhone mostró el aviso de un mensaje real de Testnet en segundo plano. En Android se envió el mensaje enseguida y se esperó más de 20 segundos sin recibir el aviso. El APK carecía de `ACCESS_NETWORK_STATE`, [obligatorio para programar tareas con requisito de red al apuntar a Android 14 o posterior](https://developer.android.com/about/versions/14/behavior-changes-14). Al fallar la programación, también se perdía la configuración de la escucha breve.

Con la corrección `3ec2abb`, Android mostró en segundo plano el aviso de un mensaje enviado desde el iPhone por XRPL Testnet. Se observó una pequeña demora. La prueba no midió el tiempo exacto ni permitió distinguir si el aviso llegó por la escucha breve o por la consulta programada. Queda por medir la entrega después de una suspensión prolongada.

### Pruebas manuales de acceso y avisos en la versión `f667da1`

En Android y iPhone, al intentar desactivar el bloqueo apareció el aviso de protección de claves. Tras bloquear la app, se pudo volver a entrar con huella en Android y Face ID en iPhone. Los dos teléfonos mantuvieron la orientación vertical.

Con **Mensajes** abierto en el teléfono receptor, sonó el aviso y apareció un **1** en la lista. El contador desapareció al abrir la conversación. El indicador del icono del sistema y la recepción en segundo plano quedaron fuera de esta comprobación.

## Personalizar las conversaciones

En **Ajustes → Apariencia → Color de la billetera** elige el acento de este perfil. Los chats pueden heredarlo o tener uno propio. Sigue habiendo una identidad activa por instalación.

En **Ajustes → Chats → Personalizar chats**, elige un color (Menta, Océano, Iris, Rosa o Miel) y un fondo (Liso, XRP, Olas, Estrellas o Retícula). La vista previa cambia al tocar cada opción. Las 25 combinaciones funcionan en tema claro y oscuro. La elección se guarda en el perfil cifrado local y se aplica a todos los chats directos, grupos y comunidades del dispositivo.

Para actualizar, ve al principio de la lista o conversación y desliza hacia abajo. En Mensajes, Contactos y Grupos se consulta la actividad. En Mi identidad se actualiza el saldo. El gesto nunca reenvía una operación.

Al abrir el chat, enfocar el editor o enviar se muestra el final. Al subir por el historial aparece una flecha flotante con el recuento de mensajes nuevos. En iPhone desliza desde el borde izquierdo para volver.

Mantén pulsado un mensaje validado en un chat o canal. **Revisar en blockchain** consulta la transacción por hash y coteja el pago con la entrega guardada. Si hay varios destinatarios, elige una entrega. **Copiar mensaje** lleva el texto visible al portapapeles del sistema en un toque. Ten en cuenta que otras apps podrían acceder al texto copiado. En iOS la copia se limita al dispositivo y caduca a los dos minutos. En Android se marca como contenido sensible. **Ocultar para mí** conserva el contenido y deja una marca local. Mantén pulsada la marca para volver a mostrarlo. La búsqueda y la vista previa del chat omiten el texto oculto.

**Notificar leído** está disponible para mensajes entrantes de contactos verificados. La confirmación es voluntaria y se dirige solo al autor. Tras aceptar el coste se envía un recibo cifrado XV04 vinculado al hash de esa versión mediante un Payment de 1 drop y hasta 100 drops de comisión. El estado **Leído** exige un recibo validado por la ruta inversa. No se genera una burbuja de texto adicional. Una edición posterior requiere su propia confirmación. En un chat directo, ✓ indica que el mensaje se validó y ✓✓ que se validó su confirmación de lectura. Un aviso de actividad o la desaparición del contador local no equivalen a una confirmación.

**Ajustes → Red y billeteras → ⋮ de una billetera → Configuración de la billetera → Confirmaciones de lectura automáticas** permite configurar cada cuenta sin cambiar la selección. La opción comienza desactivada. Solo envía desde la cuenta activa. Al activarlo, el último ledger validado fija el punto de partida. Solo se consideran mensajes directos nuevos durante la sincronización normal, con el chat abierto, la app en primer plano y al menos el 65 % de la burbuja en pantalla durante 650 ms. La visibilidad es una aproximación a la lectura. Se excluyen las búsquedas, los grupos, las ediciones, los mensajes ocultos, los contactos bloqueados y los recorridos de reconstrucción.

Cada confirmación automática tiene el mismo coste y la misma visibilidad pública que una manual. El envío se procesa sin abrir un diálogo ni bloquear el editor. Los textos en cola tienen prioridad. Si ya hay una transacción firmada, se espera su resolución para firmar la siguiente. La app no necesita seguir desbloqueada en segundo plano. Se descartan los avisos aún sin firmar al bloquear o cambiar de billetera. Al volver a ver un mensaje elegible puede volver a intentarse. El permiso no se transfiere a otro teléfono.

En la versión privada, activar los recibos de Mainnet requiere PIN o biometría. Se autoriza únicamente un [Payment](https://xrpl.org/docs/references/protocol/transactions/types/payment) de 1 drop por lectura al autor verificado, con hasta 100 drops de [comisión](https://xrpl.org/docs/concepts/transactions/transaction-cost). Hay 100 cupos diarios por billetera en este teléfono. El límite máximo es de **0,0101 XRP al día** para los recibos automáticos. Los recibos manuales y los demás gastos se confirman por separado y quedan fuera de este límite. Testnet conserva su configuración anterior.

Cada firma automática de Mainnet consume un cupo al guardar la operación, antes de enviarla. Si el resultado es incierto o falla, el cupo permanece consumido. El contador se renueva a las 00:00 UTC según la hora de cierre del [ledger validado](https://xrpl.org/docs/references/http-websocket-apis/public-api-methods/ledger-methods/ledger). Al desactivar se detienen las nuevas firmas y se conserva el consumo del día. Una transacción ya enviada puede validarse después. El contador pertenece al perfil cifrado local. Reinstalar, eliminar el perfil o migrar a otro equipo no conserva ese contador. Usa un solo dispositivo emisor por billetera. XRPL no impone este límite entre dispositivos.

## Grupos y comunidades en Testnet

1. En **Grupos → +**, elige el tipo de espacio y guarda. Toca los canales de arriba para cambiar de conversación. El menú **⋮** reúne los ajustes de canales, icono y participantes. Solo el propietario invita y modifica el acceso de cada contacto verificado.
2. Revisa el destinatario y el rol antes de confirmar una invitación. El invitado puede aceptarla o rechazarla. El propietario y los administradores pueden publicar en ambos tipos de canal, los miembros en canales de conversación y los lectores solo consultan. Un miembro puede salir. El propietario puede retirar el acceso. Para volver hace falta otra invitación.
3. Cada publicación se cifra por separado para cada participante activo de la última lista compartida, salvo el autor y los destinatarios bloqueados. Con cinco personas y cuatro destinatarios hay cuatro Payments, hasta 404 drops en total. El remitente ve una sola publicación. La entrega es secuencial y puede quedar parcial. Tras una interrupción comprueba la cola antes de continuar.
4. El propietario actualiza los permisos de cada miembro y usa **Personas y roles → Actualizar lista de miembros** tras cambios de participantes o roles. La lista cifrada comparte direcciones, roles y claves públicas para ese espacio, sin añadir contactos directos. Cada página contiene hasta dos tarjetas y cuesta una entrega por destinatario. En un grupo nuevo con dos personas basta el vínculo ya aceptado. Una lista nueva incompleta pausa los envíos incluso si la última página se recibe primero. Al sincronizar las páginas pendientes se reevalúa el orden del ledger. La propagación no es simultánea. Quien siga usando una lista anterior puede enviar a miembros retirados hasta sincronizar los cambios.

En pruebas locales con tres identidades, un cambio de rol en el mismo ledger que una publicación se resolvió por índice de transacción, independientemente del orden de llegada. Con cinco identidades, cuatro destinatarios necesitaron dos páginas de lista cada uno. Se probó un reinicio con el perfil cifrado, la recuperación fuera de orden y la deduplicación. Queda por verificar la entrega entre tres o más equipos físicos.

### Canales e invitaciones

Un grupo privado comienza con General. Una comunidad incluye también Anuncios. En la configuración del espacio, el propietario puede añadir canales de conversación o anuncios y elegir entre seis iconos y cinco colores. Cada cambio se guarda primero en el teléfono. Usa **Compartir cambios** para actualizar a los miembros activos verificados que tengan pendientes un icono, un color, un NFT o un canal nuevo. Revisa los destinatarios y el límite de coste. Una sola confirmación inicia la cola. Cada entrega lleva su propia firma y consume 1 drop más hasta 100 de comisión. El lote puede quedar parcialmente entregado. Reanudar comprueba los cambios de acceso y excluye entregas ya validadas. Los roles y la lista de miembros se gestionan aparte. Actualiza todos los clientes antes de compartir cambios. El campo opcional conserva el tamaño del Memo XV04.

En **Ajustes del espacio → Canales**, el propietario o un administrador pueden arrastrar las tres rayas y pulsar **Guardar orden**. La previsualización es local. Con miembros activos se confirma el envío de una actualización cifrada por destinatario. El evento debe contener exactamente los nombres actuales. Conserva el tipo, los permisos y el historial de cada canal. Dos cambios simultáneos se ordenan por versión y, en caso de empate, por la lista serializada. La convergencia requiere que lleguen las entregas. En **Conversación** escriben propietario, administradores y miembros. En **Anuncios** solo publican propietario y administradores. El botón de información resume la diferencia.

Los cambios de configuración muestran una estimación con la comisión reciente y el máximo de cada lote. Se verifica el saldo al iniciar el lote y antes de firmar cada entrega. El importe puede variar entre firmas. Si el saldo disponible es insuficiente antes de firmar, se conserva el texto. Si una transacción ya salió, se consulta el hash antes de permitir otro intento.

En espacios nuevos, **Acceso por NFT** fija el emisor y el Taxon de la colección. El cliente comprueba la cuenta creadora, el ingreso y las entregas nuevas con páginas del mismo ledger validado. Revalida también las operaciones pendientes antes de retransmitirlas y permite abandonar o revocar sin el token. Es una política del cliente. Una venta posterior no borra el historial ni expulsa por sí sola al miembro. Si alguien pierde la condición, retira su acceso y actualiza las claves antes de continuar. La comprobación no puede impedir que otra implementación omita el filtro.

Desde la lista **Grupos → ⋮ → Reconstruir historial** se vuelven a consultar los registros disponibles sin publicar transacciones.

Una invitación de un contacto verificado muestra un indicador en **Grupos** y un acceso directo desde las otras pestañas. Se cuenta una vez por invitación mientras esté pendiente. Al validar la aceptación, el rechazo o la cancelación se retira del contador. Con los avisos activados el icono combina las invitaciones pendientes y los mensajes directos sin leer. Al sincronizar en primer plano se respeta la preferencia de sonido. El aviso del sistema omite nombres y contenidos.

### Conversaciones, encuestas y avatares

El chat y los canales muestran los últimos 24 mensajes locales al entrar. Al subir se añaden páginas de 24. La búsqueda conserva el historial local completo. La paginación de pantalla es independiente de la recuperación desde XRPL.

En un canal donde puedas escribir, toca el icono de encuesta con el editor vacío. Puedes proponer de dos a cinco respuestas. Cada voto cifrado se entrega individualmente a la lista del momento. Los participantes pueden atribuirlo a su autor. Después de votar, las opciones quedan bloqueadas. Para reemplazar el voto, toca **Cambiar voto**, elige otra respuesta y revisa el coste antes de confirmar. Cancelar conserva la selección. Cuenta la última opción válida de cada cuenta según el orden validado. Cada teléfono calcula su resultado con las copias disponibles. Las entregas parciales y los cambios de membresía pueden dar resultados distintos.

### Perfil privado y perfil público

**Editar perfil** conserva el nombre, la descripción y la imagen en el perfil cifrado. Puedes enviarlos de forma privada a un contacto. **Mi identidad → Perfil público en XRPL** es opcional. Activa por separado el nombre y la descripción guardados y selecciona un NFT si quieres fijarlo. Al revisar se muestran la red, la cuenta, los valores públicos y la comisión. Cancelar conserva el estado de la red. Cada publicación requiere confirmación, incluso con envío inmediato. La firma de Mainnet solo está habilitada en la compilación privada.

Al editar, el candado identifica la copia cifrada del dispositivo. Guardarla deja intacta la versión pública. En la vista previa de envío privado, comprueba el contacto que recibirá una copia cifrada de extremo a extremo. El botón de información explica quién puede leer cada versión. En el perfil público, cada interruptor indica el estado del dato y el efecto de confirmar. Desactivar y reactivar un campo ya publicado restaura su valor público sin sustituirlo por un cambio privado. Usa **Usar versión guardada** para elegir ese cambio expresamente.

Una publicación usa un [AccountSet](https://xrpl.org/docs/references/protocol/transactions/types/accountset) sin destinatario, con un máximo de 100 drops de comisión. El ID del NFT ocupa WalletLocator, el mismo campo que usa Quorum. Quitar el NFT escribe 64 ceros. Antes de reemplazar el campo se muestra el valor anterior porque puede tener otro uso. La actualización de texto usa un [Memo](https://xrpl.org/docs/references/protocol/transactions/common-fields#memos-field) público de tipo `xavuo/profile/v1` con el par de textos en JSON UTF-8. Un campo vacío omite ese dato en la vista actual. Cambiar solo el NFT conserva los textos. Cambiar solo los textos conserva WalletLocator. Las versiones antiguas siguen siendo públicas. Nunca publiques secretos ni información sensible.

XAVUO consulta [account_info](https://xrpl.org/docs/references/http-websocket-apis/public-api-methods/account-methods/account_info) y el [historial de la cuenta](https://xrpl.org/docs/references/http-websocket-apis/public-api-methods/account-methods/account_tx) en la red activa. En Mensajes, Contactos y la ficha del chat tiene prioridad el último perfil que te compartió el contacto en privado. Se usan su nombre, descripción e imagen en conjunto, incluso si dejó la descripción vacía o eligió un icono clásico. El alias local solo reemplaza el nombre. Si no hay un perfil recibido, XAVUO consulta el perfil público al abrir la lista o el chat y aproximadamente cada minuto mientras la pantalla sigue abierta. El lector busca el último perfil válido de esa cuenta en páginas descendentes, hasta seis páginas por ciclo, y continúa por ledgers antiguos si hace falta. Depende de la cobertura del nodo. Comprueba la huella y la dirección para identificar a alguien. Un nombre o un avatar se puede repetir. Un registro local cifrado guarda el hash antes de enviar y permite comprobar una publicación pendiente sin volver a firmar.

### Galería y avatares

En **Mi identidad → Editar perfil** y en el editor del icono de un grupo, elige **Mis NFT**, **Galerías** u **Otras billeteras**. La galería oficial de Gnocchito solo está disponible en Mainnet. En Testnet puedes añadir direcciones públicas en **Mi identidad → Billeteras NFT** y elegirlas en **Otras billeteras** desde esa misma cuenta y red.

Un avatar externo lleva una flecha y la etiqueta **NFT externo** en el selector. Usa imágenes para las que tengas permiso. Al guardar el perfil en el dispositivo no se publica nada. Si compartes el perfil o los cambios del grupo, la referencia cifrada incluye la red, la dirección de origen y el ID del NFT. El receptor necesita una versión compatible. La lista de otras direcciones queda en tu dispositivo. La app comprueba periódicamente que el NFT siga en la dirección indicada. Si ya no está, muestra el icono clásico. Un fallo temporal de red permite conservar la última imagen verificada mientras siga vigente en la caché.

Elegir un avatar externo no transfiere el NFT, no concede acceso por colección y no permite fijarlo en el perfil público. El NFT fijado se muestra en tu propia cabecera y, para otros usuarios, cuando no han recibido un perfil privado tuyo. Si el NFT compartido deja de estar disponible, se usa el icono del perfil compartido.

**Mis NFT** consulta [account_nfts](https://xrpl.org/docs/references/http-websocket-apis/public-api-methods/account-methods/account_nfts) en un único ledger validado. **Gnocchito** aparece en Mainnet en el selector de NFT y en **Billeteras NFT**. La galería oficial muestra los NFT en poder de `rGmuwUhyPihWn39vTBYhqZ8VjEppoasgtV` emitidos por esa cuenta con Taxon 1. Usar una ilustración es una elección de avatar compartida, sin transferir el NFT ni conceder acceso a grupos. También se reconocen NFT fijados de la galería de Quorum si siguen en esa galería. Otras apps deciden qué colecciones admiten. Las compras quedan para una fase posterior.

El nodo XRPL ve la IP y las direcciones consultadas. La excepción para contenido IPFS se limita a imágenes y metadatos de NFT. Las pasarelas HTTPS de Filebase, Aleph y Pinata ven la IP y la ruta del contenido solicitado. Se aceptan rutas IPFS delimitadas, sin cookies, redirecciones ni enlaces arbitrarios. Se leen hasta 64 KiB de JSON y hasta 8 MiB de imagen JPEG o PNG de hasta 4096 × 4096. Al desbloquear, la app carga hasta 48 miniaturas recientes desde una caché local cifrada con AES-GCM y una clave derivada por billetera y red. Tiene un máximo de 384 KiB antes del cifrado y cada entrada caduca a las 24 horas. El sistema puede descartar los archivos antes. Las imágenes son ayudas visuales y se vuelven a comprobar en segundo plano mientras la app está abierta. Al abrir una conversación se muestra el avatar verificado recientemente mientras se consulta XRPL. La app conserva hasta 128 miniaturas, reutiliza verificaciones de menos de cinco minutos y descarta la referencia cuando confirma que el NFT ya no está en la dirección. Al bloquear la app o cambiar de cuenta o red se vacía la caché en memoria. La copia cifrada es independiente del perfil y no se exporta. Una consulta de saldo, permisos o titularidad para una operación siempre usa datos de la red. El contenido del proveedor se usa solo para presentación y puede fallar o ser incorrecto. La propiedad siempre se verifica en XRPL. Un patrón local sustituye las imágenes no disponibles.


### Claves de grupo y copias por época

MLS añade a los mensajes de texto una sesión de cifrado para el conjunto de participantes. Una rotación después de una baja impide que las claves anteriores permitan abrir textos de la nueva época. El alta es opcional. Los mensajes normales ya se cifran para cada destinatario. La activación de MLS no cambia el coste de distribución ni elimina el historial anterior.

Para usar MLS en un grupo de 2 a 12 personas, actualiza primero la lista de miembros. En todos los móviles abre **Ajustes del espacio → Cifrado del grupo**.

1. Cada miembro toca **Crear mi QR**. Si ya creó su código, toca **Mostrar QR**. Reemplazarlo invalida el anterior.
2. El propietario toca **Escanear QR de miembro** y mantiene la cámara apuntando a la secuencia hasta completar la lectura. Puede recibir a los demás en cualquier orden. Los códigos verificados pendientes se conservan en el perfil cifrado. Al reunirlos, XAVUO crea una sesión y muestra el QR de respuesta.
3. Cada miembro toca **Escanear respuesta** y lee la secuencia en la pantalla del propietario. La app verifica y aplica el código. Confirma que todos vean la misma época antes de escribir.
4. Para un cambio tras una baja, usa **Renovar claves** en el dispositivo propietario. Los participantes que continúan deben escanear la nueva respuesta. La sustitución de una sesión activa requiere confirmación.

El lector de grupo es independiente del lector de contactos. Una secuencia admite hasta 96 partes de 384 caracteres y permite pausar o avanzar manualmente. El lector reúne partes en cualquier orden y omite duplicados. El identificador de la secuencia sirve para agrupar partes. La verificación de la firma, el grupo, la cuenta y los permisos precede a la activación. El intercambio por cámara es local, sin operaciones del ledger. No intercambies capturas ni muestres el QR a terceros.

A distancia, elige **Compartir código** y un canal privado de tu confianza. La aplicación elegida recibe el código firmado, que incluye direcciones públicas. El receptor usa **Pegar código compartido → Verificar y aplicar**. No se comparten la copia histórica, el PIN, las frases de recuperación ni las claves privadas. No hay un servicio de distribución de códigos ni confirmación colectiva automática.

El módulo local procesa los textos cortos de la sesión dentro de los envíos individuales XV04. Los textos visibles se descifran al entrar en el canal con la sesión correcta. Una lectura fallida permite reintentar. El texto pendiente de descifrar conserva su indicador de no leído. El indicador MLS en una burbuja distingue estos textos. Las encuestas y la administración conservan el cifrado individual. Si un miembro sale, actualiza la lista, pulsa **Renovar claves** y reparte el código de cambio a los miembros restantes. Las altas, cambios de rol y cambios múltiples requieren códigos nuevos y una sesión nueva. Mantén un solo dispositivo emisor por identidad.

**Nueva sesión MLS** inicia otro intercambio de QR dentro del mismo espacio. Cada miembro crea un QR nuevo. El propietario los escanea y muestra la respuesta a todos. Comprueba el identificador corto de sesión y la época, que vuelve a 1. Tras una sola baja compatible, **Renovar claves** mantiene el identificador y avanza la época. No hay confirmación remota de que todos hayan escaneado la respuesta.

El propietario puede **Volver al cifrado individual**. El cambio se comunica mediante una entrega autenticada por miembro, vinculada a la sesión y al permiso vigente. Se conserva el material de lectura previo. El propietario pausa nuevas publicaciones durante un cambio parcial y puede completar las entregas pendientes. Cada receptor cambia al validar su aviso. No hay una conmutación simultánea de todos los teléfonos. Una sesión nueva requiere códigos nuevos. Actualiza todos los clientes antes de usar estos cambios.

Antes de cambiar de época, abre los mensajes pendientes y exporta una copia. El formato XVH2 autentica además el índice completo y sigue admitiendo la importación de XVH1. La copia local cifrada contiene el historial procesado por época y las claves derivadas para el archivo. No contiene el estado MLS de envío ni las claves de la billetera. Importa con la misma identidad en el mismo espacio. La importación combina el historial de lectura y conserva la sesión actual. Si cambias de dispositivo, vuelve a establecer la sesión con códigos nuevos. Un mensaje que no se abrió antes de perder la época puede quedar ilegible. Ni la copia ni las claves se publican en XRPL. Archivar mensajes permite leerlos a quien consiga la copia y los secretos de recuperación.

### Laboratorio de claves grupales

La prueba independiente en Node usa [MLS, RFC 9420](https://www.rfc-editor.org/rfc/rfc9420.html) con [ts-mls](https://github.com/LukaJCB/ts-mls) 2.0.1, sin auditoría. Desde la raíz ejecuta `npm --prefix experiments/groups ci --ignore-scripts` y `npm --prefix experiments/groups test`. Las pruebas son locales y requieren también las dependencias de la raíz.

Solo en compilaciones de depuración, en **Grupos → ⋮ → Probar rotación de claves**, cada teléfono ejecuta una prueba autónoma con tres identidades efímeras. Comprueba la lectura inicial, el rechazo de repeticiones, la exclusión de un participante, la restauración del estado de otro y el rechazo de cambios de época incompatibles. El documento local se empaqueta durante la compilación y requiere WebCrypto compatible. No recibe claves del perfil ni ejecuta transacciones. El resultado se limita a ese teléfono. Las publicaciones de la aplicación siguen usando cifrado por destinatario.

En un ensayo acotado de XRPL Testnet, los ledgers 811450 y 811453 validaron dos anuncios sintéticos MLS de 334 bytes por Memo. Cada operación usó 1 drop de transporte y 10 de comisión. Dos lectores pudieron abrir el primer anuncio recuperado del buzón. Después de retirar a uno y rotar las claves, solo el lector que permaneció pudo abrir el segundo. El alta y el cambio de época se procesaron en memoria. La bienvenida de tres participantes superó el límite de un Memo. Se ensayó su fragmentación local. Ese ensayo utilizaba un buzón distinto del transporte móvil.

### Comunidad con tres identidades en Testnet

El recorrido de `mobile/lab/community.mjs` usa los módulos del cliente móvil desde Node y el procesador MLS del laboratorio. Las tres identidades son desechables. El intercambio de códigos se hace en memoria. Las encuestas y los cambios de miembros llevan cifrado individual. Los textos usan además MLS.

| Operación | Payments validados | Ledgers de Testnet |
| --- | ---: | --- |
| Dos invitaciones y dos aceptaciones | 4 | 818058, 818061, 818064, 818067 |
| Lista de participantes | 2 | 818071, 818074 |
| Dos publicaciones concurrentes con dos destinatarios cada una | 4 | 818079 y 818082, dos en cada uno |
| Encuesta y voto | 4 | 818088, 818091, 818094, 818098 |
| Nueva lista y retirada de acceso | 2 | 818103, 818106 |
| Texto de la segunda época al miembro restante | 1 | 818110 |

Los 17 Payments llevaron Memos XV04 de 947 bytes. Cada uno transfirió 1 drop y consumió 10 drops de comisión. Las tres vistas coincidieron en una respuesta a la encuesta. El perfil retirado quedó fuera al reconstruir desde el historial y no pudo aplicar el cambio de época. El miembro restante recuperó tres textos y un único voto tras reconstruir la conversación e importar dos veces el mismo archivo XVH2. La copia solo restauró la lectura. No se publicaron claves de grupo ni archivos de recuperación.

La regresión local se ejecuta desde la raíz con `node --experimental-strip-types --test mobile/test/community.test.ts` y no usa la red. El ejecutable separado `mobile/lab/community-testnet.mjs` requiere aceptación explícita de un nuevo presupuesto por ejecución, usa el faucet y publica datos sintéticos cifrados. Nunca se ejecuta desde la aplicación ni con `npm test`. Los resultados obtenidos en Node no acreditan el uso de cámaras, la interfaz de los teléfonos ni una auditoría independiente.

### Acceso a comunidades por NFT en Testnet

El ensayo usó dos perfiles nuevos y desechables de XAVUO. El propietario conservó un NFT y entregó el segundo al invitado. Ambos NFT correspondían al mismo emisor y Taxon 6. El cliente bloqueó la invitación inicial sin el token. Una vez aceptada la oferta dirigida, los dos perfiles pudieron descifrar la publicación del grupo.

| Operación | Ledgers validados |
| --- | --- |
| Emisión de los dos NFT | 819491, 819493 |
| Oferta dirigida y aceptación por el invitado | 819496, 819498 |
| Invitación cifrada, aceptación y publicación | 819501, 819503, 819505 |
| Devolución al propietario mediante oferta y aceptación | 819507, 819509 |
| Retirada explícita del acceso | 819512 |

Tras la devolución, el cliente volvió a consultar la titularidad en un ledger validado y bloqueó la preparación de mensajes en ambos sentidos. También denegó el permiso de reenvío para el estado previo de la cola, sin retransmitir el mensaje. El texto anterior seguía en el historial antes de retirar el acceso. Perder el NFT no equivale a una expulsión automática ni revoca claves ya distribuidas.

Se validaron diez operaciones con 100 drops de comisión en total. Cuatro Payments de transporte movieron 1 drop cada uno. Las dos ofertas de NFT fueron de 0 XRP. La prueba usa las funciones móviles de preparación, recepción y autorización desde Node. No valida la interfaz ni una rotación MLS.

La regresión local se ejecuta con `node --experimental-strip-types --test mobile/test/nftGate.test.ts`. El ejecutable separado `mobile/lab/nft-gate-testnet.mjs` exige la opción explícita `--testnet-2-accounts-10-operations`, un presupuesto nuevo y autorización para cada ensayo. Realiza un solo intento por operación y consulta por hash si la respuesta es incierta. No se ejecuta en la app ni con la suite local.

### Ensayo con dos dispositivos en Testnet

En la versión `02e280f` se comprobó en iPhone y Android que el nombre y la red quedan alineados con el isotipo y que **Copiar mensaje** permite pegar el texto en el editor. La comprobación de los recibos automáticos entre teléfonos sigue pendiente.

Se creó un grupo privado en iOS y se aceptó en Android como lector. El invitado pudo consultar el canal sin escribir. El propietario añadió un canal de debate y uno de anuncios y actualizó al invitado a miembro. Android pudo escribir en el debate y solo leer los anuncios. Una publicación del debate enviada desde Android apareció una vez en iOS.

La invitación inicial se encontró al abrir Grupos en Android sin recibir aviso. La actualización `0bb88b1` añadió el indicador y los avisos de invitaciones. Tras actualizar sin desinstalar, ambos teléfonos conservaron el grupo y mostraron **Rotación verificada** en el laboratorio local. El ensayo de rotación se ejecutó independientemente en cada teléfono.

El responsable del grupo cambió el rol del miembro a administrador. Android habilitó la escritura en el canal de anuncios. Cuando el propietario retiró el acceso, el grupo desapareció en Android y siguió ausente después de reconstruir el historial. Retirar el acceso cambia los permisos del cliente. No borra copias anteriores ni demuestra una rotación de claves compartidas en ese grupo.

También se creó una comunidad en iOS. General y Anuncios aparecieron de forma predeterminada. Con la lista de Mensajes abierta en Android, una invitación a la comunidad produjo un sonido, una franja de invitación pendiente y un 1 sobre Grupos antes de abrir la pestaña. Al aceptar la invitación en Android desaparecieron la franja y el contador y quedaron visibles los dos canales de la comunidad.

Con Android en segundo plano, una nueva invitación al grupo privado produjo el aviso genérico de actividad. Al desbloquear se pudo identificar la invitación y rechazarla. Tras reconstruir el historial se conservó la comunidad activa, sin reactivar el grupo ni dejar el contador pendiente. Esta comprobación se hizo poco después de salir de la aplicación. No mide la entrega tras una suspensión prolongada. Queda pendiente probar los avisos de invitación con el iPhone como receptor.

## Notas y bóvedas privadas en Testnet

Elige uno de seis iconos y cinco colores al crear una bóveda. Para cambiarla, abre la bóveda y toca **⋮ → Icono y color**. El diseño se guarda en el perfil y en la copia cifrada exportada. Recuperar notas de Testnet mantiene la personalización local. Los respaldos de notas en XRPL no incluyen el diseño.

Usa datos ficticios. La primera entrega admite texto plano. **Guardar en el teléfono y respaldar en Testnet son acciones separadas.**

Desliza hacia abajo en Notas, en una bóveda o en el historial para consultar respaldos en Testnet. El indicador de cada bóveda cuenta versiones validadas sobre versiones conocidas. La tarjeta de cada nota distingue la versión local, la validación pendiente, una versión anterior respaldada y la versión actual validada. Las ramas parcialmente respaldadas se indican aparte. Toca el reloj y después el estado de validación para ver el ledger y el hash registrados. Una consulta incompleta o un reinicio de Testnet puede impedir recuperar una versión que se validó en su día.

1. En **Notas → Nueva bóveda** escribe un nombre. Si añades una contraseña, usa al menos 12 caracteres y guárdala fuera de la aplicación. Revisa si el botón dice **Crear con contraseña** o **Crear sin contraseña adicional**. La bóveda se abre al crearla. Vuelve a la lista y entra otra vez para comprobar si pide la contraseña. La necesitarás además de las dos frases al recuperar la bóveda. El nombre y el número de versiones se ven en el perfil desbloqueado. Las notas solo aparecen al abrir la bóveda.
2. Las notas anteriores siguen disponibles. Puedes moverlas al crear una bóveda activando el interruptor. El cambio se guarda en una sola escritura del perfil. Si aún no tienes claves activas, usa **Mensajes → +** con las frases de esa identidad.
3. Pulsa **+** dentro de una bóveda. Escribe una nota y deja de teclear durante 850 ms. Comprueba el aviso de guardado local. **Listo** espera a que termine la escritura. Un cierre forzado puede perder el último cambio pendiente. Al bloquear, el cliente oculta la vista e intenta terminar en dos segundos. Si falla, muestra un aviso tras desbloquear.
4. Escribe una ruta como `Viajes / Sur` y etiquetas separadas por comas. El icono de carpeta filtra también las subcarpetas. La búsqueda local incluye título, texto, ruta y etiquetas. Desliza los filtros para ver favoritos, archivo y papelera.
5. Toca el reloj de una nota para comparar versiones. Restaurar crea una versión y conserva el historial. Si hay cambios paralelos, elige la versión que quieres conservar como actual. La papelera conserva el contenido y no borra registros del ledger.
6. **⋮ → Exportar copia cifrada** muestra un código seleccionable con todas las versiones de la bóveda, incluidas las de la papelera. Guarda el código íntegro fuera de línea. **Notas → ⋮ → Importar copia cifrada** combina los registros con los de la misma identidad. La copia no certifica la inclusión en el ledger. Consulta el historial antes de volver a respaldar una versión importada.

### Respaldo y recuperación histórica

- En el historial, **Respaldar esta versión** pide confirmación para la versión actual. El cliente prepara un [AccountSet sin opciones](https://xrpl.org/es-es/docs/concepts/transactions/finality-of-results/canceling-a-transaction) con un Memo cifrado y una comisión máxima de 100 drops de Testnet. No transfiere fondos. La dirección, el momento, el tamaño, la comisión y los bytes cifrados quedan públicos. El nodo también ve la IP.
- El cliente reserva 1.019 bytes para los datos de un solo [Memo](https://xrpl.org/es-es/docs/references/protocol/transactions/common-fields). El cliente mide el contenido ya cifrado, con sus metadatos. Las versiones mayores quedan locales y se pueden exportar. El perfil completo tiene un límite de 1 MiB. Las revisiones ocupan espacio y esta entrega no las compacta.
- Si hay una operación pendiente, revisa su estado antes de enviar otra desde esa cuenta. El chat y los respaldos comparten la secuencia. Reintentar requiere confirmación y conserva exactamente los bytes firmados. El botón del faucet es una acción independiente y requiere confirmación.
- En una instalación limpia recupera la misma identidad con las frases de prueba de 24 y 12 palabras. Comprueba la huella. En **Notas → ⋮ → Recuperar desde Testnet**, inicia la consulta y revisa el intervalo, la cobertura y el número de versiones halladas. Abre cada bóveda con su contraseña adicional si la configuraste. Solo se pueden recuperar desde la red las versiones publicadas que conserve el nodo. El recorrido es de solo lectura, independiente del chat y limitado a 32 tramos por consulta. Testnet puede reiniciarse.
- Cada bóveda usa una clave aleatoria de 256 bits protegida mediante AES-GCM. La clave de envoltura y la del archivo tienen contextos HKDF-SHA256 distintos, derivados del material de cifrado de la identidad. La contraseña opcional interviene mediante PBKDF2-HMAC-SHA256 con 600.000 iteraciones y sal específica de la bóveda. Cada versión cifra título, cuerpo, organización, fecha y referencias. El contenedor XV05 cifra también el nombre y la clave envuelta. La implementación sigue siendo experimental.

### Comprobación de esta entrega

Las pruebas locales de `test/vault.test.ts` cubren migración, autoguardado, recuperación, conflictos, manipulación de datos y reintento tras una interrupción simulada. Ejecuta `npm test` en `mobile` para repetirlas sin escribir en Testnet.

En un ensayo independiente con el código móvil en Node, una cuenta de prueba publicó dos versiones cifradas de 389 y 433 bytes. Se validaron en los ledgers 810919 y 810921 con 10 drops de comisión cada una. Desde la identidad reconstruida se recuperaron ambas con la contraseña adicional. La segunda lectura mantuvo una nota, dos versiones y una sola versión actual. La consulta llegó al origen de esa cuenta. Esta prueba desde cero se realizó en memoria para conservar los perfiles de los teléfonos.

### Ensayo con dos teléfonos

La compilación `803c2c5` se instaló como actualización de la app existente en iOS y Android. Se verificaron la firma y el arranque de ambos clientes y la coincidencia del APK instalado con el de desarrollo. Se conservaron los perfiles y se observaron dos versiones por nota de prueba. En Android la creación de la bóveda protegida tardó en completarse y en iOS la espera se repitió al volver a abrirla. La versión inicial derivaba la clave en JavaScript dos veces durante la creación y una vez al volver a abrir.

La corrección usa las funciones nativas de Android e iOS en segundo plano. La creación deriva la clave de la contraseña una sola vez y abre la bóveda con la clave recién generada. La primera operación protegida del proceso comprueba además la compatibilidad UTF-8 con un vector de prueba público. El cliente espera como máximo 15 segundos por llamada al proveedor. Si la prueba falla o la llamada excede ese tiempo, la aplicación interrumpe la operación y conserva intacto el perfil. El formato XV05, las iteraciones y los perfiles existentes se conservan. Si interrumpiste la creación, comprueba primero si la bóveda aparece en la lista antes de volver a crearla.

### Resultados de la corrección `2d0ef44`

Se actualizó la aplicación en los dos teléfonos sin desinstalar. Se verificaron las firmas, el arranque de ambos procesos y la coincidencia del APK instalado. La prueba manual confirmó los siguientes resultados.

| Comprobación | Resultado |
| --- | --- |
| Abrir en iOS y Android las bóvedas protegidas creadas con la versión anterior | Ambas abrieron con rapidez y conservaron las versiones. No se cronometró la apertura. |
| Restaurar un texto anterior como nueva versión y repetir la consulta | La revisión restaurada y el historial se conservaron sin duplicados. |
| Respaldo de una nota ficticia desde un teléfono | La app indicó que el respaldo estaba validado y la consulta repetida recuperó la versión sin duplicarla. |
| Exportación e importación de una copia cifrada en el otro teléfono | La misma identidad conservó una sola bóveda con todas las revisiones. |

Las pruebas automáticas cubren además edición y borrado concurrentes, compatibilidad con el formato anterior y fallo de la derivación sin degradar la protección. Se ejecutaron `npm run typecheck` y `npm test` en la raíz y en `mobile`. Pasaron las 30 pruebas del laboratorio y las 37 del cliente.

### Repetir la prueba en dos teléfonos

Para repetir la prueba, conserva las identidades independientes de ambos teléfonos. No copies secretos ni códigos de una cuenta a la otra. Cada bóveda privada pertenece a su propia identidad.

1. Crea una bóveda de prueba con contraseña adicional. Deja desactivada la migración. En una nota escribe dos textos ficticios sucesivos, esperando el aviso de guardado entre cambios. Comprueba las dos versiones con el reloj.
2. Envía la app a segundo plano, vuelve y comprueba tanto el PIN como el bloqueo independiente de la bóveda. Restaura el primer texto y verifica que queda una versión nueva sin perder la segunda. Prueba la búsqueda, una subcarpeta, la papelera y la restauración.
3. Si pruebas la exportación, importa el código íntegro en el mismo perfil y verifica que se mantiene el número de versiones. Evita compartirlo o usar un portapapeles sincronizado.
4. Una lectura de **Recuperar desde Testnet** puede encontrar cero versiones si solo hay guardados locales. Comprueba que siguen intactos. Si decides publicar una versión de prueba, revisa la comisión y confirma el respaldo en ese teléfono. Mientras esté pendiente, el botón **Comprobar respaldo** dentro del panel de respaldo consulta el estado de la operación. No es necesario reenviar para consultarlo.
5. Tras la validación, repite la recuperación dos veces. Compara la cobertura y el historial. El número de versiones respaldadas puede ser menor que el total local. Para validar una recuperación desde cero se usa una identidad aislada en el laboratorio, sin borrar los perfiles físicos.

### Capacidad del perfil local

La prueba de carga de `test/vault.test.ts` corre sin red y usa una identidad sintética, una sola nota y un perfil inicialmente vacío. Serializa cada cambio, compara el tamaño con el límite nativo de 1 MiB y verifica el contenido de todas las revisiones después de reabrir, exportar e importar la última copia que cabe.

| Cuerpo por versión | Versiones recuperadas | Bytes del perfil cifrado |
| --- | ---: | ---: |
| 100 caracteres ASCII | 120 | 55 724 |
| 5 000 caracteres ASCII | 114 | 1 046 444 |
| 5 000 caracteres con relleno de tres bytes UTF-8 | 38 | 1 024 664 |

El recorrido corto se detuvo al llegar a 120 revisiones. En las otras dos series la siguiente revisión superó el límite. Estas cifras describen los datos de prueba en Node. Mensajes, contactos y otras bóvedas comparten ese espacio. La prueba no mide el rendimiento de la escritura nativa ni la capacidad del portapapeles.

## Conversaciones, solicitudes y perfil

Actualiza ambos clientes para probar los eventos de contacto. El chat de texto conserva el formato XV03. Las versiones anteriores omiten los eventos XV04. Al actualizar, usa **Volver a consultar el historial** si ya habías pasado por esos ledgers.

- **Mensajes → Chats** muestra primero los envíos pendientes o fallidos y luego las conversaciones por actividad. Busca por nombre compartido o dirección. Toca el nombre del contacto en un chat para consultar su dirección y huella. La indicación «En vivo» describe la sincronización del dispositivo con Testnet.
- **Mi identidad → Editar perfil** permite guardar un nombre de hasta 32 unidades UTF-16, una descripción opcional de hasta 100 y uno de seis avatares vectoriales con cinco colores. El perfil permanece local al guardar. En **Detalles del chat → Compartir perfil**, revisa los datos y la dirección antes de confirmar cada publicación cifrada. Cada contacto ve la versión más reciente que le enviaste. Las anteriores permanecen en el historial disponible. Los nombres y avatares no acreditan identidad.
- En **Mi identidad → Mi QR público**, muestra la tarjeta o usa **Compartir código público** para compartirla como texto. Incluye la dirección de Testnet y las claves públicas de firma y cifrado. Comprueba la huella del contacto por un canal de confianza.
- Toca la dirección para copiarla. El QR **Solo dirección · XRPL Testnet** contiene la dirección clásica sin claves públicas de chat ni identificador de red. Úsalo únicamente en Testnet.
- Al escanear o pegar una tarjeta de XAVUO, revisa la huella de un contacto nuevo. Una tarjeta ya verificada ofrece abrir el chat guardado. Si alguna clave difiere, se muestra una alerta y la tarjeta anterior se conserva.
- **Contactos → ⋮ → Ocultar contacto** retira al contacto y su chat de las listas principales. **Contactos ocultos → Mostrar contacto** los recupera. Se conservan el historial, los permisos y los grupos. La app silencia sus mensajes directos en primer plano. Al estar bloqueada, puede emitir un aviso genérico de actividad antes de identificar al remitente.

### Actualizar un perfil en los chats

**Guardar localmente** conserva la versión en el dispositivo. Para actualizar un chat, usa **Guardar y elegir contacto**, elige un destinatario y comprueba el perfil, la dirección y el coste antes de confirmar **Compartir perfil**. También puedes tocar **Cambios de perfil sin compartir** en el chat. Puedes cancelar sin perder el cambio local.

- El indicador se calcula por contacto comparando nombre, avatar y descripción con la última publicación saliente validada que aparece en el historial disponible. La misma ficha ya validada no se vuelve a enviar. La validación acredita la publicación en Testnet. La recepción depende de la sincronización del otro dispositivo.
- La cabecera muestra al interlocutor. Las tarjetas de la conversación conservan el nombre, la descripción y el avatar del momento de cada envío.
- En **Detalles del chat → Bloquear**, el filtro local detiene la recepción y el envío a ese contacto y conserva el historial. Una transacción pendiente con el contacto debe resolverse primero. Al desbloquear, la app vuelve a consultar el historial. El bloqueo no impide que una cuenta publique transacciones.

### Búsqueda y versiones de mensajes

En **Detalles del chat → Buscar en mensajes guardados** puedes buscar sin red en el texto vigente de los mensajes locales del chat. Carga páginas anteriores para ampliar la cobertura. El botón de cierre devuelve la conversación y el borrador.

En un texto propio validado, toca **…** junto a la hora para editarlo. Cada edición confirmada genera un nuevo evento cifrado XV04 y un Payment de transporte en Testnet con los mismos límites de coste que el texto. El campo avisa cuando el texto y la referencia no caben en un Memo. Los clientes antiguos pueden omitir las ediciones. Tras actualizar, vuelve a consultar el historial en ambos dispositivos.

La edición enlaza el hash de la versión anterior dentro del contenido cifrado. Solo se aplica si coinciden el autor y el destinatario y está disponible la versión referenciada. Se conserva el historial accesible desde **Editado**. Si dos ediciones parten de la misma versión, se muestra la primera validada en orden de ledger y se identifica la otra como conflicto. Las ediciones conservan los textos originales en el historial disponible de Testnet.

### Primera solicitud entre dos identidades distintas

1. Activa las cuentas de prueba según las instrucciones siguientes. En el segundo teléfono, abre **Mensajes → Solicitudes → Recibir solicitudes** si todavía no hay contactos verificados. Con contactos, la recepción se activa por defecto. Puedes pausarla sin interrumpir los chats existentes. Al reanudar, se vuelve a consultar el historial.
2. En el primer teléfono, toca **+**, escanea el QR de contacto del segundo o pega su código público de XAVUO y compara la huella completa. La dirección XRPL sola carece de las claves públicas del chat. Al confirmar la coincidencia se abre una conversación vacía. Pulsa **Enviar solicitud** y confirma el coste. Muestra después tu QR desde **Mi identidad → Mi QR público**.
3. En el segundo teléfono, abre **Solicitudes**. El primer envío compatible de una cuenta desconocida, incluso un texto, queda apartado. Solo se muestra la dirección. Usa **Verificar QR**, compara la huella completa del primer teléfono y acepta. La app autentica el contenido con la tarjeta y recupera el historial disponible. La aceptación es local y no genera un pago ni un acuse.
4. **Rechazar** descarta la solicitud hasta esa secuencia. **Bloquear** filtra también las futuras de esa dirección mientras siga bloqueada. Son decisiones locales y no borran transacciones. Hay espacio para 32 remitentes pendientes y una entrada por dirección. Si se llena, libera espacio y vuelve a consultar el historial. Al verificar una cuenta se pueden recuperar también sus mensajes anteriores.

Cada solicitud o perfil usa un Payment de 1 drop con comisión máxima de 100 drops. El tipo y los datos viajan dentro de la carga cifrada. XV04 emplea el mismo esquema de firma y cifrado que XV03, con una versión firmada diferente y 640 bytes de contenido con relleno. La versión y el tamaño del Memo son públicos. Una firma de la cuenta permite filtrar solicitudes antes de conocer la tarjeta. La identidad de mensajería requiere además la verificación del contacto.

En un ensayo con el código móvil ejecutado en Node y dos cuentas efímeras de Testnet se validaron una solicitud y un perfil ficticio de respuesta. Cada Memo ocupó 947 bytes y cada comisión fue de 10 drops. La solicitud quedó aislada antes de verificar la tarjeta. Ambas cuentas recuperaron los dos eventos sin usar la caché de mensajes.

### Teclado de Android

El contenedor nativo adapta el alto de React a los márgenes del teclado en pantalla completa. En un emulador Android de 1080 × 2400, con datos ficticios, el teclado comenzaba en la coordenada vertical 1517. El borde inferior del campo de texto quedó en 1431 y el botón en 1430, con una y con tres líneas. Al cerrar el teclado ambos volvieron a su posición inicial.

### Cierre de la fase 4 en Testnet

Se completó la prueba de concepto de mensajería y contactos con el cliente `dbe513d`. En aquella versión se aplazaron las transferencias entre usuarios y los pagos comerciales. Los Payments de este ensayo se usaron exclusivamente como transporte de mensajes cifrados en XRPL Testnet.

| Entorno | Resultado comprobado |
| --- | --- |
| Android físico | El texto y el botón de envío quedaron visibles con el teclado abierto, con una y tres líneas. Al ocultarlo, ambos volvieron a su posición. |
| Vista previa en el teléfono | **Mi identidad → Guardar y elegir contacto** permitió distinguir el perfil local de la última versión enviada al destinatario antes de confirmar. |
| Cliente móvil ejecutado en Node con dos cuentas efímeras | Se validaron un texto XV03 y una edición XV04 vinculada al original. Los Memos ocuparon 342 y 947 bytes respectivamente. Cada envío usó 1 drop y 10 drops de comisión. |
| Historial de ambas cuentas en Testnet | Al releer el historial y al reconstruir cada identidad sin caché se recuperaron ambas versiones hasta el origen de la cuenta. El cliente agrupó las dos versiones en una entrada con el texto actualizado. La búsqueda encontró el texto vigente y omitió el anterior, que seguía accesible en el historial de versiones. |
| Regresión local | Pasaron los controles de TypeScript y las 53 pruebas, 30 del laboratorio y 23 del cliente. |

La recuperación depende de la cobertura del nodo, de las dos frases de prueba y de la tarjeta verificada. El ensayo de edición se hizo con el código del cliente en Node, separado de las comprobaciones manuales de interfaz. El resultado no habilita Mainnet.

### Comprobaciones entre teléfonos

Con la versión `c4ee1f6`, la prueba manual en iOS y Android confirmó el intercambio inicial de perfiles y avatares, la privacidad del alias y la persistencia tras reabrir. El APK instalado coincidió con el de desarrollo por SHA-256. La firma y el identificador de la compilación para iOS se verificaron antes de instalarla.

Para repetir la prueba entre teléfonos que ya tienen un chat verificado, conserva ambas instalaciones y usa datos ficticios.

1. Comprueba que el PIN abre el historial anterior y que puedes cambiar de avatar. Guarda un nombre y un avatar diferentes en cada dispositivo. El guardado es local.
2. Abre los detalles del chat en cada dispositivo. Para ensayar el envío cifrado, confirma **Compartir perfil** una vez por sentido. Deja Mensajes abierto en el otro teléfono. Comprueba el nombre y avatar entrantes y una sola burbuja por envío validado.
3. Busca el contacto por su nombre compartido o dirección. Cierra y vuelve a abrir la app para verificar que se conserva el perfil recibido.
4. Desactiva temporalmente la conexión si quieres repetir la búsqueda local sin red. Tras reconectar, comprueba que las entradas siguen sin duplicarse. Las solicitudes de desconocidos requieren una identidad diferente a las ya vinculadas.

Las pruebas de `mobile/test/social.test.ts` se ejecutan sin publicar transacciones. Cubren 33 remitentes sintéticos con textos de 712 bytes, duplicados, una conversación verificada y la recuperación de una solicitud tras liberar espacio y volver a leer el historial. El archivo cifrado de prueba con 32 solicitudes y un mensaje ocupó unos 93 KiB con una prueba de sesión simulada. La cifra depende de los datos del perfil. También se verifican el orden de revisiones en un mismo ledger, la búsqueda local tras reabrir, el límite de comisión y la conciliación de perfiles pendientes sin duplicados.

## Prueba entre dos teléfonos

1. Usa identidades **diferentes**. En Mensajes → +, un perfil creado en la primera versión pide las dos frases de prueba originales una sola vez. Selecciona en orden las 24 palabras de la semilla y luego las 12 de la passphrase. Pulsa **Activar mensajería**. Se exige una coincidencia exacta de cuenta y huella antes de guardar las claves dentro del perfil cifrado. Si no tienes las frases, conserva la instalación y sus datos.
2. Si necesitas fondos en una cuenta sin activar, abre **Mi identidad → Activar cuenta Testnet** y confirma la solicitud. La app comprueba el estado de la cuenta y solicita al faucet de XRPL que financie la dirección pública. Espera la validación antes de enviar.
3. Escanea el QR del otro teléfono. Comprueba su huella completa en persona y confirma. Para el segundo escaneo vuelve a **Mi identidad → Mi QR público** en el teléfono ya vinculado. El QR solo contiene la cuenta y las claves públicas. También puedes introducir ese código manualmente. El lector usa AVFoundation o ZXing en el dispositivo. Repetir la lectura de la misma tarjeta identifica el contacto existente sin duplicarlo.
4. Elige el contacto, escribe texto sintético y comprueba la dirección antes de confirmar. Cada envío usa un Payment de 1 drop y una comisión máxima de 100 drops, con caducidad tras 12 ledgers. El límite es de 712 bytes UTF-8 para un único Memo. La prueba usa cuentas Testnet activadas en ambos extremos.
5. Con la app desbloqueada, abre el chat en ambos teléfonos. Envía desde uno y comprueba en el otro que el mensaje aparece automáticamente. Si estás leyendo mensajes anteriores, pulsa **Mensajes nuevos** para volver al final. En el encabezado, toca la dirección o los tres puntos para abrir los detalles.
6. Interrumpe la conexión después de confirmar un envío de prueba y vuelve a conectar. La aplicación debe reconciliar el pago pendiente y mostrar una sola burbuja. Si la misma transacción lleva al menos 30 segundos pendiente con el chat abierto, puedes revisar los detalles en **⋮** y confirmar un reintento con los mismos bytes firmados. Evita repetir el texto como un nuevo envío.

### Qué significan los estados

| Estado | Comprobación |
| --- | --- |
| Preparando envío | Se consultan ambas cuentas y la comisión. Se cifra y firma en el dispositivo. |
| Enviando | La transacción ya se guardó cifrada antes de intentar transmitirla. |
| Esperando validación | El resultado se consulta por historial y hash, incluso al volver a abrir la app. Un corte puede dejar el resultado indeterminado. |
| Validado | El nodo indica `tesSUCCESS` en un ledger validado. Se comprueban el hash, el importe, la ruta y el mensaje autenticado. La entrega y la lectura siguen sin confirmarse. |
| Caducado o fallido | Se conserva el último texto fallido en el perfil para poder editarlo. Comprueba el estado antes de preparar otro envío. Si la secuencia es ambigua se mantiene el pago pendiente. |

La aplicación se suscribe a la cuenta de transporte en la pantalla principal, el chat y los espacios, con la sesión abierta. [Las notificaciones de XRPL](https://xrpl.org/docs/references/http-websocket-apis/public-api-methods/subscription-methods/subscribe) solo activan consultas. Se consulta también al reconectar, cada 45 segundos durante la escucha y con mayor frecuencia si hay una transacción pendiente. Al salir de esas pantallas o bloquear la sesión, se detiene la escucha. La sincronización automática solo lee. El nodo puede relacionar la IP con la cuenta. Sin notificaciones externas en segundo plano.

### Recuperar y comprobar el historial

- En **Detalles del chat → Comprobar recuperación**, escribe ambas frases de prueba. La comprobación deriva una identidad nueva en memoria y coteja su huella antes de consultar la red. Usa la tarjeta pública del contacto verificado, sin cargar las claves o mensajes guardados para descifrar. Compara los hashes recuperados con los guardados para indicar faltantes. El perfil existente se conserva.
- Para una instalación limpia en otro equipo, usa **Recuperar identidad**, elige el método completo que corresponda al perfil, introduce ambas frases, compara la dirección y la huella y establece un PIN local. Vuelve a verificar la tarjeta del contacto desde su QR o código público. Las frases por sí solas no reconstruyen la lista de contactos. Los pagos sin validar, borradores y notas sin respaldo quedan fuera de la recuperación.
- El historial se consulta en intervalos de ledgers. Los registros más recientes aparecen primero al recuperar. Usa **Cargar mensajes anteriores** al inicio del chat para avanzar hacia atrás o **Volver a consultar el historial** para reiniciar el recorrido conservando la caché. La app distingue el inicio de la cuenta, los intervalos pendientes y las lagunas de cobertura. El historial disponible depende del nodo y de los reinicios de Testnet.
- Cada tramo solicita páginas de 30 operaciones. Los marcadores se usan dentro del mismo nodo y se vuelve a leer un ledger partido entre páginas. Hay límites de 12 páginas y 600 operaciones por tramo y 32 tramos por comprobación independiente. El perfil local cifrado conserva su límite de 1 MiB.

### Resultados de la fase 3

**Prueba de concepto completada en XRPL Testnet con la versión `afb1f63`.** La versión anterior `d8496b4` ya había demostrado el intercambio manual entre iOS y Android.

| Entorno | Prueba | Resultado |
| --- | --- | --- |
| iPhone y Android físicos | Recepción con el chat abierto, cierre y reapertura durante un envío, y comprobación de recuperación en memoria | La prueba manual confirmó llegada automática, una sola copia al reabrir y cero mensajes faltantes. Se conservaron los perfiles. |
| Cliente móvil ejecutado en Node con dos cuentas desechables de Testnet | El emisor terminó justo después de transmitir. Se volvió a abrir la cola cifrada y se consultó el historial. | Se validó un solo pago de 1 drop, con una comisión de 10 drops. El Memo de 346 bytes no contenía el marcador de texto sintético. El receptor sincronizó una sola copia. No hizo falta retransmitir. |
| Dos procesos limpios con el historial real de Testnet | Cada uno reconstruyó una identidad con sus dos frases y la tarjeta pública verificada del otro participante. | Ambos recuperaron el mismo mensaje desde el historial y alcanzaron la creación de la cuenta. El cliente rechazó la frase maestra sola. |
| Pruebas locales con respuestas de red simuladas | Pérdida de respuesta, reintento, filas repetidas y bloqueo justo después de guardar la transacción | Se reutilizaron los mismos bytes firmados, se descartaron duplicados y el bloqueo impidió transmitir sin perder el mensaje pendiente. |

La comprobación en teléfonos se hizo sin desinstalar la aplicación. El ensayo desde cero se realizó en procesos aislados. Estos resultados cubren el chat individual de prueba con un Memo por mensaje y dependen de la cobertura histórica de los nodos.

### Interoperabilidad y límites

El formato XV03 conserva los dos destinatarios del JWE del laboratorio para que emisor y receptor puedan recuperar el mensaje. El cliente usa X25519, [ECDH-ES+A256KW](https://www.rfc-editor.org/rfc/rfc7518.html#section-4.6.2), A256GCM y firma Ed25519 con bibliotecas Noble. Las pruebas cruzadas utilizan `jose` en Node. La implementación es experimental. La pérdida de ambas frases compromete el historial. El modo móvil aún no gestiona rotación, múltiples fragmentos, sincronización en segundo plano ni verificación independiente del consenso. Consulta la documentación de [account_tx](https://xrpl.org/docs/references/http-websocket-apis/public-api-methods/account-methods/account_tx) y [envío fiable](https://xrpl.org/docs/concepts/transactions/reliable-transaction-submission).

## Compilación local

En la raíz del repositorio, con Node 22.23.4 y npm 10.9.9, ejecuta lo siguiente.

```sh
npm ci
npm --prefix experiments/groups ci --ignore-scripts
npm --prefix experiments/groups run build
cd mobile
npm ci
npm run typecheck
npm test
```

El paso de compilación de `experiments/groups` genera `mobile/mls/dist/MLSCheck.html` para ambos sistemas. Repítelo al cambiar el laboratorio. El módulo móvil utiliza los adaptadores de `../experiments/native`. Conserva la estructura del repositorio. Para Metro en desarrollo, usa `npm start` en otra terminal. En las compilaciones Release se integra el bundle local.

### iOS

Se usaron Xcode 27.3 y CocoaPods 1.15.2 en macOS arm64. Instala los Pods y abre el workspace. Para un teléfono real selecciona tu equipo de firma local en Xcode y usa el identificador de desarrollo `com.xavuo.testnet`. No incluyas datos de firma en Git.

```sh
cd ios
COCOAPODS_DISABLE_STATS=true RCT_USE_PREBUILT_RNCORE=1 RCT_USE_RN_DEP=1 pod install
open Xavuo.xcworkspace
```

### Android

Configura ANDROID_HOME y JAVA_HOME. Se usaron Android SDK 36, Build Tools 36.0.0, NDK 27.1.12297006 y el JDK de Android Studio. La compilación de laboratorio usa la clave de depuración local del SDK, incluso en Release. No distribuir a través de tiendas.

```sh
cd android
./gradlew app:assembleRelease -PreactNativeArchitectures=arm64-v8a
```

## Desbloqueo en iPhone

Durante la validación biométrica, la cubierta de privacidad mantiene el isotipo fijo y muestra el estado en el idioma de la aplicación. Al volver al primer plano tras una validación correcta se reproduce la animación de éxito. Al cancelar debe aparecer el PIN. Al pasar a segundo plano, la cubierta conserva solo el isotipo. En el iPhone físico se confirmó la visualización del isotipo y el estado durante Face ID, seguidos de la animación de desbloqueo. La prueba automatizada de cancelación cubre el estado de la interfaz.

## Límites de seguridad

- La identidad se deriva en memoria. Las pruebas incluyen vectores v2 y v3. El almacén cifrado conserva las claves derivadas, las colas y el contenido de las billeteras. En modo de solo fondos guarda únicamente la clave financiera de esa cuenta y sus ajustes. La clave de transporte puede firmar pagos con el saldo de la cuenta. Las frases de recuperación no se guardan.
- El PIN y una sal secreta aleatoria de 32 bytes protegida por Keychain o Android Keystore derivan la clave con PBKDF2-HMAC-SHA256 y 600.000 iteraciones. AES-256-GCM usa un nonce aleatorio de 12 bytes en cada escritura. El archivo tiene un límite de 1 MiB. Con la protección activa, se bloquea al salir y al agotarse el plazo configurado de inactividad. La espera tras PIN erróneo es local a la ejecución.
- Los secretos y claves de sesión pasan por memoria administrada. La protección de capturas en Android y la cubierta de multitarea en iOS no garantizan confidencialidad ante un dispositivo comprometido. Evita capturas y teclados de terceros en las pantallas de respaldo. No se ha validado hardware seguro ni biometría.
- No se interpretan documentos SVG, HTML o CSS externos. La app solo renderiza trazados locales. Revisa los avisos de dependencias antes de ampliar esta superficie o publicar una versión.

Basado en la [plantilla de React Native](LICENSE-template). [Inter](https://rsms.me/inter/) se distribuye localmente bajo la [SIL Open Font License](fonts/LICENSE.txt).
