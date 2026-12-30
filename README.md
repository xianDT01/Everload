<p align="center">
  <img src="everload-front/src/assets/EverloadLogo.png" alt="EverLoad" width="180">
</p>

<h1 align="center">EverLoad</h1>

<p align="center">
  Tu centro multimedia personal, abierto y autoalojado.<br>
  <em>Your open, self-hosted personal media hub.</em>
</p>

<p align="center">
  <a href="https://github.com/xianDT01/Everload/commits/main"><img src="https://img.shields.io/github/last-commit/xianDT01/Everload?style=flat-square" alt="Último commit"></a>
  <img src="https://img.shields.io/badge/Java-17-ED8B00?style=flat-square&logo=openjdk&logoColor=white" alt="Java 17">
  <img src="https://img.shields.io/badge/Spring_Boot-3.5-6DB33F?style=flat-square&logo=springboot&logoColor=white" alt="Spring Boot 3.5">
  <img src="https://img.shields.io/badge/Angular-17.3-DD0031?style=flat-square&logo=angular&logoColor=white" alt="Angular 17.3">
  <img src="https://img.shields.io/badge/Docker-Compose-2496ED?style=flat-square&logo=docker&logoColor=white" alt="Docker Compose">
  <a href="LICENSE"><img src="https://img.shields.io/github/license/xianDT01/Everload?style=flat-square" alt="MIT License"></a>
</p>

<p align="center">
  <a href="https://everload.duckdns.org"><strong>Instancia en producción</strong></a>
  ·
  <a href="#inicio-rápido"><strong>Inicio rápido</strong></a>
  ·
  <a href="#galería"><strong>Galería</strong></a>
  ·
  <a href="#desarrollo"><strong>Desarrollo</strong></a>
</p>

<p align="center">
  <img src="docs/assets/everload-modern-player.png" alt="Reproductor Modern con música sonando y la cola a la derecha" width="900">
</p>

## Qué es EverLoad

EverLoad reúne descargas multimedia, música local y NAS, YouTube Music, radio online, herramientas de audio y una cabina DJ en una sola aplicación web. Está diseñada para ejecutarse en tu propia red o servidor, conservar tus archivos bajo tu control y funcionar como PWA en escritorio y móvil.

El proyecto comenzó como un descargador de vídeo y ha crecido hasta convertirse en un ecosistema multimedia completo, con perfiles, permisos, notificaciones, administración, automatizaciones y una aplicación Android complementaria.

> EverLoad is a self-hosted media platform for downloading, organizing, discovering and playing media from a single interface.

## Funciones principales

