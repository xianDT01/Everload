package com.everload.everload.service;

import com.everload.everload.dto.MusicMetadataDto;
import com.everload.everload.dto.PagedMusicResult;
import com.everload.everload.model.NasPath;
import com.everload.everload.model.TrackMetadataCache;
import com.everload.everload.repository.NasPathRepository;
import com.everload.everload.repository.TrackMetadataCacheRepository;
import org.jaudiotagger.audio.AudioFileIO;
import org.jaudiotagger.tag.FieldKey;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.mockito.ArgumentCaptor;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.client.RestTemplate;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/** Browsing, tags and covers with real (silent) MP3 files in a temporary library. */
class MusicFilesTest {
    @TempDir Path library;
    private final TrackMetadataCacheRepository cache = mock(TrackMetadataCacheRepository.class);
    private MusicService music;

    @BeforeEach void setUp() {
        NasPath path = NasPath.builder().id(1L).name("Music").path(library.toString()).build();
        NasPathRepository paths = mock(NasPathRepository.class);
        when(paths.findById(1L)).thenReturn(Optional.of(path));
        when(paths.findAll()).thenReturn(List.of(path));
        NasService nas = new NasService(paths, null, null, cache, null, event -> { });
        music = new MusicService(nas, paths, cache, mock(RestTemplate.class));
    }

    private Path song(String name) throws Exception {
        Path file = library.resolve(name);
        Files.createDirectories(file.getParent());
        byte[] silence = new byte[417 * 40];
        for (int frame = 0; frame < silence.length; frame += 417) {
            silence[frame] = (byte) 0xFF;
            silence[frame + 1] = (byte) 0xFB;
            silence[frame + 2] = (byte) 0x90;
        }
        return Files.write(file, silence);
    }

