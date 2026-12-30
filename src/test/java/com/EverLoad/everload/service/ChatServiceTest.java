package com.everload.everload.service;

import com.everload.everload.dto.ChatMessageDto;
import com.everload.everload.dto.SendMessageRequest;
import com.everload.everload.model.ChatGroup;
import com.everload.everload.model.ChatGroupRead;
import com.everload.everload.model.ChatMessage;
import com.everload.everload.model.GroupType;
import com.everload.everload.model.GroupMember;
import com.everload.everload.model.MemberRole;
import com.everload.everload.model.MessageType;
import com.everload.everload.model.Role;
import com.everload.everload.model.User;
import com.everload.everload.model.UserStatus;
import com.everload.everload.repository.ChatGroupReadRepository;
import com.everload.everload.repository.ChatGroupRepository;
import com.everload.everload.repository.ChatMessageRepository;
import com.everload.everload.repository.GroupMemberRepository;
import com.everload.everload.repository.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.web.multipart.MultipartFile;

import java.time.LocalDateTime;
import java.time.Month;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.mockito.ArgumentMatchers.any;

class ChatServiceTest {

    private ChatGroupRepository groupRepository;
    private GroupMemberRepository memberRepository;
    private ChatMessageRepository messageRepository;
    private ChatGroupReadRepository readRepository;
    private UserRepository userRepository;
    private PresenceService presenceService;
    private NotificationService notificationService;
    private ChatService service;
    private com.everload.everload.repository.PersonalChatStickerRepository personalStickers;

    @BeforeEach
    void setUp() {
        groupRepository = mock(ChatGroupRepository.class);
        memberRepository = mock(GroupMemberRepository.class);
        messageRepository = mock(ChatMessageRepository.class);
        readRepository = mock(ChatGroupReadRepository.class);
        userRepository = mock(UserRepository.class);
        presenceService = mock(PresenceService.class);
        notificationService = mock(NotificationService.class);
        personalStickers = mock(com.everload.everload.repository.PersonalChatStickerRepository.class);
        service = new ChatService(
                groupRepository,
                memberRepository,
                messageRepository,
                userRepository,
                presenceService,
                mock(AvatarService.class),
                notificationService,
                personalStickers,
                readRepository,
                mock(com.everload.everload.repository.ChatReactionRepository.class)
        );
    }

    @Test
    void markReadCreatesRecordWithCurrentTimestamp() {
        User user = user(1L, "xian");
        ChatGroup group = group(2L);
        when(groupRepository.findById(2L)).thenReturn(Optional.of(group));
        when(memberRepository.existsByGroupAndUser(group, user)).thenReturn(true);
        when(readRepository.findByUserAndGroup(user, group)).thenReturn(Optional.empty());

        service.markRead(2L, user);

        ArgumentCaptor<ChatGroupRead> captor = ArgumentCaptor.forClass(ChatGroupRead.class);
        verify(readRepository).save(captor.capture());
        assertEquals(user, captor.getValue().getUser());
        assertEquals(group, captor.getValue().getGroup());
        assertNotNull(captor.getValue().getLastReadAt());
    }

    @Test
    void getReadStatusFormatsEveryMemberTimestamp() {
        User requester = user(1L, "requester");
        User member = user(3L, "member");
        ChatGroup group = group(2L);
        LocalDateTime readAt = LocalDateTime.of(2026, Month.JULY, 12, 20, 30);
        when(groupRepository.findById(2L)).thenReturn(Optional.of(group));
        when(memberRepository.existsByGroupAndUser(group, requester)).thenReturn(true);
        when(readRepository.findByGroup(group)).thenReturn(List.of(
                ChatGroupRead.builder().user(member).group(group).lastReadAt(readAt).build()
        ));

        Map<String, String> result = service.getReadStatus(2L, requester);

        assertEquals(readAt.atOffset(ZoneOffset.UTC).format(DateTimeFormatter.ISO_OFFSET_DATE_TIME),
                result.get("member"));
    }

