package com.everload.everload.service;

import com.everload.everload.dto.NasFileDto;
import com.everload.everload.dto.NasPathDto;
import com.everload.everload.event.NasFilesChangedEvent;
import com.everload.everload.model.NasPath;
import com.everload.everload.repository.FavoriteTrackRepository;
import com.everload.everload.repository.NasPathRepository;
import com.everload.everload.repository.PlaybackHistoryRepository;
import com.everload.everload.repository.PlaylistTrackRepository;
import com.everload.everload.repository.TrackMetadataCacheRepository;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

import java.io.File;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.file.*;
import java.util.Arrays;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.stream.Collectors;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

@Service
@RequiredArgsConstructor
@Slf4j
public class NasService {

    private static final String NO_READ = "NO_READ";
    private static final String STATUS_KEY = "status";

    private static final String NAS_PATH_NOT_FOUND = "Ruta NAS no encontrada";

    private static final Set<String> ALLOWED_AUDIO_EXTENSIONS = Set.of(
            "mp3", "flac", "m4a", "wav", "ogg", "aac", "opus", "wma", "alac", "webm"
    );

    private final NasPathRepository nasPathRepository;
    private final FavoriteTrackRepository favoriteTrackRepository;
    private final PlaybackHistoryRepository playbackHistoryRepository;
    private final TrackMetadataCacheRepository trackMetadataCacheRepository;
    private final PlaylistTrackRepository playlistTrackRepository;
    private final ApplicationEventPublisher eventPublisher;

    @Value("${nas.storage.base}")
    private String nasStorageBase;

    // ── Gestión de rutas NAS ──────────────────────────────────────────────────

    public List<NasPathDto> getAllPaths() {
        return nasPathRepository.findAll().stream()
                .map(this::toDto)
                .toList();
    }

    public NasPathDto createPath(NasPathDto dto) {
        if (nasPathRepository.existsByName(dto.getName())) {
            throw new IllegalArgumentException("Ya existe una ruta con ese nombre");
        }
        String resolvedPath = resolveSafePath(dto.getPath());
        NasPath nasPath = NasPath.builder()
                .name(dto.getName())
                .path(resolvedPath)
                .description(dto.getDescription())
                .build();
        NasPath saved = nasPathRepository.save(nasPath);
        eventPublisher.publishEvent(new NasFilesChangedEvent(saved.getId()));
        return toDto(saved);
    }

    public void deletePath(Long id) {
        if (!nasPathRepository.existsById(id)) {
            throw new IllegalArgumentException("Ruta no encontrada");
        }
        nasPathRepository.deleteById(id);
        eventPublisher.publishEvent(new NasFilesChangedEvent(id));
    }

    // ── Explorador de archivos NAS ────────────────────────────────────────────

    public List<NasFileDto> listFiles(Long pathId, String subPath) {
        NasPath nasPath = nasPathRepository.findById(pathId)
                .orElseThrow(() -> new IllegalArgumentException(NAS_PATH_NOT_FOUND));

        Path basePath = Path.of(nasPath.getPath()).normalize();
        Path targetPath = subPath != null && !subPath.isBlank()
                ? basePath.resolve(subPath).normalize()
                : basePath;

        // Seguridad: evitar path traversal
        if (!targetPath.startsWith(basePath)) {
            throw new SecurityException("Acceso denegado: path traversal detectado");
        }

        File dir = targetPath.toFile();
        if (!dir.exists() || !dir.isDirectory()) {
            return Collections.emptyList();
        }
        if (!dir.canRead()) {
            throw new SecurityException("Sin permisos de lectura en: " + targetPath);
        }

        File[] files = dir.listFiles();
        if (files == null) return Collections.emptyList();

        return Arrays.stream(files)
                .filter(f -> !NasTrashService.FOLDER.equals(f.getName()))
                .map(f -> NasFileDto.builder()
                        .name(f.getName())
                        .path(basePath.relativize(f.toPath()).toString())
                        .directory(f.isDirectory())
                        .size(f.isFile() ? f.length() : 0)
                        .lastModified(formatDate(f.lastModified()))
                        .build())
                .sorted((a, b) -> {
                    if (a.isDirectory() != b.isDirectory()) return a.isDirectory() ? -1 : 1;
                    return a.getName().compareToIgnoreCase(b.getName());
                })
                .toList();
    }

