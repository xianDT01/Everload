package com.everload.everload.service;

import com.everload.everload.repository.NasPathRepository;
import com.everload.everload.repository.TrackMetadataCacheRepository;
import com.everload.everload.event.NasFilesChangedEvent;
import com.everload.everload.model.TrackMetadataCache;
import org.jaudiotagger.audio.AudioFile;
import org.jaudiotagger.audio.AudioFileIO;
import org.jaudiotagger.audio.AudioHeader;
import org.jaudiotagger.tag.FieldKey;
import org.jaudiotagger.tag.Tag;
import org.jaudiotagger.tag.id3.ID3v23Tag;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.mockito.ArgumentCaptor;
import org.mockito.MockedConstruction;
import org.mockito.MockedStatic;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.http.ResponseEntity;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.client.RestTemplate;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Future;
import java.util.concurrent.RejectedExecutionException;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/**
 * Covers the cover-art fallback and quality-aware streaming logic added to
 * MusicService — both run as plain unit tests against a mocked NasService so no
 * NAS volume, ffmpeg or HTTP server is required.
 */
class MusicServiceTest {

    @TempDir
    Path tempDir;

    private NasService nasService;
    private TrackMetadataCacheRepository metadataRepository;
    private RestTemplate restTemplate;
    private MusicService musicService;

    @BeforeEach
    void setUp() {
        nasService = mock(NasService.class);
        when(nasService.isTrackAvailable(anyLong(), anyString())).thenReturn(true);
        when(nasService.trackAvailability(anyLong())).thenAnswer(invocation -> {
            Long pathId = invocation.getArgument(0);
            return (java.util.function.Predicate<String>) path -> nasService.isTrackAvailable(pathId, path);
        });
        metadataRepository = mock(TrackMetadataCacheRepository.class);
        restTemplate = mock(RestTemplate.class);
        musicService = new MusicService(nasService, mock(NasPathRepository.class), metadataRepository,
                restTemplate);
        ReflectionTestUtils.setField(musicService, "avatarStoragePath", tempDir.toString());
    }

    @Test
    void libraryTracksReadsOnePageAndKeepsContinuationWhenFilesAreMissing() {
        var pageable = org.springframework.data.domain.PageRequest.of(4, 100);
        var track = TrackMetadataCache.builder().nasPathId(1L).relativePath("song.mp3").title("Song").build();
        when(metadataRepository.findLibraryPage(eq(1L), eq("song"), eq(pageable)))
                .thenReturn(new org.springframework.data.domain.SliceImpl<>(List.of(track), pageable, true));
        when(nasService.isTrackAvailable(1L, "song.mp3")).thenReturn(false);
        var response = musicService.getLibraryTracks(1L, 4, 100, " SONG ");
        assertEquals(List.of(), response.get("tracks"));
        assertEquals(true, response.get("hasMore"));
        verify(metadataRepository, never()).findByNasPathId(anyLong());
    }

    @Test
    void libraryTracksChecksPathAccessBeforeReadingCachedMetadata() {
        when(nasService.getBasePath(2L)).thenThrow(new SecurityException("denied"));
        assertThrows(SecurityException.class, () -> musicService.getLibraryTracks(2L, 0, 100, ""));
        verifyNoInteractions(metadataRepository);
    }

    private void stubResolvedFile(String fileName, byte[] content) throws Exception {
        Path file = tempDir.resolve(fileName);
        Files.write(file, content);
        when(nasService.resolveValidatedPath(1L, fileName)).thenReturn(file);
    }

    // ── getCoverArt fallback ──────────────────────────────────────────────────

    @Test
    void getCoverArt_fallsBackToCoverJpgInSameDirectory() throws Exception {
        byte[] coverBytes = "fake-jpeg-bytes".getBytes();
        Files.write(tempDir.resolve("cover.jpg"), coverBytes);
        stubResolvedFile("track.mp3", "not a real mp3".getBytes());

        byte[] result = musicService.getCoverArt(1L, "track.mp3");

        assertArrayEquals(coverBytes, result);
    }

    @Test
    void getCoverArt_fallsBackToFolderPngWhenCoverJpgMissing() throws Exception {
        byte[] folderBytes = "fake-png-bytes".getBytes();
        Files.write(tempDir.resolve("folder.png"), folderBytes);
        stubResolvedFile("track.flac", "not a real flac".getBytes());

        byte[] result = musicService.getCoverArt(1L, "track.flac");

        assertArrayEquals(folderBytes, result);
    }

    @Test
    void getCoverArt_returnsNullWhenNoEmbeddedArtAndNoCoverFile() throws Exception {
        stubResolvedFile("track.mp3", "not a real mp3".getBytes());

        assertArrayEquals(new byte[0], musicService.getCoverArt(1L, "track.mp3"));
    }

    @Test
    void getCoverArt_returnsNullForNonAudioFile() throws Exception {
        stubResolvedFile("readme.txt", "hello".getBytes());

        assertArrayEquals(new byte[0], musicService.getCoverArt(1L, "readme.txt"));
        // Must short-circuit before ever resolving a directory cover fallback.
        verify(nasService, atMostOnce()).resolveValidatedPath(1L, "readme.txt");
    }

    @Test
    void getFolderCoverArt_checksSubfoldersWhenRootHasNoCover() throws Exception {
        Path albumDir = Files.createDirectory(tempDir.resolve("album"));
        Path discDir = Files.createDirectory(albumDir.resolve("disc-1"));
        byte[] coverBytes = "subfolder-cover".getBytes();
        Files.write(discDir.resolve("cover.jpg"), coverBytes);
        when(nasService.resolveValidatedPath(1L, "album")).thenReturn(albumDir);

        assertArrayEquals(coverBytes, musicService.getFolderCoverArt(1L, "album"));
    }

    // ── streamAudioToResponse — branches that must NOT touch the transcode pool ─

    @Test
    void streamAudioToResponse_originalQuality_servesFileDirectly() throws Exception {
        byte[] audioBytes = "0123456789".getBytes();
        stubResolvedFile("song.mp3", audioBytes);
        MockHttpServletResponse response = new MockHttpServletResponse();

        musicService.streamAudioToResponse(1L, "song.mp3", null, "original", "ana|phone", response);

        assertEquals(200, response.getStatus());
        assertArrayEquals(audioBytes, response.getContentAsByteArray());
        assertEquals("bytes", response.getHeader("Accept-Ranges"));
    }

    @Test
    void streamAudioToResponse_blankQuality_servesFileDirectly() throws Exception {
        byte[] audioBytes = "abcdefghij".getBytes();
        stubResolvedFile("song2.mp3", audioBytes);
        MockHttpServletResponse response = new MockHttpServletResponse();

        musicService.streamAudioToResponse(1L, "song2.mp3", null, "", "ana|phone", response);

        assertEquals(200, response.getStatus());
        assertArrayEquals(audioBytes, response.getContentAsByteArray());
    }

    @Test
    void deleteCacheFileReportsWhetherAFileWasRemoved() throws Exception {
        Path cacheFile = Files.writeString(tempDir.resolve("stale.ogg"), "audio");

        assertEquals(true, ReflectionTestUtils.invokeMethod(musicService, "deleteCacheFile", cacheFile));
        assertEquals(false, ReflectionTestUtils.invokeMethod(musicService, "deleteCacheFile", cacheFile));
    }

