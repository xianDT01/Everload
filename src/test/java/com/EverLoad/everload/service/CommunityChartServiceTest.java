package com.everload.everload.service;

import com.everload.everload.repository.PlaybackHistoryRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

import java.util.ArrayList;
import java.util.List;
import java.util.function.Predicate;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class CommunityChartServiceTest {
    private PlaybackHistoryRepository history;
    private NasService nas;
    private CommunityChartService service;

    @BeforeEach void setup() {
        history = mock(PlaybackHistoryRepository.class); nas = mock(NasService.class);
        service = new CommunityChartService(history,nas);
        when(nas.trackAvailability(anyLong())).thenReturn(path -> true);
    }

    private Object[] row(long listener, String path, String artist, String album, long plays) {
        return new Object[]{listener,path,path,artist,album,1L,plays};
    }

    @Test void hidesSingleListenerSelectionsAndNeverSerializesIdentitiesOrCounts() throws Exception {
        when(history.findDiscoveryListening(any())).thenReturn(List.<Object[]>of(
                row(1,"shared.mp3","Band","Album",3), row(2,"shared.mp3","Band","Album",3),
                row(3,"shared.mp3","Band","Album",3), row(99,"private.mp3","Private band","Private album",100)));
        var result = service.charts("week",true);
        assertEquals(1,result.tracks().size()); assertEquals("shared.mp3",result.tracks().get(0).trackPath());
        assertEquals(1,result.artists().size()); assertEquals(1,result.albums().size());
        String json = new ObjectMapper().findAndRegisterModules().writeValueAsString(result);
        assertFalse(json.contains("listener")); assertFalse(json.contains("playCount")); assertFalse(json.contains("Private"));
    }

    @Test void capsOneListenersInfluenceAndExcludesUnavailableFiles() {
        List<Object[]> rows = new ArrayList<>();
        rows.add(row(1,"A.mp3","A","A",10000)); rows.add(row(2,"A.mp3","A","A",1)); rows.add(row(3,"A.mp3","A","A",1));
        for (long user=1; user<=3; user++) rows.add(row(user,"B.mp3","B","B",3));
        for (long user=1; user<=3; user++) rows.add(row(user,"gone.mp3","Missing","Missing",10000));
        when(history.findDiscoveryListening(any())).thenReturn(rows);
        when(nas.trackAvailability(1L)).thenReturn(path -> !path.equals("gone.mp3"));
        var result = service.charts("month",true);
        assertEquals(List.of("B.mp3","A.mp3"),result.tracks().stream().map(t -> t.trackPath()).toList());
        verify(nas,times(1)).trackAvailability(1L);
    }

    @Test void suppressesNasDataForBasicAccountsAndRejectsUnsupportedPeriods() {
        assertTrue(service.charts("all",false).tracks().isEmpty());
        verifyNoInteractions(history,nas);
        assertThrows(ResponseStatusException.class, () -> service.charts("today",true));
    }

    @Test void combinesArtistListenersAcrossSongsWithoutPublishingPrivateTracks() {
        when(history.findDiscoveryListening(any())).thenReturn(List.<Object[]>of(
                row(1,"a.mp3","Band","Album",1),row(2,"b.mp3","Band","Album",1),row(3,"c.mp3","Band","Album",1)));
        var result = service.charts("week",true);
        assertTrue(result.tracks().isEmpty());
        assertEquals(1,result.artists().size()); assertEquals(1,result.albums().size());
        assertTrue(result.artists().get(0).trackPath().isEmpty());
        assertTrue(result.albums().get(0).trackPath().isEmpty());
    }
}