    public void createFolder(Long pathId, String subPath, String folderName) {
        NasPath nasPath = nasPathRepository.findById(pathId)
                .orElseThrow(() -> new IllegalArgumentException(NAS_PATH_NOT_FOUND));

        Path basePath = Path.of(nasPath.getPath()).normalize();
        Path parentPath = subPath != null && !subPath.isBlank()
                ? basePath.resolve(subPath).normalize()
                : basePath;

        if (!parentPath.startsWith(basePath)) {
            throw new SecurityException("Acceso denegado: path traversal detectado");
        }

        Path newFolder = parentPath.resolve(sanitizeName(folderName)).normalize();
        if (!newFolder.startsWith(basePath)) {
            throw new SecurityException("Acceso denegado");
        }

        try {
            Files.createDirectories(newFolder);
            eventPublisher.publishEvent(new NasFilesChangedEvent(pathId));
        } catch (IOException e) {
            throw new NasOperationException("No se pudo crear la carpeta: " + e.getMessage(), e);
        }
    }

    @Transactional
    public String renameFileOrFolder(Long pathId, String relativePath, String newName) {
        NasPath nasPath = nasPathRepository.findById(pathId)
                .orElseThrow(() -> new IllegalArgumentException(NAS_PATH_NOT_FOUND));
        Path basePath = Path.of(nasPath.getPath()).normalize();
        Path target = basePath.resolve(relativePath).normalize();

        if (!target.startsWith(basePath)) throw new SecurityException("Acceso denegado: path traversal");
        if (target.equals(basePath)) throw new SecurityException("No se puede renombrar la raíz");
        if (!target.toFile().exists()) throw new IllegalArgumentException("Archivo/carpeta no encontrado");

        String finalName = sanitizeName(newName.trim());

        // Preserve original extension if the target is a file and the new name has no extension
        if (target.toFile().isFile()) {
            String originalFileName = target.getFileName().toString();
            int dotIdx = originalFileName.lastIndexOf('.');
            if (dotIdx > 0) {
                String originalExt = originalFileName.substring(dotIdx); // e.g. ".mp3"
                if (!finalName.toLowerCase().endsWith(originalExt.toLowerCase())) {
                    finalName = finalName + originalExt;
                }
            }
        }

        Path destination = target.resolveSibling(finalName).normalize();
        if (!destination.startsWith(basePath)) throw new SecurityException("Acceso denegado");
        if (destination.toFile().exists()) throw new IllegalArgumentException("Ya existe un elemento con ese nombre");

        try {
            Files.move(target, destination);
            String newRelative = basePath.relativize(destination).toString().replace("\\", "/");
            String oldRelative = basePath.relativize(target).toString().replace("\\", "/");
            try {
                cascadeRenameInDb(pathId, oldRelative, newRelative);
            } catch (RuntimeException e) {
                rollbackMove(destination, target, e);
                throw e;
            }
            eventPublisher.publishEvent(new NasFilesChangedEvent(pathId));
            return newRelative;
        } catch (IOException e) {
            throw new NasOperationException("No se pudo renombrar: " + e.getMessage(), e);
        }
    }

    private void cascadeRenameInDb(Long nasPathId, String oldPath, String newPath) {
        String likePrefix = escapeLikePrefix(oldPath);
        int cutLen = oldPath.length();
        favoriteTrackRepository.renamePathPrefix(nasPathId, oldPath, likePrefix, cutLen, newPath);
        playbackHistoryRepository.renamePathPrefix(nasPathId, oldPath, likePrefix, cutLen, newPath);
        // Nothing exists at the new place: what the cache still remembers there is of files that are gone, and would collide.
        trackMetadataCacheRepository.deleteByPathPrefix(nasPathId, newPath, escapeLikePrefix(newPath));
        trackMetadataCacheRepository.renamePathPrefix(nasPathId, oldPath, likePrefix, cutLen, newPath);
        playlistTrackRepository.renamePathPrefix(nasPathId, oldPath, likePrefix, cutLen, newPath);
    }

