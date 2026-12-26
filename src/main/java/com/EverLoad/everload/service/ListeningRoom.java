package com.everload.everload.service;

import com.everload.everload.dto.RoomDto.*;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.time.Instant;
import java.time.ZoneId;
import java.util.*;
import java.util.function.LongSupplier;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/**
 * Rules and live state of one room: what plays, the shared queue, who is inside and the last messages.
 * It has no threads of its own: RoomService only calls it while holding its monitor.
 */
final class ListeningRoom {
    static final int MAX_QUEUE = 200;
    static final int MAX_MESSAGES = 150;
    /** Gives everybody time to load the next song, so that all of them start it together. */
    static final long LEAD_MS = 1_200;
    static final int MAX_GUESTS = 40;
    /** Songs that one phone may have waiting at the same time. */
    static final int GUEST_SONGS = 3;
    private static final int MAX_OFFERED = 100;
    static final long NOTICE_MS = 10 * 60_000L;
    private static final long APPOINTMENT_MS = 3_600_000;
    /** People coming back after this long start a new evening. */
    private static final long NEW_SESSION_MS = 30 * 60_000L;
    private static final long GUEST_ABSENT_MS = 6 * 3_600_000L;
    private static final int MAX_PLAYED = 300;
    private static final int ECHOES_PER_SONG = 40;
    private static final int SONGS_WITH_ECHOES = 150;
    /** Songs chosen by the room itself. */
    static final String AUTO = "";
    private static final double MIN_SECONDS = 5;
    private static final double MAX_SECONDS = 12 * 3600d;

    /** Everything worth keeping after a restart. */
    record Saved(String name, String emoji, boolean open, String owner, List<Item> queue, Item current, double position,
                 boolean paused, List<Message> messages, Set<String> invited, Set<String> banned,
                 Boolean permanent, boolean turns, boolean guess, boolean radio, Map<String, Long> lastTurn,
                 Long startsAt, boolean weekly, boolean noticed, Set<String> reminders, Map<String, List<Echo>> echoes) {}

    /** Something to tell everybody besides the new state. */
    record Notice(String event, Object body) {}

    private static final class Guest {
        final String name;
        long lastSeen;
        long lastSearch;
        /** Results of the last searches. */
        final Map<String, Track> found = new LinkedHashMap<>();
        Guest(String name, long now) { this.name = name; lastSeen = now; }
    }

    private static final class Person {
        final Member member;
        long lastSeen;
        long lastReaction;
        Person(Member member, long now) { this.member = member; lastSeen = now; }
    }

    private static final class Song {
        final String id;
        Track track;
        final String addedBy;
        final long addedAt;
        final Set<String> votes = new LinkedHashSet<>();
        Song(String id, Track track, String addedBy, long addedAt) {
            this.id = id; this.track = track; this.addedBy = addedBy; this.addedAt = addedAt;
        }
        Item view() { return new Item(id, track, addedBy, addedAt, List.copyOf(votes)); }
        static Song of(Item item) {
            Song song = new Song(item.id(), item.track(), item.addedBy(), item.addedAt());
            song.votes.addAll(item.votes());
            return song;
        }
    }

    final String id;
    final Long ownerId;
    private String owner;
    private final LongSupplier clock;
    private String name;
    private String emoji;
    private boolean permanent;
    private boolean open;
    private final Map<String, Person> people = new LinkedHashMap<>();
    private final List<Song> queue = new ArrayList<>();
    private final Deque<Message> messages = new ArrayDeque<>();
    private final Set<String> invited = new HashSet<>();
    private final Set<String> banned = new HashSet<>();
    private final Set<String> skipVotes = new LinkedHashSet<>();
    private Song current;
    private boolean paused;
    /** The song stopped because nobody was left, not because somebody paused it. */
    private boolean emptied;
    private double position;
    private long startedAt;
    private long lastAdded;
    private int reactions;
    // Turns
    private boolean turns;
    private final Map<String, Long> lastTurn = new HashMap<>();
    // Who put this song on?
    private boolean guess;
    private final Map<String, String> answers = new LinkedHashMap<>();
    private final Map<String, Integer> points = new LinkedHashMap<>();
    // The room never goes silent
    private boolean radio;
    private long radioAskedAt;
    // Appointment
    private Long startsAt;
    private boolean weekly;
    private boolean noticed;
    private final Set<String> reminders = new LinkedHashSet<>();
    // Reactions of other times, by song
    private final Map<String, List<Echo>> echoes = new LinkedHashMap<>();
    // This evening
    private long since;
    private int said;
    private final List<Played> played = new ArrayList<>();
    private final Map<String, Member> attended = new LinkedHashMap<>();
    // Phones without an account
    private String party;
    private final Map<String, Guest> guests = new LinkedHashMap<>();
    private final List<Notice> notices = new ArrayList<>();
    private long emptySince;
    private long revision;

