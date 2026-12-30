package com.everload.everload.controller;

import com.everload.everload.service.HlsStreamService;
import com.everload.everload.service.MetadataSnapshotService;
import com.everload.everload.service.MusicService;
import jakarta.servlet.http.HttpServletResponse;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.web.client.RestTemplate;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;

import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

/** What each music address answers when the service works, refuses access or fails. */
class MusicRoutesTest {
    private static final byte[] PNG = {(byte) 0x89, 0x50, 0x4E, 0x47, 0x0D};
    private static final byte[] JPG = {(byte) 0xFF, (byte) 0xD8, 1, 2, 3};
    private static final String SONG = "a/song.mp3";

    /** Every call to the service fails with this. */
    private RuntimeException failure;
    private final MusicService music = mock(MusicService.class, call -> {
        if (failure != null) throw failure;
        return RETURNS_DEFAULTS.answer(call);
    });
    private final HlsStreamService hls = mock(HlsStreamService.class);
    private final MetadataSnapshotService snapshots = mock(MetadataSnapshotService.class);
    private final MockMvc mvc = SignedInMvc.of(new MusicController(music, hls, mock(RestTemplate.class), snapshots));

    @AfterEach void signOut() { SignedInMvc.signOut(); }

    private static MockHttpServletRequestBuilder song(String address) {
        return get("/api/music" + address).param("pathId", "1").param("subPath", SONG);
    }

    @ParameterizedTest
    @ValueSource(strings = {"/search?query=x", "/library-overview?a=1", "/recent?a=1", "/artist-tracks?artist=x", "/metadata?a=1", "/library-tracks?a=1"})
    void readingAnswersForbiddenOrBadRequest(String address) throws Exception {
        String url = "/api/music" + address + "&pathId=1";
        mvc.perform(get(url)).andExpect(status().isOk());
        failure = new SecurityException("outside");
        mvc.perform(get(url)).andExpect(status().isForbidden()).andExpect(jsonPath("$.error").exists());
        failure = new IllegalArgumentException("no such library");
        mvc.perform(get(url)).andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").exists());
    }