    @Transactional
    public void moveFileOrFolder(Long pathId, String sourcePath, String targetFolderPath) {
        NasPath nasPath = nasPathRepository.findById(pathId)
                .orElseThrow(() -> new IllegalArgumentException(NAS_PATH_NOT_FOUND));
        Path basePath = Path.of(nasPath.getPath()).normalize();
        Path source = basePath.resolve(sourcePath).normalize();
        Path targetDir = (targetFolderPath != null && !targetFolderPath.isBlank())
                ? basePath.resolve(targetFolderPath).normalize()
                : basePath;

        if (!source.startsWith(basePath)) throw new SecurityException("Acceso denegado: origen");
        if (!targetDir.startsWith(basePath)) throw new SecurityException("Acceso denegado: destino");
        if (!source.toFile().exists()) throw new IllegalArgumentException("Origen no encontrado");
        if (!targetDir.toFile().isDirectory()) throw new IllegalArgumentException("El destino no es una carpeta");
        if (source.equals(targetDir)) throw new IllegalArgumentException("Origen y destino son iguales");
        if (targetDir.startsWith(source)) throw new IllegalArgumentException("No se puede mover dentro de sí mismo");

        Path destination = targetDir.resolve(source.getFileName()).normalize();
        if (destination.toFile().exists()) throw new IllegalArgumentException("Ya existe un elemento con ese nombre en el destino");

        try {
            Files.move(source, destination);
            String oldRelative = basePath.relativize(source).toString().replace("\\", "/");
            String newRelative = basePath.relativize(destination).toString().replace("\\", "/");
            try {
                cascadeRenameInDb(pathId, oldRelative, newRelative);
            } catch (RuntimeException e) {
                rollbackMove(destination, source, e);
                throw e;
            }
            eventPublisher.publishEvent(new NasFilesChangedEvent(pathId));
        } catch (IOException e) {
            throw new NasOperationException("No se pudo mover: " + e.getMessage(), e);
        }
    }

    private void rollbackMove(Path movedPath, Path originalPath, RuntimeException cause) {
        try {
            Files.move(movedPath, originalPath);
        } catch (IOException rollbackFailure) {
            cause.addSuppressed(rollbackFailure);
            log.error("Could not roll back NAS file operation from {} to {}", movedPath, originalPath, rollbackFailure);
        }
    }

    public void saveFolderCover(Long pathId, String folderPath, byte[] imageData, String contentType) {
        NasPath nasPath = nasPathRepository.findById(pathId)
                .orElseThrow(() -> new IllegalArgumentException(NAS_PATH_NOT_FOUND));
        Path basePath = Path.of(nasPath.getPath()).normalize();
        Path folder = (folderPath != null && !folderPath.isBlank())
                ? basePath.resolve(folderPath).normalize()
                : basePath;

        if (!folder.startsWith(basePath)) throw new SecurityException("Acceso denegado");
        if (!folder.toFile().isDirectory()) throw new IllegalArgumentException("No es una carpeta");

        String ext = (contentType != null && contentType.contains("png")) ? ".png" : ".jpg";
        Path coverPath = folder.resolve("cover" + ext);
        try {
            Files.write(coverPath, imageData);
        } catch (IOException e) {
            throw new NasOperationException("No se pudo guardar la portada: " + e.getMessage(), e);
        }
    }

    public void deleteFileOrFolder(Long pathId, String relativePath) {
        NasPath nasPath = nasPathRepository.findById(pathId)
                .orElseThrow(() -> new IllegalArgumentException(NAS_PATH_NOT_FOUND));

        Path basePath = Path.of(nasPath.getPath()).normalize();
        Path target = basePath.resolve(relativePath).normalize();

        if (!target.startsWith(basePath)) {
            throw new SecurityException("Acceso denegado: path traversal detectado");
        }
        if (target.equals(basePath)) {
            throw new SecurityException("No se puede eliminar la carpeta raíz");
        }

        try {
            deleteRecursively(target);
            String relative = basePath.relativize(target).toString().replace("\\", "/");
            cascadeDeleteInDb(pathId, relative);
            eventPublisher.publishEvent(new NasFilesChangedEvent(pathId));
        } catch (IOException e) {
            throw new NasOperationException("No se pudo eliminar: " + e.getMessage(), e);
        }
    }

