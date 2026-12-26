# XAVUO

Privacy is ownership.

Este repositorio contiene los laboratorios de transporte, identidad y cifrado de XAVUO para XRPL Testnet. Usa exclusivamente datos sintéticos. El prototipo de Node.js está en desarrollo y carece de auditoría de seguridad.

## Desarrollo local

El [cliente móvil de XAVUO](mobile/README.md) está en `mobile/`. Incluye el alta y recuperación de identidad, una caché cifrada local y chat cifrado entre identidades verificadas en XRPL Testnet. El selector de red separa las billeteras y los historiales. La versión normal permite consultar NFT en Mainnet y mantiene deshabilitada la firma real. Incluye copias cifradas y migración por QR en Wi-Fi local. La variante privada experimental permite chat directo en Mainnet y transferencias de XRP, tokens compatibles y regalos NFT con autenticación por operación. No está auditada ni preparada para distribución. Los experimentos independientes de la raíz siguen en Testnet.

Usa Node.js 22.23.4 y npm 10.9.9. Desde la raíz del repositorio ejecuta

```sh
npm ci
npm run typecheck
npm test
npm run probe -- --network testnet
```

Las pruebas unitarias se ejecutan sin red. La sonda consulta el estado, las reservas, la cobertura histórica y las comisiones de nodos públicos de XRPL Testnet. El tiempo medido incluye la conexión y las consultas. Los nodos pueden ver tu IP.

## Identidad y mensajes cifrados

El laboratorio de [identidad](experiments/identity/src/identity.ts) genera dos secretos independientes en memoria. Para el prototipo se eligieron un mnemónico inglés de 24 palabras y una passphrase aleatoria de 12 palabras con suma de comprobación. Ambos se necesitan para reconstruir la identidad. Nunca introduzcas una frase de una billetera existente. Las rutas de XAVUO son experimentales y específicas de Testnet.

