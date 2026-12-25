package com.everload.everload.dto;

import java.util.List;

/** What travels between the server and the people in a listening room. */
public final class RoomDto {
    private RoomDto() {}

    public record Track(String path, String title, String artist, String album, double duration,
                        String source, Long nasPathId, String coverUrl) {}
    public record Item(String id, Track track, String addedBy, long addedAt, List<String> votes) {}
    public record Member(String username, String avatarUrl) {}
    public record Message(String id, String sender, String avatarUrl, String type, String content, long sentAt) {}
    public record Reaction(String sender, String type, String content) {}

    /**
     * While playing, the song started at {@code startedAt} (server clock, may be slightly in the future);
     * while paused it waits at {@code position} seconds.
     */
    public record View(String id, String name, String emoji, boolean permanent, boolean open, String owner,
                       Item current, boolean paused, double position, long startedAt, long now,
                       List<Item> queue, List<Member> members, List<String> skipVotes, int skipNeeded, long revision) {}
    public record Card(String id, String name, String emoji, boolean permanent, boolean open, String owner,
                       Track current, boolean playing, int queued, List<Member> members) {}

    public record Settings(String name, String emoji, Boolean permanent, Boolean open) {}
    public record Playback(Boolean paused, Double position) {}
    public record Post(String type, String content) {}
    public record Length(String itemId, double seconds) {}
    public record Skip(String itemId, boolean failed) {}
}