    @Test
    void libraryViewsIndexPartialCacheOnceAndReuseCompletedIndex() {
        TrackMetadataCache cached = cachedTrack("albums/song.mp3", "Song", "Artist");
        ExecutorService executor = mock(ExecutorService.class);
        when(nasService.getBasePath(1L)).thenReturn(tempDir);
        ReflectionTestUtils.setField(musicService, "metadataExecutor", executor);
        when(metadataRepository.findOverviewSlice(eq(1L), any())).thenReturn(List.of(cached));
        when(metadataRepository.findByNasPathIdOrderByLastModifiedDesc(eq(1L), any())).thenReturn(List.of(cached));

        Map<String, Object> overview = musicService.getLibraryOverview(1L, 10);
        List<?> recent = musicService.getRecentTracks(1L, 10);

        assertEquals(1, ((List<?>) overview.get("tracks")).size());
        assertEquals(true, overview.get("indexing"));
        assertEquals(1, recent.size());
        ArgumentCaptor<Runnable> task = ArgumentCaptor.forClass(Runnable.class);
        verify(executor).submit(task.capture());
        task.getValue().run();
        assertEquals(false, musicService.getLibraryOverview(1L, 10).get("indexing"));
        musicService.getRecentTracks(1L, 10);
        verify(executor, times(1)).submit(any(Runnable.class));

        musicService.onNasFilesChanged(new NasFilesChangedEvent(1L));
        assertEquals(true, musicService.getLibraryOverview(1L, 10).get("indexing"));
        verify(executor, times(2)).submit(any(Runnable.class));
    }

    @Test
    void fileChangeDuringIndexRequiresAnotherCompleteScan() {
        ExecutorService executor = mock(ExecutorService.class);
        when(nasService.getBasePath(1L)).thenReturn(tempDir);
        ReflectionTestUtils.setField(musicService, "metadataExecutor", executor);
        musicService.getLibraryOverview(1L, 10);
        ArgumentCaptor<Runnable> task = ArgumentCaptor.forClass(Runnable.class);
        verify(executor).submit(task.capture());
        musicService.onNasFilesChanged(new NasFilesChangedEvent(1L));
        task.getValue().run();

        assertEquals(true, musicService.getLibraryOverview(1L, 10).get("indexing"));
        verify(executor, times(2)).submit(any(Runnable.class));
    }

    @Test
    void failedScanPreservesMetadataAndCanRetry() throws Exception {
        Path root = Files.createDirectory(tempDir.resolve("temporary-library"));
        ExecutorService executor = mock(ExecutorService.class);
        when(nasService.getBasePath(1L)).thenReturn(root);
        ReflectionTestUtils.setField(musicService, "metadataExecutor", executor);
        musicService.getLibraryOverview(1L, 10);
        ArgumentCaptor<Runnable> task = ArgumentCaptor.forClass(Runnable.class);
        verify(executor).submit(task.capture());
        Files.delete(root);
        assertDoesNotThrow(task.getValue()::run);
        verify(metadataRepository, never()).deleteAll(any());
        Files.createDirectory(root);

        assertEquals(true, musicService.getLibraryOverview(1L, 10).get("indexing"));
        verify(executor, times(2)).submit(any(Runnable.class));
    }

    @Test
    void completedIndexServesCatalogWithoutProbingEveryTrackAndInvalidatesOnChanges() throws Exception {
        Files.writeString(tempDir.resolve("song.mp3"), "invalid headers");
        ExecutorService executor = mock(ExecutorService.class);
        when(nasService.getBasePath(1L)).thenReturn(tempDir);
        ReflectionTestUtils.setField(musicService, "metadataExecutor", executor);
        when(metadataRepository.findOverviewSlice(eq(1L), any()))
                .thenReturn(List.of(cachedTrack("song.mp3", "Song", "Artist")));
        musicService.startLibraryIndex(1L);
        ArgumentCaptor<Runnable> task = ArgumentCaptor.forClass(Runnable.class);
        verify(executor).submit(task.capture());
        task.getValue().run();

        assertEquals(1, ((List<?>) musicService.getLibraryOverview(1L, 10).get("tracks")).size());
        verify(nasService, never()).trackAvailability(anyLong());
        musicService.onNasFilesChanged(new NasFilesChangedEvent(1L));
        musicService.getLibraryOverview(1L, 10);
        verify(nasService).trackAvailability(1L);
    }

    @Test
    void unreadableTagsStillProduceIndexedTracksWithoutOverwritingExistingMetadata() throws Exception {
        Path audio = Files.writeString(tempDir.resolve("broken-tags.mp3"), "invalid audio headers");
        var track = ReflectionTestUtils.invokeMethod(musicService, "buildDto", audio.toFile(), tempDir,
                1L, Map.of(), true);
        assertEquals("broken-tags", ((com.everload.everload.dto.MusicMetadataDto) track).getTitle());
        ArgumentCaptor<TrackMetadataCache> saved = ArgumentCaptor.forClass(TrackMetadataCache.class);
        verify(metadataRepository).save(saved.capture());
        assertEquals("broken-tags.mp3", saved.getValue().getRelativePath());
        assertEquals(Files.getLastModifiedTime(audio).toMillis(), saved.getValue().getLastModified());

        TrackMetadataCache existing = cachedTrack("broken-tags.mp3", "Original title", "Original artist");
        existing.setLastModified(-1L);
        var retained = ReflectionTestUtils.invokeMethod(musicService, "buildDto", audio.toFile(), tempDir,
                1L, Map.of("broken-tags.mp3", existing), true);
        assertEquals("Original title", ((com.everload.everload.dto.MusicMetadataDto) retained).getTitle());
        assertEquals("Original artist", ((com.everload.everload.dto.MusicMetadataDto) retained).getArtist());
    }

    @Test
    void overviewRemainsPartialWhenIndexCompletesWhileReadingMetadata() {
        ExecutorService executor = mock(ExecutorService.class);
        when(nasService.getBasePath(1L)).thenReturn(tempDir);
        ReflectionTestUtils.setField(musicService, "metadataExecutor", executor);
        musicService.startLibraryIndex(1L);
        ArgumentCaptor<Runnable> task = ArgumentCaptor.forClass(Runnable.class);
        verify(executor).submit(task.capture());
        when(metadataRepository.findOverviewSlice(eq(1L), any())).thenAnswer(invocation -> {
            task.getValue().run();
            return List.of(cachedTrack("song.mp3", "Song", "Artist"));
        });

        assertEquals(true, musicService.getLibraryOverview(1L, 10).get("indexing"));
    }

    @Test
    void rejectedIndexSubmissionCanRetry() {
        ExecutorService executor = mock(ExecutorService.class);
        when(nasService.getBasePath(1L)).thenReturn(tempDir);
        when(executor.submit(any(Runnable.class))).thenThrow(new RejectedExecutionException()).thenReturn(null);
        ReflectionTestUtils.setField(musicService, "metadataExecutor", executor);

        assertThrows(RejectedExecutionException.class, () -> musicService.startLibraryIndex(1L));
        assertEquals(true, musicService.startLibraryIndex(1L).get("started"));
    }

