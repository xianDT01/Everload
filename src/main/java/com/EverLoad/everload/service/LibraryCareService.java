package com.everload.everload.service;

import com.everload.everload.model.FavoriteTrack;
import com.everload.everload.model.TrackMetadataCache;
import com.everload.everload.repository.*;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.text.Normalizer;
import java.util.*;

/** Finds what is repeated or incomplete in a library. It never deletes: what is not wanted goes to the recycle bin. */
@Service
@RequiredArgsConstructor
public class LibraryCareService {
    private static final int MAX_GROUPS = 300;
    private static final int MAX_LIST = 500;
    private static final int SAME_LENGTH = 3;
    private static final Set<String> LOSSLESS = Set.of("flac", "wav", "alac", "aiff");

    private final TrackMetadataCacheRepository library;
    private final FavoriteTrackRepository favorites;
    private final PlaybackHistoryRepository history;
    private final PlaylistTrackRepository playlists;
    private final NasService nas;
    private final NasTrashService trash;
    private final TransactionTemplate transactions;

    public record Song(String path, String title, String artist, String album, int duration, String format, long size) {}
    public record Report(int songs, List<List<Song>> duplicates, long reclaimable, List<Song> untagged, List<Song> withoutCover, int totalUntagged, int totalWithoutCover) {}

    public Report inspect(Long pathId) {
        Path base = nas.getBasePath(pathId);
        List<TrackMetadataCache> songs = library.findByNasPathId(pathId).stream()
                .filter(song -> Files.isRegularFile(base.resolve(song.getRelativePath()))).toList();
        Map<String, List<TrackMetadataCache>> same = new TreeMap<>();
        for (TrackMetadataCache song : songs) {
            if (isUntagged(song) || song.getDuration() <= 0) continue; // Without a name there is no way to be sure.
            same.computeIfAbsent(fold(song.getArtist()) + "|" + fold(song.getTitle()), key -> new ArrayList<>()).add(song);
        }
        List<List<Song>> duplicates = new ArrayList<>();
        for (List<TrackMetadataCache> group : same.values()) {
            for (List<TrackMetadataCache> copies : byLength(group)) {
                if (copies.size() < 2 || duplicates.size() >= MAX_GROUPS) continue;
                // The best copy goes first: lossless, then the biggest file, then the oldest place.
                duplicates.add(copies.stream().map(song -> view(song, base)).sorted(Comparator
                        .comparing((Song song) -> !LOSSLESS.contains(song.format())).thenComparing(Song::size, Comparator.reverseOrder())
                        .thenComparing(Song::path)).toList());
            }
        }
        long reclaimable = duplicates.stream().flatMap(copies -> copies.stream().skip(1)).mapToLong(Song::size).sum();
        List<TrackMetadataCache> untagged = songs.stream().filter(LibraryCareService::isUntagged).toList();
        List<TrackMetadataCache> withoutCover = songs.stream().filter(song -> !song.isHasCover()).toList();
        return new Report(songs.size(), duplicates, reclaimable, views(untagged, base), views(withoutCover, base), untagged.size(), withoutCover.size());
    }

    /** Sends the other copies to the bin. Likes, plays and playlists that used them move to the one that stays. */
    public int keep(Long pathId, String kept, List<String> others, String username) {
        List<Song> group = inspect(pathId).duplicates().stream().filter(copies -> copies.stream().anyMatch(song -> song.path().equals(kept)))
                .findFirst().orElseThrow(() -> new IllegalArgumentException("Esa canción ya no está repetida"));
        Set<String> paths = new HashSet<>(group.stream().map(Song::path).toList());
        if (others.isEmpty() || others.contains(kept) || !paths.containsAll(others)) throw new IllegalArgumentException("Copias no válidas");
        for (String other : new LinkedHashSet<>(others)) {
            trash.trash(pathId, other, username);
            transactions.executeWithoutResult(status -> moveReferences(pathId, other, kept));
        }
        return others.size();
    }

    private void moveReferences(Long pathId, String from, String to) {
        for (FavoriteTrack like : favorites.findByNasPathIdAndTrackPath(pathId, from)) {
            if (favorites.existsByUserAndTrackPathAndNasPathId(like.getUser(), to, pathId)) favorites.delete(like);
            else { like.setTrackPath(to); favorites.save(like); }
        }
        history.moveTrack(pathId, from, to);
        playlists.removeWhereBoth(pathId, from, to);
        playlists.moveTrack(pathId, from, to);
    }

    /** A live version or a remix usually has another length. */
    private static List<List<TrackMetadataCache>> byLength(List<TrackMetadataCache> songs) {
        List<TrackMetadataCache> sorted = songs.stream().sorted(Comparator.comparingInt(TrackMetadataCache::getDuration)).toList();
        List<List<TrackMetadataCache>> groups = new ArrayList<>();
        for (TrackMetadataCache song : sorted) {
            List<TrackMetadataCache> last = groups.isEmpty() ? null : groups.get(groups.size() - 1);
            if (last == null || song.getDuration() - last.get(0).getDuration() > SAME_LENGTH) {
                last = new ArrayList<>();
                groups.add(last);
            }
            last.add(song);
        }
        return groups;
    }

    private static boolean isUntagged(TrackMetadataCache song) { return blank(song.getTitle()) || blank(song.getArtist()); }
    private static boolean blank(String text) { return text == null || text.isBlank(); }

    /** Accents, capitals and signs do not make another song; words such as "remix" or "live" do. */
    static String fold(String text) {
        String plain = Normalizer.normalize(text, Normalizer.Form.NFD).replaceAll("\\p{M}", "").toLowerCase(Locale.ROOT);
        String clean = plain.replaceAll("[^\\p{L}\\p{N}]+", " ").strip();
        return clean.isEmpty() ? plain.strip() : clean;
    }

    private static List<Song> views(List<TrackMetadataCache> songs, Path base) { return songs.stream().limit(MAX_LIST).map(song -> view(song, base)).toList(); }

    private static Song view(TrackMetadataCache song, Path base) {
        long size;
        try { size = Files.size(base.resolve(song.getRelativePath())); } catch (IOException e) { size = 0; }
        String path = song.getRelativePath();
        String extension = path.substring(path.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT);
        return new Song(path, song.getTitle(), song.getArtist(), song.getAlbum(), song.getDuration(), extension, size);
    }
}