    @Test
    void getMessagesBuildsYoutubeBuzzAndReplyPreviews() {
        User user = user(1L, "xian");
        ChatGroup group = group(2L);
        ChatMessage youtube = message(10L, group, user, MessageType.YOUTUBE_SHARE, null, "Demo video", null);
        ChatMessage buzz = message(11L, group, user, MessageType.BUZZ, "", null, youtube);
        ChatMessage text = message(12L, group, user, MessageType.TEXT, "hello", null, buzz);
        when(groupRepository.findById(2L)).thenReturn(Optional.of(group));
        when(memberRepository.existsByGroupAndUser(group, user)).thenReturn(true);
        when(messageRepository.findTop100ByGroupOrderBySentAtDescIdDesc(group))
                .thenReturn(new ArrayList<>(List.of(text, buzz, youtube)));

        List<ChatMessageDto> result = service.getMessages(2L, user, null);

        assertEquals(3, result.size());
        assertEquals("YOUTUBE_SHARE", result.get(0).getMessageType());
        assertEquals("🎬 Demo video", result.get(1).getReplyToContent());
        assertEquals("Zumbido", result.get(2).getReplyToContent());
    }

    @Test
    void getGroupsMapsPrivatePartnerAndLastMessage() {
        User current = user(1L, "current");
        current.setRole(Role.BASIC_USER);
        User partner = user(2L, "partner");
        partner.setAvatarFilename("partner.jpg");
        partner.setShowLastSeen(true);
        partner.setLastSeen(LocalDateTime.of(2026, Month.JULY, 12, 18, 0));
        ChatGroup group = ChatGroup.builder()
                .id(3L).name("private").type(GroupType.PRIVATE).createdBy(current)
                .createdAt(LocalDateTime.of(2026, Month.JULY, 12, 17, 0)).build();
        List<GroupMember> members = List.of(
                GroupMember.builder().group(group).user(current).role(MemberRole.ADMIN).build(),
                GroupMember.builder().group(group).user(partner).role(MemberRole.MEMBER).build());
        ChatMessage latest = message(4L, group, partner, MessageType.YOUTUBE_SHARE, "", null, null);
        when(groupRepository.findAllByType(GroupType.ANNOUNCEMENT)).thenReturn(List.of());
        when(groupRepository.findGroupsByUserId(1L)).thenReturn(List.of(group));
        when(memberRepository.findByGroup(group)).thenReturn(members);
        when(messageRepository.findFirstByGroupOrderBySentAtDescIdDesc(group)).thenReturn(Optional.of(latest));
        when(presenceService.isOnline("current")).thenReturn(true);
        when(presenceService.isOnline("partner")).thenReturn(false);

        var dto = service.getGroupsForUser(current).get(0);

        assertEquals("partner", dto.getPrivatePartnerUsername());
        assertEquals("/api/user/avatar/img/partner.jpg", dto.getPrivatePartnerAvatarUrl());
        assertEquals(partner.getLastSeen(), dto.getPartnerLastSeen());
        assertEquals("ADMIN", dto.getCurrentUserRole());
        assertTrue(dto.getLastMessage().contains("Vídeo de YouTube"));
    }

    @Test
    void missingGroupsAndMembersUseStableErrors() {
        User user = user(1L, "xian");
        ChatGroup group = group(2L);
        when(groupRepository.findById(99L)).thenReturn(Optional.empty());
        RuntimeException missingGroup = assertThrows(RuntimeException.class,
                () -> service.getMessages(99L, user, null));
        assertEquals("Group not found", missingGroup.getMessage());

        when(groupRepository.findById(2L)).thenReturn(Optional.of(group));
        when(memberRepository.findByGroupAndUser(group, user)).thenReturn(Optional.empty());
        RuntimeException missingMember = assertThrows(RuntimeException.class,
                () -> service.clearGroupMessages(2L, user));
        assertEquals("Not a member", missingMember.getMessage());
    }

    @Test
    void everyGroupOperationRejectsAnUnknownGroup() {
        User user = user(1L, "xian");
        SendMessageRequest request = new SendMessageRequest();
        MultipartFile file = mock(MultipartFile.class);
        when(groupRepository.findById(99L)).thenReturn(Optional.empty());

        assertThrows(RuntimeException.class, () -> service.sendMessage(99L, request, user));
        assertThrows(RuntimeException.class, () -> service.getGroupMembers(99L, user));
        assertThrows(RuntimeException.class, () -> service.addMember(99L, "target", user));
        assertThrows(RuntimeException.class, () -> service.searchMessages(99L, "hello", user));
        assertThrows(RuntimeException.class, () -> service.updateGroupInfo(99L, "name", "description", user));
        assertThrows(RuntimeException.class, () -> service.updateGroupImage(99L, file, user));
        assertThrows(RuntimeException.class, () -> service.updateMemberRole(99L, "target", "ADMIN", user));
        assertThrows(RuntimeException.class, () -> service.kickMember(99L, "target", user));
        assertThrows(RuntimeException.class, () -> service.leaveGroup(99L, user));
        assertThrows(RuntimeException.class, () -> service.clearGroupMessages(99L, user));
        assertThrows(RuntimeException.class, () -> service.deleteGroupByUser(99L, user));
        assertThrows(RuntimeException.class, () -> service.adminGetMessages(99L));
        assertThrows(RuntimeException.class, () -> service.adminGetGroupMembers(99L));
        assertThrows(RuntimeException.class, () -> service.adminClearGroupMessages(99L));
        assertThrows(RuntimeException.class, () -> service.adminDeleteGroup(99L));
        assertThrows(RuntimeException.class, () -> service.adminRemoveMember(99L, "target"));
    }

