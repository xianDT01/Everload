package com.everload.everload.service;

import com.everload.everload.dto.RoomDto.*;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.concurrent.atomic.AtomicLong;

import static org.junit.jupiter.api.Assertions.*;

class ListeningRoomTest {
    private final AtomicLong now = new AtomicLong(1_000_000);
    private ListeningRoom room;

    @BeforeEach void open() {
        room = new ListeningRoom("room", 1L, "ana", now::get);
        room.settings(new Settings("La sala", "🎧", true, true));
        for (String user : List.of("ana", "bea", "carlos", "dani")) room.enter(new Member(user, null));
    }

    private static Track song(String title, double seconds) { return new Track(title + ".mp3", title, "Artist", null, seconds, "nas", 1L, null); }
    private void add(String user, String title) { room.add(user, title, song(title, 100)); }
    private List<String> queue() { return room.view().queue().stream().map(Item::id).toList(); }
    private void after(double seconds) { now.addAndGet((long) (seconds * 1000)); }

    @Test void theFirstSongStartsForEverybodyAndTheNextOneFollowsWhenItEnds() {
        add("bea", "one"); add("ana", "two");
        assertEquals("one", room.view().current().id());
        assertEquals("bea", room.view().current().addedBy());
        assertEquals(now.get() + ListeningRoom.LEAD_MS, room.view().startedAt());
        after(60);
        assertFalse(room.tick());
        assertEquals(58.8, room.positionNow(), 0.01);
        after(42);
        assertTrue(room.tick());
        assertEquals("two", room.view().current().id());
        assertEquals(0, room.positionNow());
        after(102); room.tick();
        assertNull(room.view().current());
    }

    @Test void votesOrderTheQueueAndCanBeTakenBack() {
        for (String title : List.of("playing", "a", "b", "c")) add("ana", title);
        room.vote("bea", "c"); room.vote("carlos", "c"); room.vote("bea", "b");
        assertEquals(List.of("c", "b", "a"), queue());
        room.vote("bea", "c"); room.vote("carlos", "c");
        assertEquals(List.of("b", "a", "c"), queue());
    }

    @Test void skippingNeedsHalfOfThePeopleExceptForTheCreator() {
        for (String title : List.of("one", "two", "three")) add("ana", title);
        room.skip("bea", new Skip("one", false));
        assertEquals("one", room.view().current().id());
        assertEquals(2, room.view().skipNeeded());
        room.skip("bea", new Skip("one", false)); // Changes their mind.
        room.skip("carlos", new Skip("one", false));
        assertEquals("one", room.view().current().id());
        room.skip("dani", new Skip("one", false));
        assertEquals("two", room.view().current().id());
        assertTrue(room.view().skipVotes().isEmpty());
        room.skip("dani", new Skip("one", false)); // A late click must not touch the new song.
        assertTrue(room.view().skipVotes().isEmpty());
        room.skip("ana", new Skip("two", true)); // It only failed for the creator.
        assertEquals("two", room.view().current().id());
        room.skip("ana", new Skip("two", false));
        assertEquals("three", room.view().current().id());
    }

    @Test void somebodyLeavingCanCompleteTheVote() {
        add("ana", "one"); add("ana", "two");
        room.skip("bea", new Skip("one", false));
        room.leave("carlos"); room.leave("dani");
        assertEquals("two", room.view().current().id());
    }

    @Test void onlyTheCreatorControlsTheMusicWhilePresent() {
        add("bea", "one"); after(31.2);
        assertThrows(ResponseStatusException.class, () -> room.playback("bea", new Playback(true, null)));
        room.playback("ana", new Playback(true, null));
        after(500);
        assertFalse(room.tick());
        assertEquals(30, room.view().position(), 0.01);
        room.playback("ana", new Playback(false, null)); after(5);
        assertEquals(35, room.positionNow(), 0.01);
        room.playback("ana", new Playback(null, 80d)); after(1);
        assertEquals(81, room.positionNow(), 0.01);
        room.playback("ana", new Playback(true, null)); room.leave("ana");
        room.playback("bea", new Playback(false, null));
        assertFalse(room.view().paused());
    }

    @Test void eachOneRemovesOnlyTheirOwnSongs() {
        for (String title : List.of("playing", "a", "b")) add("bea", title);
        assertThrows(ResponseStatusException.class, () -> room.remove("carlos", "a"));
        room.remove("bea", "a"); room.remove("ana", "b");
        assertTrue(queue().isEmpty());
    }

    @Test void theMusicWaitsWhileNobodyIsInside() {
        add("ana", "one"); after(21.2);
        for (String user : List.of("ana", "bea", "carlos", "dani")) room.leave(user);
        after(3600);
        assertFalse(room.tick());
        assertTrue(room.emptyFor(60_000));
        room.enter(new Member("bea", null));
        assertEquals(20, room.positionNow(), 0.01);
        assertFalse(room.view().paused());
    }

    @Test void privateRoomsAndKickedPeople() {
        room.kick("ana", "bea");
        assertFalse(room.isInside("bea"));
        assertThrows(ResponseStatusException.class, () -> room.enter(new Member("bea", null)));
        assertThrows(ResponseStatusException.class, () -> room.invite("carlos", "bea"));
        room.invite("ana", "bea"); room.enter(new Member("bea", null));
        room.settings(new Settings(null, null, null, false));
        assertFalse(room.canEnter("eva"));
        assertThrows(ResponseStatusException.class, () -> room.invite("carlos", "eva"));
        room.invite("ana", "eva");
        assertTrue(room.canEnter("eva"));
        assertThrows(ResponseStatusException.class, () -> room.kick("bea", "carlos"));
        assertThrows(ResponseStatusException.class, () -> room.kick("ana", "ana"));
    }

    @Test void playersCompleteAMissingLengthButCannotCutASong() {
        room.add("ana", "x", song("x", 0));
        after(5000);
        assertFalse(room.tick());
        room.length("bea", new Length("x", 200));
        assertEquals(200, room.view().current().track().duration());
        room.length("bea", new Length("x", 20));
        assertEquals(200, room.view().current().track().duration());
        room.length("bea", new Length("x", 203));
        assertEquals(203, room.view().current().track().duration());
    }

    @Test void restoresEverythingExceptThePeople() {
        for (String title : List.of("one", "two")) add("bea", title);
        room.vote("ana", "two"); room.say("ana", "m", "TEXT", "hola"); after(11.2);
        ListeningRoom.Saved saved = room.save();
        after(9999);
        ListeningRoom restored = ListeningRoom.restore("room", 1L, saved, now::get);
        assertTrue(restored.view().members().isEmpty());
        assertEquals(List.of("ana"), restored.view().queue().get(0).votes());
        assertEquals("hola", restored.messages().get(0).content());
        restored.enter(new Member("bea", null));
        assertEquals(10, restored.positionNow(), 0.01);
        assertTrue(restored.isOwner("ana"));
    }

    @Test void outsidersCannotTakePart() {
        assertThrows(ResponseStatusException.class, () -> add("eva", "one"));
        assertThrows(ResponseStatusException.class, () -> room.say("eva", "m", "TEXT", "hola"));
        assertThrows(ResponseStatusException.class, () -> room.react("eva"));
        assertTrue(room.react("bea"));
        assertFalse(room.react("bea"));
    }

    @Test void noticesWhoIsGone() {
        after(10); room.seen("ana"); after(15);
        assertEquals(List.of("bea", "carlos", "dani"), room.absentFor(20_000));
    }
}
