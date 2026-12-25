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
- Una canción que falla cuenta como voto para saltar, también la del creador.
- Una sala temporal se borra un minuto después de quedarse vacía. Una permanente se guarda en `music_rooms` cada 30 s y al apagar; si se vacía, la música espera donde estaba.
- Recargar la página no saca de la sala (20 s de margen).
- Solo se está en una sala a la vez. Máximo cinco salas por persona.

## En el reproductor

Al entrar, `RoomsService` pasa a ser `MusicService.remote`: todos los botones de la aplicación (barra, teclado, Windows, teclas multimedia) hablan con la sala, y pulsar una canción en cualquier página la añade a la cola compartida. La cola propia no se toca ni se guarda encima; vuelve en pausa, en su segundo, al salir.

La invitación llega como mensaje privado del chat, de tipo `ROOM`.
