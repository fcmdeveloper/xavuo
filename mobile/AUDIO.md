# Sonidos de mensaje de XAVUO

El responsable del proyecto ha confirmado la validación de los derechos de uso de los tres efectos para XAVUO. Los titulares respectivos conservan sus derechos. La autorización comunicada para la aplicación no implica que los archivos puedan redistribuirse como recursos independientes ni que estén incluidos en la licencia del código fuente.

Se cotejaron los WAV de los paquetes originales con los recursos integrados en las compilaciones de iOS y Android. Los ZIP examinados contienen audio y metadatos técnicos. No adjuntan certificados, contratos ni datos suficientes para acreditar de forma independiente la autoría o el alcance de cada licencia. Conservar los comprobantes en el archivo privado del proyecto y cotejar los términos y posibles requisitos de atribución antes de la distribución pública.

| Nombre en XAVUO | WAV de origen | Recurso local | SHA-256 del WAV |
| --- | --- | --- | --- |
| Cascada | `a message.wav` | `a-message.wav` | `9f8141d8e4cf3e6adf2231fa2fe53819fd47200da1b567b2f2864c3e4e6269a6` |
| Latido | `Message.wav` | `message.wav` | `9a858f08c835d91969b1f2c8142f3e1de18e574517aaefb2278e2d22f83784b1` |
| Destello | `chat-message/chat-message.wav` | `chat-message.wav` | `d2d9089837e438b3e99b0e1dbc66dc87b1843677adc3f7c6f92d5ed46d828c7a` |

## Compilación

Los recursos de audio permanecen fuera de Git. Con una copia autorizada, coloca únicamente los tres WAV en `mobile/sounds/` con los nombres locales de la tabla. Verifica las huellas con `shasum -a 256 mobile/sounds/*.wav` desde la raíz. Compila de nuevo las aplicaciones nativas. No se descargan tonos durante la ejecución.

El cliente solo ofrece el selector de sonido de primer plano cuando dispone de los tres recursos. **Sin sonido** detiene la preescucha y desactiva el sonido en la app. El tono elegido se almacena en el perfil cifrado. El sistema operativo controla los avisos en segundo plano.
