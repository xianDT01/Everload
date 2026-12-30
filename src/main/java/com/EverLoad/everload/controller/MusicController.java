package com.everload.everload.controller;

import java.time.Duration;
import java.security.Principal;
import java.io.IOException;
import com.everload.everload.service.PhotoSizes;
import com.everload.everload.dto.MusicMetadataDto;
import com.everload.everload.dto.PagedMusicResult;
import com.everload.everload.service.HlsStreamService;
import com.everload.everload.service.MusicService;
import com.everload.everload.service.MetadataSnapshotService;
import com.everload.everload.util.MediaTextCleaner;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.*;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.client.RestTemplate;
import org.springframework.web.multipart.MultipartFile;


import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Comparator;
import java.util.List;
import java.util.Map;

@Tag(name = "Music Center", description = "Explorador musical y streaming de audio desde NAS")
@RestController
@RequestMapping("/api/music")
@RequiredArgsConstructor
@Slf4j
public class MusicController {

    private static final String ERROR_KEY = "error";
    private static final int MAX_ARTIST_IMAGES = 5000;
    private static final String SOURCE_KEY = "source";

    private final MusicService musicService;
    private final HlsStreamService hlsStreamService;
    private final RestTemplate restTemplate;
    private final MetadataSnapshotService metadataSnapshotService;

    // ── Metadata ──────────────────────────────────────────────────────────────

    @Operation(summary = "Canciones aleatorias con portada para el panel de inicio")
    @GetMapping("/random")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<Object> getRandomTracks(@RequestParam(defaultValue = "3") int count) {
        try {
            return ResponseEntity.ok(musicService.getRandomTracks(Math.min(count, 10)));
        } catch (Exception e) {
            return ResponseEntity.status(500).body(Map.of(ERROR_KEY, e.getMessage()));
        }
    }

    @Operation(summary = "Buscar archivos de audio recursivamente por nombre, título, artista o álbum")
    @GetMapping("/search")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<Object> searchMusic(@RequestParam Long pathId,
                                         @RequestParam String query,
                                         @RequestParam(required = false) String subPath,
                                         @RequestParam(defaultValue = "200") int limit) {
        try {
            return ResponseEntity.ok(musicService.searchMusic(pathId, subPath, query, Math.min(limit, 500)));
        } catch (SecurityException e) {
            return ResponseEntity.status(403).body(Map.of(ERROR_KEY, e.getMessage()));
        } catch (Exception e) {
            return ResponseEntity.badRequest().body(Map.of(ERROR_KEY, e.getMessage()));
        }
    }