    @Test
    void nasFileChangesInvalidateOnlyMatchingBrowseCachesAndMemoryClearReportsCounts() {
        Map<String, Object[]> browseCache = new java.util.concurrent.ConcurrentHashMap<>();
        browseCache.put("1|music|0|50", new Object[0]);
        browseCache.put("2|music|0|50", new Object[0]);
        Map<String, Object> directoryCache = new java.util.concurrent.ConcurrentHashMap<>();
        directoryCache.put("1\u0000music\u0000/root", new Object());
        directoryCache.put("2\u0000music\u0000/root", new Object());
        Map<String, Object> artistCache = new java.util.concurrent.ConcurrentHashMap<>();
        artistCache.put("artist", new Object());
        Map<String, Object> albumCache = new java.util.concurrent.ConcurrentHashMap<>();
        albumCache.put("album", new Object());
        ReflectionTestUtils.setField(musicService, "browseResultCache", browseCache);
        ReflectionTestUtils.setField(musicService, "directoryListingCache", directoryCache);
        ReflectionTestUtils.setField(musicService, "artistImageLookupCache", artistCache);
        ReflectionTestUtils.setField(musicService, "albumCoverLookupCache", albumCache);

        musicService.onNasFilesChanged(new NasFilesChangedEvent(1L));

        assertEquals(List.of("2|music|0|50"), List.copyOf(browseCache.keySet()));
        assertEquals(List.of("2\u0000music\u0000/root"), List.copyOf(directoryCache.keySet()));
        assertEquals(Map.of(
                "artistImageCacheCleared", 1,
                "directoryListingCacheCleared", 1,
                "albumCoverCacheCleared", 1), musicService.clearMemoryCaches());
        assertEquals(List.of("2|music|0|50"), List.copyOf(browseCache.keySet()));
        assertEquals(true, directoryCache.isEmpty());
        assertEquals(true, artistCache.isEmpty());
        assertEquals(true, albumCache.isEmpty());
    }

    @Test
    void cachedArtistTracksMatchAliasesAndUseStableOrdering() {
        TrackMetadataCache first = cachedTrack("b/second.mp3", "Second", "Guest");
        first.setAlbum("Beta");
        TrackMetadataCache second = cachedTrack("a/first.mp3", "First", "Main feat. Guest");
        second.setAlbum("Alpha");
        when(metadataRepository.findByNasPathId(1L)).thenReturn(List.of(first, second));

        List<?> result = musicService.getCachedTracksByArtist(1L, "Missing", List.of("Guest", "guest"), 10);

        assertEquals(2, result.size());
    }

    @Test
    void searchHelpersNormalizeSplitAndParseSafely() {
        assertEquals(List.of("cancion", "unica"),
                ReflectionTestUtils.invokeMethod(musicService, "searchTokens", "Canción canción única"));
        assertEquals(List.of("main feat guest", "main", "guest"),
                ReflectionTestUtils.invokeMethod(musicService, "artistParts", "Main feat. Guest"));
        assertEquals(List.of(), ReflectionTestUtils.invokeMethod(musicService, "artistParts", (Object) null));
        assertEquals(128, (int) ReflectionTestUtils.invokeMethod(musicService, "parseBpm", "128"));
        assertEquals(0, (int) ReflectionTestUtils.invokeMethod(musicService, "parseBpm", "invalid"));
        assertEquals("1\u0000music\u0000" + tempDir.toFile().getAbsolutePath(),
                ReflectionTestUtils.invokeMethod(musicService, "directoryListingKey", 1L, "music", tempDir.toFile()));
    }

    @Test
    void youtubeMetadataCleanupRemovesPresentationSuffixes() {
        assertEquals("Song", ReflectionTestUtils.invokeMethod(
                musicService, "cleanYoutubeTitle", "Song (Official Music Video)"));
        assertEquals("Song", ReflectionTestUtils.invokeMethod(
                musicService, "cleanYoutubeTitle", "Song [HD]"));
        assertEquals("Artist", ReflectionTestUtils.invokeMethod(
                musicService, "cleanYoutubeArtist", "Artist - Topic"));
        assertEquals("Artist", ReflectionTestUtils.invokeMethod(
                musicService, "cleanYoutubeArtist", "Artist Official YouTube Channel"));
    }

    @Test
    void blankMetadataFieldIsRemovedInsteadOfWritingAnInvalidId3Frame() throws Exception {
        Tag tag = new ID3v23Tag();
        tag.setField(FieldKey.YEAR, "2012");

        ReflectionTestUtils.invokeMethod(musicService, "setMetadataField", tag, FieldKey.YEAR, "");
        ReflectionTestUtils.invokeMethod(musicService, "setMetadataField", tag, FieldKey.TITLE, "Tacata");
        ReflectionTestUtils.invokeMethod(musicService, "setMetadataField", tag, FieldKey.ARTIST, "Tacabro");

        assertFalse(tag.hasField(FieldKey.YEAR));
        assertEquals("Tacata", tag.getFirst(FieldKey.TITLE));
        assertEquals("Tacabro", tag.getFirst(FieldKey.ARTIST));
    }

    @Test
    void updateMetadataWritesTrimmedTagsAndInvalidatesLibraryCaches() throws Exception {
        Path track = Files.writeString(tempDir.resolve("edited.mp3"), "audio");
        when(nasService.resolveValidatedPath(1L, "edited.mp3")).thenReturn(track);
        AudioFile audio = metadataAudioFile("Old", "Old artist", "Old album");
        try (MockedStatic<AudioFileIO> audioFiles = mockStatic(AudioFileIO.class)) {
            audioFiles.when(() -> AudioFileIO.read(track.toFile())).thenReturn(audio);

            musicService.updateMetadata(1L, "edited.mp3", " New title ", " Artist ", " Album ", "2025");

            Tag tag = audio.getTagOrCreateDefault();
            verify(tag).setField(FieldKey.TITLE, "New title");
            verify(tag).setField(FieldKey.ARTIST, "Artist");
            verify(tag).setField(FieldKey.ALBUM, "Album");
            verify(tag).setField(FieldKey.YEAR, "2025");
            audioFiles.verify(() -> AudioFileIO.write(audio));
        }
        Path textFile = Files.writeString(tempDir.resolve("notes.txt"), "text");
        when(nasService.resolveValidatedPath(1L, "notes.txt")).thenReturn(textFile);
        assertThrows(IllegalArgumentException.class,
                () -> musicService.updateMetadata(1L, "notes.txt", "x", "x", "x", "x"));
    }

    @Test
    void findsLyricsSidecarBesideTrackAndReturnsNullWhenMissing() throws Exception {
        Path track = Files.writeString(tempDir.resolve("song.mp3"), "audio");
        Files.writeString(tempDir.resolve("song.lrc"), "[00:01.00]Lyrics\n");
        when(nasService.resolveValidatedPath(1L, "song.mp3")).thenReturn(track);
        when(nasService.resolveValidatedPath(1L, "no-lyrics.mp3"))
                .thenReturn(Files.writeString(tempDir.resolve("no-lyrics.mp3"), "audio"));

        assertEquals("[00:01.00]Lyrics\n", musicService.findLrcSidecar(1L, "song.mp3"));
        assertNull(musicService.findLrcSidecar(1L, "no-lyrics.mp3"));
    }

    @Test
    void emptyNasRepositoryProducesNoRandomTracks() {
        assertEquals(List.of(), musicService.getRandomTracks(5));
    }

