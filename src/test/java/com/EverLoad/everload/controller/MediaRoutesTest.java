package com.everload.everload.controller;

import com.everload.everload.dto.AudioInfoDto;
import com.everload.everload.dto.PersonalStickerDto;
import com.everload.everload.dto.StickerPackDto;
import com.everload.everload.model.PersonalChatSticker;
import com.everload.everload.model.User;
import com.everload.everload.repository.PersonalChatStickerRepository;
import com.everload.everload.repository.UserRepository;
import com.everload.everload.service.*;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.MockMvc;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.Principal;
import java.util.List;
import java.util.Optional;

import static com.everload.everload.controller.SignedInMvc.NAME;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class MediaRoutesTest {
    private static final String ID = "custom-123e4567-e89b-12d3-a456-426614174000";
    private static final String SOUND_ID = "sounds-123e4567-e89b-12d3-a456-426614174000";
    private final UserRepository users = mock(UserRepository.class);
    private final User ana = User.builder().id(1L).username(NAME).build();
    private final Principal principal = new org.springframework.security.authentication.TestingAuthenticationToken(NAME, "x");
    private final MockMultipartFile file = new MockMultipartFile("file", "a.mp3", "audio/mpeg", new byte[]{1, 2, 3, 4});

    @BeforeEach void setUp() { when(users.findByUsername(NAME)).thenReturn(Optional.of(ana)); }

    @AfterEach void signOut() { SignedInMvc.signOut(); }

    @Test void avatarUploadsAndRemovalsAnswerWithTheReason() throws Exception {
        AvatarService avatars = mock(AvatarService.class);
        MockMvc mvc = SignedInMvc.of(new AvatarController(avatars));
        when(avatars.uploadAvatar(eq(NAME), any())).thenReturn("ana.png")
                .thenThrow(new IllegalArgumentException("Too big")).thenThrow(new IOException("disk"));

        mvc.perform(multipart("/api/user/avatar").file(file).principal(principal)).andExpect(jsonPath("$.avatarUrl").value("/api/user/avatar/img/ana.png"));
        mvc.perform(multipart("/api/user/avatar").file(file).principal(principal)).andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("Too big"));
        mvc.perform(multipart("/api/user/avatar").file(file).principal(principal)).andExpect(status().isInternalServerError());

        mvc.perform(delete("/api/user/avatar").principal(principal)).andExpect(status().isOk());
        doThrow(new IllegalArgumentException("No user")).when(avatars).removeAvatar(NAME);
        mvc.perform(delete("/api/user/avatar").principal(principal)).andExpect(status().isBadRequest());
    }

    @Test void avatarPicturesAreServedOnlyFromTheirFolder(@TempDir Path folder) throws Exception {
        AvatarService avatars = mock(AvatarService.class);
        MockMvc mvc = SignedInMvc.of(new AvatarController(avatars));
        Path picture = Files.write(folder.resolve("a b.png"), new byte[]{1, 2, 3});
        when(avatars.getAvatarPath("a b.png")).thenReturn(picture);
        when(avatars.getAvatarPath("none.png")).thenReturn(folder.resolve("none.png"));
        when(avatars.getAvatarPath("bad.png")).thenThrow(new SecurityException("outside"));

        mvc.perform(get("/api/user/avatar/img/a b.png")).andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", "max-age=86400")).andExpect(content().bytes(new byte[]{1, 2, 3}));
        mvc.perform(get("/api/user/avatar/img/none.png")).andExpect(status().isNotFound());
        mvc.perform(get("/api/user/avatar/img/bad.png")).andExpect(status().isForbidden());
    }

    @Test void audioToolsTurnFailuresIntoStatusCodes() throws Exception {
        AudioToolsService tools = mock(AudioToolsService.class);
        MockMvc mvc = SignedInMvc.of(new AudioToolsController(tools));
        when(tools.getAudioInfo(any())).thenReturn(AudioInfoDto.builder().formatName("mp3").build())
                .thenThrow(new IllegalArgumentException("no")).thenThrow(new RuntimeException("boom"));
        when(tools.convertAudio(any(), eq("ogg"), eq("192k"))).thenReturn(ResponseEntity.ok().build())
                .thenThrow(new IllegalArgumentException("no")).thenThrow(new RuntimeException("boom"));
        when(tools.trimAudio(any(), eq(1.5), eq(3.0))).thenReturn(ResponseEntity.ok().build())
                .thenThrow(new IllegalArgumentException("no")).thenThrow(new RuntimeException("boom"));

        mvc.perform(multipart("/api/audio/info").file(file)).andExpect(jsonPath("$.formatName").value("mp3"));
        for (int code : new int[]{400, 500}) mvc.perform(multipart("/api/audio/info").file(file)).andExpect(status().is(code));
        for (int code : new int[]{200, 400, 500}) mvc.perform(multipart("/api/audio/convert").file(file).param("format", "ogg")).andExpect(status().is(code));
        for (int code : new int[]{200, 400, 500})
            mvc.perform(multipart("/api/audio/trim").file(file).param("start", "1.5").param("end", "3")).andExpect(status().is(code));
    }

    @Test void downloadsGoToTheRightPlatform() throws Exception {
        DownloadService downloads = mock(DownloadService.class);
        MockMvc mvc = SignedInMvc.of(new DownloadController(downloads));
        mvc.perform(get("/api/downloadVideo").param("videoId", "v").param("resolution", "720")).andExpect(status().isOk());
        mvc.perform(get("/api/downloadMusic").param("videoId", "v").param("format", "mp3")).andExpect(status().isOk());
        mvc.perform(get("/api/downloadTwitter").param("url", "t")).andExpect(status().isOk());
        mvc.perform(get("/api/downloadFacebook").param("url", "f")).andExpect(status().isOk());
        mvc.perform(get("/api/downloadInstagram").param("url", "i")).andExpect(status().isOk());
        mvc.perform(get("/api/downloadTikTok").param("url", "k")).andExpect(status().isOk());
        mvc.perform(get("/api/playlistVideos").param("playlistUrl", "p")).andExpect(status().isOk());
        mvc.perform(get("/api/downloadMusic/jobs/j1/file")).andExpect(status().isOk());

        verify(downloads).downloadVideo("v", "720");
        verify(downloads).downloadMusic("v", "mp3");
        verify(downloads).downloadTwitterVideo("t");
        verify(downloads).downloadFacebookVideo("f");
        verify(downloads).downloadInstagramVideo("i");
        verify(downloads).downloadTikTokVideo("k");
        verify(downloads).getPlaylistVideos("p");
        verify(downloads).downloadQueuedFile("j1");
    }

    @Test void queuedDownloadsReportBadRequestsAndMissingJobs() throws Exception {
        DownloadService downloads = mock(DownloadService.class);
        MockMvc mvc = SignedInMvc.of(new DownloadController(downloads));
        var job = new DownloadService.DirectDownloadJob("j1", "v", "mp3", NAME);
        when(downloads.queueMusicDownload("v", "mp3")).thenReturn(job).thenThrow(new IllegalArgumentException("bad")).thenThrow(new IllegalStateException("full"));
        when(downloads.queueNasSave("v", "mp3", 2L, "")).thenReturn(job).thenThrow(new IllegalArgumentException("bad")).thenThrow(new IllegalStateException("full"));
        when(downloads.getDirectDownloadJob("j1")).thenReturn(job);

        for (int code : new int[]{200, 400, 500}) mvc.perform(post("/api/downloadMusic/jobs").param("videoId", "v")).andExpect(status().is(code));
        for (int code : new int[]{200, 400, 500}) mvc.perform(post("/api/saveMusicToNas/jobs").param("videoId", "v").param("nasPathId", "2")).andExpect(status().is(code));
        mvc.perform(get("/api/downloadMusic/jobs/j1")).andExpect(jsonPath("$.jobId").value("j1")).andExpect(jsonPath("$.username").doesNotExist());
        mvc.perform(get("/api/downloadMusic/jobs/gone")).andExpect(status().isNotFound());
    }

    @Test void stickersAndPacksActOnTheOwnersCollection() throws Exception {
        PersonalStickersService service = mock(PersonalStickersService.class);
        MockMvc mvc = SignedInMvc.of(new PersonalStickersController(service, mock(PersonalChatStickerRepository.class), users));
        var sticker = new PersonalStickerDto(ID, "Gato", "/media");
        var pack = new StickerPackDto(7L, "Memes", true, List.of(ID));
        when(service.list(ana)).thenReturn(List.of(sticker));
        when(service.packs(ana)).thenReturn(List.of(pack));
        when(service.upload(eq(ana), any(), eq("Sticker"), isNull(), eq(7L))).thenReturn(sticker);
        when(service.offer(ana, 3L)).thenReturn(Optional.of(new StickerPackDto.Offer("Memes", 4)));
        when(service.offer(ana, 4L)).thenReturn(Optional.empty());

        mvc.perform(get("/api/chat/stickers")).andExpect(jsonPath("$[0].label").value("Gato"));
        mvc.perform(get("/api/chat/stickers/packs")).andExpect(jsonPath("$[0].name").value("Memes"));
        mvc.perform(multipart("/api/chat/stickers").file(file).param("packId", "7")).andExpect(jsonPath("$.id").value(ID));
        mvc.perform(post("/api/chat/stickers/packs").contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"Memes\"}")).andExpect(status().isOk());
        mvc.perform(put("/api/chat/stickers/packs/7").contentType(MediaType.APPLICATION_JSON).content("{\"shared\":false}")).andExpect(status().isOk());
        mvc.perform(delete("/api/chat/stickers/packs/7")).andExpect(status().isOk());
        mvc.perform(put("/api/chat/stickers/" + ID + "/pack").contentType(MediaType.APPLICATION_JSON).content("{\"packId\":7}")).andExpect(status().isOk());
        mvc.perform(multipart("/api/chat/stickers/" + ID + "/sound").file(new MockMultipartFile("sound", new byte[]{1}))).andExpect(status().isOk());
        mvc.perform(delete("/api/chat/stickers/" + ID + "/sound")).andExpect(status().isOk());
        mvc.perform(get("/api/chat/stickers/from-message/3/pack")).andExpect(jsonPath("$.size").value(4));
        mvc.perform(get("/api/chat/stickers/from-message/4/pack")).andExpect(status().isNoContent());
        mvc.perform(post("/api/chat/stickers/from-message/3/pack")).andExpect(status().isOk());
        mvc.perform(post("/api/chat/stickers/from-message/3")).andExpect(status().isOk());
        mvc.perform(delete("/api/chat/stickers/" + ID)).andExpect(status().isOk());

        verify(service).createPack(ana, new StickerPackDto.Change("Memes", null, null));
        verify(service).changePack(ana, 7L, new StickerPackDto.Change(null, false, null));
        verify(service).removePack(ana, 7L);
        verify(service).move(ana, ID, 7L);
        verify(service).changeSound(eq(ana), eq(ID), notNull());
        verify(service).changeSound(ana, ID, null);
        verify(service).saveReceivedPack(ana, 3L);
        verify(service).saveReceived(ana, 3L);
        verify(service).remove(ana, ID);
    }

    @Test void stickerFilesCannotBeSniffedAndSoundNeedsASound() throws Exception {
        PersonalChatStickerRepository stored = mock(PersonalChatStickerRepository.class);
        MockMvc mvc = SignedInMvc.of(new PersonalStickersController(mock(PersonalStickersService.class), stored, users));
        PersonalChatSticker sticker = new PersonalChatSticker();
        sticker.setMediaType("image/webp");
        sticker.setImage(new byte[]{5, 6});
        when(stored.findById(ID)).thenReturn(Optional.of(sticker));
        when(stored.findById(SOUND_ID)).thenReturn(Optional.of(sticker));

        mvc.perform(get("/api/chat/stickers/media/" + ID)).andExpect(status().isOk())
                .andExpect(header().string("X-Content-Type-Options", "nosniff")).andExpect(content().contentType("image/webp"));
        mvc.perform(get("/api/chat/stickers/media/" + SOUND_ID + "/sound")).andExpect(status().isNotFound());
        sticker.setSound(new byte[]{7, 8, 9});
        mvc.perform(get("/api/chat/stickers/media/" + SOUND_ID + "/sound").header("Range", "bytes=1-2"))
                .andExpect(status().isPartialContent()).andExpect(content().bytes(new byte[]{8, 9}));
        when(stored.findById(ID)).thenReturn(Optional.empty());
        mvc.perform(get("/api/chat/stickers/media/" + ID)).andExpect(status().isNotFound());
    }
}
