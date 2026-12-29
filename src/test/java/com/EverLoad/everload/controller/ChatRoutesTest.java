package com.everload.everload.controller;

import com.everload.everload.dto.*;
import com.everload.everload.model.User;
import com.everload.everload.repository.UserRepository;
import com.everload.everload.service.*;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.MockMvc;

import java.util.List;
import java.util.Map;
import java.util.Optional;

import static com.everload.everload.controller.SignedInMvc.NAME;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

/** Chat and notification routes: every action runs as the person signed in. */
class ChatRoutesTest {
    private final ChatService chat = mock(ChatService.class);
    private final NotificationService notifications = mock(NotificationService.class);
    private final UserRepository users = mock(UserRepository.class);
    private final User ana = User.builder().id(1L).username(NAME).build();
    private MockMvc mvc;

    @BeforeEach void setUp() {
        mvc = SignedInMvc.of(new ChatController(chat, users, mock(PresenceService.class)));
        when(users.findByUsername(NAME)).thenReturn(Optional.of(ana));
    }

    @AfterEach void signOut() { SignedInMvc.signOut(); }

    @Test void groupsAndMessages() throws Exception {
        when(chat.getGroupsForUser(ana)).thenReturn(List.of(ChatGroupDto.builder().id(4L).name("Peña").build()));
        when(chat.createGroup(any(), eq(ana))).thenReturn(ChatGroupDto.builder().id(5L).build());
        when(chat.getMessages(4L, ana, null)).thenReturn(List.of(ChatMessageDto.builder().id(9L).content("hola").build()));
        when(chat.searchMessages(4L, "hol", ana)).thenReturn(List.of(ChatMessageDto.builder().id(9L).build()));
        when(chat.sendMessage(eq(4L), any(), eq(ana))).thenReturn(ChatMessageDto.builder().id(10L).build());

        mvc.perform(get("/api/chat/groups")).andExpect(jsonPath("$[0].name").value("Peña"));
        mvc.perform(post("/api/chat/groups").contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"Peña\",\"type\":\"GROUP\"}"))
                .andExpect(jsonPath("$.id").value(5));
        mvc.perform(get("/api/chat/groups/4/messages")).andExpect(jsonPath("$[0].content").value("hola"));
        mvc.perform(get("/api/chat/groups/4/messages/search").param("q", "hol")).andExpect(jsonPath("$[0].id").value(9));
        mvc.perform(post("/api/chat/groups/4/messages").contentType(MediaType.APPLICATION_JSON).content("{\"content\":\"hey\"}"))
                .andExpect(jsonPath("$.id").value(10));
        when(chat.getMessages(4L, ana, 9L)).thenReturn(List.of(ChatMessageDto.builder().id(8L).build()));
        when(chat.editMessage(4L, 9L, "adiós", ana)).thenReturn(ChatMessageDto.builder().id(9L).edited(true).build());
        when(chat.react(4L, 9L, "👍", ana)).thenReturn(ChatMessageDto.builder().id(9L).build());
        mvc.perform(get("/api/chat/groups/4/messages").param("before", "9")).andExpect(jsonPath("$[0].id").value(8));
        mvc.perform(put("/api/chat/groups/4/messages/9").contentType(MediaType.APPLICATION_JSON).characterEncoding("UTF-8").content("{\"content\":\"adiós\"}")).andExpect(jsonPath("$.edited").value(true));
        mvc.perform(post("/api/chat/groups/4/messages/9/reactions").contentType(MediaType.APPLICATION_JSON).characterEncoding("UTF-8").content("{\"emoji\":\"👍\"}")).andExpect(jsonPath("$.id").value(9));
        mvc.perform(delete("/api/chat/groups/4/messages")).andExpect(status().isOk());
        mvc.perform(delete("/api/chat/groups/4/messages/9")).andExpect(status().isOk());
        mvc.perform(delete("/api/chat/groups/4")).andExpect(status().isOk());