    /** Al eliminar un archivo/carpeta, limpia favoritos, historial y caché que apuntaban a él. */
    void cascadeDeleteInDb(Long nasPathId, String deletedPath) {
        String likePrefix = escapeLikePrefix(deletedPath);
        favoriteTrackRepository.deleteByPathPrefix(nasPathId, deletedPath, likePrefix);
        playbackHistoryRepository.deleteByPathPrefix(nasPathId, deletedPath, likePrefix);
        trackMetadataCacheRepository.deleteByPathPrefix(nasPathId, deletedPath, likePrefix);
    }

    /**
     * Mueve un archivo temporal al NAS. Retorna la ruta final.
     */
    public String saveToNas(Long pathId, String subPath, Path tempFile, String fileName) {
        NasPath nasPath = nasPathRepository.findById(pathId)
                .orElseThrow(() -> new IllegalArgumentException(NAS_PATH_NOT_FOUND));

        Path basePath = Path.of(nasPath.getPath()).normalize();
        Path destDir = subPath != null && !subPath.isBlank()
                ? basePath.resolve(subPath).normalize()
                : basePath;

        if (!destDir.startsWith(basePath)) {
            throw new SecurityException("Acceso denegado: path traversal detectado");
        }

        if (!destDir.toFile().canWrite()) {
            throw new SecurityException("Sin permisos de escritura en: " + destDir);
        }

        Path dest = destDir.resolve(sanitizeName(fileName)).normalize();
        if (!dest.startsWith(basePath)) {
            throw new SecurityException("Acceso denegado");
        }

        try {
            Files.createDirectories(destDir);
            Files.copy(tempFile, dest, StandardCopyOption.REPLACE_EXISTING);
            String relative = basePath.relativize(dest).toString().replace("\\", "/");
            trackMetadataCacheRepository.deleteByNasPathIdAndRelativePath(pathId, relative);
            eventPublisher.publishEvent(new NasFilesChangedEvent(pathId));
            return dest.toString();
        } catch (IOException e) {
            throw new NasOperationException("Error al guardar archivo en NAS: " + e.getMessage(), e);
        }
    }

    // ── Upload / Download ─────────────────────────────────────────────────────

    /**
     * @param paths Optional list of relative paths (one per file), used when uploading a folder
     *              to preserve the directory structure (e.g. "Beatles/Abbey Road/01-ComeT.mp3").
     *              When null or shorter than files list, files are placed flat in destDir.
     */
    public List<Map<String, Object>> uploadMusicFiles(Long pathId, String subPath,
                                                       List<MultipartFile> files,
                                                       List<String> paths) {
        NasPath nasPath = nasPathRepository.findById(pathId)
                .orElseThrow(() -> new IllegalArgumentException(NAS_PATH_NOT_FOUND));
        Path basePath = Path.of(nasPath.getPath()).normalize();
        Path destDir = subPath != null && !subPath.isBlank()
                ? basePath.resolve(subPath).normalize()
                : basePath;
        if (!destDir.startsWith(basePath)) throw new SecurityException("Acceso denegado: path traversal detectado");

        List<Map<String, Object>> results = new ArrayList<>();
        for (int i = 0; i < files.size(); i++) {
            MultipartFile file = files.get(i);
            String relativePath = paths != null && i < paths.size() ? paths.get(i) : null;
            results.add(uploadMusicFile(basePath, destDir, file, relativePath));
        }
        if (results.stream().anyMatch(result -> "ok".equals(result.get(STATUS_KEY)))) {
            results.stream().filter(result -> "ok".equals(result.get(STATUS_KEY)))
                    .map(result -> String.valueOf(result.get("path")).replace("\\", "/"))
                    .forEach(relative -> trackMetadataCacheRepository.deleteByNasPathIdAndRelativePath(pathId, relative));
            eventPublisher.publishEvent(new NasFilesChangedEvent(pathId));
        }
        return results;
    }

    private String escapeLikePrefix(String path) {
        return path.replace("!", "!!").replace("%", "!%").replace("_", "!_") + "/%";
    }