    @Test
    void randomTracksCanShuffleMultipleCoveredTracks() throws Exception {
        var paths = mock(NasPathRepository.class);
        when(paths.findAll()).thenReturn(List.of(com.everload.everload.model.NasPath.builder()
                .id(1L).name("Music").path(tempDir.toString()).build()));
        var service = new MusicService(nasService, paths, metadataRepository, restTemplate);
        for (String name : List.of("one.mp3", "two.mp3", "no-cover.mp3")) {
            var file = Files.writeString(tempDir.resolve(name), "audio");
            var track = cachedTrack(name, name, "Artist");
            track.setLastModified(file.toFile().lastModified());
            track.setHasCover(!name.equals("no-cover.mp3"));
            when(metadataRepository.findByNasPathIdAndRelativePath(1L, name)).thenReturn(Optional.of(track));
        }

        var tracks = service.getRandomTracks(5);

        assertEquals(2, tracks.size());
        assertTrue(tracks.stream().allMatch(com.everload.everload.dto.MusicMetadataDto::isHasCover));
        assertEquals(java.util.Set.of("one.mp3", "two.mp3"), tracks.stream()
                .map(com.everload.everload.dto.MusicMetadataDto::getPath).collect(java.util.stream.Collectors.toSet()));
        assertEquals(1, service.getRandomTracks(1).size());
    }

    @Test
    void randomArtistImagesOffersOnlyRealPhotosUpToTheLimit() throws Exception {
        assertEquals(List.of(), musicService.randomArtistImages(10));
        Path artistDir = Files.createDirectories(tempDir.resolve("artists-auto"));
        Files.writeString(artistDir.resolve("rosalia.jpg"), "image");
        Files.writeString(artistDir.resolve("aitana.png"), "image");
        Files.writeString(artistDir.resolve("notes.txt"), "text");
        Files.createFile(artistDir.resolve("orquesta_cinema.jpg"));

        assertEquals(java.util.Set.of("/api/music/artist-auto-image/rosalia.jpg", "/api/music/artist-auto-image/aitana.png"),
                java.util.Set.copyOf(musicService.randomArtistImages(10)));
        assertEquals(1, musicService.randomArtistImages(1).size());
    }

    @Test
    void savedArtistImagesTellsPhotosKnownGapsAndSkipsTheRest() throws Exception {
        Path artistDir = Files.createDirectories(tempDir.resolve("artists-auto"));
        Files.writeString(artistDir.resolve("rosalia.jpg"), "image");
        Files.createFile(artistDir.resolve("orquesta_cinema.jpg"));

        assertEquals(Map.of("Rosalía", "/api/music/artist-auto-image/rosalia.jpg", "Orquesta Cinema", ""),
                musicService.savedArtistImages(List.of("Rosalía", "Orquesta Cinema", "Nobody", " ")));
    }

    @Test
    void artistImageUsesLocalFileAndThenMemoryCache() throws Exception {
        Path artistDir = Files.createDirectories(tempDir.resolve("artists-auto"));
        Files.writeString(artistDir.resolve("david_guetta.jpg"), "image");

        Map<String, Object> first = musicService.lookupArtistImage("David Guetta");
        Files.delete(artistDir.resolve("david_guetta.jpg"));
        Map<String, Object> cached = musicService.lookupArtistImage("David Guetta");

        assertEquals(true, first.get("found"));
        assertEquals(first.get("imageUrl"), cached.get("imageUrl"));
    }

    @Test
    void failedArtistProviderIsRememberedWithoutSecondRequest() {
        when(restTemplate.getForObject(anyString(), eq(Map.class)))
                .thenThrow(new IllegalStateException("provider down"));

        assertEquals(false, musicService.lookupArtistImage("Unavailable Artist").get("found"));
        assertEquals(false, musicService.lookupArtistImage("Unavailable Artist").get("found"));

        verify(restTemplate, times(1)).getForObject(anyString(), eq(Map.class));
    }

    @Test
    void albumCoverUsesLocalCacheFile() throws Exception {
        Path coverDir = Files.createDirectories(tempDir.resolve("covers-auto"));
        Files.writeString(coverDir.resolve("artist__album.jpg"), "cover");

        Map<String, Object> result = musicService.lookupAlbumCover("Artist", "Album");

        assertEquals(true, result.get("found"));
        assertEquals("/api/music/album-auto-cover/artist__album.jpg", result.get("imageUrl"));
    }

    @Test
    void purgeOrphanedAutoImagesKeepsArtistsStillInMetadata() throws Exception {
        Path artistDir = Files.createDirectories(tempDir.resolve("artists-auto"));
        Files.writeString(artistDir.resolve("active_artist.jpg"), "keep");
        Files.writeString(artistDir.resolve("orphan.jpg"), "delete");
        TrackMetadataCache active = cachedTrack("song.mp3", "Song", "Active Artist");
        when(metadataRepository.findAll()).thenReturn(List.of(active));

        int removed = musicService.purgeOrphanedAutoImages();

        assertEquals(1, removed);
        assertTrue(Files.exists(artistDir.resolve("active_artist.jpg")));
        assertFalse(Files.exists(artistDir.resolve("orphan.jpg")));
    }

    @Test
    void purgeOrphanedAutoImagesContainsInvalidStorageDirectory() throws Exception {
        Files.writeString(tempDir.resolve("artists-auto"), "not a directory");
        when(metadataRepository.findAll()).thenReturn(List.of());

        assertEquals(0, musicService.purgeOrphanedAutoImages());
    }

    @Test
    void artistProviderResultIsDownloadedAndCachedLocally() {
        Map<String, Object> artist = Map.of(
                "name", "Aitana",
                "picture_xl", "https://images.test/aitana.jpg");
        when(restTemplate.getForObject(anyString(), eq(Map.class)))
                .thenReturn(Map.of("data", List.of(artist)));
        when(restTemplate.getForObject("https://images.test/aitana.jpg", byte[].class))
                .thenReturn("image-data".getBytes());

        Map<String, Object> result = musicService.lookupArtistImage("Aitana");

        assertEquals(true, result.get("found"));
        assertTrue(Files.exists(tempDir.resolve("artists-auto/aitana.jpg")));
    }

    @Test
    void artistImageNeverUsesThePhotoOfAnotherArtist() {
        when(restTemplate.getForObject(anyString(), eq(Map.class))).thenReturn(Map.of("data", List.of(
                Map.of("name", "Marbella Beach", "picture_xl", "https://images.test/other.jpg", "nb_fan", 9000),
                Map.of("name", "Orquesta Marbella", "picture_xl", "https://images.test/images/artist//500.jpg"))));

        assertEquals(false, musicService.lookupArtistImage("Orquesta Marbella").get("found"));
        verify(restTemplate, never()).getForObject(anyString(), eq(byte[].class));
    }

    @Test
    void artistImagePrefersTheBestKnownOfTheArtistsWithTheSameName() {
        when(restTemplate.getForObject(anyString(), eq(Map.class))).thenReturn(Map.of("data", List.of(
                Map.of("name", "Maná", "picture_xl", "https://images.test/small.jpg", "nb_fan", 3),
                Map.of("name", "Mana", "picture_xl", "https://images.test/big.jpg", "nb_fan", 5000))));
        when(restTemplate.getForObject("https://images.test/big.jpg", byte[].class)).thenReturn("big".getBytes());

        assertEquals(true, musicService.lookupArtistImage("Maná").get("found"));
        verify(restTemplate, never()).getForObject("https://images.test/small.jpg", byte[].class);
    }

    @Test
    void emptyImageFileMarksAnArtistWithoutPhoto() throws Exception {
        Files.createFile(Files.createDirectories(tempDir.resolve("artists-auto")).resolve("marimba.jpg"));

        assertEquals(false, musicService.lookupArtistImage("Marimba").get("found"));
        verify(restTemplate, never()).getForObject(anyString(), eq(Map.class));
    }

