package com.everload.everload.service;

import com.everload.everload.dto.ChatGroupDto;
import com.everload.everload.dto.CreateGroupRequest;
import com.everload.everload.dto.SendMessageRequest;
import com.everload.everload.model.ChatGroup;
import com.everload.everload.model.ChatMessage;
import com.everload.everload.model.GroupMember;
import com.everload.everload.model.GroupType;
import com.everload.everload.model.MemberRole;
import com.everload.everload.model.MessageType;
import com.everload.everload.model.Role;
import com.everload.everload.model.User;
import com.everload.everload.model.UserStatus;
import com.everload.everload.repository.ChatGroupReadRepository;
import com.everload.everload.repository.ChatGroupRepository;
import com.everload.everload.repository.ChatMessageRepository;
import com.everload.everload.repository.GroupMemberRepository;
import com.everload.everload.repository.PersonalChatStickerRepository;
import com.everload.everload.repository.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.function.Executable;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.web.server.ResponseStatusException;

import java.time.LocalDateTime;
import java.time.Month;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** Who may do what in a group, with the memberships kept in a list instead of a database. */
class ChatGroupsTest {
    private final ChatGroupRepository groups = mock(ChatGroupRepository.class);
    private final GroupMemberRepository members = mock(GroupMemberRepository.class);
    private final ChatMessageRepository messages = mock(ChatMessageRepository.class);
    private final UserRepository users = mock(UserRepository.class);
    private final AvatarService avatars = mock(AvatarService.class);
    private final List<GroupMember> memberships = new ArrayList<>();
    private final ChatService chat = new ChatService(groups, members, messages, users, mock(PresenceService.class), avatars,
            mock(NotificationService.class), mock(PersonalChatStickerRepository.class), mock(ChatGroupReadRepository.class),
            mock(com.everload.everload.repository.ChatReactionRepository.class));

    private final User ana = user(1L, "ana"), beto = user(2L, "beto"), cris = user(3L, "cris");
    private final ChatGroup band = group(10L, GroupType.GROUP, ana);

    @BeforeEach void repositories() {
        when(groups.save(any())).thenAnswer(call -> {
            ChatGroup group = call.getArgument(0);
            if (group.getId() == null) group.setId(99L);
            return group;
        });
        when(members.save(any())).thenAnswer(call -> { memberships.add(call.getArgument(0)); return call.getArgument(0); });
        when(members.findByGroup(any())).thenAnswer(call -> memberships.stream().filter(member -> member.getGroup() == call.getArgument(0)).toList());
        when(members.countByGroup(any())).thenAnswer(call -> memberships.stream().filter(member -> member.getGroup() == call.getArgument(0)).count());
        when(members.findByGroupAndUser(any(), any())).thenAnswer(call -> find(call.getArgument(0), call.getArgument(1)));
        when(members.existsByGroupAndUser(any(), any())).thenAnswer(call -> find(call.getArgument(0), call.getArgument(1)).isPresent());
        when(messages.save(any())).thenAnswer(call -> call.getArgument(0));
        join(band, ana, MemberRole.ADMIN);
        join(band, beto, MemberRole.MEMBER);
    }

    @Test void creatingAGroupInvitesOnlyThePeopleThatExist() {
        CreateGroupRequest request = new CreateGroupRequest();
        request.setName("Fiesta");
        request.setType("GROUP");
        request.setMemberUsernames(List.of("ana", "beto", "nadie"));

        ChatGroupDto created = chat.createGroup(request, ana);

        assertEquals(2, created.getMemberCount());
        assertEquals("ADMIN", created.getCurrentUserRole());
        assertEquals("ana", created.getCreatedByUsername());
    }

    @Test void aPrivateChatIsReusedInsteadOfDuplicated() {
        ChatGroupDto first = chat.getOrCreatePrivateChat(ana, cris);
        ChatGroup stored = memberships.get(memberships.size() - 1).getGroup();
        when(groups.findGroupsByUserId(1L)).thenReturn(List.of(band, stored));

        ChatGroupDto second = chat.getOrCreatePrivateChat(ana, cris);

        assertEquals(first.getId(), second.getId());
        assertEquals("cris", second.getPrivatePartnerUsername());
        verify(groups).save(any());
    }