    @ParameterizedTest
    @ValueSource(strings = {"/library-index", "/youtube-metadata/bulk"})
    void startingJobsAnswersForbiddenOrBadRequest(String address) throws Exception {
        String url = "/api/music" + address + "?pathId=1";
        mvc.perform(post(url)).andExpect(status().isOk());
        failure = new SecurityException("outside");
        mvc.perform(post(url)).andExpect(status().isForbidden());
        failure = new IllegalStateException("busy");
        mvc.perform(post(url)).andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("busy"));
    }

    @Test void limitsAreCapped() throws Exception {
        mvc.perform(get("/api/music/random?count=999")).andExpect(status().isOk());
        mvc.perform(get("/api/music/search?pathId=1&query=x&limit=9999"));
        mvc.perform(get("/api/music/recent?pathId=1&limit=9999"));
        mvc.perform(get("/api/music/library-overview?pathId=1&limit=99999"));
        mvc.perform(get("/api/music/artist-tracks?pathId=1&artist=Ana&aliases=An&limit=9999"));

        verify(music).getRandomTracks(10);
        verify(music).searchMusic(1L, null, "x", 500);
        verify(music).getRecentTracks(1L, 200);
        verify(music).getLibraryOverview(1L, 10000);
        verify(music).getCachedTracksByArtist(1L, "Ana", List.of("An"), 1000);
        failure = new IllegalStateException("db");
        mvc.perform(get("/api/music/random")).andExpect(status().isInternalServerError());
    }

    @Test void theLibraryListRejectsStrangePagesAndOrders() throws Exception {
        for (String bad : List.of("page=-1", "size=0", "size=1001", "sort=password", "query=" + "x".repeat(201))) {
            mvc.perform(get("/api/music/library-tracks?pathId=1&" + bad)).andExpect(status().isBadRequest());
        }
        mvc.perform(get("/api/music/library-tracks?pathId=1&sort=date")).andExpect(status().isOk());
        verify(music).getLibraryTracks(1L, 0, 100, "", "date");
    }

    @Test void anArtistWithoutPictureIsNotAnError() throws Exception {
        mvc.perform(get("/api/music/artist-image?artist= ")).andExpect(status().isBadRequest());
        mvc.perform(get("/api/music/artist-image?artist=" + "x".repeat(161))).andExpect(status().isBadRequest());
        doReturn(Map.of("found", true)).when(music).lookupArtistImage("Ana");
        mvc.perform(get("/api/music/artist-image?artist=Ana")).andExpect(jsonPath("$.found").value(true));
        doThrow(new IllegalStateException("provider down")).when(music).lookupArtistImage("Ana");
        mvc.perform(get("/api/music/artist-image?artist=Ana")).andExpect(status().isOk()).andExpect(jsonPath("$.found").value(false));
    }

    @Test void savedPicturesOfManyArtistsAreAskedAtOnce() throws Exception {
        doReturn(Map.of("Ana", "/ana.jpg")).when(music).savedArtistImages(List.of("Ana", "Luz"));
        mvc.perform(post("/api/music/saved-artist-images").contentType(MediaType.APPLICATION_JSON).content("[\"Ana\",\"Luz\"]"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.Ana").value("/ana.jpg"));
        String tooMany = "[" + "\"a\",".repeat(5000) + "\"a\"]";
        mvc.perform(post("/api/music/saved-artist-images").contentType(MediaType.APPLICATION_JSON).content(tooMany))
                .andExpect(status().isBadRequest());
    }

    @Test void savedArtistPicturesAreServedAndFetchedAgainWhenMissing(@TempDir Path folder) throws Exception {
        doReturn(folder).when(music).getArtistAutoImageDir();
        Files.write(folder.resolve("Ana.png"), PNG);
        mvc.perform(get("/api/music/artist-auto-image/Ana.png")).andExpect(status().isOk())
                .andExpect(content().contentType(MediaType.IMAGE_PNG)).andExpect(content().bytes(PNG));

        doAnswer(call -> { Files.write(folder.resolve("Los_Dos.jpg"), JPG); return Map.of(); }).when(music).lookupArtistImage("Los Dos");
        mvc.perform(get("/api/music/artist-auto-image/Los_Dos.jpg")).andExpect(status().isOk()).andExpect(content().bytes(JPG));

        doThrow(new IllegalStateException("offline")).when(music).lookupArtistImage("Nadie");
        mvc.perform(get("/api/music/artist-auto-image/Nadie.jpg")).andExpect(status().isNotFound());
        failure = new IllegalStateException("disk");
        mvc.perform(get("/api/music/album-auto-cover/x.jpg")).andExpect(status().isNotFound());
    }

    @Test void albumCovers(@TempDir Path folder) throws Exception {
        doReturn(folder).when(music).getAlbumCoverAutoDir();
        Files.write(folder.resolve("disc.jpg"), JPG);
        mvc.perform(get("/api/music/album-auto-cover/disc.jpg")).andExpect(status().isOk()).andExpect(content().bytes(JPG));
        mvc.perform(get("/api/music/album-auto-cover/none.jpg")).andExpect(status().isNotFound());

        doReturn(Map.of("found", false)).when(music).lookupAlbumCover("", "Disc");
        mvc.perform(get("/api/music/album-cover?album=Disc")).andExpect(jsonPath("$.found").value(false));
        mvc.perform(get("/api/music/album-cover?album= ")).andExpect(status().isBadRequest());
    }

    @Test void editingTagsAlsoRefreshesTheSavedCopies() throws Exception {
        String body = "{\"pathId\":1,\"relativePath\":\"a/song.mp3\",\"title\":\"T\",\"artist\":\"A\",\"album\":\"D\",\"year\":\"1999\"}";
        MockHttpServletRequestBuilder edit = put("/api/music/metadata").contentType(MediaType.APPLICATION_JSON).content(body);
        mvc.perform(edit).andExpect(status().isOk());
        verify(music).updateMetadata(1L, SONG, "T", "A", "D", "1999");
        verify(snapshots).refreshTrack(1L, SONG, "T", "A", "D");

        failure = new SecurityException("outside");
        mvc.perform(edit).andExpect(status().isForbidden());
        failure = new IllegalArgumentException("not audio");
        mvc.perform(edit).andExpect(status().isBadRequest());
        verifyNoMoreInteractions(snapshots);
    }

    @Test void changingTheCoverChecksThePicture() throws Exception {
        MockMultipartFile picture = new MockMultipartFile("image", "c.png", "image/png", PNG);
        mvc.perform(multipart("/api/music/cover").file(picture).param("pathId", "1").param("subPath", SONG)).andExpect(status().isOk());
        verify(music).updateCoverArt(1L, SONG, PNG);

        MockMultipartFile empty = new MockMultipartFile("image", new byte[0]);
        mvc.perform(multipart("/api/music/cover").file(empty).param("pathId", "1").param("subPath", SONG)).andExpect(status().isBadRequest());
        failure = new SecurityException("outside");
        mvc.perform(multipart("/api/music/cover").file(picture).param("pathId", "1").param("subPath", SONG)).andExpect(status().isForbidden());
        failure = new IllegalArgumentException("not a picture");
        mvc.perform(multipart("/api/music/cover").file(picture).param("pathId", "1").param("subPath", SONG)).andExpect(status().isBadRequest());
    }

    @Test void coversAreServedWithTheirRealType() throws Exception {
        doReturn(PNG, JPG, null).when(music).getCoverArt(1L, SONG);
        mvc.perform(song("/cover")).andExpect(content().contentType(MediaType.IMAGE_PNG)).andExpect(header().string("Cache-Control", "max-age=3600, private, stale-while-revalidate=604800"));
        mvc.perform(song("/cover")).andExpect(content().contentType(MediaType.IMAGE_JPEG)).andExpect(content().bytes(JPG));
        mvc.perform(song("/cover")).andExpect(status().isNotFound());

        doReturn(PNG, JPG, null).when(music).getFolderCoverArt(1L, SONG);
        mvc.perform(song("/folder-cover")).andExpect(content().contentType(MediaType.IMAGE_PNG));
        mvc.perform(song("/folder-cover")).andExpect(content().contentType(MediaType.IMAGE_JPEG));
        mvc.perform(song("/folder-cover")).andExpect(status().isNotFound());

        failure = new SecurityException("outside");
        mvc.perform(song("/cover")).andExpect(status().isNotFound());
        mvc.perform(song("/folder-cover")).andExpect(status().isNotFound());
    }

    @Test void playingAnswersWithTheRightStatus() throws Exception {
        mvc.perform(song("/stream").header("Range", "bytes=0-1")).andExpect(status().isOk());
        verify(music).streamAudioToResponse(eq(1L), eq(SONG), eq("bytes=0-1"), eq("original"), any(), any(HttpServletResponse.class));
        failure = new SecurityException("outside");
        mvc.perform(song("/stream")).andExpect(status().isForbidden());
        failure = new IllegalArgumentException("gone");
        mvc.perform(song("/stream")).andExpect(status().isBadRequest());
        failure = new IllegalStateException("disk");
        mvc.perform(song("/stream")).andExpect(status().isInternalServerError());
    }

    @Test void youtubeForTheDjBooth() throws Exception {
        mvc.perform(post("/api/music/youtube/prepare?videoId=abc")).andExpect(jsonPath("$.videoId").value("abc"));
        mvc.perform(get("/api/music/youtube/stream?videoId=abc")).andExpect(status().isOk());
        mvc.perform(get("/api/music/youtube/cover?videoId=abc")).andExpect(redirectedUrl("https://img.youtube.com/vi/abc/hqdefault.jpg"));
        doReturn(Map.of("found", true)).when(music).lookupYoutubeMetadataMap("Uno");
        mvc.perform(get("/api/music/youtube-metadata?query=Uno")).andExpect(jsonPath("$.found").value(true));
        mvc.perform(get("/api/music/youtube-metadata?query= ")).andExpect(status().isBadRequest());

        failure = new IllegalStateException("blocked");
        mvc.perform(post("/api/music/youtube/prepare?videoId=abc")).andExpect(status().isInternalServerError());
        mvc.perform(get("/api/music/youtube/stream?videoId=abc")).andExpect(status().isInternalServerError());
        mvc.perform(get("/api/music/youtube-metadata?query=Dos")).andExpect(status().isInternalServerError())
                .andExpect(jsonPath("$.error").value("Error al buscar en YouTube: blocked"));
    }

    @Test void longSongsArePreparedInPieces() throws Exception {
        MockHttpServletRequestBuilder prepare = post("/api/music/hls/prepare").param("pathId", "1").param("subPath", SONG);
        when(hls.prepareHlsStream(1L, SONG)).thenReturn(Map.of("ready", true))
                .thenThrow(new SecurityException("outside")).thenThrow(new IllegalArgumentException("gone"));
        mvc.perform(prepare).andExpect(jsonPath("$.ready").value(true));
        mvc.perform(prepare).andExpect(status().isForbidden());
        mvc.perform(prepare).andExpect(status().isBadRequest());

        when(hls.getHlsStatus(1L, SONG)).thenReturn(Map.of("ready", false))
                .thenThrow(new SecurityException("outside")).thenThrow(new IllegalArgumentException("gone"));
        mvc.perform(song("/hls/status")).andExpect(jsonPath("$.ready").value(false));
        mvc.perform(song("/hls/status")).andExpect(status().isForbidden());
        mvc.perform(song("/hls/status")).andExpect(status().isBadRequest());

        when(hls.getHlsPlaylist(1L, SONG, "t")).thenReturn("#EXTM3U\nseg0.ts\n").thenThrow(new IllegalStateException("not yet"))
                .thenThrow(new SecurityException("outside")).thenThrow(new IOException("gone"));
        mvc.perform(song("/hls/playlist").param("token", "t")).andExpect(status().isOk()).andExpect(content().string("#EXTM3U\nseg0.ts\n"));
        mvc.perform(song("/hls/playlist").param("token", "t")).andExpect(status().isAccepted());
        mvc.perform(song("/hls/playlist").param("token", "t")).andExpect(status().isForbidden());
        mvc.perform(song("/hls/playlist").param("token", "t")).andExpect(status().isNotFound());

        mvc.perform(song("/hls/segment").param("segment", "seg0.ts")).andExpect(status().isOk());
        doThrow(new SecurityException("outside")).doThrow(new IOException("gone")).when(hls)
                .streamHlsSegmentToResponse(eq(1L), eq(SONG), eq("bad"), any());
        mvc.perform(song("/hls/segment").param("segment", "bad")).andExpect(status().isForbidden());
        mvc.perform(song("/hls/segment").param("segment", "bad")).andExpect(status().isNotFound());
    }
}