    @Test
    void albumProviderResultDownloadsCoverArt() {
        when(restTemplate.exchange(anyString(), any(), any(), eq(Map.class)))
                .thenReturn(ResponseEntity.ok(Map.of("releases", List.of(Map.of("id", "release-1")))));
        when(restTemplate.getForObject(
                "https://coverartarchive.org/release/release-1/front-250", byte[].class))
                .thenReturn(new byte[6000]);

        Map<String, Object> result = musicService.lookupAlbumCover("Artist", "Remote Album");

        assertEquals(true, result.get("found"));
        assertTrue(Files.exists(tempDir.resolve("covers-auto/artist__remote_album.jpg")));
    }

    @Test
    void libraryIndexStartsOnceAndPrunesStaleMetadata() throws Exception {
        Path library = Files.createDirectory(tempDir.resolve("library"));
        TrackMetadataCache stale = cachedTrack("missing.mp3", "Missing", "Artist");
        ExecutorService executor = mock(ExecutorService.class);
        Future<?> future = mock(Future.class);
        when(nasService.getBasePath(1L)).thenReturn(library);
        when(metadataRepository.findByNasPathId(1L)).thenReturn(List.of(stale));
        doReturn(future).when(executor).submit(any(Runnable.class));
        ReflectionTestUtils.setField(musicService, "metadataExecutor", executor);

        Map<String, Object> started = musicService.startLibraryIndex(1L);
        Map<String, Object> duplicate = musicService.startLibraryIndex(1L);

        assertEquals(true, started.get("started"));
        assertEquals(false, duplicate.get("started"));
        ArgumentCaptor<Runnable> task = ArgumentCaptor.forClass(Runnable.class);
        verify(executor).submit(task.capture());
        task.getValue().run();
        verify(metadataRepository).deleteAll(List.of(stale));
    }

    @Test
    void libraryIndexRejectsUnreadablePath() {
        when(nasService.getBasePath(2L)).thenReturn(tempDir.resolve("missing"));

        assertThrows(IllegalArgumentException.class, () -> musicService.startLibraryIndex(2L));
    }

    @Test
    void indexedSearchDoesNotProbeFilesThatDoNotMatch() {
        var other = cachedTrack("other.mp3", "Unrelated", "Someone else");
        var match = cachedTrack("tacata.mp3", "Tacata", "Tacabro");
        when(metadataRepository.findByNasPathId(1L)).thenReturn(List.of(other, match));

        var results = musicService.searchMusic(1L, null, "tacata", 50);

        assertEquals(List.of("tacata.mp3"), results.stream().map(com.everload.everload.dto.MusicMetadataDto::getPath).toList());
        verify(nasService, never()).isTrackAvailable(1L, "other.mp3");
        verify(nasService).isTrackAvailable(1L, "tacata.mp3");
        verify(nasService).trackAvailability(1L);
    }

    @Test
    void indexedSearchChecksRankedMatchesOnlyUntilItFindsEnoughAvailableResults() {
        var missing = cachedTrack("missing.mp3", "Tacata", "Tacabro");
        var first = cachedTrack("first.mp3", "Tacata remix", "Tacabro");
        var later = cachedTrack("later.mp3", "Another song", "Tacata band");
        when(metadataRepository.findByNasPathId(1L)).thenReturn(List.of(later, first, missing));
        when(nasService.isTrackAvailable(1L, "missing.mp3")).thenReturn(false);

        var results = musicService.searchMusic(1L, "", "tacata", 1);

        assertEquals(List.of("first.mp3"), results.stream().map(com.everload.everload.dto.MusicMetadataDto::getPath).toList());
        verify(nasService).isTrackAvailable(1L, "missing.mp3");
        verify(nasService).isTrackAvailable(1L, "first.mp3");
        verify(nasService, never()).isTrackAvailable(1L, "later.mp3");
    }

    @Test
    void indexedSearchWithNoMatchesNeverChecksIndividualFiles() {
        when(metadataRepository.findByNasPathId(1L))
                .thenReturn(List.of(cachedTrack("other.mp3", "Unrelated", "Someone else")));

        assertEquals(List.of(), musicService.searchMusic(1L, null, "zznomatch", 50));
        verify(nasService, never()).isTrackAvailable(anyLong(), anyString());
    }

    @Test
    void searchMusicUsesIndexedMetadataAndHonorsLimit() {
        TrackMetadataCache beta = cachedTrack("album/beta.mp3", "Beta Song", "Artist");
        TrackMetadataCache alpha = cachedTrack("album/alpha.mp3", "Alpha Song", "Artist");
        when(metadataRepository.findByNasPathId(1L)).thenReturn(List.of(beta, alpha));

        List<?> results = musicService.searchMusic(1L, "album", "song", 1);

        assertEquals(1, results.size());
        assertEquals("Alpha Song", ((com.everload.everload.dto.MusicMetadataDto) results.get(0)).getTitle());
    }

    @Test
    void searchMusicFallsBackToFilesystemWhenIndexIsEmpty() throws Exception {
        Files.writeString(tempDir.resolve("matching-track.mp3"), "not-real-audio");
        when(metadataRepository.findByNasPathId(1L)).thenReturn(List.of());
        when(metadataRepository.findByNasPathIdAndRelativePathIn(anyLong(), anyList())).thenReturn(List.of());
        when(nasService.getBasePath(1L)).thenReturn(tempDir);
        when(nasService.resolveValidatedPath(1L, "")).thenReturn(tempDir);

        List<com.everload.everload.dto.MusicMetadataDto> results =
                musicService.searchMusic(1L, "", "matching", 5);

        assertEquals(1, results.size());
        assertEquals("matching-track", results.get(0).getTitle());
    }

    @Test
    void invalidAndOutOfBoundsRangesReturnRequestedRangeNotSatisfiable() throws Exception {
        stubResolvedFile("range-errors.mp3", "0123456789".getBytes());
        MockHttpServletResponse invalid = new MockHttpServletResponse();
        MockHttpServletResponse outOfBounds = new MockHttpServletResponse();

        musicService.streamAudioToResponse(1L, "range-errors.mp3", "bytes=abc-def", "original", "ana|phone", invalid);
        musicService.streamAudioToResponse(1L, "range-errors.mp3", "bytes=20-30", "original", "ana|phone", outOfBounds);

        assertEquals(416, invalid.getStatus());
        assertEquals("bytes */10", invalid.getHeader("Content-Range"));
        assertEquals(416, outOfBounds.getStatus());
        assertEquals("bytes */10", outOfBounds.getHeader("Content-Range"));
    }

    @Test
    void lyricsSidecarReturnsNullWhenPathResolutionFails() {
        when(nasService.resolveValidatedPath(1L, "missing.mp3"))
                .thenThrow(new IllegalArgumentException("outside root"));

        assertNull(musicService.findLrcSidecar(1L, "missing.mp3"));
    }

    @Test
    void albumProviderFailuresReturnStableNotFoundResult() {
        when(restTemplate.exchange(anyString(), any(), any(), eq(Map.class)))
                .thenThrow(new IllegalStateException("provider down"));

        assertEquals(false, musicService.lookupAlbumCover("Artist", "Provider Failure").get("found"));
    }

    @Test
    void failedCoverDownloadContinuesThroughRemainingReleases() {
        when(restTemplate.exchange(anyString(), any(), any(), eq(Map.class)))
                .thenReturn(ResponseEntity.ok(Map.of("releases", List.of(Map.of("id", "broken-release")))));
        when(restTemplate.getForObject(
                "https://coverartarchive.org/release/broken-release/front-250", byte[].class))
                .thenThrow(new IllegalStateException("image unavailable"));

        assertEquals(false, musicService.lookupAlbumCover("Artist", "Missing Cover").get("found"));
    }

