# Resumen del año, playlists automáticas y limpieza

## Tu año en música

`/modern/recap`, desde **Actividad**. Lo calcula `ListeningRecapService` con el historial del servidor (`GET /api/library/recap?year=`): minutos, canciones, artistas nuevos, racha, meses y horas. Las 50 canciones más escuchadas se pueden guardar como playlist.

**Ver tu año** lo cuenta como una historia a pantalla completa (`RecapStoryComponent`): hasta 13 escenas animadas con fragmentos de sus canciones, un quiz y una tarjeta final para compartir o descargar. Se abre sola la primera vez con 20 reproducciones o más. Se maneja tocando los lados, manteniendo pulsado para pausar, o con ← → espacio y M. No toca la cola ni el historial, empieza en silencio dentro de una sala y no se anima si el sistema pide menos movimiento.

La página que queda debajo usa los colores del tema y se anima al bajar: podio de canciones, carrera de artistas, reloj de horas, meses y días de la semana.

- Una canción cuenta cuando se registra en el historial. Las de YouTube Music se guardan en el servidor desde diciembre de 2026; antes solo estaban en cada navegador y no aparecen.
- Las horas son las del servidor.

## Playlists automáticas

Pestaña **Para ti** de Playlists (`AutoPlaylistService`, `GET /api/playlists/auto`). Hasta 50 canciones por lista, y solo sale la que tiene suficientes.

| Lista | Qué lleva |
| --- | --- |
| Lo que más suena | Lo más escuchado en 30 días |
| Hace tiempo que no suenan | Tres escuchas o más, y ninguna en 45 días |
| Para las mañanas / la noche | Lo que se escucha sobre todo a esas horas |
| Favoritas olvidadas | Favoritas sin sonar en 30 días |
| Recién llegadas / Sin estrenar | Lo último de la biblioteca y lo que nunca ha sonado |
| Mezcla de un artista | Los tres más escuchados con ocho canciones o más |

No se guardan: se calculan al abrirlas y el orden al azar cambia cada día. **Guardar** crea una playlist normal.

## Limpiar la biblioteca

`/modern/library/care`, botón ✨ de Biblioteca. Solo para `ADMIN` y `NAS_USER` (`LibraryCareService`).

- **Repetidas:** mismo artista, título y duración, sin contar mayúsculas, acentos ni signos. Se propone la mejor copia: primero sin pérdida, luego la más grande.
- Las copias van a la papelera. Playlists, favoritos e historial pasan a la que se queda.
- **Sin datos** y **sin portada:** se pueden escuchar e identificar por huella de audio.
