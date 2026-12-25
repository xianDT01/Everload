package com.everload.everload.controller;

import com.everload.everload.model.Playlist;
import com.everload.everload.model.PlaylistTrack;
import com.everload.everload.model.User;
import com.everload.everload.repository.PlaylistRepository;
import com.everload.everload.repository.UserRepository;
import com.everload.everload.service.AutoPlaylistService;
import com.everload.everload.service.PlaylistImportService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

@RestController
@RequestMapping("/api/playlists")
@RequiredArgsConstructor
@PreAuthorize("hasAnyRole('ADMIN', 'NAS_USER', 'BASIC_USER')")
public class PlaylistActionsController {
    private final PlaylistRepository playlists;
    private final UserRepository users;
    private final PlaylistImportService importer;
    private final TransactionTemplate transactions;
    private final AutoPlaylistService automatic;

    private static final int MAX_SAVED = 500;

    public record ImportRequest(String url, String name) {}
    public record SaveRequest(String name, List<AutoPlaylistService.AutoTrack> tracks) {}

    /** Playlists that write themselves from what this person listens to. */
    @GetMapping("/auto")
    public List<AutoPlaylistService.AutoPlaylist> auto(@AuthenticationPrincipal UserDetails principal) {
        return automatic.forUser(user(principal));
    }

    /** A whole playlist at once: an automatic one, or what played in a room. */
    @PostMapping("/save")
    public Playlist save(@AuthenticationPrincipal UserDetails principal, @RequestBody SaveRequest request) {
        String name = request.name() == null ? "" : request.name().strip();
        List<AutoPlaylistService.AutoTrack> tracks = request.tracks() == null ? List.of() : request.tracks();
        boolean valid = !name.isEmpty() && name.length() <= 200 && !tracks.isEmpty() && tracks.size() <= MAX_SAVED
                && tracks.stream().allMatch(t -> t.trackPath() != null && !t.trackPath().isBlank() && t.trackPath().length() <= 255);
        if (!valid) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid playlist");
        User owner = user(principal);
        return transactions.execute(status -> {
            Playlist playlist = Playlist.builder().user(owner).name(name).build();
            Set<String> seen = new HashSet<>();
            for (AutoPlaylistService.AutoTrack t : tracks) {
                boolean online = "youtube".equals(t.source()) || "ytmusic".equals(t.source());
                long nasPathId = t.nasPathId() == null ? 0 : t.nasPathId();
                if (!seen.add(nasPathId + ":" + t.trackPath())) continue;
                playlist.getTracks().add(PlaylistTrack.builder().playlist(playlist).position(playlist.getTracks().size()).trackPath(t.trackPath())
                        .title(t.title() == null || t.title().isBlank() ? t.trackPath() : cut(t.title())).artist(cut(t.artist())).album(cut(t.album()))
                        .source(online ? t.source() : "nas").nasPathId(nasPathId).durationSeconds(t.durationSeconds()).build());
            }
            return playlists.save(playlist);
        });
    }

    private static String cut(String text) { return text == null || text.length() <= 255 ? text : text.substring(0, 255); }

    private User user(UserDetails principal) {
        return users.findByUsername(principal.getUsername())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED));
    }

    @GetMapping("/{id}")
    public Playlist get(@AuthenticationPrincipal UserDetails principal, @PathVariable Long id) {
        return playlists.findReadable(id, user(principal))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    @PostMapping("/{id}/duplicate")
    public Playlist duplicate(@AuthenticationPrincipal UserDetails principal, @PathVariable Long id) {
        User owner = user(principal);
        return transactions.execute(status -> {
            Playlist original = playlists.findReadable(id, owner)
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
            Playlist copy = Playlist.builder().user(owner).name(original.getName().substring(0, Math.min(190, original.getName().length())) + " (copy)").build();
            for (PlaylistTrack t : original.getTracks()) {
                copy.getTracks().add(PlaylistTrack.builder().playlist(copy).position(copy.getTracks().size())
                        .trackPath(t.getTrackPath()).title(t.getTitle()).artist(t.getArtist()).album(t.getAlbum())
                        .source(t.getSource()).nasPathId(t.getNasPathId()).durationSeconds(t.getDurationSeconds()).build());
            }
            return playlists.save(copy);
        });
    }

    @PostMapping("/import")
    public Map<String, Object> importPlaylist(@AuthenticationPrincipal UserDetails principal, @RequestBody ImportRequest request) {
        User owner = user(principal);
        if (request.name() == null || request.name().isBlank() || request.name().trim().length() > 200) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid playlist name");
        }
        PlaylistImportService.Imported result;
        try {
            result = importer.read(request.url());
        } catch (IllegalArgumentException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid or unavailable playlist");
        } catch (RuntimeException e) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Playlist provider unavailable");
        }
        Playlist saved = transactions.execute(status -> {
            Playlist playlist = Playlist.builder().user(owner).name(request.name().trim()).build();
            for (PlaylistTrack track : result.tracks()) {
                track.setPlaylist(playlist);
                track.setPosition(playlist.getTracks().size());
                playlist.getTracks().add(track);
            }
            return playlists.save(playlist);
        });
        return Map.of("playlist", saved, "skipped", result.skipped(), "spotifySource", result.spotifySource());
    }
}
