package com.everload.everload.service;

import com.everload.everload.dto.RoomDto.*;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Map;
import java.util.Set;
import java.time.Instant;
import java.time.ZoneId;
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
        assertThrows(ResponseStatusException.class, () -> room.react("eva", "TEXT", "🔥"));
        assertTrue(room.react("bea", "TEXT", "🔥"));
        assertFalse(room.react("bea", "TEXT", "🔥"));
    }

    private static Settings with(Boolean turns, Boolean guess, Boolean radio, Long startsAt, Boolean weekly) {
        return new Settings(null, null, null, null, turns, guess, radio, startsAt, weekly);
    }
    private <T> T notice(String event, Class<T> type) {
        return room.notices().stream().filter(notice -> notice.event().equals(event)).map(notice -> type.cast(notice.body())).findFirst().orElse(null);
    }

    @Test void turnsAlternateBetweenPeopleWhateverEachOneAdds() {
        room.settings(with(true, null, null, null, null));
        for (String title : List.of("a1", "a2", "a3")) add("ana", title);
        add("bea", "b1"); add("carlos", "c1"); add("bea", "b2");
        // a1 is playing, so Ana goes after those who have not had a turn.
        assertEquals(List.of("b1", "c1", "a2", "b2", "a3"), queue());
        room.vote("dani", "a3"); // Votes only order one's own songs.
        assertEquals(List.of("b1", "c1", "a3", "b2", "a2"), queue());
        room.skip("ana", new Skip("a1", false));
        add("bea", "b3");
        assertEquals(List.of("c1", "a3", "b2", "a2", "b3"), queue());
        room.settings(with(false, null, null, null, null));
        assertEquals(List.of("a3", "a2", "c1", "b2", "b3"), queue());
    }

    @Test void guessingKeepsTheSecretUntilTheSongEnds() {
        room.settings(with(null, true, null, null, null));
        add("bea", "one"); add("carlos", "two");
        assertNull(room.view("ana").current().addedBy());
        assertEquals("bea", room.view("bea").current().addedBy());
        assertNull(room.view("bea").queue().get(0).addedBy());
        assertThrows(ResponseStatusException.class, () -> room.guess("bea", new Guess("one", "ana")));
        assertThrows(ResponseStatusException.class, () -> room.guess("ana", new Guess("one", "nobody")));
        room.guess("ana", new Guess("one", "carlos")); room.guess("ana", new Guess("one", "bea")); // Changes their mind.
        room.guess("dani", new Guess("one", "carlos"));
        assertEquals("bea", room.view("ana").game().mine());
        assertNull(room.view("carlos").game().mine());
        assertEquals(2, room.view("carlos").game().answers());
        room.notices(); after(102); room.tick();
        Reveal reveal = notice("reveal", Reveal.class);
        assertEquals("bea", reveal.addedBy());
        assertEquals(List.of("ana"), reveal.winners());
        room.guess("ana", new Guess("one", "bea")); // Too late: it already changed.
        room.guess("ana", new Guess("two", "dani"));
        room.skip("ana", new Skip("two", false));
        assertEquals(Map.of("ana", 1, "carlos", 1), room.view("ana").game().points()); // Nobody found Carlos out.
    }

    @Test void whoLeftIsStillASuspectAndAnswersOfThoseGoneDoNotCount() {
        room.settings(with(null, true, null, null, null));
        add("bea", "one");
        room.leave("bea");
        assertTrue(room.view("ana").game().suspects().contains("bea"));
        room.guess("carlos", new Guess("one", "bea")); room.leave("carlos");
        assertEquals(0, room.view("ana").game().answers());
    }

    @Test void theRoomChoosesASongOnlyWhenPeopleDoNot() {
        assertFalse(room.wantsMusic());
        room.settings(with(null, null, true, null, null));
        assertTrue(room.wantsMusic());
        assertFalse(room.wantsMusic()); // Just asked.
        room.addAuto("auto", song("auto", 100));
        assertEquals("auto", room.view().current().id());
        after(50); assertFalse(room.wantsMusic());
        after(30); assertTrue(room.wantsMusic());
        add("ana", "mine");
        room.addAuto("late", song("late", 100)); // Ana was faster.
        assertEquals(List.of("mine"), queue());
        assertEquals(Set.of("1:auto.mp3"), room.recentSongs());
        room.settings(with(true, null, null, null, null));
        room.skip("ana", new Skip("auto", false));
        assertTrue(room.recentSongs().contains("1:auto.mp3"));
    }

    @Test void reactionsComeBackInTheSameSecondTheNextTime() {
        add("ana", "one"); after(31.2);
        room.react("bea", "TEXT", "🔥");
        assertEquals(List.of(new Echo(30, "bea", "TEXT", "🔥")), room.echoes().list());
        after(80); room.tick(); room.notices();
        room.add("ana", "again", song("one", 100));
        Echoes echoes = notice("echoes", Echoes.class);
        assertEquals("again", echoes.itemId());
        assertEquals(30, echoes.list().get(0).second());
        ListeningRoom restored = ListeningRoom.restore("room", 1L, room.save(), now::get);
        assertEquals(1, restored.echoes().list().size());
        for (int i = 0; i < 60; i++) { after(1); room.react("bea", "TEXT", "🔥"); }
        assertEquals(40, room.echoes().list().size());
    }

    @Test void theSummaryTellsTheEveningAndStartsAgainAnotherDay() {
        add("bea", "one"); add("ana", "two"); room.vote("carlos", "two"); room.react("bea", "TEXT", "🔥"); room.say("ana", "m", "TEXT", "hola");
        after(102); room.tick();
        room.skip("ana", new Skip("two", false));
        Summary summary = room.summary();
        assertEquals(List.of("one", "two"), summary.songs().stream().map(played -> played.track().title()).toList());
        assertEquals(1, summary.songs().get(0).reactions());
        assertEquals(1, summary.songs().get(1).votes());
        assertTrue(summary.songs().get(1).skipped());
        assertEquals(4, summary.people().size());
        assertEquals(1, summary.messages());
        for (String user : List.of("ana", "bea", "carlos", "dani")) room.leave(user);
        after(60); room.enter(new Member("ana", null));
        assertEquals(2, room.summary().songs().size());
        room.leave("ana"); after(3600); room.enter(new Member("ana", null));
        assertTrue(room.summary().songs().isEmpty());
        assertEquals(1, room.summary().people().size());
        assertEquals(now.get(), room.summary().since());
    }

    @Test void anAppointmentCallsOnceAndRepeatsAtTheSameTimeOfTheClock() {
        now.set(Instant.parse("2026-10-20T10:00:00Z").toEpochMilli()); // The clocks change before the next Friday.
        long friday = Instant.parse("2026-10-23T20:00:00Z").toEpochMilli();
        assertThrows(ResponseStatusException.class, () -> room.settings(with(null, null, null, now.get() - 1, null)));
        assertThrows(ResponseStatusException.class, () -> room.remind("eva"));
        room.settings(with(null, null, null, friday, true));
        for (String user : List.of("ana", "bea", "carlos", "dani")) room.leave(user);
        room.settings(new Settings(null, null, false, null));
        assertTrue(room.isKept());
        now.set(friday - 11 * 60_000);
        assertFalse(room.emptyFor(60_000)); // Nobody is inside yet, but it must not disappear.
        assertTrue(room.remind("eva")); assertTrue(room.remind("fran")); assertFalse(room.remind("fran"));
        assertTrue(room.card("eva").reminded());
        room.enter(new Member("ana", null));
        room.invite("ana", "gema");
        assertTrue(room.peopleToCall().isEmpty());
        now.set(friday - 9 * 60_000);
        assertEquals(List.of("gema", "eva"), room.peopleToCall()); // Ana is already here.
        assertTrue(room.peopleToCall().isEmpty());
        now.set(friday + 3_600_000); room.peopleToCall();
        var zone = ZoneId.systemDefault();
        assertEquals(Instant.ofEpochMilli(friday).atZone(zone).plusWeeks(1).toInstant().toEpochMilli(), room.startsAt());
        room.settings(with(null, null, null, 0L, null));
        assertNull(room.startsAt());
        assertFalse(room.isKept());
    }

    @Test void guestsOnlyAddWhatTheServerOfferedAndAFewAtATime() {
        add("ana", "playing");
        room.party("code");
        assertThrows(ResponseStatusException.class, () -> room.welcome("x", "  "));
        assertEquals("📱 Marta", room.welcome("t1", " Marta ").name());
        assertEquals("📱 Marta 2", room.welcome("t2", "marta").name().replace("marta", "Marta"));
        assertThrows(ResponseStatusException.class, () -> room.viewFor("other"));
        room.offer("t1", Map.of("a", song("a", 100), "b", song("b", 100)));
        assertThrows(ResponseStatusException.class, () -> room.addAsGuest("t1", "i", "secret.mp3"));
        assertThrows(ResponseStatusException.class, () -> room.addAsGuest("t2", "i", "a")); // Offered to somebody else.
        room.addAsGuest("t1", "g1", "a"); room.addAsGuest("t1", "g2", "b"); room.addAsGuest("t1", "g3", "b");
        assertThrows(ResponseStatusException.class, () -> room.addAsGuest("t1", "g4", "b"));
        assertEquals(0, room.viewFor("t1").left());
        room.voteAsGuest("t2", "g3");
        assertEquals("g3", queue().get(0));
        assertTrue(room.viewFor("t2").queue().get(0).voted());
        assertEquals("📱 Marta", room.view().queue().get(0).addedBy());
        after(1); room.searching("t1");
        assertThrows(ResponseStatusException.class, () -> room.searching("t1"));
        room.party(null);
        assertThrows(ResponseStatusException.class, () -> room.viewFor("t1"));
    }

    @Test void noticesWhoIsGone() {
        after(10); room.seen("ana"); after(15);
        assertEquals(List.of("bea", "carlos", "dani"), room.absentFor(20_000));
    }
}