    @Test
    void memberProtectedOperationsRejectAUserOutsideTheGroup() {
        User requester = user(1L, "requester");
        User creator = user(2L, "creator");
        ChatGroup group = group(3L);
        group.setCreatedBy(creator);
        SendMessageRequest request = new SendMessageRequest();
        MultipartFile file = mock(MultipartFile.class);
        when(groupRepository.findById(3L)).thenReturn(Optional.of(group));
        when(memberRepository.findByGroupAndUser(group, requester)).thenReturn(Optional.empty());

        assertThrows(RuntimeException.class, () -> service.sendMessage(3L, request, requester));
        assertThrows(RuntimeException.class, () -> service.addMember(3L, "target", requester));
        assertThrows(RuntimeException.class, () -> service.updateGroupInfo(3L, "name", "description", requester));
        assertThrows(RuntimeException.class, () -> service.updateGroupImage(3L, file, requester));
        assertThrows(RuntimeException.class, () -> service.kickMember(3L, "target", requester));
        assertThrows(RuntimeException.class, () -> service.leaveGroup(3L, requester));
        assertThrows(RuntimeException.class, () -> service.clearGroupMessages(3L, requester));
        assertThrows(RuntimeException.class, () -> service.deleteGroupByUser(3L, requester));
    }

    @Test
    void memberAndAdminViewsMapRepositoryResults() {
        User requester = user(1L, "requester");
        requester.setAvatarFilename("requester.jpg");
        ChatGroup group = group(3L);
        group.setCreatedBy(requester);
        GroupMember member = GroupMember.builder()
                .group(group).user(requester).role(MemberRole.ADMIN)
                .joinedAt(LocalDateTime.of(2026, Month.JULY, 13, 9, 0)).build();
        ChatMessage text = message(4L, group, requester, MessageType.TEXT, "hello chat", null, null);
        ChatMessage youtube = message(5L, group, requester, MessageType.YOUTUBE_SHARE, "", "Video", null);
        when(groupRepository.findById(3L)).thenReturn(Optional.of(group));
        when(groupRepository.findAll()).thenReturn(List.of(group));
        when(memberRepository.existsByGroupAndUser(group, requester)).thenReturn(true);
        when(memberRepository.findByGroup(group)).thenReturn(List.of(member));
        when(messageRepository.findByGroupAndContentContainingIgnoreCaseOrderBySentAtDesc(group, "hello"))
                .thenReturn(List.of(text));
        when(messageRepository.findByGroupOrderBySentAtAscIdAsc(group)).thenReturn(List.of(text));
        when(messageRepository.findFirstByGroupOrderBySentAtDescIdDesc(group)).thenReturn(Optional.of(youtube));

        assertEquals(1, service.getGroupMembers(3L, requester).size());
        assertEquals(1, service.searchMessages(3L, " hello ", requester).size());
        assertEquals(1, service.adminGetAllGroups().size());
        assertEquals(1, service.adminGetMessages(3L).size());
        assertEquals(1, service.adminGetGroupMembers(3L).size());
    }

    @Test
    void adminClearGroupMessagesDeletesHistoryWithoutReadingIt() {
        ChatGroup group = group(3L);
        when(groupRepository.findById(3L)).thenReturn(Optional.of(group));

        service.adminClearGroupMessages(3L);

        verify(messageRepository).deleteByGroup(group);
        verify(messageRepository, never()).findByGroupOrderBySentAtAscIdAsc(group);
    }