    private static byte[] picture(String format) throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(4, 4, BufferedImage.TYPE_INT_RGB), format, out);
        return out.toByteArray();
    }

    private String tag(String name, FieldKey key) throws Exception {
        return AudioFileIO.read(library.resolve(name).toFile()).getTag().getFirst(key);
    }

    @Test void foldersOnlyAppearOnTheFirstPage() throws Exception {
        song("b.mp3"); song("A.mp3"); song("c.mp3"); song("folder/x.mp3");
        Files.createDirectory(library.resolve(NasTrashService.FOLDER));
        Files.writeString(library.resolve("notes.txt"), "no music");

        PagedMusicResult first = music.listFilesWithMetadata(1L, "", 0, 2);
        assertEquals(List.of("folder", "A.mp3", "b.mp3"), first.getItems().stream().map(MusicMetadataDto::getPath).toList());
        assertEquals(3, first.getTotalTracks());
        assertEquals(List.of("c.mp3"), music.listFilesWithMetadata(1L, "", 1, 2).getItems().stream().map(MusicMetadataDto::getPath).toList());
        assertEquals(List.of(), music.listFilesWithMetadata(1L, "", 2, 2).getItems());
        assertEquals(List.of(), music.listFilesWithMetadata(1L, "none", 0, 2).getItems());
        assertThrows(SecurityException.class, () -> music.listFilesWithMetadata(1L, "..", 0, 2));
    }

    @Test void aListIsRememberedUntilSomethingChanges() throws Exception {
        song("a.mp3");
        PagedMusicResult first = music.listFilesWithMetadata(1L, "", 0, 10);
        song("b.mp3");
        assertSame(first, music.listFilesWithMetadata(1L, "", 0, 10));
        music.invalidateBrowseCache(1L);
        assertEquals(2, music.listFilesWithMetadata(1L, "", 0, 10).getTotalTracks());
    }

    @Test void indexedDetailsAreShownInTheList() throws Exception {
        Path file = song("a.mp3");
        TrackMetadataCache saved = TrackMetadataCache.builder().nasPathId(1L).relativePath("a.mp3").title("Title").artist("Ana")
                .duration(65).lastModified(file.toFile().lastModified()).build();
        when(cache.findByNasPathIdAndRelativePathIn(eq(1L), anyList())).thenReturn(List.of(saved));
        MusicMetadataDto shown = music.listFilesWithMetadata(1L, "", 0, 10).getItems().get(0);
        assertEquals("Title", shown.getTitle());
        assertEquals("Ana", shown.getArtist());
        assertEquals("", shown.getAlbum());
        assertEquals("mp3", shown.getFormat());
    }

    @Test void aNewCoverIsWrittenInsideTheSong() throws Exception {
        song("disc/a.mp3");
        music.updateMetadata(1L, "disc/a.mp3", " Title ", "Ana", null, "1999");
        byte[] png = picture("png");
        music.updateCoverArt(1L, "disc/a.mp3", png);

        assertArrayEquals(png, music.getCoverArt(1L, "disc/a.mp3"));
        assertArrayEquals(png, music.getFolderCoverArt(1L, "disc"));
        assertArrayEquals(png, music.getFolderCoverArt(1L, ""), "the library shows the cover of its subfolder");
        assertEquals("Title", tag("disc/a.mp3", FieldKey.TITLE), "changing the cover keeps the other tags");
        ArgumentCaptor<TrackMetadataCache> saved = ArgumentCaptor.forClass(TrackMetadataCache.class);
        verify(cache, atLeastOnce()).save(saved.capture());
        assertEquals("Ana", saved.getValue().getArtist());

        byte[] jpg = picture("jpg");
        music.updateCoverArt(1L, "disc/a.mp3", jpg);
        assertArrayEquals(jpg, music.getCoverArt(1L, "disc/a.mp3"));
    }

    @Test void badPicturesLeaveTheSongUntouched() throws Exception {
        byte[] before = Files.readAllBytes(song("a.mp3"));
        Files.writeString(library.resolve("notes.txt"), "x");
        byte[] fakePng = {(byte) 0x89, 0x50, 0x4E, 0x47, 0, 0, 0, 0, 0};
        byte[] picture = picture("png");
        for (byte[] bad : new byte[][]{null, {}, {1, 2, 3}, fakePng, new byte[10 * 1024 * 1024 + 1]}) {
            assertThrows(RuntimeException.class, () -> music.updateCoverArt(1L, "a.mp3", bad));
        }
        assertThrows(IllegalArgumentException.class, () -> music.updateCoverArt(1L, "notes.txt", picture));
        assertThrows(IllegalArgumentException.class, () -> music.updateMetadata(1L, "notes.txt", "x", "x", "x", "x"));
        assertArrayEquals(before, Files.readAllBytes(library.resolve("a.mp3")));
    }

    @Test void downloadedSongsOnlyGetTheMissingTags() throws Exception {
        Path file = song("a.mp3");
        music.ensureMetadata(file.toFile(), "Video", "Channel");
        assertEquals("Video", tag("a.mp3", FieldKey.TITLE));
        assertEquals("Channel", tag("a.mp3", FieldKey.ARTIST));
        music.ensureMetadata(file.toFile(), "Other", "Other");
        assertEquals("Video", tag("a.mp3", FieldKey.TITLE));
        assertDoesNotThrow(() -> music.ensureMetadata(library.resolve("notes.txt").toFile(), "x", "x"));
    }

    @Test void aSongIsHeardAsItIsWhenItsExactCopyCannotBeMade() throws Exception {
        ReflectionTestUtils.setField(music, "ffmpegPath", library.resolve("no-such-program").toString());
        for (String name : new String[] {"a.mp3", "b.m4a"}) {
            byte[] bytes = Files.readAllBytes(song(name));
            MockHttpServletResponse response = new MockHttpServletResponse();
            music.streamAudioToResponse(1L, name, null, "exact", "ana", response);
            assertArrayEquals(bytes, response.getContentAsByteArray());
        }
    }

    @Test void songsArePlayedWholeOrByPieces() throws Exception {
        byte[] bytes = Files.readAllBytes(song("a.mp3"));
        MockHttpServletResponse whole = new MockHttpServletResponse();
        music.streamAudioToResponse(1L, "a.mp3", null, whole);
        assertEquals(200, whole.getStatus());
        assertArrayEquals(bytes, whole.getContentAsByteArray());

        MockHttpServletResponse end = new MockHttpServletResponse();
        music.streamAudioToResponse(1L, "a.mp3", "bytes=-10", end);
        assertEquals(206, end.getStatus());
        assertEquals(10, end.getContentAsByteArray().length);
        MockHttpServletResponse nonsense = new MockHttpServletResponse();
        music.streamAudioToResponse(1L, "a.mp3", "bytes=x-y", nonsense);
        assertEquals(416, nonsense.getStatus());
    }
}
