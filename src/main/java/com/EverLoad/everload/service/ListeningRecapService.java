package com.everload.everload.service;

import com.everload.everload.model.User;
import com.everload.everload.repository.PlaybackHistoryRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.Month;
import java.util.*;
import java.util.stream.Collectors;

/** A person's year of music, worked out from their playback history. */
@Service
@RequiredArgsConstructor
public class ListeningRecapService {
    private static final int TOP = 5;
    private static final int TOP_SONGS = 50;

    private final PlaybackHistoryRepository history;

    public record Song(String trackPath, String title, String artist, String album, Long nasPathId, long plays) {}
    public record Named(String name, String by, long plays, Song song) {}
    public record Day(LocalDate date, long plays) {}
    /** {@code hours}: 24 numbers, {@code weekdays}: 7 from Monday, {@code months}: 12. */
    public record Recap(int year, List<Integer> years, long plays, long minutes, int songs, int artists, int newArtists,
                        List<Song> topSongs, List<Named> topArtists, List<Named> topAlbums, long[] months, long[] hours, long[] weekdays,
                        Day busiestDay, int streak, int activeDays, Song first) {}

    public Recap recap(User user, Integer wanted) {
        List<Integer> years = history.findYearsByUser(user);
        int latest = years.isEmpty() ? LocalDate.now().getYear() : years.get(0);
        int year = wanted != null ? wanted : latest;
        LocalDateTime from = LocalDateTime.of(year, Month.JANUARY, 1, 0, 0);
        long[] months = new long[12];
        long[] hours = new long[24];
        long[] weekdays = new long[7];
        Map<List<Object>, Count> songs = new LinkedHashMap<>();
        Map<List<Object>, Count> artists = new HashMap<>();
        Map<List<Object>, Count> albums = new HashMap<>();
        TreeMap<LocalDate, Long> days = new TreeMap<>();
        long plays = 0;
        long seconds = 0;
        Song first = null;
        for (Object[] row : history.findPlaysBetween(user, from, from.plusYears(1))) {
            Song song = new Song((String) row[0], text(row[1]), text(row[2]), text(row[3]), (Long) row[4], 1);
            LocalDateTime at = (LocalDateTime) row[6];
            if (first == null) first = song;
            plays++;
            seconds += row[5] == null ? 0 : Math.min(((Number) row[5]).longValue(), 12 * 3600L);
            months[at.getMonthValue() - 1]++;
            hours[at.getHour()]++;
            weekdays[at.getDayOfWeek().getValue() - 1]++;
            days.merge(at.toLocalDate(), 1L, Long::sum);
            count(songs, Arrays.asList(song.nasPathId(), song.trackPath()), song);
            if (!song.artist().isEmpty()) count(artists, List.of(fold(song.artist())), song);
            if (!song.album().isEmpty()) count(albums, List.of(fold(song.artist()), fold(song.album())), song);
        }
        Set<String> known = history.findArtistsBefore(user, from).stream().map(ListeningRecapService::fold).collect(Collectors.toSet());
        int fresh = (int) artists.keySet().stream().filter(key -> !known.contains(key.get(0))).count();
        return new Recap(year, years, plays, seconds / 60, songs.size(), artists.size(), fresh,
                top(songs, TOP_SONGS).stream().map(count -> with(count.song, count.plays)).toList(),
                top(artists, TOP).stream().map(count -> new Named(count.song.artist(), null, count.plays, count.song)).toList(),
                top(albums, TOP).stream().map(count -> new Named(count.song.album(), count.song.artist(), count.plays, count.song)).toList(),
                months, hours, weekdays,
                days.entrySet().stream().max(Map.Entry.comparingByValue()).map(day -> new Day(day.getKey(), day.getValue())).orElse(null),
                streak(days.keySet()), days.size(), first);
    }

    private static int streak(Collection<LocalDate> days) {
        int best = 0;
        int run = 0;
        LocalDate before = null;
        for (LocalDate day : days) {
            run = before != null && before.plusDays(1).equals(day) ? run + 1 : 1;
            best = Math.max(best, run);
            before = day;
        }
        return best;
    }

    private static final class Count {
        final Song song;
        long plays;
        Count(Song song) { this.song = song; }
    }

    private static void count(Map<List<Object>, Count> counts, List<Object> key, Song song) {
        counts.computeIfAbsent(key, ignored -> new Count(song)).plays++;
    }

    private static List<Count> top(Map<List<Object>, Count> counts, int limit) {
        return counts.values().stream().sorted(Comparator.comparingLong((Count count) -> -count.plays).thenComparing(count -> count.song.title()))
                .limit(limit).toList();
    }

    private static Song with(Song song, long plays) {
        return new Song(song.trackPath(), song.title(), song.artist(), song.album(), song.nasPathId(), plays);
    }

    private static String text(Object value) { return value == null ? "" : value.toString().strip(); }
    static String fold(String text) { return text.strip().toLowerCase(Locale.ROOT); }
}