    @Test void theLatestConversationComesFirstAndNewcomersEnterTheAnnouncements() {
        ChatGroup news = group(11L, GroupType.ANNOUNCEMENT, ana);
        when(groups.findAllByType(GroupType.ANNOUNCEMENT)).thenReturn(List.of(news));
        when(groups.findGroupsByUserId(2L)).thenReturn(List.of(news, band));
        when(messages.findFirstByGroupOrderBySentAtDescIdDesc(band)).thenReturn(Optional.of(ChatMessage.builder().group(band).sender(ana)
                .messageType(MessageType.TEXT).content("hola").sentAt(LocalDateTime.of(2026, Month.JANUARY, 1, 0, 0)).build()));

        List<ChatGroupDto> list = chat.getGroupsForUser(beto);

        assertEquals(List.of(10L, 11L), list.stream().map(ChatGroupDto::getId).toList());
        assertEquals(MemberRole.READONLY, find(news, beto).orElseThrow().getRole());
    }

    @Test void onlyAdminsInviteAndNobodyIsInvitedTwice() {
        refuses("Only admins can add members", () -> chat.addMember(10L, "cris", beto));
        chat.addMember(10L, "cris", ana);
        chat.addMember(10L, "cris", ana);
        assertEquals(1, memberships.stream().filter(member -> member.getUser() == cris).count());
    }

    @Test void onlyAdminsRenameAndPrivateChatsKeepTheirName() throws Exception {
        refuses("Only admins can edit group info", () -> chat.updateGroupInfo(10L, "x", "y", beto));
        assertEquals("Nueva", chat.updateGroupInfo(10L, "Nueva", "desc", ana).getName());
        group(12L, GroupType.PRIVATE, ana);
        refuses("Cannot modify this group type", () -> chat.updateGroupInfo(12L, "x", "y", ana));

        MockMultipartFile image = new MockMultipartFile("file", new byte[] {1});
        when(avatars.uploadGroupAvatar(10L, null, image)).thenReturn("g.png");
        assertEquals("g.png", chat.updateGroupImage(10L, image, ana));
        assertEquals("g.png", band.getImageFilename());
    }

    @Test void onlyTheCreatorHandsOutRoles() {
        refuses("Only the group creator can manage admin roles", () -> chat.updateMemberRole(10L, "ana", "MEMBER", beto));
        refuses("Cannot change the role of the creator", () -> chat.updateMemberRole(10L, "ana", "MEMBER", ana));
        refuses("Target is not a member", () -> chat.updateMemberRole(10L, "cris", "ADMIN", ana));
        refuses("Invalid role", () -> chat.updateMemberRole(10L, "beto", "DIOS", ana));
        chat.updateMemberRole(10L, "beto", "admin", ana);
        assertEquals(MemberRole.ADMIN, find(band, beto).orElseThrow().getRole());
    }

    @Test void theCreatorCannotBeThrownOut() {
        refuses("Only admins can kick members", () -> chat.kickMember(10L, "ana", beto));
        refuses("Use leave action instead", () -> { find(band, beto).orElseThrow().setRole(MemberRole.ADMIN); chat.kickMember(10L, "beto", beto); });
        refuses("Cannot kick the group creator", () -> chat.kickMember(10L, "ana", beto));
        refuses("Target is not a member", () -> chat.kickMember(10L, "cris", ana));
        GroupMember leaving = find(band, beto).orElseThrow();
        chat.kickMember(10L, "beto", ana);
        verify(members).delete(leaving);
    }

    @Test void leavingRemovesTheMemberAndTheCreatorTakesTheGroupAlong() {
        GroupMember leaving = find(band, beto).orElseThrow();
        chat.leaveGroup(10L, beto);
        verify(members).delete(leaving);
        verify(groups, never()).delete(band);
        chat.leaveGroup(10L, ana);
        verify(messages).deleteByGroup(band);
        verify(groups).delete(band);
        group(12L, GroupType.PRIVATE, ana);
        group(13L, GroupType.ANNOUNCEMENT, ana);
        refuses("Cannot leave private chat, delete it instead.", () -> chat.leaveGroup(12L, ana));
        refuses("Cannot leave announcement channel", () -> chat.leaveGroup(13L, beto));
    }