| Área | Capacidades |
| --- | --- |
| **Modern** | Interfaz musical principal con artistas, álbumes, favoritos, historial, cola editable, letras sincronizadas, crossfade, ecualizador, temporizador y más de 20 temas, además de los que crees tú. |
| **Salas** | Escuchar juntos la misma canción al mismo segundo: cola compartida con votos, chat, reacciones, juegos, citas y fiesta con QR para quien no tiene cuenta. |
| **Descubrir** | Lo más escuchado por la comunidad del servidor y novedades por país. |
| **Playlists** | Creación, importación desde YouTube o Spotify, duplicación, orden aleatorio inteligente, enlaces compartidos y colaboración entre usuarios. |
| **Tu año y recomendaciones** | Resumen anual de escucha y playlists que se hacen solas: lo que más suena, favoritas olvidadas, sin estrenar o mezclas por artista. |
| **YouTube Music** | Búsqueda, novedades, charts, álbumes, artistas, mixes, radio automática y streaming bajo demanda. |
| **Biblioteca NAS** | Exploración, subida, streaming con rangos HTTP, ZIP, copiar, mover, renombrar, borrar y edición de metadatos ID3. |
| **Descargas** | Vídeo y audio desde YouTube, X/Twitter, Facebook, Instagram y TikTok al dispositivo; incorporación de música al NAS desde Modern. |
| **Radio online** | Emisoras nacionales e internacionales, búsqueda global, filtros, URL directa, soporte HLS y alternativas ante enlaces caídos. |
| **Cabina DJ** | Dos decks, mezclador, pitch, crossfader, EQ, filtros, hot cues, VU meters y carga desde NAS o YouTube. |
| **Herramientas de audio** | Conversión, compresión, recorte e inspección de MP3, M4A, WAV, OGG, AAC, FLAC, OPUS y WMA. |
| **Modo Windows** | Escritorio inspirado en Windows XP con explorador NAS, cinco reproductores, Music Manager, BPM Studio (mezclas a dos platos), Messenger, salas, papelera, Paint, utilidades y juegos. |
| **Chat y presencia** | Conversaciones privadas, grupos, canales de anuncios, presencia de usuarios, avisos de mensajes, edición, borrado y reacciones, canciones compartidas que suenan desde el propio chat, contenido de YouTube, zumbidos y packs de stickers propios, también con sonido. |
| **Usuarios y administración** | JWT, roles, aprobación y reactivación de cuentas, perfiles, avatares, sesiones abiertas de cada cuenta, avisos con horas de silencio, métricas de recursos, historial de descargas por usuario, auditoría, backups y mantenimiento. |
| **Experiencia instalada** | PWA, distribución de la APK Android, traducciones ES/EN/GL, avisos offline, notificaciones y controles multimedia del sistema. |

## Galería

La música, las portadas y las personas de las capturas son inventadas, salvo en radio, YouTube Music y el descargador.

### Salas

<table>
  <tr>
    <td width="50%"><img src="docs/assets/everload-rooms.webp" alt="Sala con cinco personas, cola votada, chat y reacciones"></td>
    <td width="50%"><img src="docs/assets/everload-rooms-list.webp" alt="Lista de salas con la gente que hay en cada una"></td>
  </tr>
  <tr>
    <td align="center"><strong>Una canción, una cola y un chat para todos</strong></td>
    <td align="center"><strong>Quién está dentro y qué suena en cada sala</strong></td>
  </tr>
</table>

### Modern y YouTube Music

<table>
  <tr>
    <td width="50%"><img src="docs/assets/everload-modern-albums.webp" alt="Álbumes de la biblioteca en Modern"></td>
    <td width="50%"><img src="docs/assets/everload-youtube-music.png" alt="Búsqueda en YouTube Music"></td>
  </tr>
  <tr>
    <td align="center"><strong>Biblioteca personal por álbumes</strong></td>
    <td align="center"><strong>YouTube Music dentro del reproductor</strong></td>
  </tr>
</table>

<table>
  <tr>
    <td width="50%"><img src="docs/assets/everload-recap.webp" alt="Resumen anual con minutos, artista y álbum del año"></td>
    <td width="50%"><img src="docs/assets/everload-radio.png" alt="Radio online reproduciendo una emisora"></td>
  </tr>
  <tr>
    <td align="center"><strong>Tu año en música</strong></td>
    <td align="center"><strong>Radio nacional, mundial y por URL directa</strong></td>
  </tr>
</table>

### Modo Windows

<table>
  <tr>
    <td width="50%"><img src="docs/assets/everload-windows.webp" alt="Escritorio con NAS Explorer y Media Player reproduciendo"></td>
    <td width="50%"><img src="docs/assets/everload-windows-mac.webp" alt="Reproductor con aspecto de Mac dentro del escritorio"></td>
  </tr>
  <tr>
    <td align="center"><strong>NAS Explorer y Media Player</strong></td>
    <td align="center"><strong>El mismo reproductor con aspecto de Mac</strong></td>
  </tr>
</table>

### Mezclas