    @Test
    void announcementChannelAddsOnlyActiveUsersWithAppropriateRoles() {
        User admin = user(1L, "admin");
        admin.setRole(Role.ADMIN);
        admin.setStatus(UserStatus.ACTIVE);
        User basic = user(2L, "basic");
        basic.setRole(Role.BASIC_USER);
        basic.setStatus(UserStatus.ACTIVE);
        User pending = user(3L, "pending");
        pending.setRole(Role.BASIC_USER);
        pending.setStatus(UserStatus.PENDING);
        ChatGroup announcements = ChatGroup.builder()
                .id(4L).name("Announcements").type(GroupType.ANNOUNCEMENT).createdBy(admin).build();
        when(groupRepository.findAllByType(GroupType.ANNOUNCEMENT)).thenReturn(List.of(announcements));
        when(userRepository.findAll()).thenReturn(List.of(admin, basic, pending));
        when(memberRepository.existsByGroupAndUser(announcements, admin)).thenReturn(true);
        when(memberRepository.existsByGroupAndUser(announcements, basic)).thenReturn(false);

        service.ensureAnnouncementChannel();

        ArgumentCaptor<GroupMember> member = ArgumentCaptor.forClass(GroupMember.class);
        verify(memberRepository).save(member.capture());
        assertEquals(basic, member.getValue().getUser());
        assertEquals(MemberRole.READONLY, member.getValue().getRole());
    }

    @Test
    void memberManagementRejectsAnUnknownTargetUser() {
        User requester = user(1L, "requester");
        ChatGroup group = group(3L);
        group.setCreatedBy(requester);
        GroupMember admin = GroupMember.builder()
                .group(group).user(requester).role(MemberRole.ADMIN).build();
        when(groupRepository.findById(3L)).thenReturn(Optional.of(group));
        when(memberRepository.findByGroupAndUser(group, requester)).thenReturn(Optional.of(admin));
        when(userRepository.findByUsername("missing")).thenReturn(Optional.empty());

        assertThrows(RuntimeException.class, () -> service.addMember(3L, "missing", requester));
        assertThrows(RuntimeException.class, () -> service.updateMemberRole(3L, "missing", "ADMIN", requester));
        assertThrows(RuntimeException.class, () -> service.kickMember(3L, "missing", requester));
    }

    @Test
    void replyToTextUsesOriginalContentAsPreview() {
        User user = user(1L, "xian");
        ChatGroup group = group(2L);
        ChatMessage original = message(10L, group, user, MessageType.TEXT, "original text", null, null);
        ChatMessage reply = message(11L, group, user, MessageType.TEXT, "reply", null, original);
        when(groupRepository.findById(2L)).thenReturn(Optional.of(group));
        when(memberRepository.existsByGroupAndUser(group, user)).thenReturn(true);
        when(messageRepository.findTop100ByGroupOrderBySentAtDescIdDesc(group))
                .thenReturn(new ArrayList<>(List.of(reply)));

        ChatMessageDto result = service.getMessages(2L, user, null).get(0);

        assertEquals("original text", result.getReplyToContent());
    }

    @Test
    void readonlyMembersCannotSendAndTextMentionsNotifyOnlyOtherGroupMembers() {
        User sender = user(1L, "sender");
        User mentioned = user(2L, "mentioned");
        User outsider = user(3L, "outsider");
        ChatGroup group = group(4L);
        when(groupRepository.findById(4L)).thenReturn(Optional.of(group));
        when(memberRepository.findByGroupAndUser(group, sender)).thenReturn(Optional.of(
                GroupMember.builder().group(group).user(sender).role(MemberRole.READONLY).build()));
        assertThrows(RuntimeException.class, () -> service.sendMessage(4L,
                SendMessageRequest.builder().content("not allowed").build(), sender));

        when(memberRepository.findByGroupAndUser(group, sender)).thenReturn(Optional.of(
                GroupMember.builder().group(group).user(sender).role(MemberRole.MEMBER).build()));
        when(userRepository.findByUsername("mentioned")).thenReturn(Optional.of(mentioned));
        when(userRepository.findByUsername("outsider")).thenReturn(Optional.of(outsider));
        when(memberRepository.existsByGroupAndUser(group, mentioned)).thenReturn(true);
        when(memberRepository.existsByGroupAndUser(group, outsider)).thenReturn(false);
        when(messageRepository.save(any(ChatMessage.class))).thenAnswer(invocation -> invocation.getArgument(0));

        service.sendMessage(4L, SendMessageRequest.builder()
                .content("hello @sender @mentioned @outsider @mentioned")
                .messageType("unknown")
                .build(), sender);

        verify(notificationService).createNotification(mentioned, "MENTION",
                "sender te mencionó en group", "hello @sender @mentioned @outsider @mentioned", "/chat?group=4");
        verify(notificationService, never()).createNotification(outsider, "MENTION",
                "sender te mencionó en group", "hello @sender @mentioned @outsider @mentioned", "/chat?group=4");
    }