    private Map<String, Object> uploadMusicFile(Path basePath, Path destDir,
                                                MultipartFile file, String relativePath) {
        String originalName = file.getOriginalFilename();
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("name", originalName != null ? originalName : file.getName());
        try {
            if (originalName == null || !isAllowedAudioExtension(originalName)) {
                result.put(STATUS_KEY, "error");
                result.put("message", "Formato no permitido");
                return result;
            }
            Path destination = relativePath != null && !relativePath.isBlank()
                    ? destDir.resolve(buildSafeRelativePath(relativePath)).normalize()
                    : destDir.resolve(sanitizeName(originalName)).normalize();
            if (!destination.startsWith(basePath)) throw new SecurityException("Acceso denegado");
            Files.createDirectories(destination.getParent());
            Files.copy(file.getInputStream(), destination, StandardCopyOption.REPLACE_EXISTING);
            result.put(STATUS_KEY, "ok");
            result.put("path", basePath.relativize(destination).toString());
        } catch (Exception e) {
            result.put(STATUS_KEY, "error");
            result.put("message", e.getMessage());
        }
        return result;
    }

    /** Sanitizes each segment of a relative path like "FolderA/SubB/file.mp3". */
    private String buildSafeRelativePath(String relPath) {
        String[] segments = relPath.replace('\\', '/').split("/");
        return Arrays.stream(segments)
                .filter(s -> !s.isBlank())
                .map(this::sanitizeName)
                .collect(Collectors.joining("/"));
    }

    public void downloadFileToResponse(Long pathId, String relativePath, HttpServletResponse response) throws IOException {
        Path file = resolveValidatedPath(pathId, relativePath);
        if (!file.toFile().isFile()) throw new IllegalArgumentException("No es un archivo");
        String fileName = file.getFileName().toString();
        response.setContentType(detectAudioMimeType(fileName));
        response.setHeader("Content-Disposition", "attachment; filename=\"" + fileName + "\"");
        response.setContentLengthLong(Files.size(file));
        try (OutputStream out = response.getOutputStream()) {
            Files.copy(file, out);
        }
    }

    public void downloadFolderZipToResponse(Long pathId, String relativePath, HttpServletResponse response) throws IOException {
        Path folder = resolveValidatedPath(pathId, relativePath);
        if (!folder.toFile().isDirectory()) throw new IllegalArgumentException("No es una carpeta");
        String zipName = folder.getFileName() + ".zip";
        response.setContentType("application/zip");
        response.setHeader("Content-Disposition", "attachment; filename=\"" + zipName + "\"");
        try (ZipOutputStream zos = new ZipOutputStream(response.getOutputStream())) {
            addFolderToZip(folder, folder.getParent(), zos);
        }
    }

    public void copyFileTo(Long sourcePathId, String sourcePath, Long destPathId, String destPath) throws IOException {
        Path source = resolveValidatedPath(sourcePathId, sourcePath);
        if (!Files.exists(source)) throw new IllegalArgumentException("El origen no existe");
        Path destDir = resolveValidatedPath(destPathId, destPath);
        if (!destDir.toFile().isDirectory()) throw new IllegalArgumentException("El destino no es una carpeta");
        Path target = destDir.resolve(source.getFileName());
        if (Files.isDirectory(source) && target.normalize().startsWith(source.normalize())) {
            throw new IllegalArgumentException("No se puede copiar una carpeta dentro de si misma");
        }
        try {
            copyRecursively(source, target);
        } finally {
            // Also after a copy cut short: what did arrive must appear in the listings.
            eventPublisher.publishEvent(new NasFilesChangedEvent(destPathId));
        }
    }

    // ── Shared path helpers (used by MusicService and others) ────────────────

    /**
     * Resolves pathId + optional subPath to an absolute Path, validating no traversal.
     * Returns the base path when subPath is blank/null.
     */
    public Path resolveValidatedPath(Long pathId, String subPath) {
        return resolveWithinBase(getBasePath(pathId), subPath);
    }

    private Path resolveWithinBase(Path basePath, String subPath) {
        Path target = (subPath != null && !subPath.isBlank())
                ? basePath.resolve(subPath).normalize()
                : basePath;
        if (!target.startsWith(basePath)) {
            throw new SecurityException("Acceso denegado: path traversal detectado");
        }
        return target;
    }

    /** Returns the configured base path for a NAS entry. */
    public Path getBasePath(Long pathId) {
        NasPath nasPath = resolvePath(pathId);
        return Path.of(nasPath.getPath()).normalize();
    }

