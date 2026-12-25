# Salas: escuchar juntos

Apartado **Salas** del reproductor Modern (`/modern/rooms`). Quien entra en una sala oye la misma canción en el mismo segundo que los demás, y comparte cola, chat y reacciones. No hay voz.

## Cómo funciona

- Cada persona reproduce **su propia copia** de la canción (NAS o YouTube Music). El servidor solo dice qué canción suena y desde cuándo.
- Los avisos llegan por una conexión abierta por pestaña (formato `text/event-stream`, `GET /api/rooms/{id}/events`), leída con `fetch` para poder mandar el token en la cabecera. Las órdenes son peticiones normales.
- El navegador calcula la diferencia de su reloj con el del servidor (`/api/rooms/time`) y corrige si se separa más de 0,8 s (`room-sync.ts`). Si un salto llega tarde, el siguiente apunta más adelante; si se repiten, los espacia.
- Al empezar una canción se deja 1,2 s para que todos la carguen.

## Reglas (`ListeningRoom.java`)

| Acción | Quién |
| --- | --- |
| Añadir, votar, chat, reacciones | Todos los que están dentro |
| Quitar una canción | Quien la puso o el creador |
| Saltar | El creador directamente; los demás, con el voto de la mitad de los presentes |
| Pausar o mover la canción | El creador; si no está dentro, cualquiera |
| Pausar solo para uno mismo | Cualquiera |
| Echar, ajustes, borrar | El creador |
| Invitar | Cualquiera en una sala abierta; solo el creador en una privada |

- Más votos, antes suena. A igualdad, por orden de llegada.
- Con **turnos**, la cola coge una canción de cada persona antes de repetir; los votos ordenan las de cada una.
- Una canción que falla cuenta como voto para saltar, también la del creador.
- Una sala temporal se borra un minuto después de quedarse vacía. Una permanente se guarda en `music_rooms` cada 30 s y al apagar; si se vacía, la música espera donde estaba.
- Recargar la página no saca de la sala (20 s de margen).
- Solo se está en una sala a la vez. Máximo cinco salas por persona.

## Extras

- **¿Quién la puso?** Mientras suena, cada uno solo sabe de sus propias canciones y elige quién añadió la actual. Al terminar se descubre. Punto para quien acierta; si nadie lo hace, para quien la puso.
- **Que no pare la música** (`RoomRadio`): al vaciarse la cola suenan canciones que gustan a los presentes.
- **Reacciones con segundo**: se recuerdan y vuelven a salir, más suaves, cuando esa canción suena otra vez en la sala.
- **Quedar a una hora**, una vez o cada semana. Diez minutos antes se avisa a los invitados y a quien pulsó la campana. El aviso sale en cualquier página, con la aplicación abierta.
- **Resumen** al salir (si sonaron dos canciones o más) o con el botón de la cabecera; se puede guardar como playlist.
- **Pantalla para la tele**: carátula y letra grandes, lo siguiente y, si el creador abre la sala a los móviles, un código QR.

## Fiesta: entrar con el móvil sin cuenta

El QR lleva a `/party/{código}`. Un invitado solo puede ver el nombre de la sala, la canción y la cola, buscar, añadir hasta tres canciones pendientes y votar.

- El código es aleatorio y deja de servir al cerrarlo o al acabar la sala. Cada móvil recibe un pase propio, válido solo para esa fiesta.
- `/api/party/**` es público, con límite de peticiones propio. Nunca devuelve rutas de archivos, usuarios ni audio: solo se puede añadir lo que el servidor acaba de ofrecer en una búsqueda de ese móvil.
- El QR usa la dirección con la que está abierta la página. Con `localhost` los móviles no llegan.

## En el reproductor

Al entrar, `RoomsService` pasa a ser `MusicService.remote`: todos los botones de la aplicación (barra, teclado, Windows, teclas multimedia) hablan con la sala, y pulsar una canción en cualquier página la añade a la cola compartida. La cola propia no se toca ni se guarda encima; vuelve en pausa, en su segundo, al salir.

La invitación llega como mensaje privado del chat, de tipo `ROOM`.
