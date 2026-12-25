package com.everload.everload.service;

import com.everload.everload.dto.RoomDto.*;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.util.*;
import java.util.function.LongSupplier;

/**
 * Rules and live state of one room: what plays, the shared queue, who is inside and the last messages.
 * It has no threads of its own: RoomService only calls it while holding its monitor.
 */
final class ListeningRoom {
    static final int MAX_QUEUE = 200;
    static final int MAX_MESSAGES = 150;
    /** Gives everybody time to load the next song, so that all of them start it together. */
    static final long LEAD_MS = 1_200;
    private static final double MIN_SECONDS = 5;
    private static final double MAX_SECONDS = 12 * 3600d;

    /** Everything worth keeping after a restart. */
    record Saved(String name, String emoji, boolean open, String owner, List<Item> queue, Item current, double position,
                 boolean paused, List<Message> messages, Set<String> invited, Set<String> banned) {}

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
    private long emptySince;
    private long revision;

    ListeningRoom(String id, Long ownerId, String owner, LongSupplier clock) {
        this.id = id; this.ownerId = ownerId; this.owner = owner; this.clock = clock;
        emptySince = clock.getAsLong();
    }

    static ListeningRoom restore(String id, Long ownerId, Saved saved, LongSupplier clock) {
        ListeningRoom room = new ListeningRoom(id, ownerId, saved.owner(), clock);
        room.name = saved.name(); room.emoji = saved.emoji(); room.open = saved.open(); room.permanent = true;
        saved.queue().forEach(item -> room.queue.add(Song.of(item)));
        room.current = saved.current() == null ? null : Song.of(saved.current());
        room.position = saved.position();
        room.paused = saved.paused();
        room.emptied = !saved.paused();
        room.messages.addAll(saved.messages());
        room.invited.addAll(saved.invited());
        room.banned.addAll(saved.banned());
        return room;
    }

    Saved save() {
        return new Saved(name, emoji, open, owner, items(), current == null ? null : current.view(), positionNow(),
                paused, List.copyOf(messages), Set.copyOf(invited), Set.copyOf(banned));
    }

    // ── Who may do what ──────────────────────────────────────────────────────

    void ownerIsNow(String username) { if (!owner.equals(username)) { owner = username; changed(); } }
    boolean isOwner(String user) { return owner.equals(user); }
    boolean isInside(String user) { return people.containsKey(user); }
    boolean isPermanent() { return permanent; }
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
        people.put(member.username(), new Person(member, clock.getAsLong()));
        if (wasEmpty && emptied) { emptied = false; playFrom(position, 0); }
        changed();
    }

    boolean leave(String user) {
        if (people.remove(user) == null) return false;
        skipVotes.remove(user);
        if (people.isEmpty()) {
            emptySince = clock.getAsLong();
            if (!paused) { position = positionNow(); emptied = true; }
        } else if (skipVotes.size() >= skipNeeded()) {
            next();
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

    boolean emptyFor(long ms) { return people.isEmpty() && clock.getAsLong() - emptySince >= ms; }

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
        if (change.permanent() != null) permanent = change.permanent();
        if (change.open() != null) open = change.open();
        changed();
    }

    // ── Queue ────────────────────────────────────────────────────────────────

    void add(String user, String itemId, Track track) {
        requireInside(user);
        if (queue.size() >= MAX_QUEUE) throw refuse(HttpStatus.CONFLICT, "The queue is full");
        lastAdded = Math.max(clock.getAsLong(), lastAdded + 1); // Keeps the order of songs added at once.
        queue.add(new Song(itemId, track, user, lastAdded));
        if (current == null) next();
        changed();
    }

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
            next();
        } else {
            if (request.failed()) skipVotes.add(user);
            else if (!skipVotes.remove(user)) skipVotes.add(user);
            if (skipVotes.size() >= skipNeeded()) next();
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
        next();
        changed();
        return true;
    }

    double positionNow() {
        return paused || emptied || current == null ? position : Math.max(0, (clock.getAsLong() - startedAt) / 1000d);
    }

    private void next() {
        skipVotes.clear();
        current = queue.isEmpty() ? null : queue.remove(0);
        paused = false;
        playFrom(0, LEAD_MS);
    }

    private void playFrom(double seconds, long lead) {
        position = seconds;
        startedAt = clock.getAsLong() + lead - Math.round(seconds * 1000);
    }

    private int skipNeeded() { return Math.max(1, (people.size() + 1) / 2); }

    private void sort() {
        queue.sort(Comparator.comparingInt((Song song) -> -song.votes.size()).thenComparingLong(song -> song.addedAt));
    }

    private Song find(String itemId) {
        return queue.stream().filter(song -> song.id.equals(itemId)).findFirst()
                .orElseThrow(() -> refuse(HttpStatus.NOT_FOUND, "That song is no longer in the queue"));
    }

    // ── Chat ─────────────────────────────────────────────────────────────────

    Message say(String user, String messageId, String type, String content) {
        requireInside(user);
        Message message = new Message(messageId, user, people.get(user).member.avatarUrl(), type, content, clock.getAsLong());
        messages.addLast(message);
        while (messages.size() > MAX_MESSAGES) messages.removeFirst();
        revision++;
        return message;
    }

    /** Returns false for the excess of somebody who keeps the button pressed. */
    boolean react(String user) {
        requireInside(user);
        Person person = people.get(user);
        long now = clock.getAsLong();
        if (now - person.lastReaction < 150) return false;
        person.lastReaction = now;
        return true;
    }

    List<Message> messages() { return List.copyOf(messages); }

    // ── Views ────────────────────────────────────────────────────────────────

    View view() {
        return new View(id, name, emoji, permanent, open, owner, current == null ? null : current.view(), paused || emptied,
                positionNow(), startedAt, clock.getAsLong(), items(), members(), List.copyOf(skipVotes), skipNeeded(), revision);
    }

    Card card() {
        return new Card(id, name, emoji, permanent, open, owner, current == null ? null : current.track,
                current != null && !paused && !emptied, queue.size(), members());
    }

    private List<Item> items() { return queue.stream().map(Song::view).toList(); }
    private List<Member> members() { return people.values().stream().map(p -> p.member).toList(); }
    private void changed() { revision++; }

    static ResponseStatusException refuse(HttpStatus status, String reason) { return new ResponseStatusException(status, reason); }
}