<table>
  <tr>
    <td width="50%"><img src="docs/assets/everload-dj.webp" alt="Cabina DJ con dos canciones sonando"></td>
    <td width="50%"><img src="docs/assets/everload-bpm-studio.webp" alt="BPM Studio con dos platos, listas y mezclador"></td>
  </tr>
  <tr>
    <td align="center"><strong>Cabina DJ</strong></td>
    <td align="center"><strong>BPM Studio, en el modo Windows</strong></td>
  </tr>
</table>

### Descargas y herramientas

<table>
  <tr>
    <td width="50%"><img src="docs/assets/everload-youtube-downloader.png" alt="Descargador de YouTube con varias descargas en cola"></td>
    <td width="50%"><img src="docs/assets/everload-audio-tools.png" alt="Recorte de una canción"></td>
  </tr>
  <tr>
    <td align="center"><strong>Vídeo y audio al dispositivo, con cola</strong></td>
    <td align="center"><strong>Convertir, comprimir y recortar audio</strong></td>
  </tr>
</table>

<p align="center">
  <img src="docs/assets/everload-home.png" alt="Pantalla principal de EverLoad" width="760"><br>
  <strong>Pantalla principal</strong>
</p>

## Música y biblioteca

### Modern

Modern (`/modern`) es la interfaz musical principal: biblioteca, artistas, álbumes, playlists, favoritos, salas y actividad. El **modo Windows** es la experiencia de escritorio, con un reproductor que cambia de aspecto.

- Inicio personalizable y recomendaciones basadas en la actividad del usuario. Las cuentas nuevas pueden descubrir lo más escuchado por la comunidad mientras construyen sus propios gustos.
- Biblioteca completa paginada, con búsqueda y ordenación por título, artista o fecha, sin limitar la colección a una muestra inicial.
- Indexación en segundo plano, caché del catálogo y carga progresiva del inicio para reducir las esperas al consultar bibliotecas grandes.
- Reproducción con cola que se reordena arrastrando, favoritos, repetición (también de un trozo A‑B), mezcla aleatoria, crossfade, temporizador para dormir y letras cuando estén disponibles.
- **Auto-Mix** en las playlists: las canciones se mezclan solas, igualando el ritmo cuando se parece y cambiando los graves de una a otra (música del NAS).
- Ecualizador de 5 o 12 bandas, minirreproductor flotante y temas propios que se pueden exportar e importar. Más detalles en [personalización](docs/modern-personalizacion.md).
- Búsqueda rápida con `Ctrl + K`: canciones, páginas, playlists, salas y acciones desde el teclado.
- Menú lateral que se encoge y biblioteca en lista, compacta o en carátulas.
- Panel lateral «Now Playing» con carátula, progreso, volumen y visualizador, que se muestra u oculta desde la barra del reproductor.
- Para administradores y usuarios NAS, identificación de canciones por huella de audio desde la biblioteca y cambio de la portada de carpeta desde el álbum.
- Avisos de reproducción con identidad de EverLoad y carátula cuando exista. Al pulsar el aviso se abre el reproductor.
- Integración con Media Session para mostrar título, artista, álbum, carátula, progreso y controles compatibles en el navegador o sistema operativo.

### Salas: escuchar juntos

En `/modern/rooms` cada sala tiene una canción, una cola y un chat comunes. Cada persona reproduce su propia copia y el servidor marca el segundo, así que no hay audio retransmitido ni voz.

- Salas abiertas o privadas, temporales o permanentes. Se salta por votación y las canciones más votadas suenan antes.
- Opciones por sala: por turnos, adivinar quién puso cada canción y seguir con música parecida cuando se acaba la cola.
- Quedar a una hora, una vez o cada semana, con aviso.
- Pantalla para la tele con letra y un código QR: los invitados añaden y votan desde el móvil sin cuenta.
- Resumen al terminar, que se puede guardar como playlist.

Reglas y seguridad en [docs/salas.md](docs/salas.md).

### Playlists y descargas al servidor