        verify(chat).clearGroupMessages(4L, ana);
        verify(chat).deleteMessage(4L, 9L, ana);
        verify(chat).deleteGroupByUser(4L, ana);
    }

    @Test void membersRolesAndReadMarks() throws Exception {
        when(chat.getGroupMembers(4L, ana)).thenReturn(List.of(Map.of("username", "bea")));
        when(chat.getReadStatus(4L, ana)).thenReturn(Map.of("bea", "2026-01-01T10:00:00Z"));
        User bea = User.builder().id(2L).username("bea").build();
        when(users.findByUsername("bea")).thenReturn(Optional.of(bea));
        when(chat.getOrCreatePrivateChat(ana, bea)).thenReturn(ChatGroupDto.builder().id(8L).build());

        mvc.perform(get("/api/chat/groups/4/members")).andExpect(jsonPath("$[0].username").value("bea"));
        mvc.perform(post("/api/chat/groups/4/members").contentType(MediaType.APPLICATION_JSON).content("{\"username\":\"leo\"}")).andExpect(status().isOk());
        mvc.perform(put("/api/chat/groups/4/members/leo/role").contentType(MediaType.APPLICATION_JSON).content("{\"role\":\"ADMIN\"}")).andExpect(status().isOk());
        mvc.perform(delete("/api/chat/groups/4/members/leo")).andExpect(status().isOk());
        mvc.perform(post("/api/chat/groups/4/leave")).andExpect(status().isOk());
        mvc.perform(post("/api/chat/groups/4/mark-read")).andExpect(status().isOk());
        mvc.perform(get("/api/chat/groups/4/read-status")).andExpect(jsonPath("$.bea").value("2026-01-01T10:00:00Z"));
        mvc.perform(post("/api/chat/private/bea")).andExpect(jsonPath("$.id").value(8));

        verify(chat).addMember(4L, "leo", ana);
        verify(chat).updateMemberRole(4L, "leo", "ADMIN", ana);
        verify(chat).kickMember(4L, "leo", ana);
        verify(chat).leaveGroup(4L, ana);
        verify(chat).markRead(4L, ana);
    }

    @Test void groupInfoAndPictureReportWhatWentWrong() throws Exception {
        when(chat.updateGroupInfo(4L, "Nuevo", "Texto", ana)).thenReturn(ChatGroupDto.builder().name("Nuevo").build());
        MockMultipartFile image = new MockMultipartFile("file", "a.png", "image/png", new byte[]{1});
        when(chat.updateGroupImage(eq(4L), any(), eq(ana))).thenReturn("group.png").thenThrow(new IllegalArgumentException("Too big"));

        mvc.perform(put("/api/chat/groups/4/info").contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"Nuevo\",\"description\":\"Texto\"}"))
                .andExpect(jsonPath("$.name").value("Nuevo"));
        mvc.perform(multipart("/api/chat/groups/4/avatar").file(image)).andExpect(jsonPath("$.imageFilename").value("group.png"));
        mvc.perform(multipart("/api/chat/groups/4/avatar").file(image)).andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("Too big"));
    }

    @Test void notificationsBelongToWhoeverIsSignedIn() throws Exception {
        MockMvc bell = SignedInMvc.of(new NotificationController(notifications, users));
        when(notifications.getNotificationsForUser(ana)).thenReturn(List.of());
        when(notifications.getUnreadCount(ana)).thenReturn(3L);

        bell.perform(get("/api/notifications")).andExpect(status().isOk());
        bell.perform(get("/api/notifications/unread-count")).andExpect(jsonPath("$.count").value(3));
        bell.perform(post("/api/notifications/mark-all-read")).andExpect(status().isOk());
        bell.perform(post("/api/notifications/6/read")).andExpect(status().isOk());

        verify(notifications).markAllRead(ana);
        verify(notifications).markRead(6L, ana);
    }
}
