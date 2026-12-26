# XAVUO

Privacy is ownership.

Este repositorio contiene los laboratorios de transporte, identidad y cifrado de XAVUO para XRPL Testnet. Usa exclusivamente datos sintéticos. El prototipo de Node.js está en desarrollo y carece de auditoría de seguridad.

## Desarrollo local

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

La protección nativa de claves en dispositivos, la rotación, la resistencia a restaurar una copia antigua de la caché y el descubrimiento de contactos desde cero siguen pendientes. Los experimentos de transporte anteriores son independientes y conservan su formato original.

### Medir sin conexión

```sh
npm run encrypted-costs -- --network testnet
```

El comando cifra textos sintéticos y cuenta fragmentos. Con la versión experimental XV02 caben 246 bytes UTF-8 en un Memo. Con 1.000 usuarios, 30 mensajes diarios, 30 días, 10 drops de comisión y 1 drop transferido por pago, las proyecciones son las siguientes.

| Bytes de texto | Pagos por mensaje | Comisiones mensuales en XRP | XRP transferidos al mes |
| ---: | ---: | ---: | ---: |
| 64 a 246 | 1 | 9 | 0,9 |
| 256 | 2 | 18 | 1,8 |
| 1.934 | 4 | 36 | 3,6 |
| 5.000 | 8 | 72 | 7,2 |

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
