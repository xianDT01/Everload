package com.everload.everload.service;

import com.everload.everload.dto.ChatGroupDto;
import com.everload.everload.dto.RoomDto.*;
import com.everload.everload.model.*;
import com.everload.everload.repository.*;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.*;
import org.springframework.web.server.ResponseStatusException;

import java.util.*;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class RoomServiceTest {
    private final MusicRoomRepository repository = mock(MusicRoomRepository.class);
    private final UserRepository users = mock(UserRepository.class);
    private final PersonalChatStickerRepository stickers = mock(PersonalChatStickerRepository.class);
    private final ChatService chat = mock(ChatService.class);
    private final RoomService service = service();
    private final User ana = user(1L, "ana"), bea = user(2L, "bea");

    private RoomService service() { return new RoomService(repository, users, stickers, chat, new ObjectMapper()); }
    @AfterEach void stop() { service.stop(); }

    private User user(Long id, String name) {
        User user = User.builder().id(id).username(name).status(UserStatus.ACTIVE).avatarFilename(name + ".png").build();
        when(users.findByUsername(name)).thenReturn(Optional.of(user));
        when(users.findById(id)).thenReturn(Optional.of(user));
        when(users.existsById(id)).thenReturn(true);
        return user;
    }
    private static Track nas(String path) { return new Track(path, "Title", "Artist", null, 100, "nas", 1L, null); }

    @Test void privateRoomsAreOnlyListedForThoseInvitedAndTheInvitationArrivesByChat() {
        String id = service.create(ana, new Settings("Secreta", "🔥", false, false)).id();
        assertTrue(service.list(bea).isEmpty());
        assertThrows(ResponseStatusException.class, () -> service.join(bea, id));
        assertThrows(ResponseStatusException.class, () -> service.connect("bea", id));
        when(chat.getOrCreatePrivateChat(ana, bea)).thenReturn(ChatGroupDto.builder().id(9L).build());
        service.join(ana, id);
        service.invite(ana, id, "bea");
        verify(chat).sendMessage(eq(9L), argThat(message -> "ROOM".equals(message.getMessageType())
                && id.equals(message.getVideoId()) && message.getContent().contains("Secreta")), eq(ana));
        assertEquals(1, service.list(bea).size());
        View view = service.join(bea, id);
        assertEquals(List.of(new Member("ana", "/api/user/avatar/img/ana.png"), new Member("bea", "/api/user/avatar/img/bea.png")), view.members());
    }

    @Test void onlyOneRoomAtATime() {
        String first = service.create(ana, new Settings("A", null, null, null)).id();
        String second = service.create(ana, new Settings("B", null, null, null)).id();
        service.join(bea, first); service.join(bea, second);
        assertEquals(Map.of("A", 0, "B", 1), Map.of(service.list(ana).get(1).name(), service.list(ana).get(1).members().size(),
                service.list(ana).get(0).name(), service.list(ana).get(0).members().size()));
    }

    @Test void permanentRoomsSurviveARestartAndRememberTheAccountOfTheirCreator() throws Exception {
        String id = service.create(ana, new Settings("Siempre", "🎸", true, true)).id();
        service.join(ana, id);
        service.add("ana", id, nas("a.mp3")); service.add("ana", id, nas("b.mp3"));
        var row = org.mockito.ArgumentCaptor.forClass(MusicRoom.class);
        service.stop();
        verify(repository, atLeast(2)).save(row.capture());
        when(repository.findAll()).thenReturn(List.of(row.getValue()));
        RoomService restarted = service();
        restarted.start();
        try {
            Card card = restarted.list(bea).get(0);
            assertEquals("Siempre", card.name());
            assertEquals("a.mp3", card.current().path());
            assertEquals(1, card.queued());
            assertFalse(card.playing());
            ana.setUsername("ana2");
            bea.setUsername("ana"); // Takes the name that became free.
            assertEquals("ana2", restarted.join(bea, id).owner());
            assertThrows(ResponseStatusException.class, () -> restarted.delete(bea, id));
            restarted.delete(ana, id);
            verify(repository).deleteById(id);
        } finally { restarted.stop(); }
    }

    @Test void roomsOfADeletedAccountDisappear() {
        String id = service.create(ana, new Settings("Huérfana", null, true, true)).id();
        when(users.existsById(1L)).thenReturn(false);
        service.join(bea, id);
        service.stop();
        assertTrue(service.list(bea).isEmpty());
    }

    @Test void sharedSongsCarryNothingPrivate() {
        Track clean = RoomService.clean(new Track("dQw4w9WgXcQ", " ", "A", null, Double.NaN, "ytmusic", 7L, "https://i.ytimg.com/vi/x/hq.jpg"));
        assertEquals("dQw4w9WgXcQ", clean.title());
        assertEquals("https://i.ytimg.com/vi/x/hq.jpg", clean.coverUrl());
        assertNull(clean.nasPathId());
        assertEquals(0, clean.duration());
        assertNull(RoomService.clean(new Track("dQw4w9WgXcQ", "t", "A", null, 1, "ytmusic", null, "https://evil.example/ytimg.com")).coverUrl());
        assertNull(RoomService.clean(new Track("a.mp3", "t", "A", null, 1, null, 1L, "/api/music/cover?token=secret")).coverUrl());
        for (Track bad : List.of(new Track("blob:http://x", "t", null, null, 1, "local", 1L, null), new Track("a.mp3", "t", null, null, 1, "nas", null, null),
                new Track("https://evil.example/a.mp3", "t", null, null, 1, "nas", 1L, null), new Track("../../x", "t", null, null, 1, "ytmusic", 1L, null)))
            assertThrows(ResponseStatusException.class, () -> RoomService.clean(bad), bad.path());
    }

    @Test void messagesAcceptTextAndStickersOfTheSender() {
        String id = service.create(ana, new Settings("Chat", null, null, null)).id();
        service.join(ana, id);
        when(stickers.collected("custom-1", 1L)).thenReturn(true);
        service.say(ana, id, new Post("TEXT", "hola"));
        service.say(ana, id, new Post("STICKER", "custom-1"));
        service.react(ana, id, new Post("TEXT", "🔥"));
        for (Post bad : List.of(new Post("TEXT", " "), new Post("TEXT", "x".repeat(501)), new Post("STICKER", "custom-2"), new Post("HTML", "x"), new Post(null, "x")))
            assertThrows(ResponseStatusException.class, () -> service.say(ana, id, bad));
        assertThrows(ResponseStatusException.class, () -> service.react(ana, id, new Post("TEXT", "x".repeat(17))));
    }

    @Test void limitsRoomsPerPerson() {
        for (int i = 0; i < RoomService.MAX_ROOMS_PER_USER; i++) service.create(ana, new Settings("R" + i, null, null, null));
        assertThrows(ResponseStatusException.class, () -> service.create(ana, new Settings("Más", null, null, null)));
        assertDoesNotThrow(() -> service.create(bea, new Settings("De Bea", null, null, null)));
    }
}
