package com.everload.everload.service;

import com.everload.everload.model.NasPath;
import com.everload.everload.repository.*;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.context.ApplicationEventPublisher;

import java.nio.file.*;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class NasTrashServiceTest {
    @TempDir Path root;
    private final NasPathRepository paths = mock(NasPathRepository.class);
    private final FavoriteTrackRepository favorites = mock(FavoriteTrackRepository.class);
    private NasService nas;
    private NasTrashService trash;

    @BeforeEach void setUp() {
        NasPath path = NasPath.builder().id(1L).name("Música").path(root.toString()).build();
        when(paths.findById(1L)).thenReturn(Optional.of(path));
        when(paths.findAll()).thenReturn(List.of(path));
        ApplicationEventPublisher events = mock(ApplicationEventPublisher.class);
        nas = new NasService(paths, favorites, mock(PlaybackHistoryRepository.class), mock(TrackMetadataCacheRepository.class),
                mock(PlaylistTrackRepository.class), events);
        trash = new NasTrashService(paths, nas, events);
    }

    private Path song(String path, String content) throws Exception {
        Path file = root.resolve(path);
        Files.createDirectories(file.getParent());
        return Files.writeString(file, content);
    }

    @Test void hidesTheFolderAndRestoresItWithoutLosingFavorites() throws Exception {
        Path file = song("album/uno.mp3", "audio");
        var item = trash.trash(1L, "album", "ana");

        assertFalse(Files.exists(file));
        assertFalse(nas.isTrackAvailable(1L, "album/uno.mp3"));
        assertTrue(nas.listFiles(1L, null).isEmpty(), "la papelera no se ve en el explorador");
        assertEquals(List.of(item), trash.list());
        assertEquals("album", item.path());
        assertEquals(5, item.size());
        assertTrue(item.directory());
        assertEquals("ana", item.deletedBy());

        assertEquals("album", trash.restore(1L, item.id()));
        assertEquals("audio", Files.readString(file));
        assertTrue(trash.list().isEmpty());
        verifyNoInteractions(favorites);
    }

    @Test void neverOverwritesWhatTookItsPlace() throws Exception {
        song("a/uno.mp3", "vieja");
        String id = trash.trash(1L, "a/uno.mp3", "ana").id();
        Path current = song("a/uno.mp3", "nueva");
        assertEquals("a/uno (2).mp3", trash.restore(1L, id));
        assertEquals("nueva", Files.readString(current));
        assertEquals("vieja", Files.readString(root.resolve("a/uno (2).mp3")));
    }

    @Test void bringsBackTheMissingParentFolder() throws Exception {
        Path file = song("a/b/uno.mp3", "audio");
        String id = trash.trash(1L, "a/b/uno.mp3", "ana").id();
        Files.delete(root.resolve("a/b")); Files.delete(root.resolve("a"));
        trash.restore(1L, id);
        assertTrue(Files.exists(file));
    }

    @Test void purgingCleansReferencesOnlyWhenNothingElseUsesThatPath() throws Exception {
        song("uno.mp3", "1"); String first = trash.trash(1L, "uno.mp3", "ana").id();
        song("uno.mp3", "2"); String second = trash.trash(1L, "uno.mp3", "ana").id();
        trash.purge(1L, first);
        verify(favorites, never()).deleteByPathPrefix(any(), any(), any());
        trash.purge(1L, second);
        verify(favorites).deleteByPathPrefix(1L, "uno.mp3", "uno.mp3/%");
        assertTrue(trash.list().isEmpty());
        assertThrows(IllegalArgumentException.class, () -> trash.restore(1L, second));
    }

    @Test void refusesPathsOutsideTheRootAndForgedIds() throws Exception {
        song("uno.mp3", "1");
        String id = trash.trash(1L, "uno.mp3", "ana").id();
        assertThrows(SecurityException.class, () -> trash.trash(1L, "../fuera", "ana"));
        assertThrows(SecurityException.class, () -> trash.trash(1L, "", "ana"));
        assertThrows(SecurityException.class, () -> trash.trash(1L, NasTrashService.FOLDER + "/" + id, "ana"));
        assertThrows(IllegalArgumentException.class, () -> trash.trash(1L, "no-existe.mp3", "ana"));
        assertThrows(IllegalArgumentException.class, () -> trash.purge(1L, "../../album"));
        Path info = root.resolve(NasTrashService.FOLDER).resolve(id).resolve("info.json");
        Files.writeString(info, Files.readString(info).replace("\"path\":\"uno.mp3\"", "\"path\":\"../robado.mp3\""));
        assertThrows(SecurityException.class, () -> trash.restore(1L, id));
        assertFalse(Files.exists(root.resolveSibling("robado.mp3")));
    }

    @Test void skipsDamagedEntries() throws Exception {
        song("uno.mp3", "1");
        trash.trash(1L, "uno.mp3", "ana");
        Path broken = Files.createDirectories(root.resolve(NasTrashService.FOLDER).resolve(UUID.randomUUID().toString()));
        Files.writeString(broken.resolve("contenido"), "x"); Files.writeString(broken.resolve("info.json"), "{");
        assertEquals(1, trash.list().size());
    }
}