    private User user(Long id, String username) {
        return User.builder().id(id).username(username).build();
    }

    @Test
    void announcementRolesReflectDemotionEvenWithAnOldAdminMembership() {
        User user = user(1L, "listener");
        user.setRole(Role.NAS_USER);
        ChatGroup group = group(2L);
        group.setType(GroupType.ANNOUNCEMENT);
        GroupMember stale = GroupMember.builder().group(group).user(user).role(MemberRole.ADMIN).build();
        when(groupRepository.findById(2L)).thenReturn(Optional.of(group));
        when(groupRepository.findAllByType(GroupType.ANNOUNCEMENT)).thenReturn(List.of(group));
        when(groupRepository.findGroupsByUserId(1L)).thenReturn(List.of(group));
        when(memberRepository.existsByGroupAndUser(group, user)).thenReturn(true);
        when(memberRepository.findByGroup(group)).thenReturn(List.of(stale));

        assertEquals("READONLY", service.getGroupsForUser(user).get(0).getCurrentUserRole());
        assertEquals("READONLY", service.getGroupMembers(2L, user).get(0).get("role"));
        assertEquals("READONLY", service.adminGetGroupMembers(2L).get(0).get("role"));
    }

    @Test
    void demotedAnnouncementAdminCannotSendMessagesOrChangeTheImage() {
        User user = user(1L, "listener");
        user.setRole(Role.NAS_USER);
        ChatGroup group = group(2L);
        group.setType(GroupType.ANNOUNCEMENT);
        GroupMember stale = GroupMember.builder().group(group).user(user).role(MemberRole.ADMIN).build();
        when(groupRepository.findById(2L)).thenReturn(Optional.of(group));
        when(memberRepository.findByGroupAndUser(group, user)).thenReturn(Optional.of(stale));

        assertThrows(ChatServiceException.class, () -> service.sendMessage(2L, new SendMessageRequest(), user));
        assertThrows(ChatServiceException.class, () -> service.updateGroupImage(2L, mock(MultipartFile.class), user));
        verify(messageRepository, never()).save(any());
    }

    @Test
    void promotedAccountCanPostAnnouncementsWithAnOldReadonlyMembership() {
        User user = user(1L, "publisher");
        user.setRole(Role.ADMIN);
        ChatGroup group = group(2L);
        group.setType(GroupType.ANNOUNCEMENT);
        GroupMember stale = GroupMember.builder().group(group).user(user).role(MemberRole.READONLY).build();
        when(groupRepository.findById(2L)).thenReturn(Optional.of(group));
        when(memberRepository.findByGroupAndUser(group, user)).thenReturn(Optional.of(stale));
        when(messageRepository.save(any())).thenAnswer(invocation -> invocation.getArgument(0));
        SendMessageRequest request = new SendMessageRequest();
        request.setContent("Announcement");

        assertEquals("Announcement", service.sendMessage(2L, request, user).getContent());
    }

    @Test
    void ordinaryGroupAdminsRemainIndependentOfTheAccountRole() {
        User user = user(1L, "group-owner");
        user.setRole(Role.NAS_USER);
        ChatGroup group = group(2L);
        GroupMember admin = GroupMember.builder().group(group).user(user).role(MemberRole.ADMIN).build();
        when(groupRepository.findById(2L)).thenReturn(Optional.of(group));
        when(memberRepository.existsByGroupAndUser(group, user)).thenReturn(true);
        when(memberRepository.findByGroup(group)).thenReturn(List.of(admin));

        assertEquals("ADMIN", service.getGroupMembers(2L, user).get(0).get("role"));
    }

    @Test
    void announcementRolesCannotBeOverriddenByTheGroupCreator() {
        User creator = user(1L, "creator");
        creator.setRole(Role.ADMIN);
        ChatGroup group = group(2L);
        group.setType(GroupType.ANNOUNCEMENT);
        group.setCreatedBy(creator);
        when(groupRepository.findById(2L)).thenReturn(Optional.of(group));

        assertThrows(ChatServiceException.class, () -> service.updateMemberRole(2L, "listener", "ADMIN", creator));
        verify(memberRepository, never()).save(any());
    }

