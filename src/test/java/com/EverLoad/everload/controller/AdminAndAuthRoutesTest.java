package com.everload.everload.controller;

import com.everload.everload.config.AdminConfigService;
import com.everload.everload.dto.AuthResponse;
import com.everload.everload.security.JwtUtil;
import com.everload.everload.service.*;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

import java.io.IOException;
import java.time.Instant;
import java.util.List;
import java.util.Map;

import static com.everload.everload.controller.SignedInMvc.NAME;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class AdminAndAuthRoutesTest {
    private final AuthService auth = mock(AuthService.class);
    private final JwtUtil jwt = mock(JwtUtil.class);
    private final TokenRevocationService revocations = mock(TokenRevocationService.class);
    private final PresenceService presence = mock(PresenceService.class);
    private final PersistentSessionService sessions = mock(PersistentSessionService.class);

    @AfterEach void signOut() { SignedInMvc.signOut(); }

    @Test void configurationIsReadAndWrittenAndHidesInternalErrors() throws Exception {
        AdminConfigService config = mock(AdminConfigService.class);
        AvatarService avatars = mock(AvatarService.class);
        MockMvc mvc = SignedInMvc.of(new AdminController(config, avatars));
        when(config.getConfig()).thenReturn(Map.of("clientId", "one")).thenThrow(new IOException("disk"));
        when(avatars.listAvatarImageUrls()).thenReturn(List.of("/a.png")).thenThrow(new IOException("disk"));

        mvc.perform(get("/api/admin/config")).andExpect(jsonPath("$.clientId").value("one"));
        mvc.perform(get("/api/admin/config")).andExpect(status().isInternalServerError()).andExpect(content().string(""));
        mvc.perform(post("/api/admin/config").contentType(MediaType.APPLICATION_JSON).content("{\"clientId\":\"two\"}")).andExpect(status().isOk());
        verify(config).updateConfig(Map.of("clientId", "two"));
        doThrow(new IOException("disk")).when(config).updateConfig(any());
        mvc.perform(post("/api/admin/config").contentType(MediaType.APPLICATION_JSON).content("{}")).andExpect(status().isInternalServerError());
        mvc.perform(get("/api/admin/config/avatar-images")).andExpect(jsonPath("$.images[0]").value("/a.png"));
        mvc.perform(get("/api/admin/config/avatar-images")).andExpect(status().isInternalServerError()).andExpect(jsonPath("$.images").isEmpty());
    }

    private MockMvc authRoutes() { return SignedInMvc.of(new AuthController(auth, jwt, revocations, presence, sessions, mock(com.everload.everload.service.AccountSessionService.class))); }

    @Test void registeringExplainsWhyItWasRefused() throws Exception {
        String body = "{\"username\":\"nuevo\",\"email\":\"nuevo@example.com\",\"password\":\"Secreta123!\"}";
        when(auth.register(any())).thenReturn(AuthResponse.builder().username("nuevo").build()).thenThrow(new IllegalArgumentException("Taken"));
        authRoutes().perform(post("/api/auth/register").contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(jsonPath("$.username").value("nuevo"));
        authRoutes().perform(post("/api/auth/register").contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("Taken"));
    }

    @Test void refreshNeedsAnOpenSession() throws Exception {
        when(auth.refreshToken(NAME)).thenReturn(AuthResponse.builder().username(NAME).build()).thenThrow(new IllegalStateException("Blocked"));
        MockMvc mvc = authRoutes();
        mvc.perform(post("/api/auth/refresh")).andExpect(jsonPath("$.username").value(NAME));
        mvc.perform(post("/api/auth/refresh")).andExpect(status().isUnauthorized()).andExpect(jsonPath("$.error").value("Blocked"));
        SignedInMvc.signOut();
        mvc.perform(post("/api/auth/refresh")).andExpect(status().isUnauthorized());
        verify(auth, times(2)).refreshToken(NAME);
    }

    @Test void loggingOutRevokesTheTokenAndNeverFails() throws Exception {
        Instant expires = Instant.now().plusSeconds(60);
        when(jwt.extractJti("good")).thenReturn("jti");
        when(jwt.extractExpiration("good")).thenReturn(expires);
        when(jwt.extractUsername("good")).thenReturn(NAME);
        when(jwt.extractJti("broken")).thenThrow(new IllegalArgumentException("bad token"));

        authRoutes().perform(post("/api/auth/logout").header("Authorization", "Bearer good")).andExpect(status().isOk());
        authRoutes().perform(post("/api/auth/logout").header("Authorization", "Bearer broken")).andExpect(status().isOk());
        authRoutes().perform(post("/api/auth/logout")).andExpect(status().isOk());

        verify(revocations).revoke("jti", expires);
        verify(presence).setOffline(NAME);
        verifyNoMoreInteractions(revocations, presence);
    }
}