- Pestaña **Para ti** con listas automáticas según lo que se escucha, que se pueden guardar.
- Resumen del año como historia animada, con tu música, un quiz y una tarjeta para compartir, desde Actividad.
- Importación de playlists accesibles de YouTube y Spotify; las pistas de Spotify se resuelven mediante YouTube, no como audio descargado desde Spotify.
- Duplicación, reproducción con orden aleatorio inteligente, playlists públicas y compartidas, y gestión de colaboradores.
- Enlaces a playlists dentro de EverLoad: compartir el enlace no elimina los requisitos de sesión ni los permisos de acceso.
- Búsqueda de canciones para añadir, con cancelación de solicitudes anteriores al cambiar la consulta o salir de la playlist.
- Desde las descargas de Modern se puede buscar en YouTube, explorar las carpetas de un NAS con permiso de escritura, crear carpetas y elegir el destino antes de encolar una descarga.

El descargador independiente está orientado a guardar archivos en el **dispositivo**. La incorporación de música a la biblioteca del **servidor/NAS** se realiza desde el reproductor Modern.

### Organización y propiedades

**Limpiar la biblioteca** encuentra canciones repetidas, sin datos o sin portada. Se elige la copia que se queda y las demás van a la papelera; playlists, favoritos e historial pasan a la elegida. Está disponible para administradores y usuarios NAS. Más en [docs/biblioteca.md](docs/biblioteca.md).

El explorador NAS permite trabajar con archivos y carpetas. En el modo Windows, Music Manager y las propiedades de las pistas reúnen la gestión musical: edición de título, artista, álbum y año, búsqueda de metadatos y subida de una carátula desde el equipo, según los permisos del usuario.

Los datos corregidos se sincronizan con las referencias guardadas en la biblioteca personal. Las comprobaciones de disponibilidad permiten identificar pistas a las que ya no se puede acceder, en lugar de tratarlas como canciones reproducibles. La ruta NAS debe permanecer accesible y los cambios externos pueden requerir una nueva indexación.

## Radio online

El catálogo utiliza Radio Browser y una selección de emisoras nacionales. Permite buscar por nombre, filtrar por etiquetas o ámbito geográfico y reproducir una URL directa.

- Servidores alternativos y tiempos de espera para consultar el catálogo.
- Enlaces recientes del catálogo para actualizar emisoras fijadas, conservando alternativas guardadas.
- Reproducción de emisiones de audio directo y HLS mediante `hls.js` cuando el navegador lo permite, con alternativa nativa en dispositivos compatibles.
- Cambio de enlace ante errores o conexiones sin respuesta, sin dejar el reproductor cargando indefinidamente.
- Aislamiento de los eventos de cada intento para que un error antiguo no interrumpa una emisora recién seleccionada.

La disponibilidad de las emisoras depende de sus proveedores. EverLoad no evita restricciones geográficas, certificados inválidos ni bloqueos de reproducción impuestos por terceros.

## Escritorio y administración

### Modo Windows

Un escritorio inspirado en XP: menú Inicio con usuario y avatar, iconos que se colocan, ventanas que se acoplan a los lados y una sesión que se recupera al volver ([detalles](docs/windows-escritorio.md)). La bandeja incluye volumen y calendario; la información de red es una recreación visual, no un administrador de la conexión del equipo.

- **Reproductores**: Media Player, macOS Music, foobar2000 y dos versiones de Winamp. Se cambia en **Media Player → Selector de aspectos** y todos comparten la misma biblioteca, cola y playlists.
- **Skins de Winamp**: **Inicio → Skins de Winamp** abre un catálogo con más de 100.000 skins clásicas, con buscador ([detalles](docs/windows-winamp.md)).
- **NAS Explorer**: vistas en miniatura, mosaicos, lista y detalles, árbol de carpetas, búsqueda, atajos de teclado y arrastrar para mover, copiar o subir.
- **Music Manager**: gestión de la música y sus etiquetas, para quien puede gestionar el NAS.
- **BPM Studio**: dos platos con onda, tempo y bucles, listas, efectos, mezclador y mezcla automática.
- **Programas y juegos**: Messenger, salas, YouTube, Internet Explorer, Bloc de notas, Paint, calculadora, ecualizador, papelera, Snake y Buscaminas.

