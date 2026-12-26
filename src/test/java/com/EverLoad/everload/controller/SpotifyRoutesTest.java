package com.everload.everload.controller;

import com.everload.everload.model.Download;
import com.everload.everload.model.SpotifyResult;
import com.everload.everload.service.DownloadHistoryService;
import com.everload.everload.service.DownloadService;
import com.everload.everload.service.SpotifyService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

import java.util.List;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class SpotifyRoutesTest {
    private final SpotifyService spotify = mock(SpotifyService.class);
    private final DownloadService downloads = mock(DownloadService.class);
    private final DownloadHistoryService history = mock(DownloadHistoryService.class);
    private final MockMvc mvc = SignedInMvc.of(new SpotifyController(spotify, downloads, history));

    @AfterEach void signOut() { SignedInMvc.signOut(); }

    private ResultActions send(String address, String body) throws Exception {
        return mvc.perform(post("/api/spotify" + address).contentType(MediaType.APPLICATION_JSON).content(body));
    }

    private static SpotifyResult song(String title, String youtube) {
        return new SpotifyResult(title, youtube);
    }

    @Test void readingAListExplainsWhatWentWrong() throws Exception {
        send("/playlist", "{}").andExpect(status().isBadRequest());
        send("/playlist", "{\"url\":\" \"}").andExpect(status().isBadRequest());

        when(spotify.extractPlaylistId("u")).thenReturn("id").thenThrow(new IllegalArgumentException("Not a list")).thenReturn("id");
        when(spotify.getPlaylistTracks("id")).thenReturn(List.of()).thenThrow(new IllegalStateException("Down")).thenThrow(new IllegalStateException());
        send("/playlist", "{\"url\":\"u\"}").andExpect(status().isOk()).andExpect(content().json("[]"));
        send("/playlist", "{\"url\":\"u\"}").andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("Not a list"));
        send("/playlist", "{\"url\":\"u\"}").andExpect(status().isBadGateway()).andExpect(jsonPath("$.error").value("Down"));
        send("/playlist", "{\"url\":\"u\"}").andExpect(status().isBadGateway()).andExpect(jsonPath("$.error").value("Error al conectar con Spotify"));
    }

    @Test void downloadingAListSortsSongsByResult() throws Exception {
        List<SpotifyResult> songs = List.of(song("Good", "https://y/watch?v=ok"), song("Missing", " "), song("None", null),
                song("Refused", "https://y/watch?v=no"), song("Broken", "https://y/without-id"));
        when(spotify.extractPlaylistId("u")).thenReturn("id");
        when(spotify.getPlaylistTracks("id")).thenReturn(songs).thenThrow(new IllegalStateException("Down"));
        when(downloads.downloadMusic("ok", "mp3")).thenReturn(ResponseEntity.ok().build());
        when(downloads.downloadMusic("no", "mp3")).thenReturn(ResponseEntity.internalServerError().build());

        send("/playlist/download", "{}").andExpect(status().isBadRequest());
        send("/playlist/download", "{\"url\":\"u\"}").andExpect(status().isOk())
                .andExpect(content().json("{\"descargadas\":[\"Good\"],\"noEncontradas\":[\"Missing\",\"None\"],\"errores\":[\"Refused\",\"Broken\"]}"));
        verify(history, times(1)).recordDownload(any(Download.class));
        send("/playlist/download", "{\"url\":\"u\"}").andExpect(jsonPath("$.errores[0]").value("Error general: Down"));
    }
}