    public boolean isTrackAvailable(Long pathId, String relativePath) {
        if (pathId == null || relativePath == null || relativePath.isBlank()) return false;
        try {
            return trackAvailability(pathId).test(relativePath);
        } catch (RuntimeException ex) {
            return false;
        }
    }

    /** Resolves the NAS once for a batch, while checking every file on disk. */
    public java.util.function.Predicate<String> trackAvailability(Long pathId) {
        Path base = getBasePath(pathId);
        return relativePath -> {
            if (relativePath == null || relativePath.isBlank()) return false;
            try {
                Path file = resolveWithinBase(base, relativePath);
                return Files.isRegularFile(file) && Files.isReadable(file);
            } catch (RuntimeException ex) {
                return false;
            }
        };
    }

    private NasPath resolvePath(Long pathId) {
        NasPath requested = nasPathRepository.findById(pathId).orElse(null);
        if (requested != null) return requested;

        List<NasPath> readablePaths = nasPathRepository.findAll().stream()
                .filter(path -> {
                    File directory = new File(path.getPath());
                    return directory.isDirectory() && directory.canRead();
                })
                .toList();
        if (readablePaths.size() == 1) {
            NasPath fallback = readablePaths.get(0);
            log.warn("NAS path id {} is stale; resolving against the only readable path id {}", pathId, fallback.getId());
            return fallback;
        }
        throw new IllegalArgumentException("Ruta NAS no encontrada: " + pathId);
    }

    // ── Helpers ───────────────────────────────────────────────────────────────

    private static final int MAX_FOLDERS = 500;
    /** Formats every current browser plays without conversion, so the wizard can offer a first song. */
    private static final Set<String> BROWSER_AUDIO = Set.of("mp3", "m4a", "ogg", "opus", "wav", "flac");

    public record StorageFolder(String name, String relativePath) {}
    /**
     * @param songs songs directly inside the folder, without looking into subfolders
     */
    public record StorageAccess(String root, String relativePath, boolean readable, boolean writable,
                                List<StorageFolder> folders, int songs, boolean moreFolders) {}
    /**
     * @param problem  null when the folder can be used; otherwise MISSING, NOT_FOLDER or NO_READ
     * @param complete false when the count stopped early because the library is large or slow
     * @param user     numeric account EverLoad runs as, or null where it does not exist (Windows)
     */
    public record StorageTest(String problem, boolean readable, boolean writable, int songs, int folders,
                              boolean complete, long freeBytes, String sample, Integer user) {}

    @Value("${app.setup.scan-seconds:5}")
    private int scanSeconds = 5;

    public StorageAccess inspectStorage(String relativePath) {
        Path base = Path.of(nasStorageBase).toAbsolutePath().normalize();
        String normalized = relativeInsideStorage(relativePath);
        StorageAccess unavailable = new StorageAccess(base.toString(), normalized, false, false, List.of(), 0, false);
        try {
            Path realBase = base.toRealPath();
            Path target = insideStorage(realBase, normalized);
            if (!isUsableFolder(target)) return unavailable;
            List<StorageFolder> folders = new ArrayList<>();
            int songs = 0;
            try (var children = Files.newDirectoryStream(target)) {
                for (Path child : children) {
                    if (isHidden(child)) continue;
                    if (Files.isDirectory(child, LinkOption.NOFOLLOW_LINKS)) {
                        folders.add(new StorageFolder(child.getFileName().toString(),
                                realBase.relativize(child).toString().replace('\\', '/')));
                    } else if (ALLOWED_AUDIO_EXTENSIONS.contains(extensionOf(child))) songs++;
                }
            }
            folders.sort(Comparator.comparing(StorageFolder::name, String.CASE_INSENSITIVE_ORDER));
            return new StorageAccess(base.toString(), normalized, true, seemsWritable(target),
                    folders.stream().limit(MAX_FOLDERS).toList(), songs, folders.size() > MAX_FOLDERS);
        } catch (IOException | DirectoryIteratorException e) {
            return unavailable;
        }
    }

