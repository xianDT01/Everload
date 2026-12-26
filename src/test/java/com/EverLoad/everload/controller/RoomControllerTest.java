package com.everload.everload.controller;

import com.everload.everload.dto.RoomDto.*;
import com.everload.everload.model.User;
import com.everload.everload.repository.UserRepository;
import com.everload.everload.service.RoomService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.servlet.mvc.method.annotation.ResponseBodyEmitter;

import java.util.List;
import java.util.Map;
import java.util.Optional;

import static com.everload.everload.controller.SignedInMvc.NAME;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class RoomControllerTest {
    private final RoomService rooms = mock(RoomService.class);
    private final UserRepository users = mock(UserRepository.class);
    private final User ana = User.builder().id(1L).username(NAME).build();
    private MockMvc mvc;

    @BeforeEach void setUp() {
        mvc = SignedInMvc.of(new RoomController(rooms, users));
        when(users.findByUsername(NAME)).thenReturn(Optional.of(ana));
    }

    @AfterEach void signOut() { SignedInMvc.signOut(); }

    private Card card() { return new Card("r1", "Sala", "🎧", false, true, NAME, null, false, 0, List.of(), null, false, false); }

    @Test void listsAndCreatesRoomsForWhoeverIsSignedIn() throws Exception {
        when(rooms.list(ana)).thenReturn(List.of(card()));
        when(rooms.create(ana, new Settings("Sala", "🎧", true, false))).thenReturn(card());

        mvc.perform(get("/api/rooms")).andExpect(status().isOk()).andExpect(jsonPath("$[0].id").value("r1"));
        mvc.perform(post("/api/rooms").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Sala\",\"emoji\":\"🎧\",\"permanent\":true,\"open\":false}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.owner").value(NAME));
        mvc.perform(get("/api/rooms/time")).andExpect(jsonPath("$.now").isNumber());
    }

    @Test void refusesAnAccountThatNoLongerExists() throws Exception {
        when(users.findByUsername(NAME)).thenReturn(Optional.empty());
        mvc.perform(get("/api/rooms")).andExpect(status().isUnauthorized());
        verifyNoInteractions(rooms);
    }

    @Test void ownerActionsReachTheRoomInTheAddress() throws Exception {
        mvc.perform(put("/api/rooms/r1").contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"Otra\"}")).andExpect(status().isOk());
        mvc.perform(post("/api/rooms/r1/party")).andExpect(status().isOk());
        mvc.perform(delete("/api/rooms/r1/party")).andExpect(status().isOk());
        mvc.perform(post("/api/rooms/r1/invite/bea")).andExpect(status().isOk());
        mvc.perform(post("/api/rooms/r1/kick/leo")).andExpect(status().isOk());
        mvc.perform(delete("/api/rooms/r1")).andExpect(status().isOk());

        verify(rooms).change(ana, "r1", new Settings("Otra", null, null, null));
        verify(rooms).party(ana, "r1", true);
        verify(rooms).party(ana, "r1", false);
        verify(rooms).invite(ana, "r1", "bea");
        verify(rooms).kick(NAME, "r1", "leo");
        verify(rooms).delete(ana, "r1");
    }

    @Test void queueAndPlaybackKeepTheItemAndTheValuesSent() throws Exception {
        mvc.perform(post("/api/rooms/r1/queue").contentType(MediaType.APPLICATION_JSON)
                .content("{\"path\":\"a.mp3\",\"title\":\"A\",\"duration\":12.5,\"source\":\"nas\",\"nasPathId\":3}")).andExpect(status().isOk());
        mvc.perform(post("/api/rooms/r1/queue/i7/vote")).andExpect(status().isOk());
        mvc.perform(delete("/api/rooms/r1/queue/i7")).andExpect(status().isOk());
        mvc.perform(json("/api/rooms/r1/skip", "{\"itemId\":\"i7\",\"failed\":true}")).andExpect(status().isOk());
        mvc.perform(json("/api/rooms/r1/playback", "{\"paused\":true,\"position\":4}")).andExpect(status().isOk());
        mvc.perform(json("/api/rooms/r1/length", "{\"itemId\":\"i7\",\"seconds\":99}")).andExpect(status().isOk());

        verify(rooms).add(NAME, "r1", new Track("a.mp3", "A", null, null, 12.5, "nas", 3L, null));
        verify(rooms).vote(NAME, "r1", "i7");
        verify(rooms).remove(NAME, "r1", "i7");
        verify(rooms).skip(NAME, "r1", new Skip("i7", true));
        verify(rooms).playback(NAME, "r1", new Playback(true, 4.0));
        verify(rooms).length(NAME, "r1", new Length("i7", 99));
    }

    @Test void peopleTalkGuessAndLeaveWithTheirOwnName() throws Exception {
        when(rooms.remind(ana, "r1")).thenReturn(true);
        Summary summary = new Summary("Sala", "🎧", 1, 2, List.of(), List.of(), Map.of(NAME, 3), 5);
        when(rooms.leave(NAME, "r1")).thenReturn(summary);
        when(rooms.summary(NAME, "r1")).thenReturn(summary);

        mvc.perform(json("/api/rooms/r1/messages", "{\"type\":\"TEXT\",\"content\":\"hola\"}")).andExpect(status().isOk());
        mvc.perform(json("/api/rooms/r1/reactions", "{\"type\":\"TEXT\",\"content\":\"🔥\"}")).andExpect(status().isOk());
        mvc.perform(json("/api/rooms/r1/guess", "{\"itemId\":\"i7\",\"username\":\"bea\"}")).andExpect(status().isOk());
        mvc.perform(post("/api/rooms/r1/remind")).andExpect(jsonPath("$.reminded").value(true));
        mvc.perform(post("/api/rooms/r1/join")).andExpect(status().isOk());
        mvc.perform(get("/api/rooms/r1/summary")).andExpect(jsonPath("$.messages").value(5));
        mvc.perform(post("/api/rooms/r1/leave")).andExpect(jsonPath("$.points.ana").value(3));

        verify(rooms).say(ana, "r1", new Post("TEXT", "hola"));
        verify(rooms).react(ana, "r1", new Post("TEXT", "🔥"));
        verify(rooms).guess(NAME, "r1", new Guess("i7", "bea"));
        verify(rooms).join(ana, "r1");
    }

    @Test void theLiveConnectionTellsProxiesNotToHoldIt() throws Exception {
        var stream = new ResponseBodyEmitter();
        stream.send(": ok\n\n", MediaType.TEXT_PLAIN);
        when(rooms.connect(NAME, "r1")).thenReturn(stream);
        mvc.perform(get("/api/rooms/r1/events")).andExpect(status().isOk())
                .andExpect(header().string("X-Accel-Buffering", "no")).andExpect(header().string("Cache-Control", "no-store"));
        verify(users, never()).findByUsername(any());
    }

    private static org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder json(String url, String body) {
        return post(url).contentType(MediaType.APPLICATION_JSON).content(body);
    }
}