    @Test void onlyAdminsEmptyOrDeleteAGroupButEitherSideMayDeleteAPrivateChat() {
        refuses("Only group admins can clear messages", () -> chat.clearGroupMessages(10L, beto));
        refuses("Only group admins can delete the group", () -> chat.deleteGroupByUser(10L, beto));
        chat.clearGroupMessages(10L, ana);
        verify(messages).detachRepliesToGroup(10L);
        ChatGroup pair = group(12L, GroupType.PRIVATE, ana);
        join(pair, beto, MemberRole.MEMBER);
        chat.deleteGroupByUser(12L, beto);
        verify(groups).delete(pair);
    }

    @Test void moderationWorksWithoutBeingAMemberExceptOnAnnouncements() {
        when(groups.findAll()).thenReturn(List.of(band));
        assertEquals(1, chat.adminGetAllGroups().size());
        GroupMember leaving = find(band, beto).orElseThrow();
        chat.adminRemoveMember(10L, "beto");
        chat.adminRemoveMember(10L, "nadie");
        verify(members).delete(leaving);
        chat.adminDeleteMessage(5L);
        verify(messages).deleteById(5L);
        chat.adminDeleteGroup(10L);
        verify(groups).delete(band);
        group(13L, GroupType.ANNOUNCEMENT, ana);
        refuses("Cannot delete announcement channel", () -> chat.adminDeleteGroup(13L));
    }

    @Test void theAnnouncementChannelIsCreatedOnceWithEveryActiveUser() {
        User admin = user(9L, "admin");
        admin.setRole(Role.ADMIN);
        admin.setStatus(UserStatus.ACTIVE);
        beto.setStatus(UserStatus.ACTIVE);
        cris.setStatus(UserStatus.PENDING);
        when(users.findAll()).thenReturn(List.of(admin, beto, cris));
        when(groups.findAllByType(GroupType.ANNOUNCEMENT)).thenReturn(List.of());

        chat.ensureAnnouncementChannel();

        List<GroupMember> joined = memberships.stream().filter(member -> member.getGroup().getType() == GroupType.ANNOUNCEMENT).toList();
        assertEquals(List.of("admin", "beto"), joined.stream().map(member -> member.getUser().getUsername()).toList());
        assertEquals(List.of(MemberRole.ADMIN, MemberRole.READONLY), joined.stream().map(GroupMember::getRole).toList());
    }

    @Test void aRoomInvitationNeedsTheCodeOfARoom() {
        SendMessageRequest wrong = SendMessageRequest.builder().messageType("ROOM").videoId("<script>").build();
        assertThrows(ResponseStatusException.class, () -> chat.sendMessage(10L, wrong, ana));
        SendMessageRequest invitation = SendMessageRequest.builder().messageType("ROOM").videoId("abcde12345").content("ven").build();
        assertEquals("ROOM", chat.sendMessage(10L, invitation, ana).getMessageType());
    }

    @Test void searchingLooksOnlyInsideAndAtMostFifty() {
        assertTrue(chat.searchMessages(10L, "  ", ana).isEmpty());
        ChatMessage found = ChatMessage.builder().group(band).sender(ana).messageType(MessageType.TEXT).content("hola").build();
        when(messages.findByGroupAndContentContainingIgnoreCaseOrderBySentAtDesc(band, "hola"))
                .thenReturn(java.util.Collections.nCopies(60, found));
        assertEquals(50, chat.searchMessages(10L, " hola ", ana).size());
        refuses("Access denied", () -> chat.searchMessages(10L, "hola", cris));
        assertNull(find(band, cris).orElse(null));
    }

    private void refuses(String reason, Executable action) {
        assertEquals(reason, assertThrows(ChatServiceException.class, action).getMessage());
    }

    private Optional<GroupMember> find(ChatGroup group, User user) {
        return memberships.stream().filter(member -> member.getGroup() == group && member.getUser() == user).findFirst();
    }

    private void join(ChatGroup group, User user, MemberRole role) {
        memberships.add(GroupMember.builder().group(group).user(user).role(role).build());
    }

    private User user(Long id, String username) {
        User user = User.builder().id(id).username(username).build();
        when(users.findByUsername(username)).thenReturn(Optional.of(user));
        return user;
    }

    private ChatGroup group(Long id, GroupType type, User creator) {
        ChatGroup group = ChatGroup.builder().id(id).name("grupo " + id).type(type).createdBy(creator).build();
        when(groups.findById(id)).thenReturn(Optional.of(group));
        return group;
    }
}