    @Test
    void currentAnnouncementAdminCanDeleteOthersMessagesAndClearButCannotDeleteChannel() {
        User admin = user(1L, "moderator");
        admin.setRole(Role.ADMIN);
        ChatGroup group = group(2L);
        group.setType(GroupType.ANNOUNCEMENT);
        GroupMember stale = GroupMember.builder().group(group).user(admin).role(MemberRole.READONLY).build();
        ChatMessage message = message(7L, group, user(3L, "author"), MessageType.TEXT, "notice", null, null);
        when(groupRepository.findById(2L)).thenReturn(Optional.of(group));
        when(memberRepository.findByGroupAndUser(group, admin)).thenReturn(Optional.of(stale));
        when(messageRepository.findById(7L)).thenReturn(Optional.of(message));

        service.deleteMessage(2L, 7L, admin);
        verify(messageRepository).detachReplies(7L);
        verify(messageRepository).deleteById(7L);
        service.clearGroupMessages(2L, admin);
        verify(messageRepository).detachRepliesToGroup(2L);
        verify(messageRepository).deleteByGroup(group);
        assertThrows(ChatServiceException.class, () -> service.deleteGroupByUser(2L, admin));
        verify(groupRepository, never()).delete(any());
    }

    @Test
    void demotedAdminCannotDeleteOrClearAnnouncementsDespiteStaleMembership() {
        User user = user(1L, "formerAdmin");
        user.setRole(Role.NAS_USER);
        ChatGroup group = group(2L);
        group.setType(GroupType.ANNOUNCEMENT);
        group.setCreatedBy(user);
        when(groupRepository.findById(2L)).thenReturn(Optional.of(group));
        when(memberRepository.findByGroupAndUser(group, user)).thenReturn(Optional.of(
                GroupMember.builder().group(group).user(user).role(MemberRole.ADMIN).build()));
        assertThrows(ChatServiceException.class, () -> service.deleteMessage(2L, 7L, user));
        assertThrows(ChatServiceException.class, () -> service.clearGroupMessages(2L, user));
        verify(messageRepository, never()).deleteById(any());
        verify(messageRepository, never()).deleteByGroup(any());
    }

    @Test
    void messageDeletionRequiresMembershipAndTheExactAnnouncementGroup() {
        User admin = user(1L, "admin");
        admin.setRole(Role.ADMIN);
        ChatGroup group = group(2L);
        group.setType(GroupType.ANNOUNCEMENT);
        when(groupRepository.findById(2L)).thenReturn(Optional.of(group));
        assertThrows(ChatServiceException.class, () -> service.deleteMessage(2L, 7L, admin));
        when(memberRepository.findByGroupAndUser(group, admin)).thenReturn(Optional.of(
                GroupMember.builder().group(group).user(admin).role(MemberRole.ADMIN).build()));
        when(messageRepository.findById(7L)).thenReturn(Optional.of(
                message(7L, group(99L), admin, MessageType.TEXT, "other group", null, null)));
        assertThrows(ChatServiceException.class, () -> service.deleteMessage(2L, 7L, admin));
        when(messageRepository.findById(7L)).thenReturn(Optional.empty());
        assertThrows(ChatServiceException.class, () -> service.deleteMessage(2L, 7L, admin));
        group.setType(GroupType.GROUP);
        assertThrows(ChatServiceException.class, () -> service.deleteMessage(2L, 7L, admin));
        verify(messageRepository, never()).deleteById(any());
        verify(messageRepository, never()).detachReplies(any());
    }

    @Test
    void stickersAreStoredWithTheirTypeAndSafeReplyPreviews() {
        User user = user(1L, "listener");
        ChatGroup group = group(2L);
        when(groupRepository.findById(2L)).thenReturn(Optional.of(group));
        when(memberRepository.findByGroupAndUser(group, user)).thenReturn(Optional.of(
                GroupMember.builder().group(group).user(user).role(MemberRole.MEMBER).build()));
        ChatMessage original = message(7L, group, user, MessageType.STICKER, "temazo", null, null);
        when(messageRepository.findById(7L)).thenReturn(Optional.of(original));
        when(messageRepository.save(any())).thenAnswer(invocation -> invocation.getArgument(0));
        ChatMessageDto sent = service.sendMessage(2L, SendMessageRequest.builder()
                .messageType("STICKER").content("play").replyToMessageId(7L).build(), user);
        assertEquals("STICKER", sent.getMessageType());
        assertEquals("play", sent.getContent());
        assertEquals("Sticker: TEMAZO", sent.getReplyToContent());
        verify(notificationService, never()).createNotification(any(), any(), any(), any(), any());
    }