    @Test
    void artistImagePersistenceFailureReturnsNotFound() throws Exception {
        Path storageFile = Files.writeString(tempDir.resolve("storage-file"), "not a directory");
        ReflectionTestUtils.setField(musicService, "avatarStoragePath", storageFile.toString());
        Map<String, Object> artist = Map.of(
                "name", "Broken Storage Artist",
                "picture_xl", "https://images.test/artist.jpg");
        when(restTemplate.getForObject(anyString(), eq(Map.class)))
                .thenReturn(Map.of("data", List.of(artist)));
        when(restTemplate.getForObject("https://images.test/artist.jpg", byte[].class))
                .thenReturn("image".getBytes());

        assertEquals(false, musicService.lookupArtistImage("Broken Storage Artist").get("found"));
    }

    @Test
    void albumCoverPersistenceFailureReturnsNotFound() throws Exception {
        Path storageFile = Files.writeString(tempDir.resolve("storage-file"), "not a directory");
        ReflectionTestUtils.setField(musicService, "avatarStoragePath", storageFile.toString());
        when(restTemplate.exchange(anyString(), any(), any(), eq(Map.class)))
                .thenReturn(ResponseEntity.ok(Map.of("releases", List.of(Map.of("id", "release-storage")))));
        when(restTemplate.getForObject(
                "https://coverartarchive.org/release/release-storage/front-250", byte[].class))
                .thenReturn(new byte[6000]);

        assertEquals(false, musicService.lookupAlbumCover("Artist", "Storage Failure").get("found"));
    }

    @Test
    void libraryIndexToleratesStaleMetadataQueryFailure() throws Exception {
        Path library = Files.createDirectory(tempDir.resolve("library"));
        ExecutorService executor = mock(ExecutorService.class);
        Future<?> future = mock(Future.class);
        when(nasService.getBasePath(1L)).thenReturn(library);
        when(metadataRepository.findByNasPathId(1L)).thenThrow(new IllegalStateException("database unavailable"));
        doReturn(future).when(executor).submit(any(Runnable.class));
        ReflectionTestUtils.setField(musicService, "metadataExecutor", executor);

        assertEquals(true, musicService.startLibraryIndex(1L).get("started"));
        ArgumentCaptor<Runnable> task = ArgumentCaptor.forClass(Runnable.class);
        verify(executor).submit(task.capture());
        assertDoesNotThrow(task.getValue()::run);
    }

    @Test
    void emptyFolderHasNoCoverArt() throws Exception {
        Path empty = Files.createDirectory(tempDir.resolve("empty-album"));
        when(nasService.resolveValidatedPath(1L, "empty-album")).thenReturn(empty);

        assertArrayEquals(new byte[0], musicService.getFolderCoverArt(1L, "empty-album"));
    }

    @Test
    void backgroundTranscodeIsDeduplicatedAndFailureIsContained() throws Exception {
        byte[] audio = "lossless-audio".getBytes();
        stubResolvedFile("background-failure-unique.flac", audio);
        ReflectionTestUtils.setField(musicService, "ffmpegPath", "definitely-missing-everload-ffmpeg");
        ExecutorService executor = mock(ExecutorService.class);
        Future<?> future = mock(Future.class);
        doReturn(future).when(executor).submit(any(Runnable.class));
        ReflectionTestUtils.setField(musicService, "transcodePool", executor);
        MockHttpServletResponse first = new MockHttpServletResponse();
        MockHttpServletResponse duplicate = new MockHttpServletResponse();

        musicService.streamAudioToResponse(1L, "background-failure-unique.flac", null, "normal", "ana|phone", first);
        musicService.streamAudioToResponse(1L, "background-failure-unique.flac", null, "normal", "ana|phone", duplicate);

        ArgumentCaptor<Runnable> task = ArgumentCaptor.forClass(Runnable.class);
        verify(executor).submit(task.capture());
        assertDoesNotThrow(task.getValue()::run);
        assertArrayEquals(audio, first.getContentAsByteArray());
        assertArrayEquals(audio, duplicate.getContentAsByteArray());
    }

    @Test
    void aSongGoesOnWithTheFileItStartedWith() throws Exception {
        byte[] original = "original-audio".getBytes();
        stubResolvedFile("halfway.mp3", original);
        ExecutorService executor = mock(ExecutorService.class);
        doReturn(mock(Future.class)).when(executor).submit(any(Runnable.class));
        ReflectionTestUtils.setField(musicService, "transcodePool", executor);
        java.io.File light = ReflectionTestUtils.invokeMethod(musicService, "getTranscodeCache", 1L, "halfway.mp3", "normal");
        Files.deleteIfExists(light.toPath());
        try {
            assertArrayEquals(original, heard("ana|phone", null));
            Files.write(light.toPath(), "light".getBytes());
            assertArrayEquals("audio".getBytes(), heard("ana|phone", "bytes=9-"));
            assertArrayEquals(original, heard("ana|phone", "bytes=0-"));
            assertArrayEquals("light".getBytes(), heard("bea|phone", null));
            assertArrayEquals("ght".getBytes(), heard("bea|phone", "bytes=2-"));
        } finally {
            Files.deleteIfExists(light.toPath());
        }
    }

    private byte[] heard(String listener, String range) throws Exception {
        MockHttpServletResponse response = new MockHttpServletResponse();
        musicService.streamAudioToResponse(1L, "halfway.mp3", range, "normal", listener, response);
        return response.getContentAsByteArray();
    }

    @Test
    void rejectedBackgroundTranscodeFallsBackToOriginalAgain() throws Exception {
        byte[] audio = "fallback-audio".getBytes();
        stubResolvedFile("rejected-transcode.flac", audio);
        ExecutorService executor = mock(ExecutorService.class);
        when(executor.submit(any(Runnable.class))).thenThrow(new RejectedExecutionException("stopped"));
        ReflectionTestUtils.setField(musicService, "transcodePool", executor);
        MockHttpServletResponse response = new MockHttpServletResponse();

        musicService.streamAudioToResponse(1L, "rejected-transcode.flac", null, "normal", "ana|phone", response);

        assertEquals(audio.length * 2, response.getContentAsByteArray().length);
    }

    @Test
    void failedTranscodeRemovesTemporaryOutput() throws Exception {
        Path input = Files.writeString(tempDir.resolve("input.flac"), "audio");
        File inputFile = input.toFile();
        File output = tempDir.resolve("output.ogg").toFile();
        ReflectionTestUtils.setField(musicService, "ffmpegPath", "where.exe");

        assertThrows(RuntimeException.class, () -> ReflectionTestUtils.invokeMethod(
                musicService, "transcodeToOggOpus", inputFile, output, 96));

        assertFalse(Files.exists(tempDir.resolve("output.ogg.tmp")));
    }

    @Test
    void deleteCacheFileReturnsFalseForNonEmptyDirectory() throws Exception {
        Path directory = Files.createDirectory(tempDir.resolve("non-empty-cache"));
        Files.writeString(directory.resolve("entry"), "data");

        Boolean deleted = ReflectionTestUtils.invokeMethod(musicService, "deleteCacheFile", directory);

        assertFalse(deleted);
        assertTrue(Files.exists(directory));
    }

