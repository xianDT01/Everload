package com.everload.everload.controller;

import com.everload.everload.service.PresenceService;
import org.junit.jupiter.api.Test;
import org.springframework.security.core.userdetails.User;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;

class PresenceControllerTest {
    @Test
    void heartbeatReturnsTheCurrentAuthenticatedAccountRole() {
        PresenceService presence = mock(PresenceService.class);
        PresenceController controller = new PresenceController(presence);
        var principal = User.withUsername("listener").password("").roles("NAS_USER").build();

        var response = controller.heartbeat(principal).getBody();

        assertEquals("listener", response.username());
        assertEquals("NAS_USER", response.role());
        verify(presence).heartbeat("listener");
    }
}
