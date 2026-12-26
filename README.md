# XAVUO

Privacy is ownership.

Este repositorio contiene el desarrollo de XAVUO. La primera entrega es un laboratorio de transporte para XRPL Testnet. Aún no hay una aplicación para usuarios ni cifrado de extremo a extremo.

## Desarrollo local

Usa Node.js 22.23.4 y npm 10.9.9. Desde la raíz del repositorio ejecuta

```sh
npm ci
npm run typecheck
npm test
npm run probe -- --network testnet
```

Las pruebas unitarias se ejecutan sin red. La sonda consulta el estado, las reservas, la cobertura histórica y las comisiones de nodos públicos de XRPL Testnet. El tiempo medido incluye la conexión y las consultas. Los nodos pueden ver tu IP.

## Prueba opcional en Testnet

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

## Licencia

[Apache-2.0](LICENSE)