Los permisos del explorador se comprueban también en el backend: `BASIC_USER` puede explorar, escuchar y descargar a su dispositivo, pero no subir ni modificar archivos del NAS; `NAS_USER` y `ADMIN` pueden gestionarlos. Solo `ADMIN` configura las rutas NAS.

### Administración

El panel de administración incorpora:

- Resumen de usuarios, descargas recientes y actividad por días.
- CPU del proceso, uso de memoria de la JVM, tamaño de la base de datos y espacio del volumen. Estas métricas corresponden al entorno de EverLoad, no a todos los contenedores del servidor.
- Historial de descargas con identificación del usuario, auditoría y logs.
- Aprobación de cuentas, gestión de roles, listado de cuentas inactivas, reactivación y eliminación.
- Gestión de rutas NAS e integraciones, copias de seguridad y modo mantenimiento.
- Mantenimiento y limpieza del historial de grupos de chat.
- Publicación de la APK Android, con versión, requisitos y notas de actualización visibles en la página de descarga.

## PWA y Android

La web puede instalarse como PWA en navegadores compatibles. EverLoad también dispone de un cliente Android complementario, cuyo código se mantiene por separado; este repositorio incluye los servicios y la página para distribuir su APK. La app descarga playlists y álbumes para escucharlos sin conexión, muestra la letra y tiene cola editable y temporizador de apagado. Su página, `/android-app`, se abre sin iniciar sesión e incluye un código QR para llegar a ella desde el móvil.

La instalación como PWA no implica descargar automáticamente la biblioteca NAS para escucharla sin conexión. La reproducción desde el servidor necesita acceso a él. El aspecto y los controles de las notificaciones multimedia dependen del navegador y del sistema operativo; la web no puede imponer sus colores o diseño nativo.

## Automatización con Telegram

EverLoad también ha servido como backend para un bot de Telegram orquestado con n8n. La automatización interpreta comandos, solicita contenido a la API y devuelve al usuario los archivos procesados.

<table>
  <tr>
    <td width="50%"><img src="docs/assets/everload-telegram-bot.png" alt="Bot de EverLoad en Telegram"></td>
    <td width="50%"><img src="docs/assets/everload-n8n-workflow.png" alt="Workflow de Telegram en n8n"></td>
  </tr>
</table>

## Arquitectura

```mermaid
flowchart LR
    Client[Web / PWA / Android] -->|HTTPS| Caddy[Caddy]
    Caddy --> App[Spring Boot]
    App --> UI[Angular SPA]
    App --> DB[(H2 persistente)]
    App --> NAS[(Biblioteca NAS)]
    App --> Media[yt-dlp / FFmpeg / BotGuard]
    App --> External[YouTube Music / Spotify / Radio]
```

| Capa | Tecnología |
| --- | --- |
| Frontend | Angular 17.3, Angular Material/CDK, RxJS, ngx-translate, HLS.js, Web Audio API |
| Backend | Java 17 (la imagen Docker usa Java 21), Spring Boot 3.5, Spring Security, Spring Data JPA, WebSocket |
| Multimedia | yt-dlp, FFmpeg, Chromaprint, jaudiotagger y RustyPipe BotGuard |
| Persistencia | H2 en volumen persistente, biblioteca NAS y backups en el host |
| Operación | Docker Compose, Caddy, HTTPS automático y health checks |
| API | REST, OpenAPI y Swagger UI |

## Inicio rápido

### Requisitos

- Docker Desktop o Docker Engine con Compose.
- Puertos `80` y `443` libres.
- Una carpeta del host para música y otra para backups.

### 1. Preparar el entorno

```bash
git clone https://github.com/xianDT01/Everload.git
cd Everload
cp .env.example .env
```

En PowerShell:

