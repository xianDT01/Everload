package com.everload.everload.service;

import com.everload.everload.model.User;
import com.everload.everload.repository.UserRepository;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import java.time.Instant;
import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class PresenceServiceTest {
    private final UserRepository users = mock(UserRepository.class);
    private final PresenceService presence = new PresenceService(users);

    @Test void aHeartbeatKeepsAUserOnlineUntilTheyLeave() {
        User ana = User.builder().id(1L).username("ana").build();
        when(users.findByUsername("ana")).thenReturn(Optional.of(ana));

        assertFalse(presence.isOnline("ana"));
        presence.heartbeat("ana");
        assertTrue(presence.isOnline("ana"));
        presence.setOffline("ana");

        assertFalse(presence.isOnline("ana"));
        assertNotNull(ana.getLastSeen());
        verify(users).save(ana);
    }

    @Test void theCleanupForgetsWhoClosedTheTabAndRefreshesTheRest() {
        User ana = User.builder().id(1L).username("ana").build();
        User beto = User.builder().id(2L).username("beto").build();
        when(users.findByUsername("ana")).thenReturn(Optional.of(ana));
        when(users.findByUsername("beto")).thenReturn(Optional.of(beto));
        presence.heartbeat("ana");
        Map<String, Instant> online = online();
        online.put("beto", Instant.now().minusSeconds(600));
        assertFalse(presence.isOnline("beto"));

        presence.flushAndCleanup();

        assertTrue(online.containsKey("ana"));
        assertFalse(online.containsKey("beto"));
        assertNotNull(ana.getLastSeen());
        assertNotNull(beto.getLastSeen());
    }

    @Test void anUnknownUserIsNotStored() {
        when(users.findByUsername("nadie")).thenReturn(Optional.empty());
        presence.setOffline("nadie");
        verify(users, never()).save(any());
    }

    @SuppressWarnings("unchecked")
    private Map<String, Instant> online() {
        return (Map<String, Instant>) ReflectionTestUtils.getField(presence, "onlineMap");
    }
}
