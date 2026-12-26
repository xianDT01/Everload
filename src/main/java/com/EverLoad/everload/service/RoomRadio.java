package com.everload.everload.service;

import com.everload.everload.dto.RoomDto.Track;
import com.everload.everload.model.FavoriteTrack;
import com.everload.everload.model.NasPath;
import com.everload.everload.model.TrackMetadataCache;
import com.everload.everload.model.User;
import com.everload.everload.repository.*;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;

import java.util.*;

/** Chooses what plays when nobody adds anything: first what more than one of those present likes. */
@Service
@RequiredArgsConstructor
public class RoomRadio {
    private static final int MAX_FAVORITES = 300;
    private static final int MOST_PLAYED = 100;

    private final UserRepository users;
    private final FavoriteTrackRepository favorites;
    private final PlaybackHistoryRepository history;
    private final TrackMetadataCacheRepository library;
    private final NasPathRepository nasPaths;
    private final NasService nas;
    private final Random random = new Random();

    public Optional<Track> pick(Collection<String> people, Set<String> recent) {
        Map<String, Track> songs = new HashMap<>();
        Map<String, Integer> fans = new HashMap<>();
        for (String person : people) {
            users.findByUsername(person).ifPresent(user -> likedBy(user).forEach((key, track) -> {
                songs.putIfAbsent(key, track);
                fans.merge(key, 1, Integer::sum);
            }));
        }
        List<String> keys = new ArrayList<>(songs.keySet());
        keys.removeAll(recent);
        Collections.shuffle(keys, random);
        keys.sort(Comparator.comparingInt((String key) -> -fans.get(key)));
        for (String key : keys) {
            Track track = songs.get(key);
            if (track.nasPathId() == null) return Optional.of(track);
            if (nas.isTrackAvailable(track.nasPathId(), track.path())) return Optional.of(complete(track));
        }
        return anySong(recent);
    }

    private Map<String, Track> likedBy(User user) {
        Map<String, Track> liked = new HashMap<>();
        for (FavoriteTrack f : favorites.findByUser(user, Sort.by(Sort.Direction.DESC, "createdAt")).stream().limit(MAX_FAVORITES).toList()) {
            add(liked, f.getTrackPath(), f.getTitle(), f.getArtist(), f.getAlbum(), f.getNasPathId());
        }
        for (Object[] row : history.findTopPlayedByUser(user, PageRequest.of(0, MOST_PLAYED))) {
            if (((Number) row[5]).longValue() < 2) break; // Sorted by plays: hearing something once is not liking it.
            add(liked, (String) row[0], (String) row[1], (String) row[2], (String) row[3], (Long) row[4]);
        }
        return liked;
    }

    private static void add(Map<String, Track> songs, String path, String title, String artist, String album, Long nasPathId) {
        if (nasPathId == null || nasPathId == 0) return;
        // Negative ids stand for YouTube Music, whose path is the video.
        Track track = new Track(path, title, artist, album, 0, nasPathId > 0 ? "nas" : "ytmusic", nasPathId > 0 ? nasPathId : null, null);
        songs.put(ListeningRoom.key(track), track);
    }

    /** Favourites do not know how long they last; the library does. */
    private Track complete(Track track) {
        return library.findByNasPathIdAndRelativePath(track.nasPathId(), track.path()).filter(song -> song.getDuration() > 0)
                .map(RoomRadio::fromLibrary).orElse(track);
    }

    private Optional<Track> anySong(Set<String> recent) {
        List<Long> paths = new ArrayList<>(nasPaths.findAll().stream().map(NasPath::getId).toList());
        Collections.shuffle(paths, random);
        for (Long path : paths) {
            List<TrackMetadataCache> songs = new ArrayList<>(library.findByNasPathId(path));
            Collections.shuffle(songs, random);
            for (TrackMetadataCache song : songs.subList(0, Math.min(40, songs.size()))) {
                Track track = fromLibrary(song);
                if (!recent.contains(ListeningRoom.key(track)) && nas.isTrackAvailable(path, track.path())) return Optional.of(track);
            }
        }
        return Optional.empty();
    }

    static Track fromLibrary(TrackMetadataCache song) {
        String file = song.getRelativePath().substring(song.getRelativePath().lastIndexOf('/') + 1);
        String title = song.getTitle() == null || song.getTitle().isBlank() ? file : song.getTitle();
        return new Track(song.getRelativePath(), title, song.getArtist(), song.getAlbum(), song.getDuration(), "nas", song.getNasPathId(), null);
    }
}
