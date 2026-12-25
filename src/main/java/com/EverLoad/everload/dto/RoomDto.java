package com.everload.everload.dto;

import java.util.List;
import java.util.Map;

/** What travels between the server and the people in a listening room. */
public final class RoomDto {
    private RoomDto() {}

    public record Track(String path, String title, String artist, String album, double duration,
                        String source, Long nasPathId, String coverUrl) {}
    /** {@code addedBy} is null while it is a secret, and empty when the room itself chose the song. */
    public record Item(String id, Track track, String addedBy, long addedAt, List<String> votes) {}
    public record Member(String username, String avatarUrl) {}
    public record Message(String id, String sender, String avatarUrl, String type, String content, long sentAt) {}
    public record Reaction(String sender, String type, String content) {}
    /** A reaction from another time, tied to a second of the song. */
    public record Echo(double second, String sender, String type, String content) {}
    public record Echoes(String itemId, List<Echo> list) {}

    /**
     * While playing, the song started at {@code startedAt} (server clock, may be slightly in the future);
     * while paused it waits at {@code position} seconds.
     */
    public record View(String id, String name, String emoji, boolean permanent, boolean open, String owner,
                       Item current, boolean paused, double position, long startedAt, long now,
                       List<Item> queue, List<Member> members, List<String> skipVotes, int skipNeeded, long revision,
                       boolean turns, boolean guess, boolean radio, Long startsAt, boolean weekly, String party, Game game) {}
    /** Who put this song on? {@code mine} is what this person answered. */
    public record Game(List<String> suspects, int answers, String mine, Map<String, Integer> points) {}
    public record Reveal(String itemId, String title, String addedBy, Map<String, String> answers, List<String> winners) {}

    public record Card(String id, String name, String emoji, boolean permanent, boolean open, String owner,
                       Track current, boolean playing, int queued, List<Member> members,
                       Long startsAt, boolean weekly, boolean reminded) {}

    public record Played(Track track, String addedBy, int votes, int reactions, boolean skipped, long at) {}
    /** What happened since people started to gather. */
    public record Summary(String name, String emoji, long since, long until, List<Played> songs, List<Member> people,
                          Map<String, Integer> points, int messages) {}

    /** Null leaves things as they are. {@code startsAt} 0 removes the appointment. */
    public record Settings(String name, String emoji, Boolean permanent, Boolean open,
                           Boolean turns, Boolean guess, Boolean radio, Long startsAt, Boolean weekly) {
        public Settings(String name, String emoji, Boolean permanent, Boolean open) {
            this(name, emoji, permanent, open, null, null, null, null, null);
        }
    }
    public record Playback(Boolean paused, Double position) {}
    public record Post(String type, String content) {}
    public record Length(String itemId, double seconds) {}
    public record Skip(String itemId, boolean failed) {}
    public record Guess(String itemId, String username) {}

    // ── Party: phones without an account ─────────────────────────────────────

    public record GuestName(String name) {}
    public record GuestPass(String token, String name) {}
    public record GuestSong(String id, String title, String artist, String coverUrl, int votes, boolean voted, boolean mine) {}
    public record GuestView(String room, String emoji, String name, GuestSong current, List<GuestSong> queue, int left) {}
}
