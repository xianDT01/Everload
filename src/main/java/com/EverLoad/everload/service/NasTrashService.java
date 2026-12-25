package com.everload.everload.service;

import com.everload.everload.event.NasFilesChangedEvent;
import com.everload.everload.model.NasPath;
import com.everload.everload.repository.NasPathRepository;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.nio.file.*;
import java.nio.file.attribute.BasicFileAttributes;
import java.util.*;

/**
 * Papelera de cada ruta NAS. Lo borrado se mueve a una carpeta oculta de la misma ruta, así que no se copia nada y
 * restaurar es inmediato. Favoritos, historial y playlists no se tocan hasta el borrado definitivo: mientras tanto
 * ocultan la pista porque su archivo no está, y al restaurarla vuelven solos.
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class NasTrashService {

    static final String FOLDER = ".everload-papelera";
    private static final String INFO = "info.json";
    private static final String CONTENT = "contenido";

    private final NasPathRepository nasPathRepository;
    private final NasService nasService;
    private final ApplicationEventPublisher eventPublisher;
    private final ObjectMapper json = new ObjectMapper();

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record TrashItem(String id, Long pathId, String pathName, String name, String path,
                            boolean directory, long size, long deletedAt, String deletedBy) {}

    /** Las bibliotecas, búsquedas y listados no entran en la papelera. */
    public static boolean isTrash(Path path) {
        for (Path part : path) if (FOLDER.equals(part.toString())) return true;
        return false;
    }

    public TrashItem trash(Long pathId, String relativePath, String username) {
        NasPath nas = find(pathId);
        Path base = base(nas);
        Path target = base.resolve(relativePath).normalize();
        if (!target.startsWith(base)) throw new SecurityException("Acceso denegado: path traversal detectado");
        if (target.equals(base)) throw new SecurityException("No se puede eliminar la carpeta raíz");
        if (isTrash(base.relativize(target))) throw new SecurityException("La papelera se gestiona desde la papelera");
        if (!Files.exists(target, LinkOption.NOFOLLOW_LINKS)) throw new IllegalArgumentException("Archivo/carpeta no encontrado");

        String id = UUID.randomUUID().toString();
        Path folder = base.resolve(FOLDER).resolve(id);
        try {
            TrashItem item = new TrashItem(id, pathId, nas.getName(), target.getFileName().toString(),
                    base.relativize(target).toString().replace("\\", "/"),
                    Files.isDirectory(target, LinkOption.NOFOLLOW_LINKS), size(target), System.currentTimeMillis(), username);
            Files.createDirectories(folder);
            try {
                json.writeValue(folder.resolve(INFO).toFile(), item);
                Files.move(target, folder.resolve(CONTENT));
            } catch (IOException e) {
                // El original sigue en su sitio: solo sobra la ficha.
                if (!Files.exists(folder.resolve(CONTENT), LinkOption.NOFOLLOW_LINKS)) delete(folder);
                throw e;
            }
            eventPublisher.publishEvent(new NasFilesChangedEvent(pathId));
            return item;
        } catch (IOException e) {
            throw new NasOperationException("No se pudo enviar a la papelera: " + e.getMessage(), e);
        }
    }

    /** Lo borrado en todas las rutas, lo más reciente primero. */
    public List<TrashItem> list() {
        return nasPathRepository.findAll().stream().flatMap(nas -> list(nas).stream())
                .sorted(Comparator.comparingLong(TrashItem::deletedAt).reversed()).toList();
    }

    /** Devuelve la ruta en la que queda: si el sitio está ocupado, se le añade un número. */
    public String restore(Long pathId, String id) {
        NasPath nas = find(pathId);
        Path base = base(nas);
        TrashItem item = read(nas, folder(base, id));
        Path target = base.resolve(item.path()).normalize();
        if (!target.startsWith(base) || target.equals(base) || isTrash(base.relativize(target))) {
            throw new SecurityException("Acceso denegado");
        }
        try {
            Files.createDirectories(target.getParent());
            target = free(target, item.directory());
            Files.move(folder(base, id).resolve(CONTENT), target);
        } catch (IOException e) {
            throw new NasOperationException("No se pudo restaurar: " + e.getMessage(), e);
        }
        try {
            delete(folder(base, id));
        } catch (IOException e) {
            log.warn("Could not remove the empty trash entry {}: {}", id, e.getMessage());
        }
        eventPublisher.publishEvent(new NasFilesChangedEvent(pathId));
        return base.relativize(target).toString().replace("\\", "/");
    }

    /** Borrado definitivo. */
    public void purge(Long pathId, String id) {
        NasPath nas = find(pathId);
        Path base = base(nas);
        Path folder = folder(base, id);
        TrashItem item = read(nas, folder);
        try {
            delete(folder);
        } catch (IOException e) {
            throw new NasOperationException("No se pudo eliminar: " + e.getMessage(), e);
        }
        // Otra copia con la misma ruta, en su sitio o en la papelera, conserva sus favoritos.
        boolean replaced = Files.exists(base.resolve(item.path()))
                || list(nas).stream().anyMatch(other -> other.path().equals(item.path()));
        if (!replaced) nasService.cascadeDeleteInDb(pathId, item.path());
    }

    private List<TrashItem> list(NasPath nas) {
        Path trash = base(nas).resolve(FOLDER);
        if (!Files.isDirectory(trash)) return List.of();
        try (var folders = Files.list(trash)) {
            List<TrashItem> items = new ArrayList<>();
            for (Path folder : folders.toList()) {
                try {
                    items.add(read(nas, folder));
                } catch (IllegalArgumentException e) {
                    log.warn("Skipping unreadable trash entry {}", folder);
                }
            }
            return items;
        } catch (IOException e) {
            log.warn("Could not read the trash of NAS path {}: {}", nas.getId(), e.getMessage());
            return List.of();
        }
    }

    private TrashItem read(NasPath nas, Path folder) {
        if (!Files.exists(folder.resolve(CONTENT), LinkOption.NOFOLLOW_LINKS)) {
            throw new IllegalArgumentException("Ya no está en la papelera");
        }
        try {
            TrashItem item = json.readValue(folder.resolve(INFO).toFile(), TrashItem.class);
            if (item.path() == null || item.name() == null) throw new IllegalArgumentException("Ficha de papelera dañada");
            return new TrashItem(folder.getFileName().toString(), nas.getId(), nas.getName(), item.name(), item.path(),
                    item.directory(), item.size(), item.deletedAt(), item.deletedBy());
        } catch (IOException e) {
            throw new IllegalArgumentException("Ficha de papelera dañada", e);
        }
    }

    private NasPath find(Long pathId) {
        return nasPathRepository.findById(pathId).orElseThrow(() -> new IllegalArgumentException("Ruta NAS no encontrada"));
    }

    private static Path base(NasPath nas) { return Path.of(nas.getPath()).normalize(); }

    private static Path folder(Path base, String id) {
        return base.resolve(FOLDER).resolve(UUID.fromString(id).toString());
    }

    private static Path free(Path target, boolean directory) {
        String name = target.getFileName().toString();
        int dot = directory ? -1 : name.lastIndexOf('.');
        String stem = dot > 0 ? name.substring(0, dot) : name;
        String extension = dot > 0 ? name.substring(dot) : "";
        Path result = target;
        for (int number = 2; Files.exists(result, LinkOption.NOFOLLOW_LINKS); number++) {
            result = target.resolveSibling(stem + " (" + number + ")" + extension);
        }
        return result;
    }

    private static long size(Path path) throws IOException {
        long[] total = {0};
        Files.walkFileTree(path, new SimpleFileVisitor<>() {
            @Override public FileVisitResult visitFile(Path file, BasicFileAttributes attributes) {
                total[0] += attributes.size();
                return FileVisitResult.CONTINUE;
            }
            @Override public FileVisitResult visitFileFailed(Path file, IOException e) { return FileVisitResult.CONTINUE; }
        });
        return total[0];
    }

    /** Sin seguir enlaces: el destino de un enlace no es de la papelera. */
    private static void delete(Path root) throws IOException {
        if (!Files.exists(root, LinkOption.NOFOLLOW_LINKS)) return;
        Path info = root.resolve(INFO);
        Files.walkFileTree(root, new SimpleFileVisitor<>() {
            @Override public FileVisitResult visitFile(Path file, BasicFileAttributes attributes) throws IOException {
                // La ficha va la última: si algo falla a medias, se puede reintentar.
                if (!file.equals(info)) Files.delete(file);
                return FileVisitResult.CONTINUE;
            }
            @Override public FileVisitResult postVisitDirectory(Path dir, IOException e) throws IOException {
                if (e != null) throw e;
                if (dir.equals(root)) Files.deleteIfExists(info);
                Files.delete(dir);
                return FileVisitResult.CONTINUE;
            }
        });
    }
}