    /** Tries the folder for real before it is saved: permissions reported by a network share are often wrong. */
    public StorageTest testStorage(String relativePath) {
        String normalized = relativeInsideStorage(relativePath);
        Integer user = runningUser();
        Path target;
        try {
            target = insideStorage(Path.of(nasStorageBase).toAbsolutePath().normalize().toRealPath(), normalized);
        } catch (AccessDeniedException e) {
            return failedTest(NO_READ, user);
        } catch (IOException e) {
            return failedTest("MISSING", user);
        }
        if (!Files.isDirectory(target)) return failedTest("NOT_FOLDER", user);
        SongCounter counter = new SongCounter(target, System.nanoTime() + scanSeconds * 1_000_000_000L);
        try {
            if (!isUsableFolder(target)) return failedTest(NO_READ, user);
            Files.walkFileTree(target, counter);
            return new StorageTest(null, true, canReallyWrite(target), counter.songs, counter.folders, counter.complete,
                    Files.getFileStore(target).getUsableSpace(), counter.sample, user);
        } catch (IOException e) {
            return failedTest(NO_READ, user);
        }
    }

    private static StorageTest failedTest(String problem, Integer user) {
        return new StorageTest(problem, false, false, 0, 0, true, 0, null, user);
    }

    private static String relativeInsideStorage(String relativePath) {
        Path relative = Path.of(relativePath == null ? "" : relativePath);
        if (relative.isAbsolute() || relative.normalize().startsWith("..")) {
            throw new SecurityException("SETUP_PATH");
        }
        return relative.normalize().toString().replace('\\', '/');
    }

    private static Path insideStorage(Path realBase, String relative) throws IOException {
        Path target = realBase.resolve(relative).normalize().toRealPath();
        if (!target.startsWith(realBase)) throw new SecurityException("SETUP_PATH");
        return target;
    }

    private static boolean isUsableFolder(Path folder) {
        return Files.isDirectory(folder) && Files.isReadable(folder) && Files.isExecutable(folder);
    }

    private static boolean seemsWritable(Path folder) throws IOException {
        return !Files.getFileStore(folder).isReadOnly() && Files.isWritable(folder);
    }

    /** Creates and removes an empty file, the only reliable answer on network shares. */
    private static boolean canReallyWrite(Path folder) {
        Path probe = null;
        try {
            if (!seemsWritable(folder)) return false;
            probe = Files.createTempFile(folder, ".everload-test-", ".tmp");
            return true;
        } catch (IOException e) {
            return false;
        } finally {
            if (probe != null) {
                try { Files.deleteIfExists(probe); }
                catch (IOException e) { log.warn("Could not remove the write test file {}", probe); }
            }
        }
    }

    private static Integer runningUser() {
        try {
            return (Integer) Files.getAttribute(Path.of("/proc/self"), "unix:uid");
        } catch (IOException | UnsupportedOperationException | IllegalArgumentException e) {
            return null;
        }
    }

    /** Hidden folders and the ones NAS systems keep for thumbnails and deleted files. */
    private static boolean isHidden(Path path) {
        String name = path.getFileName().toString();
        return name.startsWith(".") || name.startsWith("@") || name.startsWith("#") || name.startsWith("$");
    }

    private static String extensionOf(Path file) {
        String name = file.getFileName().toString();
        return name.substring(name.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT);
    }

    private static final class SongCounter extends SimpleFileVisitor<Path> {
        private final Path root;
        private final long deadline;
        private int songs;
        private int folders;
        private boolean complete = true;
        private String sample;

        SongCounter(Path root, long deadline) { this.root = root; this.deadline = deadline; }

        @Override public FileVisitResult preVisitDirectory(Path folder, java.nio.file.attribute.BasicFileAttributes attributes) {
            if (folder.equals(root)) return FileVisitResult.CONTINUE;
            if (isHidden(folder)) return FileVisitResult.SKIP_SUBTREE;
            folders++;
            return next();
        }

        @Override public FileVisitResult visitFile(Path file, java.nio.file.attribute.BasicFileAttributes attributes) {
            String extension = extensionOf(file);
            if (attributes.isRegularFile() && !isHidden(file) && ALLOWED_AUDIO_EXTENSIONS.contains(extension)) {
                songs++;
                if (sample == null && BROWSER_AUDIO.contains(extension)) sample = root.relativize(file).toString().replace('\\', '/');
            }
            return next();
        }

