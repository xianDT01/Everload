<img src="https://raw.githubusercontent.com/xianDT01/Everload/3e8b130025144bbb10397eb1269d840b71162147/everload-front/src/assets/EverloadLogo.png" alt="EverLoad" width="160">

# EverLoad

Tu centro multimedia personal, alojado en tu propio servidor.

EverLoad combina biblioteca musical local o NAS, reproductores web, descargas
multimedia, radio, cabina DJ y herramientas de audio en una misma aplicacion.
Disponible en espanol, galego e ingles.

**Beta publica: `1.0.0-beta.2` | Plataforma: `linux/amd64` (Intel/AMD de 64 bits).**
No hay imagen ARM ni etiqueta `latest` en esta beta.
Usa datos de prueba y volumenes independientes, no tu unica copia de seguridad.

![Pantalla de inicio de EverLoad](https://raw.githubusercontent.com/xianDT01/Everload/3e8b130025144bbb10397eb1269d840b71162147/docs/assets/everload-home.png)

## Novedades de 1.0.0-beta.2

- Asistente de instalacion nuevo: la carpeta de musica se elige con un buscador y se prueba antes de guardarla.
- Si no hay ninguna carpeta conectada, prepara las lineas para Docker y sigue solo cuando la detecta.
- La carpeta se indica en `.env.beta` con `EVERLOAD_MUSIC_DIR`, sin editar el Compose.
- Panel de administracion mas ordenado y roles mas seguros al aprobar cuentas.

Si vienes de la beta.1, descarga tambien el nuevo `compose.beta.yml` y haz una copia
de los volumenes antes de actualizar. Si habias cambiado el montaje de la biblioteca
a mano, pasa esa ruta a `EVERLOAD_MUSIC_DIR`.

## Que incluye

- Asistente inicial: idioma, administrador con correo y configuracion opcional de biblioteca e integraciones. Sin credenciales por defecto.
- Biblioteca musical con artistas, albumes, playlists, favoritos y cola de reproduccion.
- Reproductor Modern, ademas del escritorio de estilo Windows XP.
- Descargas de contenido compatible con yt-dlp y herramientas para convertir y recortar audio.
- Radio online, cabina DJ y chat entre usuarios.
- Panel de administracion, permisos de usuario y almacenamiento persistente.

Las funciones de servicios externos dependen de su disponibilidad, permisos y
claves. Las listas de Spotify se resuelven buscando contenido en YouTube; no se
descarga el audio directamente de Spotify. Utiliza contenido que tengas derecho
a descargar y respeta las condiciones de cada plataforma.

## Reproductor Modern

![Reproductor Modern de EverLoad](https://raw.githubusercontent.com/xianDT01/Everload/3e8b130025144bbb10397eb1269d840b71162147/docs/assets/everload-modern-player.png)

Capturas ilustrativas de una instancia configurada. La imagen Docker no incluye
canciones, cuentas, claves ni la biblioteca que aparece en las capturas.

## Instalacion rapida

Necesitas Docker y Docker Compose v2. Estos comandos son para Linux, macOS o WSL:
Ejecutalos solo para una instalacion nueva: no sobrescribas el `.env.beta` ni
regeneres el secreto JWT de una instalacion existente.

```sh
mkdir everload-beta
cd everload-beta
curl -fsSLo compose.beta.yml https://raw.githubusercontent.com/xianDT01/Everload/3e8b130025144bbb10397eb1269d840b71162147/compose.beta.yml
umask 077
printf 'JWT_SECRET=%s\nEVERLOAD_IMAGE=xiandt/everload:1.0.0-beta.2\nEVERLOAD_PORT=8080\n' "$(openssl rand -base64 48)" > .env.beta
docker compose --env-file .env.beta -p everload-beta -f compose.beta.yml pull
docker compose --env-file .env.beta -p everload-beta -f compose.beta.yml up -d
```

Abre **http://localhost:8080**. Para obtener el codigo de instalacion de un solo uso:

```sh
docker compose --env-file .env.beta -p everload-beta -f compose.beta.yml exec everload cat /app/data/setup-code
```

El asistente permite crear el administrador y entrar en el menu principal aunque
no tengas NAS ni claves de Spotify, YouTube o AcoustID. Esos pasos son opcionales.
El codigo deja de ser valido al crear el administrador. No compartas el codigo,
el archivo `.env.beta` ni tus claves.

El puerto se vincula a `127.0.0.1` por defecto. Para acceso desde la red local,
consulta la guia completa; para Internet, usa HTTPS y un proxy inverso, no
expongas directamente esta beta.

## Biblioteca local o NAS opcional

La biblioteca inicial esta vacia y montada en solo lectura. Para probar con musica
propia, indica en `.env.beta` una carpeta del servidor y vuelve a ejecutar el
`up -d` con el que arrancaste:

```env
EVERLOAD_MUSIC_DIR=/srv/test-music
EVERLOAD_MUSIC_MODE=ro
```

Con `rw` EverLoad tambien podra guardar descargas en ella.

El proceso se ejecuta sin root, con UID/GID `10001:10001`. Esa cuenta necesita
permisos de lectura y acceso a la carpeta. El asistente selecciona subcarpetas
dentro de `/app/nas_storage`, las prueba antes de guardar y, si no hay ninguna
conectada, prepara esas dos lineas a partir de la ruta de tu servidor.

## Datos y actualizaciones

Compose conserva los datos, avatares y copias en volumenes independientes de la
biblioteca. Manten el mismo nombre de proyecto (`everload-beta`) al actualizar.
Haz una copia antes de cambiar de version. **No uses `docker compose down -v`**:
elimina los volumenes y sus datos. Una imagen antigua puede requerir restaurar
tambien su copia de la base de datos.

## Estado de la beta

La imagen publicada supero las pruebas de backend y frontend, la instalacion
desde cero y la persistencia despues de recrear el contenedor. El analisis Trivy
no dejo avisos HIGH/CRITICAL corregibles sin tratar; hay cinco excepciones de Spring
revisadas como no aplicables a las funciones actuales, con alcance limitado y
caducidad. Esto no significa que la aplicacion este libre de vulnerabilidades.

- [Guia completa de instalacion y actualizacion](https://github.com/xianDT01/Everload/blob/main/docs/docker-beta.md)
- [Revision de seguridad de la beta](https://github.com/xianDT01/Everload/blob/main/docs/security-beta.md)
- [Codigo fuente y documentacion del proyecto](https://github.com/xianDT01/Everload/tree/3e8b130025144bbb10397eb1269d840b71162147)
- [Informar de un fallo](https://github.com/xianDT01/Everload/issues)

Al informar de un fallo, indica la version, navegador y pasos para reproducirlo.
No adjuntes bases de datos, contrasenas, claves API ni codigos de instalacion.