    @Test
    void diskMetadataReadParsesBpmAndContainsCacheFailure() throws Exception {
        Path track = Files.writeString(tempDir.resolve("metadata.mp3"), "audio");
        AudioFile audioFile = mock(AudioFile.class);
        AudioHeader header = mock(AudioHeader.class);
        Tag tag = mock(Tag.class);
        when(audioFile.getExt()).thenReturn("MP3");
        when(audioFile.getAudioHeader()).thenReturn(header);
        when(header.getTrackLength()).thenReturn(180);
        when(audioFile.getTag()).thenReturn(tag);
        when(tag.getFirst(FieldKey.TITLE)).thenReturn("Title");
        when(tag.getFirst(FieldKey.ARTIST)).thenReturn("Artist");
        when(tag.getFirst(FieldKey.ALBUM)).thenReturn("Album");
        when(tag.getFirst(FieldKey.YEAR)).thenReturn("2026");
        when(tag.getFirst(FieldKey.BPM)).thenReturn("124");
        when(metadataRepository.findByNasPathIdAndRelativePath(1L, "metadata.mp3"))
                .thenReturn(Optional.empty());
        when(metadataRepository.save(any(TrackMetadataCache.class)))
                .thenThrow(new IllegalStateException("database unavailable"));

        try (MockedStatic<AudioFileIO> audioFiles = mockStatic(AudioFileIO.class)) {
            audioFiles.when(() -> AudioFileIO.read(track.toFile())).thenReturn(audioFile);

            com.everload.everload.dto.MusicMetadataDto result = ReflectionTestUtils.invokeMethod(
                    musicService, "buildDto", track.toFile(), tempDir, 1L, null, true);

            assertEquals("Title", result.getTitle());
            assertEquals(124, result.getBpm());
        }
    }

    @Test
    void metadataCacheUpdateParsesBpmAndContainsRepositoryFailure() {
        File file = tempDir.resolve("cache-update.mp3").toFile();
        AudioFile audioFile = mock(AudioFile.class);
        AudioHeader header = mock(AudioHeader.class);
        Tag tag = mock(Tag.class);
        when(audioFile.getExt()).thenReturn("MP3");
        when(audioFile.getAudioHeader()).thenReturn(header);
        when(header.getTrackLength()).thenReturn(90);
        when(audioFile.getTag()).thenReturn(tag);
        when(tag.getFirst(FieldKey.BPM)).thenReturn("126");
        when(metadataRepository.findByNasPathIdAndRelativePath(1L, "cache-update.mp3"))
                .thenReturn(Optional.empty());

        MusicService.MetadataCacheUpdate update = new MusicService.MetadataCacheUpdate(
                1L, "cache-update.mp3", file, "Title", "Artist", "Album", "2026", audioFile);
        ReflectionTestUtils.invokeMethod(musicService, "updateMetadataCache", update);

        ArgumentCaptor<TrackMetadataCache> entry = ArgumentCaptor.forClass(TrackMetadataCache.class);
        verify(metadataRepository).save(entry.capture());
        assertEquals(126, entry.getValue().getBpm());

        when(metadataRepository.findByNasPathIdAndRelativePath(1L, "failed.mp3"))
                .thenThrow(new IllegalStateException("database unavailable"));
        MusicService.MetadataCacheUpdate failedUpdate = new MusicService.MetadataCacheUpdate(
                1L, "failed.mp3", file, "Title", "Artist", "Album", "2026", audioFile);
        assertDoesNotThrow(() -> ReflectionTestUtils.invokeMethod(
                musicService, "updateMetadataCache", failedUpdate));
    }

    @Test
    void ensureMetadataContainsInvalidAudioAndScannedCacheCanPersist() throws Exception {
        File invalidAudio = Files.writeString(tempDir.resolve("invalid-tags.mp3"), "audio").toFile();
        assertDoesNotThrow(() -> musicService.ensureMetadata(invalidAudio, "Title", "Artist"));

        TrackMetadataCache entry = cachedTrack("saved.mp3", "Saved", "Artist");
        ReflectionTestUtils.invokeMethod(musicService, "saveScannedMetadata", entry);

        verify(metadataRepository).save(entry);
    }

    @Test
    void metadataWarmupSchedulesStaleFileAndClearsInFlightMarker() throws Exception {
        File file = Files.writeString(tempDir.resolve("warmup.mp3"), "audio").toFile();
        ExecutorService executor = mock(ExecutorService.class);
        Future<?> future = mock(Future.class);
        doReturn(future).when(executor).submit(any(Runnable.class));
        ReflectionTestUtils.setField(musicService, "metadataExecutor", executor);

        ReflectionTestUtils.invokeMethod(
                musicService, "warmMetadataCacheAsync", 1L, List.of(file), tempDir, Map.of());

        ArgumentCaptor<Runnable> task = ArgumentCaptor.forClass(Runnable.class);
        verify(executor).submit(task.capture());
        task.getValue().run();
    }

    @Test
    void interruptedYoutubeLookupPreservesInterruptAndReturnsNotFound() throws Exception {
        ReflectionTestUtils.setField(musicService, "ytDlpPath", "yt-dlp-test");
        Process process = mock(Process.class);
        when(process.getInputStream()).thenReturn(new ByteArrayInputStream(new byte[0]));
        when(process.getErrorStream()).thenReturn(new ByteArrayInputStream(new byte[0]));
        when(process.waitFor()).thenThrow(new InterruptedException("stop"));

        try (MockedConstruction<ProcessBuilder> ignored = mockConstruction(
                ProcessBuilder.class,
                (builder, context) -> {
                    when(builder.redirectErrorStream(false)).thenReturn(builder);
                    when(builder.start()).thenReturn(process);
                })) {
            Map<String, Object> result = musicService.lookupYoutubeMetadataMap("query");

            assertEquals(false, result.get("found"));
            assertTrue(Thread.currentThread().isInterrupted());
            Thread.interrupted();
        }
    }

    @Test
    void interruptedBackgroundTranscodePreservesInterruptFlag() throws Exception {
        stubResolvedFile("interrupted-background.flac", "audio".getBytes());
        ExecutorService executor = mock(ExecutorService.class);
        Future<?> future = mock(Future.class);
        doReturn(future).when(executor).submit(any(Runnable.class));
        ReflectionTestUtils.setField(musicService, "transcodePool", executor);
        musicService.streamAudioToResponse(
                1L, "interrupted-background.flac", null, "normal", "ana|phone", new MockHttpServletResponse());
        ArgumentCaptor<Runnable> task = ArgumentCaptor.forClass(Runnable.class);
        verify(executor).submit(task.capture());
        Process process = mock(Process.class);
        when(process.getInputStream()).thenReturn(new ByteArrayInputStream(new byte[0]));
        when(process.waitFor()).thenThrow(new InterruptedException("stop"));

        try (MockedConstruction<ProcessBuilder> ignored = mockConstruction(
                ProcessBuilder.class,
                (builder, context) -> {
                    when(builder.redirectErrorStream(true)).thenReturn(builder);
                    when(builder.start()).thenReturn(process);
                })) {
            task.getValue().run();
        }

        assertTrue(Thread.currentThread().isInterrupted());
        Thread.interrupted();
    }

