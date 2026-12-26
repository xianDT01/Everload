package com.everload.everload.service;

import com.everload.everload.dto.NasFileDto;
import com.everload.everload.model.NasPath;
import com.everload.everload.repository.*;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.multipart.MultipartFile;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

/** File operations that must be refused, and leave the disk as it was. */
class NasServiceGuardsTest {
    @TempDir Path folder;
    private Path library;
    private final ApplicationEventPublisher events = mock(ApplicationEventPublisher.class);
    private NasService nas;

    @BeforeEach void setUp() throws Exception {
        library = Files.createDirectory(folder.resolve("library"));
        NasPathRepository paths = mock(NasPathRepository.class);
        when(paths.findById(1L)).thenReturn(Optional.of(NasPath.builder().id(1L).name("Music").path(library.toString()).build()));
        nas = new NasService(paths, mock(FavoriteTrackRepository.class), mock(PlaybackHistoryRepository.class),
                mock(TrackMetadataCacheRepository.class), mock(PlaylistTrackRepository.class), events);
        Files.createDirectories(library.resolve("a/b"));
        Files.writeString(library.resolve("song.mp3"), "one");
        Files.writeString(library.resolve("a/song.mp3"), "two");
        Files.writeString(folder.resolve("secret.txt"), "secret");
    }

    private void nothingChanged() throws Exception {
        assertEquals("one", Files.readString(library.resolve("song.mp3")));
        assertEquals("two", Files.readString(library.resolve("a/song.mp3")));
        assertEquals("secret", Files.readString(folder.resolve("secret.txt")));
        verify(events, never()).publishEvent(any(Object.class));
    }

    @Test void foldersComeFirstAndTheTrashIsHidden() throws Exception {
        Files.createDirectory(library.resolve(NasTrashService.FOLDER));
        Files.createDirectory(library.resolve("Z"));
        assertEquals(List.of("a", "Z", "song.mp3"), nas.listFiles(1L, "").stream().map(NasFileDto::getName).toList());
        assertEquals(List.of(), nas.listFiles(1L, "none"));
        assertEquals(List.of(), nas.listFiles(1L, "song.mp3"));
    }

    @Test void newFoldersStayInsideTheLibrary() throws Exception {
        assertThrows(SecurityException.class, () -> nas.createFolder(1L, "..", "x"));
        assertThrows(NasOperationException.class, () -> nas.createFolder(1L, "", "song.mp3"));
        nothingChanged();
        nas.createFolder(1L, "a", "New");
        assertTrue(Files.isDirectory(library.resolve("a/New")));
    }

    @ParameterizedTest
    @CsvSource({"../secret.txt, x, true", "., x, true", "none.mp3, x, false", "song.mp3, a, true-exists"})
    void renamingIsRefused(String target, String name, String kind) throws Exception {
        if ("true-exists".equals(kind)) Files.writeString(library.resolve("a.mp3"), "x");
        Class<? extends RuntimeException> expected = "true".equals(kind) ? SecurityException.class : IllegalArgumentException.class;
        assertThrows(expected, () -> nas.renameFileOrFolder(1L, target, name));
        nothingChanged();
    }

    @ParameterizedTest
    @CsvSource({"../secret.txt, a, true", "song.mp3, .., true", "none.mp3, a, false", "song.mp3, none, false",
            "a, a, false", "a, a/b, false", "song.mp3, a, false"})
    void movingIsRefused(String source, String target, boolean outside) throws Exception {
        Class<? extends RuntimeException> expected = outside ? SecurityException.class : IllegalArgumentException.class;
        assertThrows(expected, () -> nas.moveFileOrFolder(1L, source, target));
        nothingChanged();
    }

    @Test void coversAndDeletionsStayInsideTheLibrary() throws Exception {
        assertThrows(SecurityException.class, () -> nas.saveFolderCover(1L, "..", new byte[]{1}, "image/png"));
        assertThrows(SecurityException.class, () -> nas.deleteFileOrFolder(1L, "../secret.txt"));
        assertThrows(SecurityException.class, () -> nas.uploadMusicFiles(1L, "..", List.of(), null));
        nothingChanged();
    }

    @Test void uploadsKeepTheirFoldersAndReportEachFile() throws Exception {
        MultipartFile broken = mock(MultipartFile.class);
        when(broken.getOriginalFilename()).thenReturn("broken.mp3");
        when(broken.getInputStream()).thenThrow(new java.io.IOException("cut"));
        MultipartFile nameless = mock(MultipartFile.class);
        when(nameless.getName()).thenReturn("files");

        List<Map<String, Object>> results = nas.uploadMusicFiles(1L, "a",
                Arrays.asList(new MockMultipartFile("files", "one.mp3", "audio/mpeg", new byte[]{1}), broken, nameless),
                List.of("Group//Disc\\one.mp3"));

        assertEquals(List.of("ok", "error", "error"), results.stream().map(result -> result.get("status")).toList());
        assertEquals("cut", results.get(1).get("message"));
        assertEquals("files", results.get(2).get("name"));
        assertTrue(Files.exists(library.resolve("a/Group/Disc/one.mp3")));
    }

    @ParameterizedTest
    @CsvSource({"x.mp3, audio/mpeg", "x.FLAC, audio/flac", "x.wav, audio/wav", "x.ogg, audio/ogg", "x.m4a, audio/mp4", "x.aac, audio/aac",
            "x.opus, audio/opus", "x.wma, audio/x-ms-wma", "x.webm, audio/webm", "x, application/octet-stream"})
    void downloadsCarryTheirType(String name, String type) throws Exception {
        Files.writeString(library.resolve(name), "data");
        MockHttpServletResponse response = new MockHttpServletResponse();
        nas.downloadFileToResponse(1L, name, response);
        assertEquals(type, response.getContentType());
        assertEquals("data", response.getContentAsString());
        assertThrows(IllegalArgumentException.class, () -> nas.downloadFileToResponse(1L, "a", new MockHttpServletResponse()));
    }

    @Test void setupOnlyShowsFoldersInsideTheStorage() {
        ReflectionTestUtils.setField(nas, "nasStorageBase", library.toString());
        assertThrows(SecurityException.class, () -> nas.inspectStorage("../x"));
        NasService.StorageAccess root = nas.inspectStorage(null);
        assertTrue(root.readable());
        assertEquals(List.of(new NasService.StorageFolder("a", "a")), root.folders());
        assertFalse(nas.inspectStorage("none").readable());
        assertFalse(nas.inspectStorage("song.mp3").readable());
        assertThrows(IllegalArgumentException.class, () -> nas.createSetupLibrary("Music", "none"));
    }
}
