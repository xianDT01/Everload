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
    private final RoomRadio radio = mock(RoomRadio.class);
    private final NotificationService notifications = mock(NotificationService.class);
    private final NasPathRepository nasPaths = mock(NasPathRepository.class);
    private final TrackMetadataCacheRepository library = mock(TrackMetadataCacheRepository.class);
    private final YtMusicService ytMusic = mock(YtMusicService.class);
    private final RoomService service = service();
    private final User ana = user(1L, "ana"), bea = user(2L, "bea");

    private RoomService service() { return new RoomService(repository, users, stickers, chat, new ObjectMapper(), radio, notifications, nasPaths, library, ytMusic); }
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

    @Test void permanentRoomsSurviveARestartAndRememberTheAccountOfTheirCreator() {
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

    @Test void onlyTheCreatorOpensThePartyAndClosingItLocksThePhonesOut() {
        String id = service.create(ana, new Settings("Fiesta", "🎉", null, null)).id();
        service.join(ana, id); service.join(bea, id);
        assertThrows(ResponseStatusException.class, () -> service.party(bea, id, true));
        service.party(ana, id, true);
        String code = service.join(ana, id).party();
        assertTrue(code.length() >= 20);
        assertThrows(ResponseStatusException.class, () -> service.enterParty("guess", "Marta"));
        String token = service.enterParty(code, "Marta").token();
        NasPath music = new NasPath(); music.setId(7L);
        when(nasPaths.findAll()).thenReturn(List.of(music));
        when(library.findLibraryPage(eq(7L), eq("queen"), any())).thenReturn(new org.springframework.data.domain.SliceImpl<>(List.of(
                TrackMetadataCache.builder().nasPathId(7L).relativePath("privado/one.mp3").title("One").artist("Queen").duration(100).build())));
        List<GuestSong> found = service.partySearch(code, token, " Queen ", false);
        assertEquals("One", found.get(0).title());
        assertFalse(new ObjectMapper().valueToTree(found).toString().contains("privado"));
        assertEquals("One", service.partyAdd(code, token, found.get(0).id()).current().title());
        service.party(ana, id, false);
        assertThrows(ResponseStatusException.class, () -> service.partyView(code, token));
    }

    @Test void leavingReturnsTheSummaryOnce() {
        String id = service.create(ana, new Settings("S", null, null, null)).id();
        service.join(ana, id); service.add("ana", id, nas("a.mp3"));
        service.skip("ana", id, new Skip(service.join(ana, id).current().id(), false));
        assertEquals(1, service.leave("ana", id).songs().size());
        assertNull(service.leave("ana", id));
        assertThrows(ResponseStatusException.class, () -> service.summary("ana", id));
    }

    @Test void callsPeopleBeforeTheAppointmentAndNeverGoesSilentWithRadio() {
        long soon = System.currentTimeMillis() + 5 * 60_000;
        String id = service.create(ana, new Settings("Viernes", "🌙", false, true, null, null, true, soon, false)).id();
        verify(repository).save(any()); // It has to survive a restart although it is temporary.
        assertTrue(service.remind(bea, id));
        when(radio.pick(any(), any())).thenReturn(Optional.of(nas("elegida.mp3")));
        service.join(ana, id);
        service.tick(); service.tick();
        verify(notifications, timeout(2000).times(1)).createNotification(eq(bea), eq("ROOM"), contains("Viernes"), anyString(), eq("/modern/rooms?room=" + id));
        verify(radio, timeout(2000).times(1)).pick(eq(List.of("ana")), any());
        long limit = System.currentTimeMillis() + 2000;
        while (service.join(ana, id).current() == null && System.currentTimeMillis() < limit) Thread.onSpinWait();
        assertEquals("", service.join(ana, id).current().addedBy());
        service.change(ana, id, new Settings(null, null, null, null, null, null, null, 0L, null));
        verify(repository).deleteById(id);
    }

    @Test void limitsRoomsPerPerson() {
        for (int i = 0; i < RoomService.MAX_ROOMS_PER_USER; i++) service.create(ana, new Settings("R" + i, null, null, null));
        assertThrows(ResponseStatusException.class, () -> service.create(ana, new Settings("Más", null, null, null)));
        assertDoesNotThrow(() -> service.create(bea, new Settings("De Bea", null, null, null)));
    }

    @Test void everythingInsideNeedsToBeInside() {
        String id = service.create(ana, new Settings("Dentro", null, null, null)).id();
        List<org.junit.jupiter.api.function.Executable> actions = List.of(
                () -> service.add("bea", id, nas("a.mp3")), () -> service.vote("bea", id, "x"), () -> service.remove("bea", id, "x"),
                () -> service.skip("bea", id, new Skip("x", false)), () -> service.playback("bea", id, new Playback(true, null)),
                () -> service.length("bea", id, new Length("x", 10)), () -> service.guess("bea", id, new Guess("x", "ana")),
                () -> service.connect("bea", id), () -> service.summary("bea", id));
        for (var action : actions) assertEquals(403, assertThrows(ResponseStatusException.class, action).getStatusCode().value());
        assertEquals(404, assertThrows(ResponseStatusException.class, () -> service.join(ana, "nowhere")).getStatusCode().value());
        Settings nameless = new Settings(null, null, null, null);
        assertEquals(400, assertThrows(ResponseStatusException.class, () -> service.create(ana, nameless)).getStatusCode().value());
    }

    @Test void theQueueIsVotedPausedAndEmptied() {
        String id = service.create(ana, new Settings("Cola", null, null, null)).id();
        service.join(ana, id); service.join(bea, id);
        service.add("ana", id, nas("a.mp3")); service.add("ana", id, nas("b.mp3")); service.add("bea", id, nas("c.mp3"));
        String last = service.join(ana, id).queue().stream().filter(item -> "c.mp3".equals(item.track().path())).findFirst().orElseThrow().id();
        service.vote("ana", id, last);
        assertEquals("c.mp3", service.join(ana, id).queue().get(0).track().path());
        service.remove("bea", id, last);
        assertEquals(List.of("b.mp3"), service.join(ana, id).queue().stream().map(item -> item.track().path()).toList());
        service.playback("ana", id, new Playback(true, 10d));
        assertFalse(service.list(ana).get(0).playing());
        assertEquals("Cola", service.summary("bea", id).name());
    }

    @Test void whoeverIsRemovedLeavesAndTheOthersKeepListening() {
        String id = service.create(ana, new Settings("Fuera", null, null, null)).id();
        service.join(ana, id); service.join(bea, id);
        assertNotNull(service.connect("bea", id));
        assertNotNull(service.connect("ana", id));
        service.say(ana, id, new Post("TEXT", "hola"));
        service.kick("ana", id, "bea");
        assertThrows(ResponseStatusException.class, () -> service.summary("bea", id));
        assertEquals(List.of("ana"), service.join(ana, id).members().stream().map(Member::username).toList());
        service.delete(ana, id);
        assertTrue(service.list(ana).isEmpty());
        assertNull(service.leave("ana", id));
    }

    @Test void aDamagedRoomDoesNotPreventTheOthersFromStarting() {
        MusicRoom damaged = new MusicRoom();
        damaged.setId("broken"); damaged.setOwnerId(1L); damaged.setState("{not json");
        when(repository.findAll()).thenReturn(List.of(damaged));
        assertDoesNotThrow(service::start);
        assertTrue(service.list(ana).isEmpty());
    }

    @Test void phonesFindYoutubeSongsEvenIfOneResultIsBroken() {
        String id = service.create(ana, new Settings("Fiesta", null, null, null)).id();
        service.join(ana, id);
        service.party(ana, id, true);
        String code = service.join(ana, id).party();
        String token = service.enterParty(code, "Marta").token();
        when(ytMusic.search("queen")).thenReturn(List.of(
                com.everload.everload.dto.YtTrackDto.builder().title("Broken").build(),
                com.everload.everload.dto.YtTrackDto.builder().videoId("dQw4w9WgXcQ").title("One").artist("Queen").thumbnailUrl("not a url").build()));
        List<GuestSong> found = service.partySearch(code, token, "queen", true);
        assertEquals(List.of("One"), found.stream().map(GuestSong::title).toList());
        assertNull(found.get(0).coverUrl());
        assertThrows(ResponseStatusException.class, () -> service.partySearch(code, token, "q", true));

        service.add("ana", id, nas("a.mp3"));
        service.partyAdd(code, token, found.get(0).id());
        GuestSong queued = service.partyView(code, token).queue().get(0);
        assertTrue(queued.mine());
        service.partyVote(code, token, queued.id());
        assertTrue(service.partyView(code, token).name().endsWith("Marta"));
    }

    @Test void aFailedCallOrRadioDoesNotStopTheRoom() {
        String id = service.create(ana, new Settings("Radio", null, false, true, null, null, true, System.currentTimeMillis() + 5 * 60_000, false)).id();
        service.remind(bea, id);
        doThrow(new IllegalStateException("db")).when(notifications).createNotification(any(), any(), any(), any(), any());
        when(radio.pick(any(), any())).thenThrow(new IllegalStateException("db"));
        service.join(ana, id);
        service.tick();
        verify(notifications, timeout(2000)).createNotification(any(), any(), any(), any(), any());
        verify(radio, timeout(2000)).pick(any(), any());
        assertDoesNotThrow(service::tick);
        assertNull(service.join(ana, id).current());
    }
}
