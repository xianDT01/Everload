package com.everload.everload.controller;

import com.everload.everload.service.YtMusicService;
import com.everload.everload.service.YtMusicTransportException;
import com.everload.everload.service.YtStreamUnavailableException;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.Mockito;
import org.springframework.test.web.servlet.MockMvc;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class YtMusicRoutesTest {
    private boolean enabled = true;
    private RuntimeException failure;
    private final YtMusicService music = mock(YtMusicService.class, call -> {
        if (call.getMethod().getName().equals("isEnabled")) return enabled;
        if (failure != null) throw failure;
        return Mockito.RETURNS_DEFAULTS.answer(call);
    });
    private final MockMvc mvc = SignedInMvc.of(new YtMusicController(music));

    @AfterEach void leave() { Thread.interrupted(); SignedInMvc.signOut(); }

    @ParameterizedTest
    @ValueSource(strings = {
            "/search?query=ana", "/suggestions?query=ana", "/artist/resolve?name=ana", "/discover/home", "/discover/new-releases",
            "/discover/charts", "/discover/moods", "/discover/regional?country=ES", "/discover/moods/category?params=x",
            "/discover/continuation?token=x", "/album/MPRE1", "/artist/UC1", "/mix/abc", "/stream/abc"
    })
    void everyRouteAnswersOrSaysWhyNot(String route) throws Exception {
        String url = "/api/ytmusic" + route;
        mvc.perform(get(url)).andExpect(status().isOk());
        failure = new YtMusicTransportException("sin red", null);
        mvc.perform(get(url)).andExpect(status().isBadGateway()).andExpect(jsonPath("$.error").exists());
        failure = new IllegalStateException("roto");
        mvc.perform(get(url)).andExpect(status().isInternalServerError()).andExpect(jsonPath("$.error").exists());
        enabled = false;
        mvc.perform(get(url)).andExpect(status().isServiceUnavailable());
    }

    @ParameterizedTest
    @ValueSource(strings = {
            "/album/a.b", "/artist/a.b", "/playlist/a.b", "/mix/a.b", "/stream/a.b", "/stream/a.b/audio", "/discover/regional?country=XX",
            "/discover/moods/category?params=", "/discover/moods/category?params=x&browseId=a.b", "/discover/continuation?token=", "/suggestions?query="
    })
    void oddIdentifiersNeverLeaveTheServer(String route) throws Exception {
        failure = new IllegalStateException("reached the service");
        mvc.perform(get("/api/ytmusic" + route)).andExpect(status().isBadRequest());
    }

    @Test void anArtistWithoutChannelIsAnEmptyAnswer() throws Exception {
        mvc.perform(get("/api/ytmusic/artist/resolve?name=nadie")).andExpect(jsonPath("$.channelId").value(""));
    }

    @Test void theAudioProxyTranslatesEachFailure() throws Exception {
        String url = "/api/ytmusic/stream/abc/audio";
        mvc.perform(get(url)).andExpect(status().isOk());
        failure = new YtStreamUnavailableException("abc", List.of("bloqueado"));
        mvc.perform(get(url)).andExpect(status().isConflict());
        failure = new YtMusicTransportException("sin red", null);
        mvc.perform(get(url)).andExpect(status().isBadGateway());
        failure = new IllegalStateException("roto");
        mvc.perform(get(url)).andExpect(status().isInternalServerError());
        failure = null;
        doThrow(new InterruptedException()).when(music).streamAudioToResponse(any(), any(), any());
        mvc.perform(get(url)).andExpect(status().isServiceUnavailable());
        assertTrue(Thread.currentThread().isInterrupted());
    }
}
