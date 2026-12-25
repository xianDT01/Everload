package com.everload.everload.service;

import com.everload.everload.dto.RoomDto.*;
import com.everload.everload.dto.SendMessageRequest;
import com.everload.everload.model.MusicRoom;
import com.everload.everload.model.User;
import com.everload.everload.model.UserStatus;
import com.everload.everload.repository.MusicRoomRepository;
import com.everload.everload.repository.PersonalChatStickerRepository;
import com.everload.everload.repository.UserRepository;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.annotation.PostConstruct;
import jakarta.annotation.PreDestroy;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;
import org.springframework.web.servlet.mvc.method.annotation.ResponseBodyEmitter;

import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Consumer;
import java.util.regex.Pattern;

/**
 * Listening rooms. Everybody streams their own copy of the song; the server only tells which one
 * is playing and since when, through one text/event-stream connection per open tab. The events are
 * written by hand: JSON never contains a line break, and Spring's SSE rendering stays unused
 * (see docs/security-beta.md).
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class RoomService {
    static final int MAX_ROOMS = 100;
    static final int MAX_ROOMS_PER_USER = 5;
    /** Long enough to reload the page without leaving the room. */
    private static final long ABSENT_MS = 20_000;
    private static final long TEMPORARY_EMPTY_MS = 60_000;
    private static final int PING_SECONDS = 15;
    private static final int SAVE_SECONDS = 30;
    /** A tab that stopped reading: drop it, it will reconnect. */
    private static final int MAX_PENDING = 100;
    private static final String ID_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
    private static final Pattern VIDEO_ID = Pattern.compile("[A-Za-z0-9_-]{5,20}");
    private static final Pattern COVER_HOST = Pattern.compile("(?:.+\\.)?(?:ytimg\\.com|googleusercontent\\.com|ggpht\\.com)");
    private static final MediaType TEXT = new MediaType("text", "plain", StandardCharsets.UTF_8);

    private final MusicRoomRepository repository;
    private final UserRepository users;
    private final PersonalChatStickerRepository stickers;
    private final ChatService chat;
    private final ObjectMapper mapper;

    private final Map<String, ListeningRoom> rooms = new ConcurrentHashMap<>();
    private final Map<String, Set<Client>> clients = new ConcurrentHashMap<>();
    private final Map<String, Long> savedRevisions = new ConcurrentHashMap<>();
    private final SecureRandom random = new SecureRandom();
    private final ExecutorService senders = Executors.newCachedThreadPool(daemon("room-send"));
    // Own clock: a long backup on the shared scheduler must not stop the music.
    private final ScheduledExecutorService ticker = Executors.newSingleThreadScheduledExecutor(daemon("room-tick"));
    private long ticks;

    // ── Life cycle ───────────────────────────────────────────────────────────

    @PostConstruct
    void start() {
        for (MusicRoom row : repository.findAll()) {
            try {
                var saved = mapper.readValue(row.getState(), ListeningRoom.Saved.class);
                ListeningRoom room = ListeningRoom.restore(row.getId(), row.getOwnerId(), saved, System::currentTimeMillis);
                rooms.put(room.id, room);
                savedRevisions.put(room.id, room.revision());
            } catch (JsonProcessingException e) {
                log.warn("Room {} could not be restored: {}", row.getId(), e.getOriginalMessage());
            }
        }
        ticker.scheduleAtFixedRate(this::safeTick, 1, 1, TimeUnit.SECONDS);
    }

    @PreDestroy
    void stop() {
        ticker.shutdownNow();
        saveChanged();
        clients.values().forEach(set -> set.forEach(client -> client.emitter.complete()));
        senders.shutdown();
    }

    private void safeTick() {
        try {
            tick();
        } catch (RuntimeException e) {
            log.warn("Room tick failed", e); // An exception would cancel every following tick.
        }
    }

    void tick() {
        ticks++;
        boolean ping = ticks % PING_SECONDS == 0;
        for (ListeningRoom room : rooms.values()) {
            synchronized (room) {
                Set<Client> connected = clientsOf(room.id);
                connected.forEach(client -> room.seen(client.username));
                boolean changed = room.tick();
                for (String user : room.absentFor(ABSENT_MS)) changed |= room.leave(user);
                if (changed) broadcastState(room);
                else if (ping) connected.forEach(client -> client.send("ping", String.valueOf(System.currentTimeMillis())));
                if (!room.isPermanent() && room.emptyFor(TEMPORARY_EMPTY_MS)) close(room);
            }
        }
        if (ticks % SAVE_SECONDS == 0) saveChanged();
    }

    private void saveChanged() {
        for (ListeningRoom room : rooms.values()) {
            synchronized (room) {
                if (!room.isPermanent() || Objects.equals(savedRevisions.get(room.id), room.revision())) continue;
                if (users.existsById(room.ownerId)) save(room); else close(room);
            }
        }
    }

    private void save(ListeningRoom room) {
        MusicRoom row = new MusicRoom();
        row.setId(room.id);
        row.setOwnerId(room.ownerId);
        row.setState(json(room.save()));
        repository.save(row);
        savedRevisions.put(room.id, room.revision());
    }

    private void close(ListeningRoom room) {
        rooms.remove(room.id);
        if (savedRevisions.remove(room.id) != null) repository.deleteById(room.id);
        Set<Client> connected = clients.remove(room.id);
        if (connected != null) connected.forEach(client -> client.finish("closed"));
    }

    // ── Rooms ────────────────────────────────────────────────────────────────

    public List<Card> list(User user) {
        List<Card> cards = new ArrayList<>();
        for (ListeningRoom room : rooms.values()) {
            synchronized (room) { if (room.canEnter(user.getUsername())) cards.add(room.card()); }
        }
        cards.sort(Comparator.comparingInt((Card card) -> -card.members().size()).thenComparing(Card::name, String.CASE_INSENSITIVE_ORDER));
        return cards;
    }

    public Card create(User user, Settings settings) {
        if (settings.name() == null) throw ListeningRoom.refuse(HttpStatus.BAD_REQUEST, "The room needs a name");
        long owned = rooms.values().stream().filter(room -> room.ownerId.equals(user.getId())).count();
        if (owned >= MAX_ROOMS_PER_USER || rooms.size() >= MAX_ROOMS) {
            throw ListeningRoom.refuse(HttpStatus.CONFLICT, "Too many rooms");
        }
        ListeningRoom room = new ListeningRoom(newId(), user.getId(), user.getUsername(), System::currentTimeMillis);
        room.settings(new Settings(settings.name(), settings.emoji() == null ? "🎧" : settings.emoji(),
                Boolean.TRUE.equals(settings.permanent()), !Boolean.FALSE.equals(settings.open())));
        synchronized (room) {
            if (room.isPermanent()) save(room);
            rooms.put(room.id, room);
            return room.card();
        }
    }

    public void change(User user, String id, Settings settings) {
        ListeningRoom room = room(id);
        synchronized (room) {
            requireOwner(room, user);
            room.settings(settings);
            if (room.isPermanent()) save(room);
            else if (savedRevisions.remove(id) != null) repository.deleteById(id);
            broadcastState(room);
        }
    }

    public void delete(User user, String id) {
        ListeningRoom room = room(id);
        synchronized (room) {
            requireOwner(room, user);
            close(room);
        }
    }

    // ── Entering and leaving ─────────────────────────────────────────────────

    /** One room at a time, as with the music of a single player. */
    public View join(User user, String id) {
        ListeningRoom room = room(id);
        String username = user.getUsername();
        View view;
        synchronized (room) {
            // Names can change hands, accounts cannot.
            if (room.ownerId.equals(user.getId())) room.ownerIsNow(username);
            else if (room.isOwner(username)) room.ownerIsNow(users.findById(room.ownerId).map(User::getUsername).orElse(""));
            String avatar = user.getAvatarFilename() == null || user.getAvatarFilename().isBlank() ? null
                    : "/api/user/avatar/img/" + user.getAvatarFilename();
            room.enter(new Member(username, avatar));
            broadcastState(room);
            view = room.view();
        }
        for (ListeningRoom other : rooms.values()) if (other != room) leave(username, other);
        return view;
    }

    public void leave(String username, String id) {
        ListeningRoom room = rooms.get(id);
        if (room != null) leave(username, room);
    }

    private void leave(String username, ListeningRoom room) {
        synchronized (room) {
            if (!room.leave(username)) return;
            disconnect(room.id, username, "left");
            broadcastState(room);
        }
    }

    public void kick(String username, String id, String target) {
        act(username, id, room -> {
            room.kick(username, target);
            disconnect(id, target, "kicked");
        });
    }

    /** Lets somebody in and tells them through a private message. */
    public void invite(User user, String id, String target) {
        User guest = users.findByUsername(target).filter(found -> found.getStatus() == UserStatus.ACTIVE
                && !found.getId().equals(user.getId()))
                .orElseThrow(() -> ListeningRoom.refuse(HttpStatus.NOT_FOUND, "Unknown person"));
        act(user.getUsername(), id, room -> room.invite(user.getUsername(), guest.getUsername()));
        ListeningRoom room = room(id);
        var conversation = chat.getOrCreatePrivateChat(user, guest);
        chat.sendMessage(conversation.getId(), SendMessageRequest.builder().messageType("ROOM")
                .content(room.emoji() + " " + room.name()).videoId(room.id).build(), user);
    }

    // ── Inside ───────────────────────────────────────────────────────────────

    public void add(String username, String id, Track track) {
        Track clean = clean(track);
        act(username, id, room -> room.add(username, newId(), clean));
    }

    public void vote(String username, String id, String item) { act(username, id, room -> room.vote(username, item)); }
    public void remove(String username, String id, String item) { act(username, id, room -> room.remove(username, item)); }
    public void skip(String username, String id, Skip skip) { act(username, id, room -> room.skip(username, skip)); }
    public void playback(String username, String id, Playback change) { act(username, id, room -> room.playback(username, change)); }
    public void length(String username, String id, Length length) { act(username, id, room -> room.length(username, length)); }

    public void say(User user, String id, Post post) {
        String content = content(user, post, 500);
        ListeningRoom room = room(id);
        synchronized (room) {
            broadcast(room, "message", room.say(user.getUsername(), newId(), post.type(), content));
        }
    }

    public void react(User user, String id, Post post) {
        String content = content(user, post, 16);
        ListeningRoom room = room(id);
        synchronized (room) {
            if (room.react(user.getUsername())) broadcast(room, "reaction", new Reaction(user.getUsername(), post.type(), content));
        }
    }

    private void act(String username, String id, Consumer<ListeningRoom> action) {
        ListeningRoom room = room(id);
        synchronized (room) {
            long before = room.revision();
            action.accept(room);
            if (room.revision() != before) broadcastState(room);
        }
    }

    private ListeningRoom room(String id) {
        ListeningRoom room = rooms.get(id);
        if (room == null) throw ListeningRoom.refuse(HttpStatus.NOT_FOUND, "This room no longer exists");
        return room;
    }

    private void requireOwner(ListeningRoom room, User user) {
        if (!room.ownerId.equals(user.getId())) throw ListeningRoom.refuse(HttpStatus.FORBIDDEN, "Only the creator can do this");
    }

    private String content(User user, Post post, int max) {
        String content = post.content() == null ? "" : post.content().strip();
        boolean valid = switch (post.type() == null ? "" : post.type()) {
            case "TEXT" -> !content.isEmpty() && content.length() <= max;
            case "STICKER" -> ChatStickers.contains(content) || (!content.isEmpty() && stickers.collected(content, user.getId()));
            default -> false;
        };
        if (!valid) throw ListeningRoom.refuse(HttpStatus.BAD_REQUEST, "Unsupported message");
        return content;
    }

    /** Only songs that everybody can play, without anything private of whoever adds them. */
    static Track clean(Track track) {
        boolean online = "ytmusic".equals(track.source()) || "youtube".equals(track.source());
        boolean valid = track.path() != null && (online ? VIDEO_ID.matcher(track.path()).matches()
                : track.nasPathId() != null && track.nasPathId() > 0 && !track.path().isBlank() && track.path().length() <= 2000
                    && !track.path().contains("://") && !track.path().startsWith("blob:") && !"local".equals(track.source()));
        if (!valid) throw ListeningRoom.refuse(HttpStatus.BAD_REQUEST, "This song cannot be shared");
        double seconds = Double.isFinite(track.duration()) && track.duration() > 0 ? Math.min(track.duration(), 12 * 3600d) : 0;
        String title = cut(track.title());
        return new Track(track.path(), title == null || title.isBlank() ? track.path() : title, cut(track.artist()), cut(track.album()),
                seconds, online ? track.source() : "nas", online ? null : track.nasPathId(), online ? cover(track.coverUrl()) : null);
    }

    private static String cut(String text) { return text == null || text.length() <= 300 ? text : text.substring(0, 300); }

    /** Any other address would reveal to its owner who is in the room. */
    private static String cover(String url) {
        if (url == null || url.length() > 1000) return null;
        try {
            URI uri = URI.create(url);
            return "https".equals(uri.getScheme()) && uri.getHost() != null && COVER_HOST.matcher(uri.getHost()).matches() ? url : null;
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    // ── Live connections ─────────────────────────────────────────────────────

    public ResponseBodyEmitter connect(String username, String id) {
        ListeningRoom room = room(id);
        synchronized (room) {
            room.requireInside(username);
            Client client = new Client(username, new ResponseBodyEmitter(0L), senders);
            Set<Client> connected = clients.computeIfAbsent(id, key -> new CopyOnWriteArraySet<>());
            Runnable gone = () -> connected.remove(client);
            client.emitter.onCompletion(gone);
            client.emitter.onTimeout(gone);
            client.emitter.onError(error -> gone.run());
            connected.add(client);
            room.seen(username);
            client.send("state", json(room.view()));
            client.send("messages", json(room.messages()));
            return client.emitter;
        }
    }

    private Set<Client> clientsOf(String id) { return clients.getOrDefault(id, Set.of()); }

    private void disconnect(String id, String username, String reason) {
        for (Client client : clientsOf(id)) if (client.username.equals(username)) client.finish(reason);
    }

    private void broadcastState(ListeningRoom room) { broadcast(room, "state", room.view()); }

    private void broadcast(ListeningRoom room, String event, Object body) {
        Set<Client> connected = clientsOf(room.id);
        if (connected.isEmpty()) return;
        String json = json(body);
        connected.forEach(client -> client.send(event, json));
    }

    private String json(Object value) {
        try {
            return mapper.writeValueAsString(value);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException(e);
        }
    }

    private String newId() {
        StringBuilder id = new StringBuilder(10);
        for (int i = 0; i < 10; i++) id.append(ID_ALPHABET.charAt(random.nextInt(ID_ALPHABET.length())));
        return id.toString();
    }

    private static ThreadFactory daemon(String name) {
        AtomicInteger count = new AtomicInteger();
        return task -> {
            Thread thread = new Thread(task, name + "-" + count.incrementAndGet());
            thread.setDaemon(true);
            return thread;
        };
    }

    /** Sends in order and off the room's monitor, so that one slow connection delays nobody else. */
    private static final class Client {
        final String username;
        final ResponseBodyEmitter emitter;
        private final Executor executor;
        private final AtomicInteger pending = new AtomicInteger();
        private CompletableFuture<Void> tail = CompletableFuture.completedFuture(null);

        Client(String username, ResponseBodyEmitter emitter, Executor executor) {
            this.username = username; this.emitter = emitter; this.executor = executor;
        }

        synchronized void send(String event, String json) {
            if (pending.incrementAndGet() > MAX_PENDING) { emitter.complete(); return; }
            tail = tail.thenRunAsync(() -> {
                pending.decrementAndGet();
                try {
                    emitter.send("event:" + event + "\ndata:" + json + "\n\n", TEXT);
                } catch (Exception e) {
                    emitter.completeWithError(e); // The tab was closed.
                }
            }, executor);
        }

        void finish(String reason) {
            send("bye", '"' + reason + '"');
            synchronized (this) { tail = tail.thenRunAsync(emitter::complete, executor); }
        }
    }
}