    ListeningRoom(String id, Long ownerId, String owner, LongSupplier clock) {
        this.id = id; this.ownerId = ownerId; this.owner = owner; this.clock = clock;
        emptySince = since = clock.getAsLong();
    }

    static ListeningRoom restore(String id, Long ownerId, Saved saved, LongSupplier clock) {
        ListeningRoom room = new ListeningRoom(id, ownerId, saved.owner(), clock);
        room.name = saved.name(); room.emoji = saved.emoji(); room.open = saved.open(); room.permanent = !Boolean.FALSE.equals(saved.permanent());
        saved.queue().forEach(item -> room.queue.add(Song.of(item)));
        room.current = saved.current() == null ? null : Song.of(saved.current());
        room.position = saved.position();
        room.paused = saved.paused();
        room.emptied = !saved.paused();
        room.messages.addAll(saved.messages());
        room.invited.addAll(saved.invited());
        room.banned.addAll(saved.banned());
        // Rooms saved by an older version have none of what follows.
        room.turns = saved.turns(); room.guess = saved.guess(); room.radio = saved.radio();
        room.startsAt = saved.startsAt(); room.weekly = saved.weekly(); room.noticed = saved.noticed();
        if (saved.lastTurn() != null) room.lastTurn.putAll(saved.lastTurn());
        if (saved.reminders() != null) room.reminders.addAll(saved.reminders());
        if (saved.echoes() != null) saved.echoes().forEach((song, list) -> room.echoes.put(song, new ArrayList<>(list)));
        return room;
    }

    Saved save() {
        return new Saved(name, emoji, open, owner, items(), current == null ? null : current.view(), positionNow(),
                paused, List.copyOf(messages), Set.copyOf(invited), Set.copyOf(banned),
                permanent, turns, guess, radio, Map.copyOf(lastTurn), startsAt, weekly, noticed, Set.copyOf(reminders), echoes);
    }

    // ── Who may do what ──────────────────────────────────────────────────────

    void ownerIsNow(String username) { if (!owner.equals(username)) { owner = username; changed(); } }
    boolean isOwner(String user) { return owner.equals(user); }
    boolean isInside(String user) { return people.containsKey(user); }
    /** Worth keeping in the database: an appointment has to survive a restart too. */
    boolean isKept() { return permanent || startsAt != null; }
    String name() { return name; }
    String emoji() { return emoji; }
    long revision() { return revision; }

    boolean canEnter(String user) {
        return isOwner(user) || (!banned.contains(user) && (open || invited.contains(user)));
    }

    void requireInside(String user) {
        if (!isInside(user)) throw refuse(HttpStatus.FORBIDDEN, "You are not in this room");
    }

    void requireOwner(String user) {
        if (!isOwner(user)) throw refuse(HttpStatus.FORBIDDEN, "Only the creator can do this");
    }

    // ── People ───────────────────────────────────────────────────────────────

    void enter(Member member) {
        if (!canEnter(member.username())) throw refuse(HttpStatus.FORBIDDEN, "This room is private");
        boolean wasEmpty = people.isEmpty();
        long now = clock.getAsLong();
        if (wasEmpty && now - emptySince >= NEW_SESSION_MS) { played.clear(); points.clear(); attended.clear(); said = 0; }
        if (attended.isEmpty()) since = now;
        attended.put(member.username(), member);
        people.put(member.username(), new Person(member, now));
        if (wasEmpty && emptied) { emptied = false; playFrom(position, 0); }
        changed();
    }

