package com.everload.everload.service;

import com.everload.everload.model.FavoriteTrack;
import com.everload.everload.model.NasPath;
import com.everload.everload.model.TrackMetadataCache;
import com.everload.everload.model.User;
import com.everload.everload.repository.*;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.*;
import java.util.function.Predicate;

/** Playlists that write themselves from what a person listens to. They are worked out when asked for, never stored. */
@Service
@RequiredArgsConstructor
public class AutoPlaylistService {
    private static final int SIZE = 50;
    /** Fewer songs than this do not make a playlist. */
    private static final int MIN = 5;

    private final PlaybackHistoryRepository history;
    private final FavoriteTrackRepository favorites;
    private final TrackMetadataCacheRepository library;
    private final NasPathRepository nasPaths;
    private final NasService nas;

    public record AutoTrack(String trackPath, String title, String artist, String album, String source, Long nasPathId, Integer durationSeconds) {}
    /** {@code id} names the kind; the interface puts the words. {@code detail}: the artist of a mix. */
    public record AutoPlaylist(String id, String detail, List<AutoTrack> tracks) {}

    private static final class Listening {
        final AutoTrack track;
        int plays;
        int recent;
        int mornings;
        int nights;
        LocalDateTime last = LocalDateTime.MIN;
        Listening(AutoTrack track) { this.track = track; }
    }

    public List<AutoPlaylist> forUser(User user) {
        LocalDateTime now = LocalDateTime.now();
        Map<String, Listening> heard = new LinkedHashMap<>();
        for (Object[] row : history.findPlaysBetween(user, now.minusYears(2), now.plusDays(1))) {
            AutoTrack track = track((String) row[0], (String) row[1], (String) row[2], (String) row[3], (Long) row[4], (Integer) row[5]);
            LocalDateTime at = (LocalDateTime) row[6];
            Listening song = heard.computeIfAbsent(key(track), key -> new Listening(track));
            song.plays++;
            if (at.isAfter(now.minusDays(30))) song.recent++;
            if (at.getHour() >= 6 && at.getHour() < 12) song.mornings++;
            if (at.getHour() >= 22 || at.getHour() < 5) song.nights++;
            song.last = at; // They come in order.
        }
        Map<Long, Predicate<String>> files = new HashMap<>();
        Predicate<AutoTrack> playable = track -> track.nasPathId() < 0 || files.computeIfAbsent(track.nasPathId(), this::files).test(track.trackPath());
        // The same all day, different tomorrow.
        Random today = new Random(Objects.hash(user.getId(), LocalDate.now()));
        List<Listening> songs = List.copyOf(heard.values());
        List<AutoPlaylist> lists = new ArrayList<>();

        add(lists, "most", null, ranked(songs, song -> song.recent), playable);
        add(lists, "again", null, songs.stream().filter(song -> song.plays >= 3 && song.last.isBefore(now.minusDays(45)))
                .sorted(Comparator.comparingInt(song -> -song.plays)).map(song -> song.track).toList(), playable);
        add(lists, "mornings", null, ranked(songs, song -> song.mornings * 2 > song.plays ? song.mornings : 0), playable);
        add(lists, "nights", null, ranked(songs, song -> song.nights * 2 > song.plays ? song.nights : 0), playable);

        List<FavoriteTrack> liked = favorites.findByUser(user, Sort.by(Sort.Direction.DESC, "createdAt"));
        List<AutoTrack> forgotten = new ArrayList<>(liked.stream().filter(f -> f.getNasPathId() != null)
                .map(f -> track(f.getTrackPath(), f.getTitle(), f.getArtist(), f.getAlbum(), f.getNasPathId(), null))
                .filter(track -> !heard.containsKey(key(track)) || heard.get(key(track)).last.isBefore(now.minusDays(30))).toList());
        Collections.shuffle(forgotten, today);
        add(lists, "liked", null, forgotten, playable);

        fromLibrary(lists, songs, heard.keySet(), playable, today);
        return lists;
    }

    private void fromLibrary(List<AutoPlaylist> lists, List<Listening> songs, Set<String> heard, Predicate<AutoTrack> playable, Random today) {
        List<AutoTrack> fresh = new ArrayList<>();
        List<AutoTrack> unheard = new ArrayList<>();
        Map<String, List<AutoTrack>> byArtist = new HashMap<>();
        for (NasPath path : nasPaths.findAll()) {
            library.findByNasPathIdOrderByLastModifiedDesc(path.getId(), PageRequest.of(0, SIZE)).forEach(song -> fresh.add(track(song)));
            for (TrackMetadataCache song : library.findByNasPathId(path.getId())) {
                AutoTrack track = track(song);
                if (!heard.contains(key(track))) unheard.add(track);
                if (track.artist() != null && !track.artist().isBlank()) byArtist.computeIfAbsent(ListeningRecapService.fold(track.artist()), key -> new ArrayList<>()).add(track);
            }
        }
        add(lists, "new", null, fresh, playable);
        Collections.shuffle(unheard, today);
        add(lists, "unheard", null, unheard, playable);

        Map<String, Integer> plays = new HashMap<>();
        for (Listening song : songs) {
            if (song.track.artist() != null && !song.track.artist().isBlank()) plays.merge(ListeningRecapService.fold(song.track.artist()), song.plays, Integer::sum);
        }
        plays.entrySet().stream().filter(artist -> byArtist.getOrDefault(artist.getKey(), List.of()).size() >= 8)
                .sorted(Map.Entry.<String, Integer>comparingByValue().reversed().thenComparing(Map.Entry.comparingByKey())).limit(3).forEach(artist -> {
                    List<AutoTrack> mix = new ArrayList<>(byArtist.get(artist.getKey()));
                    Collections.shuffle(mix, today);
                    add(lists, "artist", mix.get(0).artist(), mix, playable);
                });
    }

    private Predicate<String> files(Long nasPathId) {
        try {
            return nas.trackAvailability(nasPathId);
        } catch (RuntimeException e) {
            return path -> false;
        }
    }

    private static void add(List<AutoPlaylist> lists, String id, String detail, List<AutoTrack> tracks, Predicate<AutoTrack> playable) {
        List<AutoTrack> found = tracks.stream().filter(playable).limit(SIZE).toList();
        if (found.size() >= MIN) lists.add(new AutoPlaylist(id, detail, found));
    }

    private static List<AutoTrack> ranked(List<Listening> songs, java.util.function.ToIntFunction<Listening> score) {
        return songs.stream().filter(song -> score.applyAsInt(song) > 0)
                .sorted(Comparator.comparingInt((Listening song) -> -score.applyAsInt(song)).thenComparing(song -> song.last, Comparator.reverseOrder()))
                .map(song -> song.track).toList();
    }

    private static String key(AutoTrack track) { return track.nasPathId() + ":" + track.trackPath(); }

    private static AutoTrack track(String path, String title, String artist, String album, Long nasPathId, Integer seconds) {
        long id = nasPathId == null ? 0 : nasPathId;
        return new AutoTrack(path, title, artist, album, id < 0 ? "ytmusic" : "nas", id, seconds);
    }

    private static AutoTrack track(TrackMetadataCache song) {
        String file = song.getRelativePath().substring(song.getRelativePath().lastIndexOf('/') + 1);
        return track(song.getRelativePath(), song.getTitle() == null || song.getTitle().isBlank() ? file : song.getTitle(),
                song.getArtist(), song.getAlbum(), song.getNasPathId(), song.getDuration());
    }
}
