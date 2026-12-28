package com.everload.everload.service;

import com.everload.everload.repository.*;
import java.nio.file.*;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.test.util.ReflectionTestUtils;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class SetupStorageTest {
    @TempDir Path root;
    NasService nas;
    NasPathRepository paths;
    @BeforeEach void prepare() {
        paths = mock(NasPathRepository.class);
        nas = new NasService(paths, mock(FavoriteTrackRepository.class), mock(PlaybackHistoryRepository.class),
                mock(TrackMetadataCacheRepository.class), mock(PlaylistTrackRepository.class), mock(ApplicationEventPublisher.class));
        ReflectionTestUtils.setField(nas, "nasStorageBase", root.toString());
    }
    @Test void browsesOnlySubfoldersAndReturnsActualContainerRoot() throws Exception {
        Files.createDirectory(root.resolve("Music")); Files.writeString(root.resolve("song.mp3"), "example");
        var result = nas.inspectStorage(""); assertTrue(result.readable());
        assertEquals(root.toString(), result.root()); assertEquals(1, result.folders().size());
        assertEquals("Music", result.folders().get(0).relativePath());
    }
    @Test void missingMountIsNotConfusedWithReadOnly() {
        ReflectionTestUtils.setField(nas, "nasStorageBase", root.resolve("missing").toString());
        var result = nas.inspectStorage(""); assertFalse(result.readable()); assertFalse(result.writable());
        assertThrows(IllegalArgumentException.class, () -> nas.createSetupLibrary("Music", ""));
        verify(paths, never()).save(any());
    }
    @Test void rejectsTraversalAndAbsoluteHostPaths() {
        assertThrows(SecurityException.class, () -> nas.inspectStorage("../outside"));
        assertThrows(SecurityException.class, () -> nas.inspectStorage(root.toAbsolutePath().toString()));
    }
    @Test void readOnlyFileStoreRemainsReadableWithoutOfferingWriteAccess() throws Exception {
        FileStore store = mock(FileStore.class); when(store.isReadOnly()).thenReturn(true);
        Path target = root.toRealPath();
        try (var files = mockStatic(Files.class, CALLS_REAL_METHODS)) {
            files.when(() -> Files.getFileStore(target)).thenReturn(store);
            var result = nas.inspectStorage(""); assertTrue(result.readable()); assertFalse(result.writable());
        }
    }
    @Test void rejectsSymlinkEscapingTheMountedRootWhenPlatformAllowsLinks() throws Exception {
        Path outside = Files.createTempDirectory("everload-outside-");
        try {
            try { Files.createSymbolicLink(root.resolve("escape"), outside); }
            catch (java.io.IOException | UnsupportedOperationException e) { Assumptions.abort("Symbolic links unavailable on this platform"); }
            assertThrows(SecurityException.class, () -> nas.inspectStorage("escape"));
        } finally { Files.deleteIfExists(outside); }
    }
    @Test void hidesSystemFoldersAndCountsOnlyTheSongsOfTheFolder() throws Exception {
        for (String name : new String[]{"zeta", "Alfa", ".oculta", "@eaDir", "#recycle"}) Files.createDirectory(root.resolve(name));
        for (String name : new String[]{"a.mp3", "b.FLAC", "portada.jpg", ".c.mp3"}) Files.writeString(root.resolve(name), "x");
        var result = nas.inspectStorage("");
        assertEquals(java.util.List.of("Alfa", "zeta"), result.folders().stream().map(NasService.StorageFolder::name).toList());
        assertEquals(2, result.songs()); assertFalse(result.moreFolders());
    }
    @Test void testCountsTheWholeLibraryAndLeavesNothingBehind() throws Exception {
        Path album = Files.createDirectories(root.resolve("Rock/Disco"));
        Files.createDirectory(root.resolve("Rock/@eaDir")); Files.writeString(root.resolve("Rock/@eaDir/no.mp3"), "x");
        Files.writeString(album.resolve("1.mp3"), "x"); Files.writeString(album.resolve("2.wma"), "x");
        var result = nas.testStorage("Rock");
        assertNull(result.problem()); assertTrue(result.readable()); assertTrue(result.writable()); assertTrue(result.complete());
        assertEquals(2, result.songs()); assertEquals(1, result.folders()); assertEquals("Disco/1.mp3", result.sample());
        assertTrue(result.freeBytes() > 0);
        try (var left = Files.list(root.resolve("Rock"))) { assertEquals(2, left.count()); }
    }
    @Test void testExplainsWhatIsWrong() throws Exception {
        Files.writeString(root.resolve("song.mp3"), "x");
        assertEquals("MISSING", nas.testStorage("nope").problem());
        assertEquals("NOT_FOLDER", nas.testStorage("song.mp3").problem());
        assertThrows(SecurityException.class, () -> nas.testStorage("../outside"));
    }
    @Test void testReportsAFolderThatCannotBeRead() throws Exception {
        Path target = root.toRealPath();
        try (var files = mockStatic(Files.class, CALLS_REAL_METHODS)) {
            files.when(() -> Files.isReadable(target)).thenReturn(false);
            assertEquals("NO_READ", nas.testStorage("").problem());
        }
    }
    @Test void writePermissionIsNotTrustedUntilAFileCanBeCreated() throws Exception {
        Path target = root.toRealPath();
        try (var files = mockStatic(Files.class, CALLS_REAL_METHODS)) {
            files.when(() -> Files.createTempFile(eq(target), anyString(), anyString())).thenThrow(new AccessDeniedException("share"));
            var result = nas.testStorage(""); assertTrue(result.readable()); assertFalse(result.writable());
        }
    }
    @Test void aSlowLibraryIsCountedInPartInsteadOfBlocking() throws Exception {
        ReflectionTestUtils.setField(nas, "scanSeconds", 0);
        Files.writeString(root.resolve("a.mp3"), "x"); Files.writeString(root.resolve("b.mp3"), "x");
        var result = nas.testStorage(""); assertTrue(result.readable()); assertFalse(result.complete()); assertEquals(1, result.songs());
    }
}