    boolean leave(String user) {
        if (people.remove(user) == null) return false;
        skipVotes.remove(user);
        answers.remove(user);
        if (people.isEmpty()) {
            emptySince = clock.getAsLong();
            if (!paused) { position = positionNow(); emptied = true; }
        } else if (current != null && skipVotes.size() >= skipNeeded()) {
            next(true);
        }
        changed();
        return true;
    }

    void kick(String by, String user) {
        requireOwner(by);
        if (isOwner(user)) throw refuse(HttpStatus.BAD_REQUEST, "The creator cannot be removed");
        invited.remove(user);
        banned.add(user);
        leave(user);
        changed();
    }

    /** In an open room anybody may call a friend; in a private one only its creator decides who enters. */
    void invite(String by, String user) {
        requireInside(by);
        if (!open) requireOwner(by);
        if (banned.contains(user)) { requireOwner(by); banned.remove(user); }
        invited.add(user);
        changed();
    }

    void seen(String user) {
        Person person = people.get(user);
        if (person != null) person.lastSeen = clock.getAsLong();
    }

    List<String> absentFor(long ms) {
        long limit = clock.getAsLong() - ms;
        return people.values().stream().filter(p -> p.lastSeen < limit).map(p -> p.member.username()).toList();
    }

    boolean emptyFor(long ms) { return startsAt == null && people.isEmpty() && clock.getAsLong() - emptySince >= ms; }

    // ── Room settings ────────────────────────────────────────────────────────

    void settings(Settings change) {
        if (change.name() != null) {
            String clean = change.name().strip();
            if (clean.isEmpty() || clean.length() > 40) throw refuse(HttpStatus.BAD_REQUEST, "The name needs 1 to 40 characters");
            name = clean;
        }
        if (change.emoji() != null) {
            if (change.emoji().isBlank() || change.emoji().length() > 16) throw refuse(HttpStatus.BAD_REQUEST, "Unknown emoji");
            emoji = change.emoji();
        }
        if (change.startsAt() != null) schedule(change.startsAt());
        if (change.weekly() != null) weekly = change.weekly();
        if (change.permanent() != null) permanent = change.permanent();
        if (change.open() != null) open = change.open();
        if (change.radio() != null) radio = change.radio();
        if (change.guess() != null && change.guess() != guess) { guess = change.guess(); answers.clear(); }
        if (change.turns() != null) { turns = change.turns(); sort(); }
        changed();
    }

    // ── Queue ────────────────────────────────────────────────────────────────

    void add(String user, String itemId, Track track) {
        requireInside(user);
        if (queue.size() >= MAX_QUEUE) throw refuse(HttpStatus.CONFLICT, "The queue is full");
        enqueue(user, itemId, track);
    }

    private void enqueue(String by, String itemId, Track track) {
        lastAdded = Math.max(clock.getAsLong(), lastAdded + 1); // Keeps the order of songs added at once.
        queue.add(new Song(itemId, track, by, lastAdded));
        sort();
        if (current == null) next(false);
        changed();
    }

    /** Whether the room should look for a song itself. Asks only once in a while, because it may find none. */
    boolean wantsMusic() {
        if (!radio || paused || people.isEmpty() || !queue.isEmpty()) return false;
        if (current != null && (current.track.duration() <= 0 || current.track.duration() - positionNow() > 25)) return false;
        long now = clock.getAsLong();
        if (now - radioAskedAt < 15_000) return false;
        radioAskedAt = now;
        return true;
    }

    /** Somebody may have added a song meanwhile, and people go first. */
    void addAuto(String itemId, Track track) {
        if (radio && queue.isEmpty() && !people.isEmpty()) enqueue(AUTO, itemId, track);
    }

    List<String> usernames() { return List.copyOf(people.keySet()); }