```powershell
Copy-Item .env.example .env
```

Edita `.env` y define, como mínimo, un secreto JWT aleatorio:

```env
JWT_SECRET=una_clave_aleatoria_de_32_caracteres_o_mas
CADDY_DOMAIN=localhost
CADDY_EMAIL=admin@example.com
```

Si ya sabes dónde está tu música, añade su carpeta **del servidor**; si no, el asistente te lo explica paso a paso:

```env
EVERLOAD_MUSIC_DIR=/mnt/nas/musica
EVERLOAD_MUSIC_MODE=rw   # ro = solo escuchar
```

### 2. Construir y arrancar

```bash
docker compose up -d --build
```

Comprueba el estado:

```bash
docker compose ps
docker compose logs --tail=100 everload
```

La aplicación estará disponible en `https://localhost`. Caddy utilizará un certificado local, por lo que el navegador puede mostrar un aviso la primera vez.

### Primera puesta en marcha

Una instancia nueva abre un asistente con idioma y color, alta del administrador protegida por un código de un solo uso y configuración opcional de biblioteca e integraciones. La carpeta de música se elige con un buscador y se puede probar antes de guardarla: comprueba si se lee, si se puede escribir y cuántas canciones hay. No hay credenciales predeterminadas y se puede entrar sin NAS ni claves externas.

```bash
docker compose exec everload cat /app/data/setup-code
```

El código solo se obtiene desde el servidor y queda invalidado al crear la cuenta. Las instalaciones existentes no vuelven a abrir el alta inicial. Para arrancar una instancia portable sin carpetas del host, consulta [la guía del asistente](docs/first-run.md) y `compose.first-run.yml`. No uses otro proyecto Compose para actualizar una instalación existente.

Para la beta distribuida como imagen, consulta [Docker beta](docs/docker-beta.md). `compose.beta.yml` usa una imagen versionada de Docker Hub y volúmenes independientes; la publicación queda condicionada a pruebas y comprobaciones de seguridad.

### Producción

Configura un dominio real en `.env` y apunta sus registros DNS al servidor:

```env
CADDY_DOMAIN=everload.example.com
CADDY_EMAIL=you@example.com
CORS_ALLOWED_ORIGINS=https://everload.example.com
```

Caddy solicitará y renovará automáticamente el certificado TLS cuando los puertos `80` y `443` sean accesibles desde Internet.

## Configuración

| Variable | Descripción |
| --- | --- |
| `JWT_SECRET` | Obligatoria. Secreto para firmar tokens JWT; usa al menos 32 caracteres aleatorios. |
| `CADDY_DOMAIN` | Dominio público o `localhost` para desarrollo. |
| `CADDY_EMAIL` | Correo utilizado para certificados TLS. |
| `CORS_ALLOWED_ORIGINS` | Lista separada por comas de orígenes permitidos. |
| `APP_CONFIG_PATH` | Configuración persistente de integraciones y APIs. |
| `APP_BACKUP_PATH` | Directorio persistente de backups. |
| `APP_MAINTENANCE_FLAG` | Archivo que controla el modo mantenimiento. |
| `APP_ANDROID_RELEASE_PATH` | Carpeta persistente con la APK publicada. |
| `MUSIC_HLS_CACHE_DIR` | Caché del audio preparado para HLS. |

Consulta [`.env.example`](.env.example) y [`docker-compose.yml`](docker-compose.yml) para ver la configuración completa.

## Desarrollo

### Backend

```bash
./mvnw spring-boot:run
```

En Windows:

```powershell
.\mvnw.cmd spring-boot:run
```

El backend y Swagger quedan disponibles en:

- Aplicación/API: `http://localhost:8080`
- Swagger UI: `http://localhost:8080/swagger-ui.html`

### Frontend

```bash
cd everload-front
npm ci
npm start -- --host 127.0.0.1 --port 4200
```

Angular estará disponible en `http://localhost:4200` y redirigirá las llamadas API al backend de desarrollo.

