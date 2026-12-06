package com.everload.everload.controller;

import com.everload.everload.model.User;
import com.everload.everload.model.UserStatus;
import com.everload.everload.repository.UserRepository;
import com.everload.everload.service.ChatService;
import com.everload.everload.service.ChatServiceException;
import com.everload.everload.service.PresenceService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.time.LocalDateTime;
import java.time.Month;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class ChatControllerTest {

    private UserRepository userRepository;
    private PresenceService presenceService;
    private ChatService chatService;
    private ChatController controller;
    private UserDetails principal;

    @BeforeEach
    void setUp() {
        userRepository = mock(UserRepository.class);
        presenceService = mock(PresenceService.class);
        chatService = mock(ChatService.class);
        controller = new ChatController(chatService, userRepository, presenceService);
        principal = mock(UserDetails.class);
        when(principal.getUsername()).thenReturn("current");
    }

    @Test
    void activeUsersExcludeCurrentAndPendingAndRespectLastSeenPrivacy() {
        User current = user(1L, "current", UserStatus.ACTIVE);
        User offline = user(2L, "offline", UserStatus.ACTIVE);
        offline.setAvatarFilename("offline.jpg");
        offline.setShowLastSeen(true);
        offline.setLastSeen(LocalDateTime.of(2026, Month.JULY, 13, 8, 30));
        User online = user(3L, "online", UserStatus.ACTIVE);
        online.setLastSeen(LocalDateTime.of(2026, Month.JULY, 13, 8, 0));
        User pending = user(4L, "pending", UserStatus.PENDING);
        when(userRepository.findByUsername("current")).thenReturn(Optional.of(current));
        when(userRepository.findAll()).thenReturn(List.of(current, offline, online, pending));
        when(presenceService.isOnline("offline")).thenReturn(false);
        when(presenceService.isOnline("online")).thenReturn(true);

        List<Map<String, Object>> result = controller.getActiveUsers(principal).getBody();

        assertEquals(2, result.size());
        assertEquals("offline", result.get(0).get("username"));
        assertEquals("/api/user/avatar/img/offline.jpg", result.get(0).get("avatarUrl"));
        assertEquals("2026-07-13T08:30:00Z", result.get(0).get("lastSeen"));
        assertEquals("online", result.get(1).get("username"));
        assertNull(result.get(1).get("lastSeen"));
    }

    @Test
    void announcementDeletionRejectsMissingPermissionWithForbidden() {
        User current = user(1L, "current", UserStatus.ACTIVE);
        when(userRepository.findByUsername("current")).thenReturn(Optional.of(current));
        doThrow(new ChatServiceException("Only announcement administrators can delete messages"))
                .when(chatService).deleteAnnouncementMessage(2L, 3L, current);
        ResponseStatusException error = assertThrows(ResponseStatusException.class,
                () -> controller.deleteMessage(2L, 3L, principal));
        assertEquals(HttpStatus.FORBIDDEN, error.getStatusCode());
    }

    @Test
    void announcementDeletionReportsMissingMessageWithNotFound() {
        User current = user(1L, "current", UserStatus.ACTIVE);
        when(userRepository.findByUsername("current")).thenReturn(Optional.of(current));
        doThrow(new ChatServiceException("Message not found"))
                .when(chatService).deleteAnnouncementMessage(2L, 3L, current);
        ResponseStatusException error = assertThrows(ResponseStatusException.class,
                () -> controller.deleteMessage(2L, 3L, principal));
        assertEquals(HttpStatus.NOT_FOUND, error.getStatusCode());
    }

    private User user(Long id, String username, UserStatus status) {
        return User.builder().id(id).username(username).status(status).build();
    }
}
