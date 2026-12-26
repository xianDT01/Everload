package com.everload.everload.config;

import com.everload.everload.service.LogService;
import com.everload.everload.service.MusicService;
import org.junit.jupiter.api.Test;
import org.slf4j.MDC;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import java.io.IOException;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class BackgroundTasksTest {

    @Test void theSchedulerSurvivesAFailedCleanup() throws Exception {
        LogService logs = mock(LogService.class);
        MusicService music = mock(MusicService.class);
        LogScheduler scheduler = new LogScheduler(logs, music);
        when(logs.clearLog()).thenReturn(true).thenThrow(new IOException("en uso"));

        scheduler.autoClearLog();
        assertDoesNotThrow(scheduler::autoClearLog);
        scheduler.cleanTranscodeCache();
        doThrow(new IllegalStateException("disco")).when(music).cleanTranscodeCache();
        assertDoesNotThrow(scheduler::cleanTranscodeCache);

        verify(music, times(2)).cleanTranscodeCache();
    }

    @Test void eachApiRequestCarriesItsIdOnlyWhileItRuns() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/rooms");
        request.setServletPath("/api/rooms");
        MockHttpServletResponse response = new MockHttpServletResponse();
        String[] inside = new String[1];

        new RequestObservabilityFilter().doFilter(request, response, (req, res) -> inside[0] = MDC.get("requestId"));

        assertNotNull(inside[0]);
        assertEquals(inside[0], response.getHeader("X-Request-Id"));
        assertNotNull(response.getHeader("X-Response-Time-Ms"));
        assertNull(MDC.get("requestId"));
    }

    @Test void theIdIsReleasedWhenTheRequestFails() {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/x");
        request.setServletPath("/api/x");
        MockHttpServletResponse response = new MockHttpServletResponse();
        RequestObservabilityFilter filter = new RequestObservabilityFilter();
        assertThrows(IOException.class, () -> filter.doFilter(request, response, (req, res) -> { throw new IOException("roto"); }));
        assertNull(MDC.get("requestId"));
    }

    @Test void filesOutsideTheApiAreLeftAlone() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/index.html");
        request.setServletPath("/index.html");
        MockHttpServletResponse response = new MockHttpServletResponse();
        new RequestObservabilityFilter().doFilter(request, response, (req, res) -> {});
        assertNull(response.getHeader("X-Request-Id"));
    }
}
