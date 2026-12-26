# XAVUO para iOS y Android

**Prototipo Testnet de solo lectura.** Usa exclusivamente identidades y datos desechables. Nunca escribas palabras de una cartera real. Las pantallas se pueden usar sin conexión. La app consulta `server_info` por WebSocket en nodos públicos de XRPL Testnet y comprueba red 1, frescura y cobertura antes de mostrar un ledger validado. Los nodos pueden ver la IP. No hay faucet, firma de pagos, envíos ni selección de Mainnet en este cliente.

## Probar el cliente

La pantalla de bienvenida presenta el símbolo aprobado, la marca y el acceso para crear o recuperar identidad. Toca el logo para repetir la animación. En ajustes se puede cambiar el idioma (inglés, español o alemán), el tema, las vibraciones y el movimiento. Se respeta la reducción de movimiento del sistema.

1. Crea una identidad de prueba. Se generan dos secretos independientes de 24 y 12 palabras. Confirma tres posiciones y establece un PIN local de seis dígitos.
2. Abre el perfil para ver la dirección de transporte y la huella. La recuperación desde una instalación limpia deriva los mismos datos de identidad. Compara la huella con tu copia de confianza antes de crear el perfil.
3. Prueba los cuatro módulos. Mensajes guarda borradores y Grupos permite preparar un grupo. Notas y Contactos guardan registros locales. Los alias de dirección carecen de verificación de titularidad. No hay intercambio entre teléfonos, invitaciones ni sincronización de historial en esta versión.
4. Bloquea el cliente, reinicia y comprueba que el contenido local solo reaparezca al introducir el PIN. No hay restablecimiento del PIN ni migración de los registros. Desinstalar la app puede destruirlos.

## Compilación local

En la raíz del repositorio, con Node 22.23.4 y npm 10.9.9, ejecuta lo siguiente.

```sh
cd mobile
npm ci
npm run typecheck
npm test
```

El módulo móvil utiliza los adaptadores de `../experiments/native`. Conserva la estructura del repositorio. Para Metro en desarrollo, usa `npm start` en otra terminal. En las compilaciones Release se integra el bundle local.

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

## Límites de seguridad

- Se deriva la identidad experimental v2 en memoria y se comprueba contra el vector del laboratorio. El archivo local guarda identificadores públicos y contenido cifrado. No conserva las palabras ni claves privadas XRPL. Se admite un perfil por instalación.
- El PIN y una sal secreta aleatoria de 32 bytes protegida por Keychain o Android Keystore derivan la clave con PBKDF2-HMAC-SHA256 y 600.000 iteraciones. AES-256-GCM usa un nonce aleatorio de 12 bytes en cada escritura. El archivo tiene un límite de 1 MiB. La app bloquea la sesión al pasar a segundo plano o transcurridos cinco minutos. La espera tras PIN erróneo es local a la ejecución.
- Los secretos y claves de sesión pasan por memoria administrada. La protección de capturas en Android y la cubierta de multitarea en iOS no garantizan confidencialidad ante un dispositivo comprometido. Evita capturas y teclados de terceros en las pantallas de respaldo. No se ha validado hardware seguro ni biometría.
- No se interpretan documentos SVG, HTML o CSS externos. La app solo renderiza trazados locales. Revisa los avisos de dependencias antes de ampliar esta superficie o publicar una versión.

Basado en la [plantilla de React Native](LICENSE-template). [Inter](https://rsms.me/inter/) se distribuye localmente bajo la [SIL Open Font License](fonts/LICENSE.txt).