El perfil usa [BIP39](https://github.com/bitcoin/bips/blob/master/bip-0039.mediawiki) y [HKDF-SHA256](https://www.rfc-editor.org/rfc/rfc5869) con dominios distintos para las cuentas XRPL financiera y de transporte, firma Ed25519, cifrado X25519 y caché. El cliente de prueba solo financia cuentas de transporte. La huella SHA-256 de cada tarjeta vincula cuenta y claves públicas. Los contactos requieren comparar la huella por un canal de confianza. La prueba simula esa comparación dentro de un proceso.

Cada [mensaje directo](experiments/identity/src/messages.ts) usa [JWE General](https://www.rfc-editor.org/rfc/rfc7516) mediante [jose](https://github.com/panva/jose). Se cifra con AES-256-GCM y una clave aleatoria por mensaje, envuelta por separado para destinatario y emisor con [X25519](https://www.rfc-editor.org/rfc/rfc8037) y ECDH-ES+A256KW. Los datos autenticados vinculan versión, red y participantes en orden. Se firma la versión y el JWE completo con Ed25519 antes de fragmentar. Se comprueban ruta, firma y autenticación antes de mostrar contenido. Conservar acceso histórico implica que comprometer una de las claves de descifrado puede exponer mensajes antiguos.

La [caché](experiments/identity/src/vault.ts) guarda perfil, contactos e historial en un único registro JWE cifrado por archivo SQLite, con sal aleatoria de 16 bytes y [Argon2id](https://www.rfc-editor.org/rfc/rfc9106#section-4) de 64 MiB, tres pasadas y cuatro vías. El límite del registro es 1 MiB. Quedan visibles el esquema, la sal, el tamaño y los tiempos de escritura. Se rechazan duplicados por emisor e ID lógico y actualizaciones concurrentes obsoletas. La sesión se bloquea al cerrarla o a los cinco minutos. Los secretos de recuperación permanecen fuera de SQLite. JavaScript no garantiza borrar todas las copias en memoria.

### Rotación y recuperación

El [perfil de mensajería](experiments/identity/src/rotation.ts) mantiene la cuenta XRPL estable al cambiar las claves de firma y lectura. Cada generación usa 32 bytes aleatorios independientes. El contacto comprueba el número consecutivo, la firma de la clave anterior y la nueva huella obtenida por separado. La prueba simula la verificación externa. Un mensaje nuevo dirigido a claves retiradas se rechaza. La lectura histórica exige que el contenido figure en el índice autenticado.

El índice XR03 contiene la tarjeta del contacto, las raíces de mensajería y las huellas de los eventos de cada generación. Es un JWE cifrado con AES-256-GCM bajo una clave independiente de recuperación derivada con ambos secretos y Argon2id. Quedan fuera las palabras y las claves de las cuentas XRPL. El ensayo admite un contacto, ocho generaciones y 32 eventos. Conservar estas raíces permite recuperar el historial y amplía el impacto de perder ambos secretos.

Se puede volver a cifrar la copia del índice bajo otra passphrase conservando las claves de mensajería. Esto no cambia la derivación de la billetera ni revoca copias anteriores. Una generación mínima conocida permite rechazar índices antiguos. En una instalación sin estado queda pendiente resolver cuál es el último índice legítimo y detectar omisiones de nodos.

### Protección nativa en simuladores

Los adaptadores independientes de [iOS Keychain](experiments/native/ios/DeviceKey.swift) y [Android Keystore](experiments/native/android/DeviceKey.java) envuelven una clave sintética local de 32 bytes mediante AES-GCM. Los ensayos crean dispositivos virtuales temporales, verifican la reapertura en otro proceso, rechazan alteraciones del contexto y del contenido y comprueban el borrado de la clave. Necesitan macOS arm64 con Xcode y el runtime iOS 17.5 o un identificador compatible en IOS_RUNTIME. Para Android se usaron JDK 17 o posterior, SDK 36, Build Tools 36.0.0 y la imagen ARM64 Google Play de Android 37.0.

```sh
bash experiments/native/ios/check.sh
bash experiments/native/android/check.sh
```

La caché Node y los adaptadores móviles son ensayos independientes. Falta conectar la aplicación móvil, probar teléfonos físicos bloqueados y verificar las capacidades de hardware. No se ha acreditado protección por Secure Enclave, StrongBox ni biometría.

### Medir sin conexión

```sh
npm run encrypted-costs -- --network testnet
npm run rotation -- --network testnet --local
```

XV03 conserva las dos envolturas JWE, algoritmos y firma. Transmite los campos variables en binario y reconstruye la cabecera fija y los datos autenticados desde las tarjetas verificadas. Mantiene la lectura de XV02. La sobrecarga de XV03 es de 256 bytes más 51 por fragmento. Caben 712 bytes UTF-8 por pago frente a los 246 anteriores. No se comprime el texto. Para 1.000 usuarios, 30 mensajes diarios, 30 días, 10 drops de comisión y 1 drop transferido por pago, la proyección excluye índices, reservas y eventos adicionales.

| Bytes de texto | Pagos por mensaje | Comisiones mensuales en XRP | XRP transferidos al mes |
| ---: | ---: | ---: | ---: |
| 1 a 712 | 1 | 9 | 0,9 |
| 713 | 2 | 18 | 1,8 |
| 1.934 | 3 | 27 | 2,7 |
| 5.000 | 6 | 54 | 5,4 |

### Lote opcional de rotación con escritura en Testnet

Requiere autorización nueva por ejecución. Dos cuentas efímeras del faucet y hasta tres pagos de 1 drop con comisión máxima de 100 drops por pago. La cola SQLite temporal contiene transacciones firmadas con Memos cifrados y metadatos públicos. Se reabre antes de cada intento. El primer mensaje usa las claves iniciales del destinatario, el siguiente usa las renovadas y el tercer pago transporta el índice cifrado en sentido inverso. La rotación se prepara localmente. Un proceso limpio recibe los dos secretos por una tubería privada y el rango de ledgers, deriva la dirección y recupera el contacto y los dos mensajes por `account_tx`. El programa descarta sus secretos al terminar. Si aparece un hash y la prueba falla, consultar el historial sin repetir el lote.

```sh
npm run rotation -- --network testnet --send-three
```

### Prueba cifrada opcional con escritura en Testnet

Cada ejecución requiere autorización independiente. Genera dos identidades efímeras, usa el faucet dos veces y permite un único Payment de 1 drop con comisión máxima de 100 drops. El texto sintético de 64 bytes se cifra localmente. Direcciones, importes, momento y Memo cifrado son públicos. El cliente comprueba el hash y el historial validado del receptor, reabre su caché y reconstruye ambas identidades en el mismo proceso. Las claves se descartan al terminar. Si aparece un hash y falla la verificación, consultar el hash en Testnet sin repetir el comando. El comando antiguo de recuperación de 64 bytes solo sirve para su formato original.

```sh
npm run e2ee -- --network testnet --send-one-drop
```

## Prueba de transporte opcional en Testnet

Cada ejecución del siguiente comando crea dos cuentas efímeras, solicita XRP de prueba al faucet de Testnet y simula varios tamaños de Memo. Intenta enviar una sola transacción Payment de 1 drop con 64 bytes aleatorios. La comisión se limita a 100 drops. La transacción, sus metadatos y el Memo son públicos. Las claves se generan en memoria y no se guardan. No introduzcas secretos ni datos personales.

```sh
npm run trial -- --network testnet --send-one-drop
```

Conserva el hash que aparece antes del envío. Si la respuesta es ambigua, consulta ese mismo hash sin repetir la prueba. Cada nueva ejecución de trial iniciaría otra operación independiente.

```sh
npm run recover -- --network testnet HASH_EN_MAYUSCULAS
```

La recuperación busca el pago validado por hash y lo contrasta con el historial del destinatario en una ventana de hasta 31 ledgers. Limita la lectura a 12 páginas por nodo y descarta resultados incompletos. Solo comprueba ese evento. Testnet puede reiniciarse.

El laboratorio usa [xrpl.js](https://js.xrpl.org/) y los [nodos públicos de XRPL](https://xrpl.org/docs/tutorials/public-servers). No admite otras redes, direcciones elegidas por el operador ni claves externas.

## Fragmentación y reintentos en Testnet

El siguiente experimento requiere autorización para escribir en Testnet. Crea dos cuentas efímeras con el faucet. Intenta hasta tres pagos de 1 drop, con una comisión máxima de 100 drops por pago. Cada ejecución inicia un lote independiente. Nunca lo uses para recuperar un intento anterior.

```sh
npm run fragment -- --network testnet --send-bounded-batch
```

El lote divide 1.934 bytes aleatorios en dos fragmentos. Cada cabecera experimental ocupa 51 bytes e incluye versión, identificador aleatorio, índice, cantidad y SHA-256 del conjunto. La huella comprueba la integridad del conjunto. Todos los bytes son públicos y el formato carece de cifrado y autenticación de extremo a extremo.

El primer pago se reconcilia por hash ignorando la respuesta inicial. Si el hash aún no aparece, se comprueba la secuencia validada y el vencimiento antes de reenviar los mismos bytes firmados una sola vez. Si ya se validó sin reintentos, el laboratorio presenta una copia idéntica como control. El tercer pago ensaya el límite con 1.020 bytes independientes. Ante un resultado ambiguo, detenerse y consultar los hashes. El proceso no guarda claves ni vuelve a firmar.

Para repetir únicamente la lectura, usa el hash del primer fragmento y un ledger validado que incluya el segundo pago. El límite de búsqueda es de 128 ledgers posteriores al primero.

```sh
npm run restore -- --network testnet HASH_PRIMER_FRAGMENTO LEDGER_FINAL
```

El lector recorre un intervalo fijo con `account_tx`, hasta 12 páginas y 64 filas por nodo. Un cambio de nodo reinicia la consulta. Exige que ambos pagos sean válidos y correspondan al mismo emisor, destino e identificador. Una fila repetida se deduplica. Dos hashes de pago diferentes para la misma posición hacen fallar la verificación. El resultado solo acredita el evento comprobado dentro de ese intervalo. Compara la huella con la que imprimió el emisor.

Con `--compare` se comprueban los historiales de ambas cuentas en los tres nodos. Elige un ledger posterior al mayor vencimiento del lote. La comprobación exige los mismos dos hashes y la misma huella en todos los nodos. Si alguna fuente carece de cobertura o el emisor efímero realizó otra operación, el resultado queda sin confirmar.

```sh
npm run restore -- --network testnet HASH_PRIMER_FRAGMENTO LEDGER_FINAL --compare
```

### Medición del límite

En Testnet con xrpld 3.5.0 se validó un único `MemoData` de 1.019 bytes y se rechazó uno de 1.020 por tamaño. Se omitieron `MemoType` y `MemoFormat`. El [control de xrpld](https://github.com/XRPLF/rippled/blob/3.5.0/src/libxrpl/protocol/STTx.cpp#L643-L659) mide los bytes internos del arreglo. En este caso hay 5 bytes internos de estructura y otros 2 delimitadores al medir el campo completo dentro de la transacción. El fragmento mayor deja 968 bytes para los datos después de la cabecera experimental. Repetir la medición si cambian los campos o la versión de red. Un resultado de `simulate` por sí solo no acredita admisión.

## Cola persistente y recuperación

Este experimento de laboratorio usa la API experimental `node:sqlite` de Node 22.23.4. Está limitado a datos sintéticos de Testnet. La base en `.local/` queda fuera de Git y carece de cifrado. Antes del envío contiene una transacción firmada que podría reenviarse hasta su vencimiento. No la compartas. Las claves privadas y semillas solo se generan en memoria.

La siguiente prueba necesita autorización para dos cuentas nuevas del faucet y un solo pago de 1 drop con 64 bytes aleatorios y comisión máxima de 100 drops. Guarda el ID de ejecución. Cada ejecución de escritura crea un caso nuevo.

```sh
npm run queue -- --network testnet --send-and-crash
```

El proceso hijo registra la transacción y el cursor local, toma el trabajo una sola vez y marca su resultado como incierto antes de llamar a `submit`. Se interrumpe mediante SIGKILL sin guardar la respuesta. Otro proceso vuelve a suscribirse, espera un cierre de ledger y consulta los dos historiales con `account_tx`. Solo actualiza el cursor y el resultado juntos al confirmar el pago. Si falta evidencia o el cierre ocurrió antes del envío, conserva el intento pendiente. Este laboratorio no firma ni envía al reanudar.

Para reanudar por ID y contrastar los tres nodos después del vencimiento, ejecuta desde la misma copia local

```sh
npm run queue -- --network testnet --resume ID
npm run queue -- --network testnet --audit ID
```

La segunda consulta exige que las cuentas desechables solo tengan el pago esperado entre el cursor inicial y el último ledger permitido. La prueba independiente de reconexión desconecta el WebSocket durante nueve segundos, cambia de nodo y comprueba los hashes enlazados de los ledgers perdidos.

```sh
npm run reconnect -- --network testnet
npm run costs -- --network testnet
```

## Estimación de demanda

El modelo local calcula 30 días con 30 mensajes diarios por usuario, 968 bytes útiles por fragmento y hasta ocho fragmentos. Por cada fragmento suma una comisión de 10 drops y una transferencia de 1 drop al destinatario. También muestra un escenario de 100 drops de comisión. Con 1.000 usuarios y mensajes de 256 bytes se proyectan 30.000 pagos diarios, 9 XRP de comisiones al mes y 0,9 XRP transferidos. Para 1.934 bytes se duplican esas cifras.

Los supuestos excluyen reservas, eventos adicionales, cifrado futuro, picos, reintentos cobrados y cambios de tarifa. El cálculo no envía tráfico ni demuestra capacidad sostenible. Consulta la [guía de envío fiable](https://xrpl.org/docs/concepts/transactions/reliable-transaction-submission) y los [costes de transacción de XRPL](https://xrpl.org/docs/concepts/transactions/transaction-cost).

## Licencia

[Apache-2.0](LICENSE)