    /** So that the room does not repeat itself. */
    Set<String> recentSongs() {
        Set<String> songs = played.stream().skip(Math.max(0, played.size() - 60)).map(song -> key(song.track())).collect(Collectors.toCollection(HashSet::new));
        if (current != null) songs.add(key(current.track));
        return songs;
    }

    static String key(Track track) { return track.nasPathId() == null ? track.path() : track.nasPathId() + ":" + track.path(); }

    void vote(String user, String itemId) {
        requireInside(user);
        Song song = find(itemId);
        if (!song.votes.remove(user)) song.votes.add(user);
        sort();
        changed();
    }

    void remove(String user, String itemId) {
        requireInside(user);
        Song song = find(itemId);
        if (!song.addedBy.equals(user)) requireOwner(user);
        queue.remove(song);
        changed();
    }

    // ── Playback ─────────────────────────────────────────────────────────────

    /** The creator skips at once; everybody else votes. A song that does not load only counts as a vote. */
    void skip(String user, Skip request) {
        requireInside(user);
        if (current == null || !current.id.equals(request.itemId())) return; // Already changed.
        if (isOwner(user) && !request.failed()) {
            next(true);
        } else {
            // A failed song always counts; otherwise asking twice takes the vote back.
            if (request.failed() || !skipVotes.remove(user)) skipVotes.add(user);
            if (skipVotes.size() >= skipNeeded()) next(true);
        }
        changed();
    }

    /** Without its creator inside, anybody can start or stop the music: otherwise it could stay paused forever. */
    void playback(String user, Playback change) {
        requireInside(user);
        if (isInside(owner)) requireOwner(user);
        if (current == null) return;
        double at = change.position() == null || !Double.isFinite(change.position()) ? positionNow() : Math.max(0, change.position());
        if (current.track.duration() > 0) at = Math.min(at, current.track.duration());
        if (change.paused() != null) paused = change.paused();
        if (paused) position = at; else playFrom(at, 0);
        changed();
    }

    /** Players know the real length; the catalogue sometimes does not. */
    void length(String user, Length report) {
        requireInside(user);
        if (current == null || !current.id.equals(report.itemId())) return;
        double known = current.track.duration();
        double seconds = report.seconds();
        if (!Double.isFinite(seconds) || seconds < MIN_SECONDS || seconds > MAX_SECONDS || Math.abs(seconds - known) < 1) return;
        if (known > 0 && Math.abs(seconds - known) > 10 + known * 0.15) return;
        Track t = current.track;
        current.track = new Track(t.path(), t.title(), t.artist(), t.album(), seconds, t.source(), t.nasPathId(), t.coverUrl());
        changed();
    }

    /** Moves on when the song is over. Returns whether something changed. */
    boolean tick() {
        if (current == null || paused || people.isEmpty() || current.track.duration() <= 0) return false;
        if (positionNow() < current.track.duration() + 0.3) return false;
        next(false);
        changed();
        return true;
    }

    double positionNow() {
        return paused || emptied || current == null ? position : Math.max(0, (clock.getAsLong() - startedAt) / 1000d);
    }

    private void next(boolean skipped) {
        if (current != null) finish(skipped);
        skipVotes.clear();
        answers.clear();
        reactions = 0;
        current = queue.isEmpty() ? null : queue.remove(0);
        paused = false;
        playFrom(0, LEAD_MS);
        if (current == null) return;
        if (!current.addedBy.equals(AUTO)) lastTurn.put(current.addedBy, lastTurn.values().stream().mapToLong(turn -> turn).max().orElse(0) + 1);
        sort();
        notices.add(new Notice("echoes", echoes()));
    }

    private void finish(boolean skipped) {
        reveal();
        played.add(asPlayed(skipped));
        if (played.size() > MAX_PLAYED) played.remove(0);
    }

    private Played asPlayed(boolean skipped) {
        return new Played(current.track, current.addedBy, current.votes.size(), reactions, skipped, clock.getAsLong());
    }

    private void playFrom(double seconds, long lead) {
        position = seconds;
        startedAt = clock.getAsLong() + lead - Math.round(seconds * 1000);
    }

