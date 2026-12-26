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

## Licencia

[Apache-2.0](LICENSE)