    @GetMapping("/library-tracks")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<Object> libraryTracks(@RequestParam Long pathId,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "100") int size,
            @RequestParam(defaultValue = "") String query,
            @RequestParam(defaultValue = "title") String sort) {
        if (page < 0 || size < 1 || size > 1000 || query.length() > 200 ||
                !java.util.Set.of("title", "artist", "date").contains(sort)) {
            return ResponseEntity.badRequest().body(Map.of(ERROR_KEY, "Parametros de biblioteca invalidos"));
        }
        try {
            return ResponseEntity.ok("title".equals(sort) ? musicService.getLibraryTracks(pathId, page, size, query)
                    : musicService.getLibraryTracks(pathId, page, size, query, sort));
        } catch (SecurityException e) {
            return ResponseEntity.status(403).body(Map.of(ERROR_KEY, "Ruta no accesible"));
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(Map.of(ERROR_KEY, "Ruta no disponible"));
        }
    }

    @Operation(summary = "Resumen cacheado de la biblioteca musical")
    @GetMapping("/library-overview")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<Object> libraryOverview(@RequestParam Long pathId,
                                             @RequestParam(defaultValue = "5000") int limit) {
        try {
            return ResponseEntity.ok(musicService.getLibraryOverview(pathId, Math.min(limit, 10000)));
        } catch (SecurityException e) {
            return ResponseEntity.status(403).body(Map.of(ERROR_KEY, e.getMessage()));
        } catch (Exception e) {
            return ResponseEntity.badRequest().body(Map.of(ERROR_KEY, e.getMessage()));
        }
    }

    @Operation(summary = "Canciones añadidas recientemente desde la cache musical")
    @GetMapping("/recent")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<Object> recentMusic(@RequestParam Long pathId,
                                         @RequestParam(defaultValue = "40") int limit) {
        try {
            return ResponseEntity.ok(musicService.getRecentTracks(pathId, Math.min(limit, 200)));
        } catch (SecurityException e) {
            return ResponseEntity.status(403).body(Map.of(ERROR_KEY, e.getMessage()));
        } catch (Exception e) {
            return ResponseEntity.badRequest().body(Map.of(ERROR_KEY, e.getMessage()));
        }
    }

    @Operation(summary = "Iniciar indexado cacheado de la biblioteca musical")
    @PostMapping("/library-index")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<Object> startLibraryIndex(@RequestParam Long pathId) {
        try {
            return ResponseEntity.ok(musicService.startLibraryIndex(pathId));
        } catch (SecurityException e) {
            return ResponseEntity.status(403).body(Map.of(ERROR_KEY, e.getMessage()));
        } catch (Exception e) {
            return ResponseEntity.badRequest().body(Map.of(ERROR_KEY, e.getMessage()));
        }
    }

    @Operation(summary = "Canciones cacheadas de un artista")
    @GetMapping("/artist-tracks")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<Object> artistTracks(@RequestParam Long pathId,
                                          @RequestParam String artist,
                                          @RequestParam(required = false) List<String> aliases,
                                          @RequestParam(defaultValue = "500") int limit) {
        try {
            return ResponseEntity.ok(musicService.getCachedTracksByArtist(pathId, artist, aliases, Math.min(limit, 1000)));
        } catch (SecurityException e) {
            return ResponseEntity.status(403).body(Map.of(ERROR_KEY, e.getMessage()));
        } catch (Exception e) {
            return ResponseEntity.badRequest().body(Map.of(ERROR_KEY, e.getMessage()));
        }
    }

    @Operation(summary = "Buscar imagen automática de artista")
    @GetMapping("/artist-image")
    @PreAuthorize("isAuthenticated()")
    @SuppressWarnings("java:S6863") // Image lookup is optional; a failed provider lookup is a valid found=false result.
    public ResponseEntity<Object> artistImage(@RequestParam String artist) {
        if (artist == null || artist.isBlank() || artist.length() > 160) {
            return ResponseEntity.badRequest().body(Map.of(ERROR_KEY, "Artista inválido"));
        }
        try {
            return ResponseEntity.ok(musicService.lookupArtistImage(artist));
        } catch (Exception e) {
            log.debug("Artist image lookup failed for {}", artist, e);
            return ResponseEntity.ok(Map.of("found", false));
        }
    }

    @Operation(summary = "Fotos de artista ya guardadas en el servidor, para muchos artistas a la vez")
    @PostMapping("/saved-artist-images")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<Object> savedArtistImages(@RequestBody List<String> artists) {
        if (artists.size() > MAX_ARTIST_IMAGES) {
            return ResponseEntity.badRequest().body(Map.of(ERROR_KEY, "Demasiados artistas"));
        }
        return ResponseEntity.ok(musicService.savedArtistImages(artists));
    }

    @Operation(summary = "Servir imagen de artista guardada automáticamente en servidor")
    @GetMapping("/artist-auto-image/{filename:.+}")
    public ResponseEntity<Object> artistAutoImage(@PathVariable String filename, @RequestParam(required = false) Integer w) {
        try {
            Path dir = musicService.getArtistAutoImageDir();
            Path file = dir.resolve(filename).normalize();
            if (!file.startsWith(dir)) {
                return ResponseEntity.notFound().build();
            }
            // Auto-regenera: si el fichero no existe (caché limpiada), deriva el nombre del
            // artista del propio nombre de archivo y lo vuelve a resolver/cachear.
            if (!Files.exists(file)) {
                refreshArtistImage(filename);
                if (!Files.exists(file)) {
                    return ResponseEntity.notFound().build();
                }
            }
            if (Files.size(file) == 0) return ResponseEntity.notFound().build();
            return savedPhoto(file, w);
        } catch (Exception e) {
            return ResponseEntity.notFound().build();
        }
    }

    /** A photo looked up on the internet and kept by the server; it hardly ever changes. */
    static ResponseEntity<Object> savedPhoto(Path file, Integer w) throws IOException {
        PhotoSizes.Photo photo = PhotoSizes.fit(Files.readAllBytes(file), w, 500);
        return ResponseEntity.ok().contentType(MediaType.parseMediaType(photo.type())).eTag(photo.etag())
                .cacheControl(CacheControl.maxAge(Duration.ofDays(7)).cachePublic()).body(photo.bytes());
    }

    private void refreshArtistImage(String filename) {
        String name = filename.replaceAll("(?i)\\.[a-z0-9]{2,5}$", "").replace('_', ' ').trim();
        if (name.isBlank()) return;
        try {
            musicService.lookupArtistImage(name);
        } catch (Exception e) {
            log.debug("Could not refresh artist image for {}: {}", name, e.getMessage());
        }
    }

    @Operation(summary = "Buscar portada de álbum via MusicBrainz + Cover Art Archive")
    @GetMapping("/album-cover")
    public ResponseEntity<Object> albumCover(
            @RequestParam(required = false, defaultValue = "") String artist,
            @RequestParam String album) {
        if (album == null || album.isBlank()) {
            return ResponseEntity.badRequest().body(Map.of(ERROR_KEY, "Se requiere el álbum"));
        }
        return ResponseEntity.ok(musicService.lookupAlbumCover(artist, album));
    }

    @Operation(summary = "Servir portada de álbum guardada automáticamente en servidor")
    @GetMapping("/album-auto-cover/{filename:.+}")
    public ResponseEntity<Object> albumAutoCover(@PathVariable String filename, @RequestParam(required = false) Integer w) {
        try {
            Path dir = musicService.getAlbumCoverAutoDir();
            Path file = dir.resolve(filename).normalize();
            if (!file.startsWith(dir) || !Files.exists(file)) {
                return ResponseEntity.notFound().build();
            }
            return savedPhoto(file, w);
        } catch (Exception e) {
            return ResponseEntity.notFound().build();
        }
    }

    @Operation(summary = "Listar archivos de audio con metadatos ID3 (paginado)")
    @GetMapping("/metadata")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<Object> browseMusic(@RequestParam Long pathId,
                                         @RequestParam(required = false) String subPath,
                                         @RequestParam(defaultValue = "0") int page,
                                         @RequestParam(defaultValue = "50") int size) {
        try {
            PagedMusicResult result = musicService.listFilesWithMetadata(pathId, subPath, page, size);
            return ResponseEntity.ok(result);
        } catch (SecurityException e) {
            return ResponseEntity.status(403).body(Map.of(ERROR_KEY, e.getMessage()));
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(Map.of(ERROR_KEY, e.getMessage()));
        }
    }

    @Operation(summary = "Actualizar metadatos ID3 de un archivo de audio")
    @PutMapping("/metadata")
    @PreAuthorize("hasAnyRole('ADMIN', 'NAS_USER')")
    public ResponseEntity<Object> updateMetadata(@RequestBody MetadataUpdateRequest req) {
        try {
            musicService.updateMetadata(req.getPathId(), req.getRelativePath(), req.getTitle(), req.getArtist(), req.getAlbum(), req.getYear());
            metadataSnapshotService.refreshTrack(req.getPathId(), req.getRelativePath(), req.getTitle(), req.getArtist(), req.getAlbum());
            return ResponseEntity.ok(Map.of("message", "Metadatos actualizados"));
        } catch (SecurityException e) {
            return ResponseEntity.status(403).body(Map.of(ERROR_KEY, e.getMessage()));
        } catch (Exception e) {
            return ResponseEntity.badRequest().body(Map.of(ERROR_KEY, e.getMessage()));
        }
    }

    @Data
    static class MetadataUpdateRequest {
        private Long pathId;
        private String relativePath;
        private String title;
        private String artist;
        private String album;
        private String year;
    }

    @Operation(summary = "Cambiar la carátula incrustada de una canción")
    @PostMapping(value = "/cover", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @PreAuthorize("hasAnyRole('ADMIN', 'NAS_USER')")
    public ResponseEntity<Object> updateCoverArt(@RequestParam Long pathId,
                                                  @RequestParam String subPath,
                                                  @RequestParam("image") MultipartFile image) {
        try {
            if (image.isEmpty() || image.getSize() > 10L * 1024 * 1024) {
                return ResponseEntity.badRequest().body(Map.of(ERROR_KEY, "La imagen debe ocupar entre 1 byte y 10 MB"));
            }
            musicService.updateCoverArt(pathId, subPath, image.getBytes());
            return ResponseEntity.ok(Map.of("message", "Carátula actualizada"));
        } catch (SecurityException e) {
            return ResponseEntity.status(403).body(Map.of(ERROR_KEY, e.getMessage()));
        } catch (Exception e) {
            return ResponseEntity.badRequest().body(Map.of(ERROR_KEY, e.getMessage()));
        }
    }

    // ── YouTube metadata lookup ───────────────────────────────────────────────

    @Operation(summary = "Buscar metadatos de una canción en YouTube via yt-dlp")
    @GetMapping("/youtube-metadata")
    @PreAuthorize("hasAnyRole('ADMIN', 'NAS_USER')")
    public ResponseEntity<Object> fetchYoutubeMetadata(@RequestParam String query) {
        if (query == null || query.isBlank() || query.length() > 300) {
            return ResponseEntity.badRequest().body(Map.of(ERROR_KEY, "Consulta inválida"));
        }
        try {
            return ResponseEntity.ok(musicService.lookupYoutubeMetadataMap(query));
        } catch (Exception e) {
            return ResponseEntity.internalServerError()
                    .body(Map.of(ERROR_KEY, "Error al buscar en YouTube: " + e.getMessage()));
        }
    }

    @Operation(summary = "Rellenar metadatos masivamente desde YouTube via yt-dlp")
    @PostMapping("/youtube-metadata/bulk")
    @PreAuthorize("hasAnyRole('ADMIN', 'NAS_USER')")
    public ResponseEntity<Object> fillYoutubeMetadataBulk(@RequestParam Long pathId,
                                                     @RequestParam(required = false) String subPath,
                                                     @RequestParam(defaultValue = "50") int limit,
                                                     @RequestParam(defaultValue = "true") boolean onlyMissing) {
        try {
            return ResponseEntity.ok(musicService.fillYoutubeMetadataBulk(pathId, subPath, limit, onlyMissing));
        } catch (SecurityException e) {
            return ResponseEntity.status(403).body(Map.of(ERROR_KEY, e.getMessage()));
        } catch (Exception e) {
            return ResponseEntity.badRequest().body(Map.of(ERROR_KEY, e.getMessage()));
        }
    }

    // ── Streaming ─────────────────────────────────────────────────────────────

    /**
     * Serves audio with proper Range support.
     * Written directly to HttpServletResponse to avoid Spring MVC
     * ResourceRegion/message-converter issues across different Spring versions.
     *
     * The JWT token can be passed as ?token= query param because HTMLAudioElement
     * cannot set custom request headers.
     */
    @Operation(summary = "Streaming de audio con soporte Accept-Ranges y calidad configurable")
    @GetMapping("/stream")
    @PreAuthorize("isAuthenticated()")
    public void streamAudio(Principal listener,
                            @RequestHeader(value = "User-Agent", required = false) String device,
                            @RequestParam Long pathId,
                            @RequestParam String subPath,
                            @RequestParam(required = false, defaultValue = "original") String quality,
                            @RequestHeader(value = "Range", required = false) String rangeHeader,
                            HttpServletResponse response) {
        try {
            String who = (listener == null ? "" : listener.getName()) + '|' + device;
            musicService.streamAudioToResponse(pathId, subPath, rangeHeader, quality, who, response);
        } catch (SecurityException e) {
            response.setStatus(HttpServletResponse.SC_FORBIDDEN);
        } catch (IllegalArgumentException e) {
            response.setStatus(HttpServletResponse.SC_BAD_REQUEST);
        } catch (Exception e) {
            response.setStatus(HttpServletResponse.SC_INTERNAL_SERVER_ERROR);
        }
    }

    // ── Cover art ─────────────────────────────────────────────────────────────

    @Operation(summary = "Preparar cache HLS para audios largos")
    @PostMapping("/hls/prepare")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<Object> prepareHls(@RequestParam Long pathId,
                                        @RequestParam String subPath) {
        try {
            return ResponseEntity.ok(hlsStreamService.prepareHlsStream(pathId, subPath));
        } catch (SecurityException e) {
            return ResponseEntity.status(403).body(Map.of(ERROR_KEY, e.getMessage()));
        } catch (Exception e) {
            return ResponseEntity.badRequest().body(Map.of(ERROR_KEY, e.getMessage()));
        }
    }

    @Operation(summary = "Estado de cache HLS para audios largos")
    @GetMapping("/hls/status")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<Object> hlsStatus(@RequestParam Long pathId,
                                       @RequestParam String subPath) {
        try {
            return ResponseEntity.ok(hlsStreamService.getHlsStatus(pathId, subPath));
        } catch (SecurityException e) {
            return ResponseEntity.status(403).body(Map.of(ERROR_KEY, e.getMessage()));
        } catch (Exception e) {
            return ResponseEntity.badRequest().body(Map.of(ERROR_KEY, e.getMessage()));
        }
    }

    @Operation(summary = "Playlist HLS cacheada para audios largos")
    @GetMapping(value = "/hls/playlist", produces = "application/vnd.apple.mpegurl")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<String> hlsPlaylist(@RequestParam Long pathId,
                                              @RequestParam String subPath,
                                              HttpServletRequest request) {
        try {
            String playlist = hlsStreamService.getHlsPlaylist(pathId, subPath, request.getParameter("token"));
            HttpHeaders headers = new HttpHeaders();
            headers.setCacheControl("private, max-age=30");
            return new ResponseEntity<>(playlist, headers, HttpStatus.OK);
        } catch (IllegalStateException e) {
            return ResponseEntity.status(HttpStatus.ACCEPTED).body("#EXTM3U\n");
        } catch (SecurityException e) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).body("");
        } catch (Exception e) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND).body("");
        }
    }

    @Operation(summary = "Segmento HLS cacheado para audios largos")
    @GetMapping("/hls/segment")
    @PreAuthorize("isAuthenticated()")
    public void hlsSegment(@RequestParam Long pathId,
                           @RequestParam String subPath,
                           @RequestParam String segment,
                           HttpServletResponse response) {
        try {
            hlsStreamService.streamHlsSegmentToResponse(pathId, subPath, segment, response);
        } catch (SecurityException e) {
            response.setStatus(HttpServletResponse.SC_FORBIDDEN);
        } catch (Exception e) {
            response.setStatus(HttpServletResponse.SC_NOT_FOUND);
        }
    }

    /** [w] is the side in pixels it will be seen at. The browser shows its copy at once and checks later whether it changed. */
    private static ResponseEntity<byte[]> coverResponse(byte[] cover, Integer w) {
        if (cover == null || cover.length == 0) {
            // Also remembered: a list asks for the covers of all its songs, and many have none.
            return ResponseEntity.status(HttpStatus.NOT_FOUND).cacheControl(CacheControl.maxAge(Duration.ofMinutes(10)).cachePrivate()).build();
        }
        PhotoSizes.Photo photo = PhotoSizes.fit(cover, w, 800);
        return ResponseEntity.ok().contentType(MediaType.parseMediaType(photo.type())).eTag(photo.etag())
                .cacheControl(CacheControl.maxAge(Duration.ofHours(1)).cachePrivate().staleWhileRevalidate(Duration.ofDays(7)))
                .body(photo.bytes());
    }

    @Operation(summary = "Carátula embebida en los tags ID3 del archivo de audio")
    @GetMapping("/cover")
    @PreAuthorize("isAuthenticated()")
    @SuppressWarnings("java:S6863") // A successful lookup with no optional artwork is represented by HTTP 404.
    public ResponseEntity<byte[]> getCoverArt(@RequestParam Long pathId,
                                              @RequestParam String subPath,
                                              @RequestParam(required = false) Integer w) {
        try {
            return coverResponse(musicService.getCoverArt(pathId, subPath), w);
        } catch (Exception e) {
            return ResponseEntity.notFound().build();
        }
    }

    @Operation(summary = "Carátula del primer archivo de audio encontrado en la carpeta")
    @GetMapping("/folder-cover")
    @PreAuthorize("isAuthenticated()")
    @SuppressWarnings("java:S6863") // A successful lookup with no optional artwork is represented by HTTP 404.
    public ResponseEntity<byte[]> getFolderCoverArt(@RequestParam Long pathId,
                                                    @RequestParam(required = false, defaultValue = "") String subPath,
                                                    @RequestParam(required = false) Integer w) {
        try {
            return coverResponse(musicService.getFolderCoverArt(pathId, subPath), w);
        } catch (Exception e) {
            return ResponseEntity.notFound().build();
        }
    }

    // ── YouTube DJ Cache ──────────────────────────────────────────────────────

    @Operation(summary = "Preparar y cachear audio de youtube para la cabina DJ")
    @PostMapping("/youtube/prepare")
    @PreAuthorize("hasAnyRole('ADMIN', 'NAS_USER')")
    public ResponseEntity<Object> prepareYoutubeTrack(@RequestParam String videoId) {
        try {
            musicService.prepareYoutubeTrack(videoId);
            return ResponseEntity.ok(Map.of("message", "Ready", "videoId", videoId));
        } catch (Exception e) {
            return ResponseEntity.internalServerError().body(Map.of(ERROR_KEY, e.getMessage()));
        }
    }

    @Operation(summary = "Streaming de audio cacheado de youtube con soporte Accept-Ranges")
    @GetMapping("/youtube/stream")
    @PreAuthorize("hasAnyRole('ADMIN', 'NAS_USER')")
    public void streamYoutubeAudio(@RequestParam String videoId,
                                   @RequestHeader(value = "Range", required = false) String rangeHeader,
                                   HttpServletResponse response) {
        try {
            musicService.streamYoutubeAudioToResponse(videoId, rangeHeader, response);
        } catch (Exception e) {
            response.setStatus(HttpServletResponse.SC_INTERNAL_SERVER_ERROR);
        }
    }
    @Operation(summary = "Obtener miniatura de youtube redireccionada")
    @GetMapping("/youtube/cover")
    @PreAuthorize("hasAnyRole('ADMIN', 'NAS_USER')")
    public ResponseEntity<Object> getYoutubeCover(@RequestParam String videoId) {
        // Redirect to high quality youtube thumbnail
        HttpHeaders headers = new HttpHeaders();
        headers.setLocation(java.net.URI.create("https://img.youtube.com/vi/" + videoId + "/hqdefault.jpg"));
        return new ResponseEntity<>(headers, HttpStatus.FOUND);
    }

    // ── Lyrics ────────────────────────────────────────────────────────────────

    @Operation(summary = "Obtener letra/LRC para una pista del NAS")
    @GetMapping("/lyrics")
    @PreAuthorize("hasAnyRole('ADMIN', 'NAS_USER', 'BASIC_USER')")
    public ResponseEntity<Object> getLyrics(
            @RequestParam Long pathId,
            @RequestParam String subPath,
            @RequestParam(required = false) String title,
            @RequestParam(required = false) String artist,
            @RequestParam(required = false, defaultValue = "0") int duration,
            @RequestParam(required = false) String source) {

        // 1. Look for a .lrc sidecar file next to the audio file
        if (pathId != null && pathId >= 0 && !"ytmusic".equalsIgnoreCase(source)) {
            String lrc = musicService.findLrcSidecar(pathId, subPath);
            if (lrc != null) {
                return ResponseEntity.ok(Map.of(SOURCE_KEY, "file", "lrc", lrc));
            }
        }

        // 2. LRCLIB (synced lyrics preferred, free, no key required).
        if (title != null && !title.isBlank()) {
            Map<String, Object> lyrics = fetchLrclibLyrics(title, artist, duration);
            if (!lyrics.isEmpty()) return ResponseEntity.ok(lyrics);
        }

        // 3. lyrics.ovh (plain text, broader coverage of popular songs).
        if (title != null && !title.isBlank() && artist != null && !artist.isBlank()) {
            Map<String, Object> lyrics = fetchLyricsOvh(title, artist);
            if (!lyrics.isEmpty()) return ResponseEntity.ok(lyrics);
        }

        return ResponseEntity.ok(Map.of(SOURCE_KEY, "none"));
    }

    private Map<String, Object> fetchLrclibLyrics(String title, String artist, int duration) {
        RestTemplate rt = restTemplate;
        HttpHeaders h = new HttpHeaders();
        h.set("User-Agent", "EverLoad/1.0 (https://github.com/everload)");

        try {
            String url = "https://lrclib.net/api/get?track_name=" + enc(cleanLyricsTerm(title)) +
                    (artist != null && !artist.isBlank() ? "&artist_name=" + enc(cleanLyricsTerm(artist)) : "") +
                    (duration > 0 ? "&duration=" + duration : "");
            ResponseEntity<Map> resp = rt.exchange(url, HttpMethod.GET, new HttpEntity<>(h), Map.class);
            Map<String, Object> mapped = mapLrclibBody(resp.getBody());
            if (!mapped.isEmpty()) return mapped;
        } catch (Exception e) {
            log.debug("Direct LRCLIB lookup failed for '{}': {}", title, e.getMessage());
        }

        try {
            String query = cleanLyricsTerm(title + " " + (artist == null ? "" : artist)).trim();
            if (query.isBlank()) return Map.of();
            ResponseEntity<Map[]> resp = rt.exchange(
                    "https://lrclib.net/api/search?q=" + enc(query),
                    HttpMethod.GET,
                    new HttpEntity<>(h),
                    Map[].class
            );
            Map[] body = resp.getBody();
            if (body == null || body.length == 0) return Map.of();
            return java.util.Arrays.stream(body)
                    .filter(item -> item != null && hasAnyLyrics(item))
                    .min(Comparator.comparingInt(item -> lyricsDistance(item, title, artist, duration)))
                    .map(this::mapLrclibBody)
                    .orElseGet(Map::of);
        } catch (Exception ignored) {
            return Map.of();
        }
    }

    private Map<String, Object> mapLrclibBody(Map body) {
        if (body == null) return Map.of();
        Object syncedLyrics = body.get("syncedLyrics");
        Object plainLyrics = body.get("plainLyrics");
        if (syncedLyrics instanceof String synced && !synced.isBlank()) {
            return Map.of(SOURCE_KEY, "lrclib", "lrc", synced);
        }
        if (plainLyrics instanceof String plain && !plain.isBlank()) {
            return Map.of(SOURCE_KEY, "lrclib_plain", "plain", plain);
        }
        return Map.of();
    }

    private boolean hasAnyLyrics(Map item) {
        return item.get("syncedLyrics") instanceof String synced && !synced.isBlank()
                || item.get("plainLyrics") instanceof String plain && !plain.isBlank();
    }

    private int lyricsDistance(Map item, String title, String artist, int duration) {
        String foundTitle = String.valueOf(item.getOrDefault("trackName", ""));
        String foundArtist = String.valueOf(item.getOrDefault("artistName", ""));
        int score = cleanLyricsTerm(foundTitle).equalsIgnoreCase(cleanLyricsTerm(title)) ? 0 : 20;
        if (artist != null && !artist.isBlank()
                && cleanLyricsTerm(foundArtist).toLowerCase().contains(cleanLyricsTerm(artist).toLowerCase())) {
            score -= 10;
        }
        if (duration > 0 && item.get("duration") instanceof Number n) {
            score += Math.min(30, Math.abs(n.intValue() - duration));
        }
        return score;
    }

    private Map<String, Object> fetchLyricsOvh(String title, String artist) {
        try {
            RestTemplate rt = restTemplate;
            HttpHeaders h = new HttpHeaders();
            h.set("User-Agent", "EverLoad/1.0 (https://github.com/everload)");
            String url = "https://lyrics.ovh/v1/"
                    + enc(cleanLyricsTerm(artist)).replace("+", "%20")
                    + "/" + enc(cleanLyricsTerm(title)).replace("+", "%20");
            ResponseEntity<Map> resp = rt.exchange(url, HttpMethod.GET, new HttpEntity<>(h), Map.class);
            Map body = resp.getBody();
            if (body != null && body.get("lyrics") instanceof String lyrics && !lyrics.isBlank()) {
                return Map.of(SOURCE_KEY, "lyrics_ovh", "plain", lyrics);
            }
        } catch (Exception e) {
            log.debug("lyrics.ovh lookup failed for '{} - {}': {}", artist, title, e.getMessage());
        }
        return Map.of();
    }

    private String cleanLyricsTerm(String value) {
        return MediaTextCleaner.cleanLyricsTerm(value);
    }

    private String enc(String value) {
        return URLEncoder.encode(value, StandardCharsets.UTF_8);
    }
}