    private int skipNeeded() { return Math.max(1, (people.size() + 1) / 2); }

    /** Votes decide; what the room chose itself waits for the people. With turns, votes only order each person's songs. */
    private void sort() {
        queue.sort(Comparator.comparingInt((Song song) -> -song.votes.size())
                .thenComparing(song -> song.addedBy.equals(AUTO)).thenComparingLong(song -> song.addedAt));
        if (!turns) return;
        Map<String, Deque<Song>> waiting = new LinkedHashMap<>();
        Map<String, Long> arrival = new HashMap<>();
        for (Song song : queue) {
            waiting.computeIfAbsent(song.addedBy, by -> new ArrayDeque<>()).add(song);
            arrival.merge(song.addedBy, song.addedAt, Math::min);
        }
        Map<String, Long> last = new HashMap<>(lastTurn);
        last.put(AUTO, Long.MAX_VALUE);
        long turn = last.values().stream().filter(value -> value < Long.MAX_VALUE).mapToLong(value -> value).max().orElse(0);
        queue.clear();
        while (!waiting.isEmpty()) {
            // Whoever has waited longest since their last song.
            String who = Collections.min(waiting.keySet(), Comparator.comparingLong((String by) -> last.getOrDefault(by, 0L)).thenComparingLong(arrival::get));
            queue.add(waiting.get(who).poll());
            if (waiting.get(who).isEmpty()) waiting.remove(who);
            if (!who.equals(AUTO)) last.put(who, ++turn);
        }
    }

    private Song find(String itemId) {
        return queue.stream().filter(song -> song.id.equals(itemId)).findFirst()
                .orElseThrow(() -> refuse(HttpStatus.NOT_FOUND, "That song is no longer in the queue"));
    }

    // ── Who put this song on? ────────────────────────────────────────────────

    void guess(String user, Guess answer) {
        requireInside(user);
        if (!guess || current == null || !current.id.equals(answer.itemId())) return; // Too late.
        if (current.addedBy.equals(user)) throw refuse(HttpStatus.CONFLICT, "You already know");
        if (answer.username() == null || answer.username().equals(user) || !suspects().contains(answer.username())) {
            throw refuse(HttpStatus.BAD_REQUEST, "Unknown person");
        }
        answers.put(user, answer.username());
        changed();
    }

    /** Also names those who left with songs waiting, or their absence would give the answer away. */
    private List<String> suspects() {
        Stream<String> adders = Stream.concat(Stream.ofNullable(current), queue.stream()).map(song -> song.addedBy).filter(by -> !by.equals(AUTO));
        return Stream.concat(people.keySet().stream(), adders).distinct().sorted(String.CASE_INSENSITIVE_ORDER).toList();
    }

    /** A point for each right answer; if nobody finds out, it goes to whoever added the song. */
    private void reveal() {
        if (!guess || answers.isEmpty() || current.addedBy.equals(AUTO)) return;
        List<String> winners = answers.entrySet().stream().filter(answer -> answer.getValue().equals(current.addedBy)).map(Map.Entry::getKey).toList();
        if (winners.isEmpty()) winners = List.of(current.addedBy);
        winners.forEach(user -> points.merge(user, 1, Integer::sum));
        notices.add(new Notice("reveal", new Reveal(current.id, current.track.title(), current.addedBy, new LinkedHashMap<>(answers), winners)));
    }

    // ── Appointment ──────────────────────────────────────────────────────────

    private void schedule(long at) {
        if (at == 0) { startsAt = null; reminders.clear(); return; }
        long now = clock.getAsLong();
        if (startsAt != null && startsAt == at) return;
        if (at <= now || at > now + 366L * 24 * 3_600_000) throw refuse(HttpStatus.BAD_REQUEST, "The date must be within the next year");
        startsAt = at;
        noticed = false;
    }

    Long startsAt() { return startsAt; }

    boolean remind(String user) {
        if (!canEnter(user)) throw refuse(HttpStatus.FORBIDDEN, "This room is private");
        if (startsAt == null) throw refuse(HttpStatus.CONFLICT, "This room has no appointment");
        boolean on = reminders.add(user);
        if (!on) reminders.remove(user);
        changed();
        return on;
    }

