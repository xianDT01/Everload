# Modo Windows: escritorio

El estado de cada ventana sigue en `now-playing-panel.component.ts`; lo nuevo vive en ficheros aparte.

| Pieza | Fichero | Carga |
|---|---|---|
| Acoplar, cambiar de ventana y sesión | `xp-window-manager.ts` | con el escritorio |
| Avisos junto al reloj | `xp-balloon.component.ts` | con el escritorio |
| Paint | `xp-paint.component.*`, `xp-paint-tools.ts` | al abrirlo |
| Snake | `xp-snake.component.*`, `snake-game.ts` (reglas) | al abrirlo |
| Papelera | `xp-recycle-bin.component.*`, `xp-recycle-notes.ts`, `NasTrashService.java` | al abrirla |
| BPM Studio | `xp-bpm.component.*`, `bpm-analysis.ts` (onda y tempo), `bpm-mix.ts` (reglas), `bpm-sampler.ts` (efectos) | al abrirlo |
| Reproductores | `xp-media-player.component.*`, `mac-music.component.*`, `foobar.component.*` | al elegirlos |
| Biblioteca y lista que comparten | `desktop-library.ts`, `desktop-player.ts` | con el primero |
| Menús, calculadora | `player-menu.component.ts`, `xp-calculator.component.ts` | al usarlos |
| Aspecto de Music Manager, Internet Explorer, Bloc de notas y ecualizador | `xp-programs.css` | con el escritorio |
| Salas | `xp-rooms.component.ts` (la página de Modern con los colores del escritorio) | al abrirla |
| Skins de Winamp | `winamp-skin*.ts`, `winamp-skins.component.ts` | al usarlas |

`lazy-mount.component.ts` descarga un componente la primera vez que hace falta y le pasa entradas y salidas.

## Ventanas

- Arrastrar a un lado ocupa media pantalla; arriba, maximiza. Al separarla recupera su tamaño.
  Winamp, Buscaminas y Snake tienen tamaño fijo y no se acoplan.
- `Ctrl` + la tecla a la izquierda del 1 (`º` en español) cambia de ventana. `Mayús` va hacia atrás y `Esc` cancela.
  Se identifica por posición (`Backquote`), no por el carácter.
- Una ventana nueva se añade a `WINDOW_FIELDS`, además de a los `switch` del panel.

## Sesión

Se guarda en este navegador, por cuenta, en `everload.windows.session.<usuario>`: ventanas abiertas, sitio, tamaño,
orden, minimizadas, maximizadas y acopladas. Va aparte del almacén de la cuenta, que contiene el fondo de pantalla y
sería costoso reescribir en cada clic. Las conversaciones vuelven cuando llega su grupo. Lo dañado se descarta.

## Escritorio

Un clic marca un icono y dos lo abren; `Intro` también. El botón derecho tiene un menú para el escritorio, otro para cada
icono y otro para la barra de tareas. Pulsar en cualquier otro sitio cierra Inicio y los menús. `Esc` cierra lo que esté
abierto, pero no apaga el escritorio: se sale con **Inicio → Apagar**. La ventana en uso es la única con el azul fuerte.

## NAS Explorer

`xp-explorer.component` se descarga al abrirlo y es dueño de todo lo que hay dentro de la ventana; el panel solo guarda su
sitio, su título y la carpeta abierta, que es donde se guardan las descargas. `xp-explorer-files.ts` tiene lo que no toca la
pantalla (orden, tamaños, preferencias) y `xp-folder-tree.component`, el árbol, que también sirve para elegir destino.

- Menús, Atrás/Adelante/Arriba, dirección que se puede escribir, búsqueda, árbol de carpetas y barra de estado.
- Vistas en miniatura, mosaicos, iconos, lista y detalles, con columnas para ordenar. Se recuerdan por usuario.
- Teclado: `F2`, `Supr`, `F3`, `F5`, `Retroceso`, `Alt` + flechas, `Ctrl` + `A`/`C`/`X`/`V` y escribir el nombre.
- Se arrastra a una carpeta para mover, con `Ctrl` para copiar, y desde el equipo para subir.
- El servidor copia encima de lo que haya, así que antes se mira el destino y se pregunta. Mover nunca pisa nada.
- Quien no puede gestionar el NAS navega, busca, reproduce y descarga; no ve nada de cambiar archivos.

Los iconos están dibujados para Everload (`xp-explorer-icons.css`).

## Avisos

