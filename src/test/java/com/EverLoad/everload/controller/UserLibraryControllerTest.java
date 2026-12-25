package com.everload.everload.controller;

import com.everload.everload.dto.FavoriteTrackRequest;
import com.everload.everload.dto.PlaybackHistoryRequest;
import com.everload.everload.model.FavoriteTrack;
import com.everload.everload.model.PlaybackHistory;
import com.everload.everload.model.User;
import com.everload.everload.repository.FavoriteTrackRepository;
import com.everload.everload.repository.PlaybackHistoryRepository;
import com.everload.everload.repository.UserRepository;
import com.everload.everload.service.NasService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.security.core.userdetails.UserDetails;

import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class UserLibraryControllerTest {

    private FavoriteTrackRepository favorites;
    private PlaybackHistoryRepository history;
    private UserLibraryController controller;
    private NasService nasService;
    private User user;
    private UserDetails principal;

    @BeforeEach
    void setUp() {
        favorites = mock(FavoriteTrackRepository.class);
        history = mock(PlaybackHistoryRepository.class);
        UserRepository users = mock(UserRepository.class);
        nasService = mock(NasService.class);
        controller = new UserLibraryController(favorites, history, users, nasService, new com.everload.everload.service.ListeningRecapService(history));
        user = User.builder().username("xianDT").build();
        principal = mock(UserDetails.class);
        when(principal.getUsername()).thenReturn("xianDT");
        when(users.findByUsername("xianDT")).thenReturn(Optional.of(user));
    }

    @Test
    void favoriteAndHistoryResponsesExposeMissingNasFiles() {
        FavoriteTrack favorite = FavoriteTrack.builder().trackPath("gone.mp3").nasPathId(1L).build();
        PlaybackHistory entry = PlaybackHistory.builder().trackPath("gone.mp3").nasPathId(1L).build();
        when(favorites.findByUser(eq(user), any())).thenReturn(List.of(favorite));
        when(history.findByUserOrderByPlayedAtDesc(eq(user), any())).thenReturn(List.of(entry));
        when(nasService.isTrackAvailable(1L, "gone.mp3")).thenReturn(false);

        assertEquals(Boolean.FALSE, controller.getFavorites(principal).getBody().get(0).getAvailable());
        assertEquals(Boolean.FALSE, controller.getHistory(principal, 50).getBody().get(0).getAvailable());
    }

    @Test
    void toggleFavoriteBuildsServerOwnedEntity() {
        FavoriteTrackRequest request = new FavoriteTrackRequest(
                "mixes/track.mp3", "Track", "Artist", "Album", 7L);
        when(favorites.findByUserAndTrackPathAndNasPathId(user, request.trackPath(), request.nasPathId()))
                .thenReturn(Optional.empty());

        controller.toggleFavorite(principal, request);

        ArgumentCaptor<FavoriteTrack> captor = ArgumentCaptor.forClass(FavoriteTrack.class);
        verify(favorites).save(captor.capture());
        FavoriteTrack saved = captor.getValue();
        assertSame(user, saved.getUser());
        assertEquals(request.trackPath(), saved.getTrackPath());
        assertEquals(request.title(), saved.getTitle());
        assertNull(saved.getId());
        assertNull(saved.getCreatedAt());
    }

    @Test
    void addHistoryBuildsServerOwnedEntity() {
        PlaybackHistoryRequest request = new PlaybackHistoryRequest(
                "sets/live.flac", "Live", "Artist", "Album", 9L, 180, true);

        controller.addHistory(principal, request);

        ArgumentCaptor<PlaybackHistory> captor = ArgumentCaptor.forClass(PlaybackHistory.class);
        verify(history).save(captor.capture());
        PlaybackHistory saved = captor.getValue();
        assertSame(user, saved.getUser());
        assertEquals(request.trackPath(), saved.getTrackPath());
        assertEquals(request.durationSeconds(), saved.getDurationSeconds());
        assertEquals(request.completed(), saved.getCompleted());
        assertNull(saved.getId());
        assertNull(saved.getPlayedAt());
    }

    @Test
    void statsMapTopTracksAndTotalPlayCount() {
        when(history.countByUser(user)).thenReturn(7L);
        when(history.findTopPlayedByUser(eq(user), any())).thenReturn(List.<Object[]>of(
                new Object[]{"track.mp3", "Track", "Artist", "Album", 4L, 3L}
        ));

        Map<?, ?> body = (Map<?, ?>) controller.getStats(principal, 10).getBody();
        List<?> tracks = (List<?>) body.get("topTracks");
        Map<?, ?> track = (Map<?, ?>) tracks.get(0);

        assertEquals(7L, body.get("totalPlays"));
        assertEquals("track.mp3", track.get("trackPath"));
        assertEquals(3L, track.get("playCount"));
    }

    @Test
    void topArtistsMapRepositoryRows() {
        when(history.findTopArtistsByUser(eq(user), any())).thenReturn(List.<Object[]>of(
                new Object[]{"Artist", 5L}
        ));

        List<?> body = (List<?>) controller.getTopArtists(principal, 20).getBody();
        Map<?, ?> artist = (Map<?, ?>) body.get(0);

        assertEquals("Artist", artist.get("artist"));
        assertEquals(5L, artist.get("playCount"));
    }

    @Test
    void communityDiscoverReturnsAggregatedMetadataWithoutUserOrPathData() {
        when(history.findCommunityTopArtists(any())).thenReturn(List.<Object[]>of(
                new Object[]{"Artist", 12L, 3L}
        ));
        when(history.findCommunityTopTracks(any())).thenReturn(List.<Object[]>of(
                new Object[]{"Track", "Artist", "Album", 8L, 2L}
        ));

        var response = controller.getCommunityDiscover(40).getBody();

        assertNotNull(response);
        assertEquals("Artist", response.topArtists().get(0).artist());
        assertEquals(12L, response.topArtists().get(0).playCount());
        assertEquals("Track", response.topTracks().get(0).title());
        assertEquals(8L, response.topTracks().get(0).playCount());
        verify(history).findCommunityTopArtists(argThat(page -> page.getPageSize() == 40));
        verify(history).findCommunityTopTracks(argThat(page -> page.getPageSize() == 40));
    }

    @Test
    void communityDiscoverClampsLimits() {
        controller.getCommunityDiscover(500);

        verify(history).findCommunityTopArtists(argThat(page -> page.getPageSize() == 100));
        verify(history).findCommunityTopTracks(argThat(page -> page.getPageSize() == 100));
    }
}