    @Test
    void youtubeBulkMetadataBuildsQueriesWithAndWithoutArtist() throws Exception {
        Path first = Files.writeString(tempDir.resolve("first.mp3"), "audio");
        Files.writeString(tempDir.resolve("second.mp3"), "audio");
        when(nasService.getBasePath(1L)).thenReturn(tempDir);
        when(nasService.resolveValidatedPath(1L, "")).thenReturn(tempDir);
        ReflectionTestUtils.setField(musicService, "ytDlpPath", "yt-dlp-test");
        AudioFile firstAudio = metadataAudioFile("Song One", "", "");
        AudioFile secondAudio = metadataAudioFile("Song Two", "Real Artist", "");

        try (MockedStatic<AudioFileIO> audioFiles = mockStatic(AudioFileIO.class);
             MockedConstruction<ProcessBuilder> ignored = mockConstruction(
                     ProcessBuilder.class,
                     (builder, context) -> {
                         Process process = mock(Process.class);
                         when(process.getInputStream()).thenReturn(new ByteArrayInputStream(
                                 "New Artist - New Title\tUploader\tvideo-id\n".getBytes()));
                         when(process.getErrorStream()).thenReturn(new ByteArrayInputStream(new byte[0]));
                         when(process.waitFor()).thenReturn(0);
                         when(builder.redirectErrorStream(false)).thenReturn(builder);
                         when(builder.start()).thenReturn(process);
                     })) {
            audioFiles.when(() -> AudioFileIO.read(any(File.class))).thenAnswer(invocation ->
                    invocation.<File>getArgument(0).equals(first.toFile()) ? firstAudio : secondAudio);

            Map<String, Object> result = musicService.fillYoutubeMetadataBulk(1L, "", 10, true);

            assertEquals(2, result.get("processed"));
            assertEquals(2, result.get("updated"));
        }
    }

    @Test
    void interruptedDjCachePreparationPreservesInterrupt() throws Exception {
        ReflectionTestUtils.setField(musicService, "ytDlpPath", "yt-dlp-test");
        Path cacheDir = Path.of("./downloads/dj_cache").toAbsolutePath().normalize();
        boolean cacheDirectoryExisted = Files.exists(cacheDir);
        Process process = mock(Process.class);
        when(process.getInputStream()).thenReturn(new ByteArrayInputStream(new byte[0]));
        when(process.getErrorStream()).thenReturn(new ByteArrayInputStream(new byte[0]));
        when(process.waitFor()).thenThrow(new InterruptedException("stop"));

        try (MockedConstruction<ProcessBuilder> ignored = mockConstruction(
                ProcessBuilder.class,
                (builder, context) -> {
                    when(builder.redirectErrorStream(true)).thenReturn(builder);
                    when(builder.start()).thenReturn(process);
                })) {
            assertThrows(RuntimeException.class, () -> musicService.prepareYoutubeTrack("interrupt-test-video"));
            assertTrue(Thread.currentThread().isInterrupted());
            Thread.interrupted();
        } finally {
            if (!cacheDirectoryExisted && Files.isDirectory(cacheDir)) {
                try (var entries = Files.list(cacheDir)) {
                    if (entries.findAny().isEmpty()) Files.deleteIfExists(cacheDir);
                }
            }
        }
    }

    @Test
    void folderCoverRejectsMissingDirectoryAndRegularFile() throws Exception {
        Path missing = tempDir.resolve("missing-folder");
        Path regularFile = Files.writeString(tempDir.resolve("not-a-folder"), "data");
        when(nasService.resolveValidatedPath(1L, "missing-folder")).thenReturn(missing);
        when(nasService.resolveValidatedPath(1L, "not-a-folder")).thenReturn(regularFile);

        assertArrayEquals(new byte[0], musicService.getFolderCoverArt(1L, "missing-folder"));
        assertArrayEquals(new byte[0], musicService.getFolderCoverArt(1L, "not-a-folder"));
    }

    @Test
    void bpmAndDirectoryKeyHelpersCoverBlankAndNullValues() {
        assertEquals(0, (int) ReflectionTestUtils.invokeMethod(musicService, "parseBpm", (Object) null));
        assertEquals(0, (int) ReflectionTestUtils.invokeMethod(musicService, "parseBpm", " "));
        String nullSubPath = ReflectionTestUtils.invokeMethod(
                musicService, "directoryListingKey", 1L, null, tempDir.toFile());

        assertTrue(nullSubPath.contains("1"));
    }

    @Test
    void cachedArtistLookupDropsKeysThatNormalizeToBlank() {
        assertEquals(List.of(), musicService.getCachedTracksByArtist(1L, "!!!", null, 10));
    }

    private AudioFile metadataAudioFile(String title, String artist, String album) {
        AudioFile audioFile = mock(AudioFile.class);
        AudioHeader header = mock(AudioHeader.class);
        Tag tag = mock(Tag.class);
        when(audioFile.getTagOrCreateDefault()).thenReturn(tag);
        when(audioFile.getTag()).thenReturn(tag);
        when(audioFile.getExt()).thenReturn("mp3");
        when(audioFile.getAudioHeader()).thenReturn(header);
        when(header.getTrackLength()).thenReturn(180);
        when(tag.getFirst(FieldKey.TITLE)).thenReturn(title);
        when(tag.getFirst(FieldKey.ARTIST)).thenReturn(artist);
        when(tag.getFirst(FieldKey.ALBUM)).thenReturn(album);
        when(tag.getFirst(FieldKey.YEAR)).thenReturn("2026");
        when(tag.getFirst(FieldKey.BPM)).thenReturn("120");
        return audioFile;
    }

    private TrackMetadataCache cachedTrack(String path, String title, String artist) {
        return TrackMetadataCache.builder()
                .nasPathId(1L)
                .relativePath(path)
                .title(title)
                .artist(artist)
                .album("")
                .format("mp3")
                .year("")
                .duration(120)
                .lastModified(1L)
                .build();
    }

    @Test
    void streamAudioToResponse_alreadyOpus_skipsTranscodeAndServesOriginal() throws Exception {
        byte[] audioBytes = "opus-bytes".getBytes();
        stubResolvedFile("track.opus", audioBytes);
        MockHttpServletResponse response = new MockHttpServletResponse();

        musicService.streamAudioToResponse(1L, "track.opus", null, "normal", "ana|phone", response);

        assertEquals(200, response.getStatus());
        assertArrayEquals(audioBytes, response.getContentAsByteArray());
    }

    @Test
    void streamAudioToResponse_highQualityOnNonLossless_skipsTranscodeAndServesOriginal() throws Exception {
        byte[] audioBytes = "mp3-bytes-not-lossless".getBytes();
        stubResolvedFile("track.mp3", audioBytes);
        MockHttpServletResponse response = new MockHttpServletResponse();

        musicService.streamAudioToResponse(1L, "track.mp3", null, "high", "ana|phone", response);

        assertEquals(200, response.getStatus());
        assertArrayEquals(audioBytes, response.getContentAsByteArray());
    }

    @Test
    void streamAudioToResponse_supportsRangeRequests() throws Exception {
        byte[] audioBytes = "0123456789".getBytes();
        stubResolvedFile("ranged.mp3", audioBytes);
        MockHttpServletResponse response = new MockHttpServletResponse();

        musicService.streamAudioToResponse(1L, "ranged.mp3", "bytes=2-5", "original", "ana|phone", response);

        assertEquals(206, response.getStatus());
        assertEquals("bytes 2-5/10", response.getHeader("Content-Range"));
        assertArrayEquals("2345".getBytes(), response.getContentAsByteArray());
    }

    @Test
    void streamAudioToResponse_missingFile_throwsIllegalArgumentException() {
        File missing = tempDir.resolve("missing.mp3").toFile();
        when(nasService.resolveValidatedPath(1L, "missing.mp3")).thenReturn(missing.toPath());
        MockHttpServletResponse response = new MockHttpServletResponse();

        assertThrows(IllegalArgumentException.class, () ->
                musicService.streamAudioToResponse(1L, "missing.mp3", null, "original", "ana|phone", response));
    }
}