    @Test
    void personalStickerSendingRequiresItToBeInSendersCollection() {
        User user = user(1L, "listener");
        ChatGroup group = group(2L);
        String id = "custom-11111111-1111-4111-8111-111111111111";
        when(groupRepository.findById(2L)).thenReturn(Optional.of(group));
        when(memberRepository.findByGroupAndUser(group,user)).thenReturn(Optional.of(
                GroupMember.builder().group(group).user(user).role(MemberRole.MEMBER).build()));
        var request = SendMessageRequest.builder().messageType("STICKER").content(id).build();
        assertThrows(org.springframework.web.server.ResponseStatusException.class, () -> service.sendMessage(2L,request,user));
        when(personalStickers.collected(id,user.getId())).thenReturn(true);
        when(messageRepository.save(any())).thenAnswer(invocation -> invocation.getArgument(0));
        assertEquals(id,service.sendMessage(2L,request,user).getContent());
        when(personalStickers.collected(id,user.getId())).thenReturn(false);
        assertThrows(org.springframework.web.server.ResponseStatusException.class, () -> service.sendMessage(2L,request,user));
    }

    @Test
    void invalidStickersAndRepliesToOtherConversationsAreRejected() {
        assertEquals("Sticker", ChatStickers.preview(null));
        assertEquals("Sticker", ChatStickers.preview("unknown"));
        User user = user(1L, "listener");
        ChatGroup group = group(2L);
        when(groupRepository.findById(2L)).thenReturn(Optional.of(group));
        when(memberRepository.findByGroupAndUser(group, user)).thenReturn(Optional.of(
                GroupMember.builder().group(group).user(user).role(MemberRole.MEMBER).build()));
        for (String id : new String[]{null, "", "../../etc/passwd", "https://untrusted.invalid/image", "unknown"}) {
            var failure = assertThrows(org.springframework.web.server.ResponseStatusException.class, () -> service.sendMessage(2L,
                    SendMessageRequest.builder().messageType("STICKER").content(id).build(), user));
            assertEquals(400, failure.getStatusCode().value());
        }
        when(messageRepository.findById(7L)).thenReturn(Optional.of(
                message(7L, group(99L), user, MessageType.TEXT, "private", null, null)));
        assertThrows(org.springframework.web.server.ResponseStatusException.class, () -> service.sendMessage(2L,
                SendMessageRequest.builder().messageType("STICKER").content("play").replyToMessageId(7L).build(), user));
        verify(messageRepository, never()).save(any());
    }

    @Test
    void stickerSendingStillRequiresMembershipAndAnnouncementPrivileges() {
        User user = user(1L, "listener");
        user.setRole(Role.NAS_USER);
        ChatGroup group = group(2L);
        group.setType(GroupType.ANNOUNCEMENT);
        when(groupRepository.findById(2L)).thenReturn(Optional.of(group));
        SendMessageRequest request = SendMessageRequest.builder().messageType("STICKER").content("play").build();
        assertThrows(ChatServiceException.class, () -> service.sendMessage(2L, request, user));
        when(memberRepository.findByGroupAndUser(group, user)).thenReturn(Optional.of(
                GroupMember.builder().group(group).user(user).role(MemberRole.ADMIN).build()));
        assertThrows(ChatServiceException.class, () -> service.sendMessage(2L, request, user));
        verify(messageRepository, never()).save(any());
    }

    private ChatGroup group(Long id) {
        return ChatGroup.builder().id(id).name("group").type(GroupType.GROUP).build();
    }

    private ChatMessage message(Long id, ChatGroup group, User sender, MessageType type,
                                String content, String videoTitle, ChatMessage replyTo) {
        return ChatMessage.builder()
                .id(id)
                .group(group)
                .sender(sender)
                .messageType(type)
                .content(content)
                .videoTitle(videoTitle)
                .replyTo(replyTo)
                .sentAt(LocalDateTime.of(2026, Month.JULY, 12, 20, 0))
                .build();
    }
}