Uno cada vez: canción nueva (con «Siguiente canción»), alguien que se conecta y mensajes. La presencia se consulta cada
30 segundos con el escritorio abierto. Mientras se muestran, el aviso general de la web no se repite. Se quitan en
Panel de control → Escritorio.

## Paint

Los dibujos se envían como sticker desde un paquete propio llamado «Paint»: el chat no admite imágenes sueltas y así no
hace falta tocar el servidor. El dibujo sin terminar se conserva en el navegador.

## Reproductores

Media Player, Música de Mac y foobar2000 heredan de `DesktopPlayer`: sitio, lista, orden, búsqueda, teclado y menús. Cada uno
pone su diseño y lo que tiene de particular. Al panel solo le piden lo que declara `PlayerDesk`.

- `DesktopLibrary` lee la música una vez para todos y la vuelve a leer a los diez minutos, al cambiar de cuenta o al pulsar
  «Actualizar». Si una carpeta del NAS no contesta, se ven las demás y se reintenta la próxima vez.
- Un disco es su nombre más su carpeta, con el orden de los ficheros. Lleva el artista que tenga al menos la mitad de los temas.
- Media Player: Reproducción en curso, Guía, Biblioteca y Selector de aspectos. Mac: claro u oscuro, cola y letra al lado.
  foobar2000: lista de álbumes, pestañas y agrupado por disco mientras no se ordene por una columna.
- Las fotos del selector (`assets/images/players`) son capturas de estos mismos reproductores con canciones inventadas: si
  cambia el diseño, hay que repetirlas.
- Los iconos y formas están dibujados para Everload; no hay gráficos de los programas originales.

Los menús de los demás programas salen de `appMenus` y `openAppMenu`, con el mismo componente.

## BPM Studio

Mesa de mezclas con dos reproductores, sobre los mismos platos A y B del modo DJ (`MusicService`), así que comparten sonido
y solo se usa uno a la vez. Al empezar, pausa la música normal; en una sala, solo en ese equipo.

- El tempo se cuenta en el navegador al cargar cada canción y se guarda para no repetirlo. En las muy rápidas puede salir la
  mitad: se corrige con ×2 y ÷2, o marcándolo con TAP.
- SYNC iguala la velocidad, no el golpe: el golpe se ajusta con la tira o con − y +. Si suenan a distinto tempo, los BPM salen en rojo.
- AUTO MIX funde el final de cada canción con la siguiente de la otra lista.
- Los nueve efectos se calculan en el navegador: no hay archivos de sonido.
- No hay escucha previa por auriculares: el navegador usa una sola salida.
- Las listas y los ajustes se conservan por cuenta. Al cerrar la ventana, los platos vuelven a su estado normal.

## Skins de Winamp

Se admiten las clásicas de Winamp 2 (`.wsz` o `.zip`, hasta 10 MB). Se guardan en IndexedDB, por cuenta. Las imágenes que
falten se dibujan con el color de la ventana principal. No se incluye ninguna skin: sus derechos son de sus autores.

## Snake

Tres modos (clásico, con muros y laberinto) que comparten clasificación: 10, 15 y 20 puntos por fruta. Cada cinco frutas
sube la velocidad y sale una dorada, que vale menos cuanto más se tarda. Se pausa con `Espacio`, `P` o `Esc`, y sola si
algo se le pone delante (`snakeActive` en el panel). El récord y la puntuación que no se pudo enviar quedan en
`everload.windows.snake.<usuario>`; se vuelve a enviar al abrir el juego.

## Papelera

El explorador del NAS y el Bloc de notas envían a la papelera; el explorador clásico (`nas-browser`) sigue borrando del todo.

- **NAS:** se mueve a `.everload-papelera/<id>/` dentro de la misma ruta, junto a `info.json`. Bibliotecas, búsquedas,
  carátulas y zips saltan esa carpeta. Favoritos, historial y playlists se conservan hasta el borrado definitivo, así que
  vuelven al restaurar. La limpieza de referencias huérfanas del administrador sí los quita. Si el sitio está ocupado,
  se restaura con un número.
- **Notas:** quedan en este navegador, en `everload.windows.papelera.<usuario>`.
- Nada se vacía solo: lo borrado sigue ocupando disco, y entra en las copias de seguridad, hasta vaciarla.

## Salas

Es la misma página que en Modern ([salas](salas.md)). Cerrar la ventana no saca de la sala: la música sigue.

## Teclado

Angular conserva un solo `@HostListener` por evento y clase; el último sustituye a los demás sin avisar. Por eso el panel
tiene un único `onDocumentKeydown` y un único `onDocumentClick` que reparten.