        /** One locked subfolder must not spoil the whole test. */
        @Override public FileVisitResult visitFileFailed(Path file, IOException error) throws IOException {
            if (file.equals(root)) throw error;
            return next();
        }

        private FileVisitResult next() {
            if (System.nanoTime() < deadline) return FileVisitResult.CONTINUE;
            complete = false;
            return FileVisitResult.TERMINATE;
        }
    }

    public NasPathDto createSetupLibrary(String name, String relativePath) {
        StorageAccess access = inspectStorage(relativePath);
        if (!access.readable()) throw new IllegalArgumentException("SETUP_LIBRARY_UNAVAILABLE");
        return createPath(NasPathDto.builder().name(name.trim()).path(access.relativePath()).build());
    }

    private NasPathDto toDto(NasPath nasPath) {
        File dir = new File(nasPath.getPath());
        return NasPathDto.builder()
                .id(nasPath.getId())
                .name(nasPath.getName())
                .path(nasPath.getPath())
                .description(nasPath.getDescription())
                .readable(dir.canRead())
                .writable(dir.canWrite())
                .build();
    }

    private String resolveSafePath(String inputPath) {
        Path base = Path.of(nasStorageBase).normalize();
        Path resolved = base.resolve(inputPath).normalize();
        if (!resolved.startsWith(base)) {
            throw new SecurityException("Ruta no permitida fuera del almacenamiento NAS base");
        }
        return resolved.toString();
    }

    private String sanitizeName(String name) {
        return name.replaceAll("[^\\p{L}\\p{N}._\\-() ]", "_");
    }

    private String formatDate(long epochMillis) {
        return LocalDateTime.ofInstant(
                java.time.Instant.ofEpochMilli(epochMillis), ZoneId.systemDefault())
                .format(DateTimeFormatter.ofPattern("dd/MM/yyyy HH:mm"));
    }

    private void deleteRecursively(Path path) throws IOException {
        if (Files.isDirectory(path)) {
            try (var stream = Files.list(path)) {
                for (Path child : stream.toList()) {
                    deleteRecursively(child);
                }
            }
        }
        Files.deleteIfExists(path);
    }

    private void copyRecursively(Path source, Path target) throws IOException {
        if (Files.isDirectory(source)) {
            Files.createDirectories(target);
            try (var stream = Files.list(source)) {
                for (Path child : stream.toList()) {
                    copyRecursively(child, target.resolve(child.getFileName()));
                }
            }
            return;
        }
        Files.createDirectories(target.getParent());
        Files.copy(source, target, StandardCopyOption.REPLACE_EXISTING);
    }

    private boolean isAllowedAudioExtension(String filename) {
        int dot = filename.lastIndexOf('.');
        if (dot < 0) return false;
        return ALLOWED_AUDIO_EXTENSIONS.contains(filename.substring(dot + 1).toLowerCase());
    }

    private void addFolderToZip(Path path, Path baseDir, ZipOutputStream zos) throws IOException {
        if (NasTrashService.isTrash(baseDir.relativize(path))) return;
        if (Files.isDirectory(path)) {
            try (var stream = Files.list(path)) {
                for (Path child : stream.sorted().toList()) {
                    addFolderToZip(child, baseDir, zos);
                }
            }
        } else {
            String entryName = baseDir.relativize(path).toString().replace('\\', '/');
            zos.putNextEntry(new ZipEntry(entryName));
            Files.copy(path, zos);
            zos.closeEntry();
        }
    }

    private String detectAudioMimeType(String fileName) {
        int dot = fileName.lastIndexOf('.');
        String ext = dot >= 0 ? fileName.substring(dot + 1).toLowerCase() : "";
        return switch (ext) {
            case "mp3"  -> "audio/mpeg";
            case "flac" -> "audio/flac";
            case "wav"  -> "audio/wav";
            case "ogg"  -> "audio/ogg";
            case "m4a"  -> "audio/mp4";
            case "aac"  -> "audio/aac";
            case "opus" -> "audio/opus";
            case "wma"  -> "audio/x-ms-wma";
            case "webm" -> "audio/webm";
            default     -> "application/octet-stream";
        };
    }
}
