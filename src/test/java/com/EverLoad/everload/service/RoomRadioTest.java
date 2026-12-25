package com.everload.everload.service;

import com.everload.everload.dto.RoomDto.Track;
import com.everload.everload.model.*;
import com.everload.everload.repository.*;
import org.junit.jupiter.api.*;

import java.util.*;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class RoomRadioTest {
    private final UserRepository users = mock(UserRepository.class);
    private final FavoriteTrackRepository favorites = mock(FavoriteTrackRepository.class);
    private final PlaybackHistoryRepository history = mock(PlaybackHistoryRepository.class);
    private final TrackMetadataCacheRepository library = mock(TrackMetadataCacheRepository.class);
    private final NasPathRepository nasPaths = mock(NasPathRepository.class);
    private final NasService nas = mock(NasService.class);
    private final RoomRadio radio = new RoomRadio(users, favorites, history, library, nasPaths, nas);

    @BeforeEach void files() { when(nas.isTrackAvailable(any(), any())).thenReturn(true); }

    private void person(String name, FavoriteTrack... likes) {
        User user = User.builder().username(name).build();
        when(users.findByUsername(name)).thenReturn(Optional.of(user));
        when(favorites.findByUser(same(user), any())).thenReturn(List.of(likes));
    }
    private static FavoriteTrack like(String path, long nasPathId) {
        return FavoriteTrack.builder().trackPath(path).title(path).nasPathId(nasPathId).build();
    }

    @Test void prefersWhatSeveralLikeAndDoesNotRepeat() {
        person("ana", like("a", 1), like("both", 1), like("video", -20));
        person("bea", like("both", 1), like("b", 1), like("video", -20));
        Set<String> heard = new HashSet<>();
        Set<String> first = new HashSet<>();
        for (int i = 0; i < 2; i++) {
            Track track = radio.pick(List.of("ana", "bea"), heard).orElseThrow();
            first.add(track.path()); heard.add(ListeningRoom.key(track));
            assertEquals("video".equals(track.path()) ? "ytmusic" : "nas", track.source());
        }
        assertEquals(Set.of("both", "video"), first);
        assertTrue(Set.of("a", "b").contains(radio.pick(List.of("ana", "bea"), heard).orElseThrow().path()));
    }

    @Test void skipsMissingFilesAndFallsBackToTheLibrary() {
        person("ana", like("gone", 1));
        when(nas.isTrackAvailable(1L, "gone")).thenReturn(false);
        NasPath path = new NasPath(); path.setId(1L);
        when(nasPaths.findAll()).thenReturn(List.of(path));
        when(library.findByNasPathId(1L)).thenReturn(List.of(TrackMetadataCache.builder().nasPathId(1L).relativePath("disco/x.mp3").duration(90).build()));
        Track track = radio.pick(List.of("ana"), Set.of()).orElseThrow();
        assertEquals("x.mp3", track.title());
        assertEquals(90, track.duration());
        assertTrue(radio.pick(List.of("ana"), Set.of("1:disco/x.mp3")).isEmpty());
    }
}
