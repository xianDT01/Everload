package com.everload.everload.controller;

import com.everload.everload.dto.AccountSessionDto;
import com.everload.everload.dto.UserDto;
import com.everload.everload.model.User;
import com.everload.everload.repository.UserRepository;
import com.everload.everload.security.JwtUtil;
import com.everload.everload.security.UserDetailsServiceImpl;
import com.everload.everload.service.AccountSessionService;
import com.everload.everload.service.ProfileService;
import org.junit.jupiter.api.*;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

import static com.everload.everload.controller.SignedInMvc.NAME;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

/** Open sessions of the account that is signed in. */
class ProfileSessionsRoutesTest {
    private final ProfileService profiles = mock(ProfileService.class);
    private final JwtUtil jwt = mock(JwtUtil.class);
    private final AccountSessionService sessions = mock(AccountSessionService.class);
    private final UserRepository users = mock(UserRepository.class);
    private final User ana = User.builder().id(1L).username(NAME).build();
    private MockMvc mvc;

    @BeforeEach void setUp() {
        mvc = SignedInMvc.of(new ProfileController(profiles, jwt, mock(UserDetailsServiceImpl.class), sessions, users));
        when(users.findByUsername(NAME)).thenReturn(Optional.of(ana));
    }
    @AfterEach void signOut() { SignedInMvc.signOut(); }

    @Test void listsAndCloses() throws Exception {
        when(sessions.list(ana, "here")).thenReturn(List.of(new AccountSessionDto(3L, "Chrome", Instant.EPOCH, Instant.EPOCH, true)));
        when(sessions.close(ana, 3L)).thenReturn(true);
        mvc.perform(get("/api/user/profile/sessions").header("Authorization", "Bearer here"))
                .andExpect(jsonPath("$[0].current").value(true)).andExpect(jsonPath("$[0].device").value("Chrome"));
        mvc.perform(delete("/api/user/profile/sessions/3")).andExpect(status().isNoContent());
        mvc.perform(delete("/api/user/profile/sessions/4")).andExpect(status().isNotFound());
        mvc.perform(delete("/api/user/profile/sessions").header("Authorization", "Bearer here")).andExpect(status().isNoContent());
        verify(sessions).closeOthers(ana, "here");
    }

    @Test void theSessionGoesOnAfterChangingTheProfile() throws Exception {
        when(profiles.updateProfile(eq(NAME), any())).thenReturn(UserDto.builder().username("anita").build());
        when(jwt.generateToken(any())).thenReturn("next");
        mvc.perform(put("/api/user/profile").header("Authorization", "Bearer here").contentType(MediaType.APPLICATION_JSON).content("{\"username\":\"anita\"}"))
                .andExpect(jsonPath("$.newToken").value("next"));
        verify(sessions).renewed("here", "next");
    }
}
