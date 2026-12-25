# Modern: temas propios, ecualizador y efectos

Todo se guarda en el navegador (`localStorage`) y no necesita cambios en el servidor.

## Temas propios

**Ajustes → Apariencia → Crear tema a partir de este** copia los colores del tema activo y permite cambiar fondo, texto, acento y segundo color, con vista inmediata. El resto de tonos se mezcla a partir de esos cuatro. Hay sitio para 12 temas, que aparecen los primeros en las listas de temas. Para crear otro, elige antes un tema de serie. Si el texto o el acento apenas se distinguen del fondo, se avisa.

- Claves: `modern_custom_themes_v1` y `modern_theme`.
- Código: `modern-custom-themes.ts`, `modern-appearance.service.ts`, `pages/settings/modern-theme-editor.component.*`.

## Ecualizador

Botón de ecualizador de la barra inferior o Ajustes. Se arrastran los puntos de la curva (o flechas del teclado; doble clic la deja a 0). La línea dibujada es la respuesta real de los filtros.

- Dos vistas de los mismos ajustes: curva o deslizadores clásicos. Se recuerda la elegida.
- 5 o 12 bandas; al pasar por primera vez a 12 se parte de la curva de 5. Cada modo conserva la suya.
- **Evitar distorsión** baja el volumen antes de los filtros lo mismo que sube el pico de la curva. Está activado de serie, salvo para quien ya tenía una curva guardada, que la sigue oyendo igual.
- Se pueden guardar hasta 20 ajustes propios.
- Clave: `modern_eq_v1`; `mpl_eq_bands` se mantiene al día con las 5 bandas.

## Efectos

Bajo el agua, oleaje, lo-fi, teléfono, eco, coro y reverberación. Se apagan al salir de Modern porque las otras interfaces no tienen dónde quitarlos, y vuelven al entrar.

El ecualizador y los efectos **no actúan sobre las canciones de YouTube / YouTube Music**: suenan dentro del reproductor de YouTube y el navegador no da acceso a ese audio. El panel lo indica.

## Repetir un trozo (A‑B)

Botón **AB** de la barra: primera pulsación, inicio; segunda, final; tercera, normal. Funciona también con YouTube. Se quita al cambiar de canción y, mientras está activo, no se aplica el fundido entre canciones.

## Minirreproductor flotante

Botón en la cabecera del panel «Now Playing». Es una ventana siempre visible (Document Picture-in-Picture), por lo que solo aparece en Chrome, Edge u Opera de escritorio, y con HTTPS o `localhost`.

## Búsqueda rápida

`Ctrl + K` (`quick-find.component`) abre páginas, acciones, temas, salas y playlists, y busca canciones en la biblioteca y en YouTube Music.
`Intro` abre o reproduce; `Mayús + Intro` añade a la cola. Dentro de una sala, las canciones van a la suya.

## Vistas de la biblioteca

Lista, compacta y carátulas, con tamaño ajustable en esta última. Se recuerda en este navegador (`modern_library_view`).
Las carátulas son un componente aparte (`modern-library-grid.component`) que solo pinta las filas visibles.