    /** People to call, ten minutes before; only once for each appointment. */
    List<String> peopleToCall() {
        if (startsAt == null) return List.of();
        long now = clock.getAsLong();
        if (now >= startsAt + APPOINTMENT_MS) {
            startsAt = weekly ? nextWeek(startsAt, now) : null;
            noticed = false;
            changed();
            return List.of();
        }
        if (noticed || now < startsAt - NOTICE_MS) return List.of();
        noticed = true;
        changed();
        return Stream.of(Stream.of(owner), invited.stream(), reminders.stream()).flatMap(names -> names)
                .distinct().filter(user -> canEnter(user) && !isInside(user)).toList();
    }

    /** Same time of day, also when the clocks change. */
    private static long nextWeek(long at, long now) {
        var date = Instant.ofEpochMilli(at).atZone(ZoneId.systemDefault());
        do date = date.plusWeeks(1); while (date.toInstant().toEpochMilli() <= now);
        return date.toInstant().toEpochMilli();
    }

    // ── Party ────────────────────────────────────────────────────────────────

    String party() { return party; }

    void party(String code) {
        party = code;
        guests.clear();
        changed();
    }

    GuestPass welcome(String token, String wanted) {
        String clean = wanted == null ? "" : wanted.replaceAll("[\\p{Cntrl}\\p{Cf}]", "").strip();
        if (clean.isEmpty() || clean.length() > 20) throw refuse(HttpStatus.BAD_REQUEST, "The name needs 1 to 20 characters");
        long now = clock.getAsLong();
        guests.values().removeIf(guest -> now - guest.lastSeen > GUEST_ABSENT_MS);
        if (guests.size() >= MAX_GUESTS) throw refuse(HttpStatus.CONFLICT, "The party is full");
        // The mark keeps a guest from passing as somebody with an account.
        String shown = "📱 " + clean;
        for (int number = 2; nameTaken(shown); number++) shown = "📱 " + clean + " " + number;
        guests.put(token, new Guest(shown, now));
        return new GuestPass(token, shown);
    }

    private boolean nameTaken(String name) { return guests.values().stream().anyMatch(guest -> guest.name.equalsIgnoreCase(name)); }

    private Guest guest(String token) {
        Guest guest = token == null ? null : guests.get(token);
        if (guest == null) throw refuse(HttpStatus.FORBIDDEN, "Enter the party again");
        guest.lastSeen = clock.getAsLong();
        return guest;
    }

    void searching(String token) {
        Guest guest = guest(token);
        if (guest.lastSeen - guest.lastSearch < 700) throw refuse(HttpStatus.TOO_MANY_REQUESTS, "Too fast");
        guest.lastSearch = guest.lastSeen;
    }

    /** A phone can only add what the server itself offered it. */
    void offer(String token, Map<String, Track> found) {
        Map<String, Track> offered = guest(token).found;
        offered.putAll(found);
        while (offered.size() > MAX_OFFERED) offered.remove(offered.keySet().iterator().next());
    }

    void addAsGuest(String token, String itemId, String offered) {
        Guest guest = guest(token);
        Track track = guest.found.get(offered);
        if (track == null) throw refuse(HttpStatus.NOT_FOUND, "Search again");
        if (songsOf(guest) >= GUEST_SONGS || queue.size() >= MAX_QUEUE) throw refuse(HttpStatus.CONFLICT, "Wait until one of your songs plays");
        enqueue(guest.name, itemId, track);
    }

    void voteAsGuest(String token, String itemId) {
        Guest guest = guest(token);
        Song song = find(itemId);
        if (!song.votes.remove(guest.name)) song.votes.add(guest.name);
        sort();
        changed();
    }

    private long songsOf(Guest guest) { return queue.stream().filter(song -> song.addedBy.equals(guest.name)).count(); }