### Pruebas

```bash
./mvnw test
```

```bash
cd everload-front
npm test -- --watch=false --browsers=ChromeHeadless
```

## API principal

| Recurso | Base path |
| --- | --- |
| Primera puesta en marcha | `/api/setup` |
| Autenticación | `/api/auth` |
| Descargas | `/api/downloadVideo`, `/api/downloadMusic` y proveedores específicos |
| YouTube y YouTube Music | `/api/youtube`, `/api/ytmusic` |
| Spotify | `/api/spotify` |
| NAS y streaming | `/api/nas`, `/api/music` |
| Biblioteca personal | `/api/library` |
| Limpieza de la biblioteca | `/api/library/care/{pathId}` |
| Playlists | `/api/playlists` |
| Salas y fiestas | `/api/rooms`, `/api/party` |
| Audio | `/api/audio` |
| Chat y presencia | `/api/chat`, `/api/presence` |
| Notificaciones | `/api/notifications` |
| Récords de Snake | `/api/snake` |
| Distribución Android | `/api/app-release/android` |
| Administración | `/api/admin/*` |

## Estructura del repositorio

```text
Everload/
├── everload-front/                 Angular SPA
├── src/main/java/com/EverLoad/     Backend Spring Boot
├── src/main/resources/             Configuración y frontend compilado
├── docs/                           Documentación técnica
├── docs/assets/                    Capturas y recursos del README
├── Dockerfile                      Build multi-stage de producción
├── docker-compose.yml              Aplicación y proxy HTTPS
├── Caddyfile                       Reverse proxy y TLS
└── pom.xml                         Build Maven
```

## Documentación

| Tema | Documentos |
| --- | --- |
| Instalación | [Primera puesta en marcha](docs/first-run.md), [Docker beta](docs/docker-beta.md) |
| Operación | [Mantenimiento y actualizaciones](docs/maintenance-updates.md), [Memoria](docs/memory-tuning.md), [Seguridad de la beta](docs/security-beta.md) |
| Modern | [Personalización](docs/modern-personalizacion.md), [Descubrir](docs/modern-discover.md), [Resumen anual, listas automáticas y limpieza](docs/biblioteca.md) |
| Escuchar y hablar | [Salas](docs/salas.md), [Chat y reproductor flotante](docs/chat-design.md) |
| Modo Windows | [Escritorio](docs/windows-escritorio.md), [Winamp](docs/windows-winamp.md), [Panel de control](docs/xp-control-panel.md) |
| Cabina DJ | [Consola](docs/dj-console.md) |

## Idiomas

La interfaz incluye traducciones para:

- Español (`es`)
- English (`en`)
- Galego (`gl`)

Los catálogos se encuentran en `everload-front/src/assets/i18n`.

## Seguridad y datos

- No publiques el archivo `.env` ni claves de APIs.
- EverLoad no incluye credenciales de administrador predeterminadas.
- Limita las rutas NAS montadas a los directorios que realmente necesite la aplicación.
- Haz copias periódicas del volumen de base de datos, avatares, configuración y certificados de Caddy.
- Para una instalación expuesta a Internet, mantén Docker, Java, yt-dlp y las imágenes base actualizadas.

## Limitaciones conocidas

- Las descargas dependen de la disponibilidad pública del contenido y de la compatibilidad de yt-dlp con cada plataforma.
- Spotify se utiliza para resolver metadatos y pistas mediante YouTube; no se descarga audio directamente desde Spotify.
- Algunas emisoras bloquean reproducción web, cambian sus URLs o aplican restricciones geográficas.
- YouTube Music, búsqueda de carátulas, radio y automatizaciones externas requieren conexión a Internet.
- H2 es práctico para self-hosting personal, pero requiere una estrategia de backups fiable.

## Licencia

Distribuido bajo la [licencia MIT](LICENSE).

Creado y mantenido por **Xián Duán Taboada**.
