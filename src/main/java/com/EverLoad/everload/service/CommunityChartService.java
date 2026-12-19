package com.everload.everload.service;

import com.everload.everload.dto.CommunityChartDto;
import com.everload.everload.dto.CommunityChartDto.Entry;
import com.everload.everload.repository.PlaybackHistoryRepository;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import java.time.Instant;
import java.time.LocalDateTime;
import java.util.*;
import java.util.function.Predicate;

@Service
public class CommunityChartService {
    private final PlaybackHistoryRepository history;
    private final NasService nas;

    public CommunityChartService(PlaybackHistoryRepository history, NasService nas) {
        this.history = history;
        this.nas = nas;
    }

    public CommunityChartDto charts(String period, boolean canReadNas) {
        LocalDateTime now = LocalDateTime.now();
        LocalDateTime since = switch (period) {
            case "week" -> now.minusDays(7);
            case "month" -> now.minusDays(30);
            case "all" -> LocalDateTime.of(1970, 1, 1, 0, 0);
            default -> throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid chart period");
        };
        if (!canReadNas) return new CommunityChartDto(period, Instant.now(), List.of(), List.of(), List.of());
        Map<List<Object>, Group> tracks = new HashMap<>(), artists = new HashMap<>(), albums = new HashMap<>();
        Map<Long, Predicate<String>> available = new HashMap<>();
        Map<List<Object>, Boolean> files = new HashMap<>();
        for (Object[] row : history.findDiscoveryListening(since)) {
            Long pathId = ((Number) row[5]).longValue();
            String path = text(row[1]);
            Predicate<String> readable = available.computeIfAbsent(pathId, id -> {
                try { return nas.trackAvailability(id); }
                catch (RuntimeException ex) { return ignored -> false; }
            });
            if (!files.computeIfAbsent(List.of(pathId, path), key -> readable.test(path))) continue;
            Entry entry = new Entry(text(row[2]), text(row[3]), text(row[4]), path, pathId);
            long listener = ((Number) row[0]).longValue();
            int plays = (int) Math.min(3, ((Number) row[6]).longValue());
            add(tracks, List.of(pathId, path), entry, listener, plays);
            if (!entry.artist().isBlank()) add(artists, List.of(entry.artist().toLowerCase(Locale.ROOT)), entry, listener, plays);
            if (!entry.album().isBlank()) add(albums, List.of(entry.artist().toLowerCase(Locale.ROOT), entry.album().toLowerCase(Locale.ROOT)), entry, listener, plays);
        }
        List<Entry> sharedTracks = ranked(tracks);
        return new CommunityChartDto(period, Instant.now(), sharedTracks,
                publicArtwork(ranked(artists),sharedTracks,false), publicArtwork(ranked(albums),sharedTracks,true));
    }

    private static List<Entry> publicArtwork(List<Entry> groups, List<Entry> sharedTracks, boolean album) {
        return groups.stream().map(group -> {
            Entry artwork = sharedTracks.stream().filter(t -> t.artist().equalsIgnoreCase(group.artist())
                    && (!album || t.album().equalsIgnoreCase(group.album()))).findFirst().orElse(null);
            return new Entry(album ? group.album() : group.artist(), group.artist(), album ? group.album() : "",
                    artwork == null ? "" : artwork.trackPath(), artwork == null ? group.nasPathId() : artwork.nasPathId());
        }).toList();
    }

    private static String text(Object value) { return value == null ? "" : value.toString().trim(); }

    private static void add(Map<List<Object>, Group> groups, List<Object> key, Entry entry, long listener, int plays) {
        Group group = groups.computeIfAbsent(key, ignored -> new Group(entry));
        group.listeners.merge(listener, plays, (a, b) -> Math.min(3, a + b));
    }

    private static List<Entry> ranked(Map<List<Object>, Group> groups) {
        // Listener identities and exact counts never leave this service.
        return groups.values().stream().filter(g -> g.listeners.size() >= 3)
                .sorted(Comparator.comparingInt(Group::score).reversed()
                        .thenComparing(g -> g.entry.artist()).thenComparing(g -> g.entry.album())
                        .thenComparing(g -> g.entry.title()).thenComparing(g -> g.entry.trackPath())
                        .thenComparing(g -> g.entry.nasPathId()))
                .limit(20).map(g -> g.entry).toList();
    }

    private static class Group {
        private final Entry entry;
        private final Map<Long, Integer> listeners = new HashMap<>();
        private Group(Entry entry) { this.entry = entry; }
        private int score() { return listeners.values().stream().mapToInt(Integer::intValue).sum(); }
    }
}