    GuestView viewFor(String token) {
        Guest guest = guest(token);
        return new GuestView(name, emoji, guest.name, current == null ? null : forGuest(current, guest),
                queue.stream().limit(50).map(song -> forGuest(song, guest)).toList(), (int) Math.max(0, GUEST_SONGS - songsOf(guest)));
    }

    private GuestSong forGuest(Song song, Guest guest) {
        return new GuestSong(song.id, song.track.title(), song.track.artist(), song.track.coverUrl(), song.votes.size(),
                song.votes.contains(guest.name), song.addedBy.equals(guest.name));
    }

    // ── Chat ─────────────────────────────────────────────────────────────────

    Message say(String user, String messageId, String type, String content) {
        requireInside(user);
        Message message = new Message(messageId, user, people.get(user).member.avatarUrl(), type, content, clock.getAsLong());
        messages.addLast(message);
        while (messages.size() > MAX_MESSAGES) messages.removeFirst();
        said++;
        revision++;
        return message;
    }

    /** Returns false for the excess of somebody who keeps the button pressed. */
    boolean react(String user, String type, String content) {
        requireInside(user);
        Person person = people.get(user);
        long now = clock.getAsLong();
        if (now - person.lastReaction < 150) return false;
        person.lastReaction = now;
        if (current != null && !paused) {
            reactions++;
            String song = key(current.track);
            List<Echo> list = echoes.remove(song); // The songs of today are the last to be forgotten.
            if (list == null) list = new ArrayList<>();
            list.add(new Echo(Math.round(positionNow() * 10) / 10d, user, type, content));
            if (list.size() > ECHOES_PER_SONG) list.remove(0);
            echoes.put(song, list);
            if (echoes.size() > SONGS_WITH_ECHOES) echoes.remove(echoes.keySet().iterator().next());
            revision++;
        }
        return true;
    }

    Echoes echoes() {
        return current == null ? new Echoes(null, List.of()) : new Echoes(current.id, List.copyOf(echoes.getOrDefault(key(current.track), List.of())));
    }

    /** What has to be told since the last time. */
    List<Notice> notices() {
        List<Notice> pending = List.copyOf(notices);
        notices.clear();
        return pending;
    }

    Summary summary() {
        List<Played> songs = new ArrayList<>(played);
        if (current != null && positionNow() > 30) songs.add(asPlayed(false));
        return new Summary(name, emoji, since, clock.getAsLong(), songs, List.copyOf(attended.values()), new LinkedHashMap<>(points), said);
    }

    List<Message> messages() { return List.copyOf(messages); }

    // ── Views ────────────────────────────────────────────────────────────────

    View view() { return view(null); }

    /** While people guess, everybody receives a different view: each one only knows about their own songs. */
    boolean isGuessing() { return guess; }

    View view(String viewer) {
        return new View(id, name, emoji, permanent, open, owner, current == null ? null : seenBy(viewer, current), paused || emptied,
                positionNow(), startedAt, clock.getAsLong(), queue.stream().map(song -> seenBy(viewer, song)).toList(), members(),
                List.copyOf(skipVotes), skipNeeded(), revision, turns, guess, radio, startsAt, weekly, party,
                guess ? new Game(suspects(), answers.size(), viewer == null ? null : answers.get(viewer), new LinkedHashMap<>(points)) : null);
    }

    private Item seenBy(String viewer, Song song) {
        Item item = song.view();
        boolean secret = guess && viewer != null && !song.addedBy.equals(viewer) && !song.addedBy.equals(AUTO);
        return secret ? new Item(item.id(), item.track(), null, item.addedAt(), item.votes()) : item;
    }

    Card card(String viewer) {
        return new Card(id, name, emoji, permanent, open, owner, current == null ? null : current.track,
                current != null && !paused && !emptied, queue.size(), members(), startsAt, weekly, reminders.contains(viewer));
    }

    private List<Item> items() { return queue.stream().map(Song::view).toList(); }
    private List<Member> members() { return people.values().stream().map(p -> p.member).toList(); }
    private void changed() { revision++; }

    static ResponseStatusException refuse(HttpStatus status, String reason) { return new ResponseStatusException(status, reason); }
}
