package com.everload.everload.service;

import com.everload.everload.dto.AdminChatGroupDto;
import com.everload.everload.dto.ChatFaceDto;
import com.everload.everload.dto.ChatGroupDto;
import com.everload.everload.dto.ChatMessageDto;
import com.everload.everload.dto.ChatReactionDto;
import com.everload.everload.dto.CreateGroupRequest;
import com.everload.everload.model.*;
import com.everload.everload.repository.*;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.time.LocalDateTime;
import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@Slf4j
@Service
@RequiredArgsConstructor
public class ChatService {

    private static final String GROUP_NOT_FOUND = "Group not found";
    private static final String NOT_A_MEMBER = "Not a member";
    private static final String USER_NOT_FOUND = "User not found";
    private static final String SYSTEM_SENDER = "Zumbido";
    private static final int MAX_CONTENT = 4000;
    static final Set<String> REACTIONS = Set.of("👍", "❤️", "😂", "😮", "😢", "🔥", "🎵", "👏");

    private final ChatGroupRepository chatGroupRepository;
    private final GroupMemberRepository groupMemberRepository;
    private final ChatMessageRepository chatMessageRepository;
    private final UserRepository userRepository;
    private final PresenceService presenceService;
    private final AvatarService avatarService;
    private final NotificationService notificationService;
    private final PersonalChatStickerRepository personalStickers;
    private final com.everload.everload.repository.ChatGroupReadRepository chatGroupReadRepository;
    private final ChatReactionRepository reactionRepository;

    @Transactional
    public List<ChatGroupDto> getGroupsForUser(User user) {
        // Auto-add user to any announcement channels they're not yet a member of.
        // This covers users approved after the initial DataInitializer run.
        List<ChatGroup> announcements = chatGroupRepository.findAllByType(GroupType.ANNOUNCEMENT);
        for (ChatGroup g : announcements) {
            if (!groupMemberRepository.existsByGroupAndUser(g, user)) {
                MemberRole role = user.getRole() == Role.ADMIN ? MemberRole.ADMIN : MemberRole.READONLY;
                groupMemberRepository.save(GroupMember.builder()
                        .group(g)
                        .user(user)
                        .role(role)
                        .build());
            }
        }

        List<ChatGroup> groups = chatGroupRepository.findGroupsByUserId(user.getId());
        return groups.stream()
                .map(g -> toGroupDto(g, user))
                // Sort: groups with recent messages first; groups with no messages at the end
                .sorted(Comparator.comparing(
                        dto -> dto.getLastMessageTime() != null ? dto.getLastMessageTime() : LocalDateTime.MIN,
                        Comparator.reverseOrder()
                ))
                .toList();
    }

    @Transactional
    public ChatGroupDto createGroup(CreateGroupRequest req, User creator) {
        GroupType type = GroupType.valueOf(req.getType());

        ChatGroup group = ChatGroup.builder()
                .name(req.getName())
                .description(req.getDescription())
                .type(type)
                .createdBy(creator)
                .build();
        final ChatGroup savedGroup = chatGroupRepository.save(group);

        // Add creator as ADMIN
        GroupMember creatorMember = GroupMember.builder()
                .group(savedGroup)
                .user(creator)
                .role(MemberRole.ADMIN)
                .build();
        groupMemberRepository.save(creatorMember);

        // Add other members
        if (req.getMemberUsernames() != null) {
            for (String username : req.getMemberUsernames()) {
                userRepository.findByUsername(username).ifPresent(u -> {
                    if (!u.getId().equals(creator.getId())) {
                        GroupMember member = GroupMember.builder()
                                .group(

                                        savedGroup)
                                .user(u)



                                .role(MemberRole.MEMBER)
                                .build();
                        groupMemberRepository.save(member);
                    }
                });
            }
        }

        return toGroupDto(savedGroup, creator);
    }

    @Transactional
    public ChatGroupDto getOrCreatePrivateChat(User user, User target) {
        // Look for existing PRIVATE group with both members
        List<ChatGroup> userGroups = chatGroupRepository.findGroupsByUserId(user.getId());
        for (ChatGroup g : userGroups) {
            if (g.getType() == GroupType.PRIVATE) {
                boolean targetIsMember = groupMemberRepository.existsByGroupAndUser(g, target);
                long memberCount = groupMemberRepository.countByGroup(g);
                if (targetIsMember && memberCount == 2) {
                    return toGroupDto(g, user);
                }
            }
        }

        // Create new private chat
        String chatName = user.getUsername() + " & " + target.getUsername();
        ChatGroup group = ChatGroup.builder()
                .name(chatName)
                .type(GroupType.PRIVATE)
                .createdBy(user)
                .build();
        group = chatGroupRepository.save(group);

        groupMemberRepository.save(GroupMember.builder().group(group).user(user).role(MemberRole.MEMBER).build());
        groupMemberRepository.save(GroupMember.builder().group(group).user(target).role(MemberRole.MEMBER).build());

        return toGroupDto(group, user);
    }

    @Transactional(readOnly = true)
    public List<ChatMessageDto> getMessages(Long groupId, User user, Long before) {
        ChatGroup group = chatGroupRepository.findById(groupId)
                .orElseThrow(() -> new ChatServiceException(GROUP_NOT_FOUND));

        if (!groupMemberRepository.existsByGroupAndUser(group, user)) {
            throw new ChatServiceException("Access denied");
        }

        // The last 100, or the 100 that come before one already on screen, in ascending order
        List<ChatMessage> messages = new ArrayList<>(before == null
                ? chatMessageRepository.findTop100ByGroupOrderBySentAtDescIdDesc(group)
                : chatMessageRepository.findTop100ByGroupAndIdLessThanOrderByIdDesc(group, before));
        Collections.reverse(messages);
        return toMessageDtos(messages, user);
    }

    /** The kind of message, once what it carries has been checked. Any other kind is plain text. */
    private MessageType checkedType(com.everload.everload.dto.SendMessageRequest request, User sender) {
        String wanted = request.getMessageType() == null ? "" : request.getMessageType();
        switch (wanted) {
            case "YOUTUBE_SHARE":
                return MessageType.YOUTUBE_SHARE;
            case "BUZZ":
                return MessageType.BUZZ;
            case "STICKER":
                if (!ChatStickers.contains(request.getContent()) &&
                        (request.getContent() == null || !personalStickers.collected(request.getContent(), sender.getId()))) {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unknown sticker");
                }
                return MessageType.STICKER;
            case "ROOM":
                if (request.getVideoId() == null || !request.getVideoId().matches("[a-z0-9]{10}")) {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unknown room");
                }
                return MessageType.ROOM;
            case "SONG":
                checkSong(request);
                return MessageType.SONG;
            default:
                return MessageType.TEXT;
        }
    }

    @Transactional
    public ChatMessageDto sendMessage(Long groupId, com.everload.everload.dto.SendMessageRequest request, User sender) {
        ChatGroup group = chatGroupRepository.findById(groupId)
                .orElseThrow(() -> new ChatServiceException(GROUP_NOT_FOUND));

        GroupMember member = groupMemberRepository.findByGroupAndUser(group, sender)
                .orElseThrow(() -> new ChatServiceException(NOT_A_MEMBER));

        if (effectiveMemberRole(member) == MemberRole.READONLY) {
            throw new ChatServiceException("Read-only member cannot send messages");
        }

        MessageType msgType = checkedType(request, sender);

        ChatMessage replyTo = null;
        if (request.getReplyToMessageId() != null) {
            replyTo = chatMessageRepository.findById(request.getReplyToMessageId()).orElse(null);
            if (replyTo != null && !replyTo.getGroup().getId().equals(groupId)) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Reply must belong to this conversation");
            }
        }

        ChatMessage message = ChatMessage.builder()
                .group(group)
                .sender(sender)
                .content(request.getContent() != null ? request.getContent() : "")
                .messageType(msgType)
                .videoId(request.getVideoId())
                .videoTitle(request.getVideoTitle())
                .thumbnailUrl(request.getThumbnailUrl())
                .channelTitle(request.getChannelTitle())
                .durationSeconds(msgType == MessageType.SONG ? request.getDurationSeconds() : null)
                .replyTo(replyTo)
                .edited(false)
                .build();
        message = chatMessageRepository.save(message);

        // Notify mentioned users (@username in plain-text messages)
        if (msgType == MessageType.TEXT && message.getContent() != null && !message.getContent().isEmpty()) {
            notifyMentionedUsers(message, group, sender);
        }

        return toMessageDto(message);
    }

    private void notifyMentionedUsers(ChatMessage message, ChatGroup group, User sender) {
        Matcher matcher = Pattern.compile("@(\\w+)").matcher(message.getContent());
        Set<String> mentioned = new LinkedHashSet<>();
        while (matcher.find()) mentioned.add(matcher.group(1));

        String preview = message.getContent().length() > 60
                ? message.getContent().substring(0, 60) + "…"
                : message.getContent();

        for (String username : mentioned) {
            if (username.equals(sender.getUsername())) continue;
            userRepository.findByUsername(username).ifPresent(mentionedUser -> {
                if (groupMemberRepository.existsByGroupAndUser(group, mentionedUser)) {
                    notificationService.createNotification(
                            mentionedUser,
                            "MENTION",
                            sender.getUsername() + " te mencionó en " + group.getName(),
                            preview,
                            "/chat?group=" + group.getId()
                    );
                }
            });
        }
    }

    @Transactional(readOnly = true)
    public List<Map<String, Object>> getGroupMembers(Long groupId, User user) {
        ChatGroup group = chatGroupRepository.findById(groupId)
                .orElseThrow(() -> new ChatServiceException(GROUP_NOT_FOUND));

        if (!groupMemberRepository.existsByGroupAndUser(group, user)) {
            throw new ChatServiceException("Access denied");
        }

        return groupMemberRepository.findByGroup(group).stream()
                .map(m -> {
                    Map<String, Object> info = new HashMap<>();
                    info.put("username", m.getUser().getUsername());
                    info.put("role", effectiveMemberRole(m).name());
                    info.put("avatarUrl", buildAvatarUrl(m.getUser()));
                    info.put("joinedAt", m.getJoinedAt());
                    return info;
                })
                .toList();
    }

    @Transactional
    public void addMember(Long groupId, String username, User requester) {
        ChatGroup group = chatGroupRepository.findById(groupId)
                .orElseThrow(() -> new ChatServiceException(GROUP_NOT_FOUND));

        GroupMember requesterMember = groupMemberRepository.findByGroupAndUser(group, requester)
                .orElseThrow(() -> new ChatServiceException(NOT_A_MEMBER));

        if (effectiveMemberRole(requesterMember) != MemberRole.ADMIN) {
            throw new ChatServiceException("Only admins can add members");
        }

        User newUser = userRepository.findByUsername(username)
                .orElseThrow(() -> new ChatServiceException(USER_NOT_FOUND));

        if (!groupMemberRepository.existsByGroupAndUser(group, newUser)) {
            MemberRole role = group.getType() == GroupType.ANNOUNCEMENT ? MemberRole.READONLY : MemberRole.MEMBER;
            GroupMember member = GroupMember.builder()
                    .group(group)
                    .user(newUser)
                    .role(role)
                    .build();
            groupMemberRepository.save(member);
        }
    }

    @Transactional(readOnly = true)
    public List<ChatMessageDto> searchMessages(Long groupId, String query, User user) {
        ChatGroup group = chatGroupRepository.findById(groupId)
                .orElseThrow(() -> new ChatServiceException(GROUP_NOT_FOUND));

        if (!groupMemberRepository.existsByGroupAndUser(group, user)) {
            throw new ChatServiceException("Access denied");
        }

        if (query == null || query.isBlank()) {
            return List.of();
        }

        return toMessageDtos(chatMessageRepository
                .findByGroupAndContentContainingIgnoreCaseOrderBySentAtDesc(group, query.trim())
                .stream()
                .limit(50)
                .toList(), user);
    }

    // ── Group Administration ──────────────────────────────────────────────────

    @Transactional
    public ChatGroupDto updateGroupInfo(Long groupId, String name, String description, User requester) {
        ChatGroup group = chatGroupRepository.findById(groupId)
                .orElseThrow(() -> new ChatServiceException(GROUP_NOT_FOUND));

        if (group.getType() == GroupType.ANNOUNCEMENT || group.getType() == GroupType.PRIVATE) {
            throw new ChatServiceException("Cannot modify this group type");
        }

        GroupMember requesterMember = groupMemberRepository.findByGroupAndUser(group, requester)
                .orElseThrow(() -> new ChatServiceException(NOT_A_MEMBER));

        if (effectiveMemberRole(requesterMember) != MemberRole.ADMIN) {
            throw new ChatServiceException("Only admins can edit group info");
        }

        group.setName(name);
        group.setDescription(description);
        chatGroupRepository.save(group);
        return toGroupDto(group, requester);
    }

    @Transactional
    public String updateGroupImage(Long groupId, org.springframework.web.multipart.MultipartFile file, User requester) throws java.io.IOException {
        ChatGroup group = chatGroupRepository.findById(groupId)
                .orElseThrow(() -> new ChatServiceException(GROUP_NOT_FOUND));

        GroupMember requesterMember = groupMemberRepository.findByGroupAndUser(group, requester)
                .orElseThrow(() -> new ChatServiceException(NOT_A_MEMBER));

        if (effectiveMemberRole(requesterMember) != MemberRole.ADMIN) {
            throw new ChatServiceException("Only admins can edit group image");
        }

        String filename = avatarService.uploadGroupAvatar(groupId, group.getImageFilename(), file);
        group.setImageFilename(filename);
        chatGroupRepository.save(group);
        return filename;
    }

    @Transactional
    public void updateMemberRole(Long groupId, String username, String newRole, User requester) {
        ChatGroup group = chatGroupRepository.findById(groupId)
                .orElseThrow(() -> new ChatServiceException(GROUP_NOT_FOUND));

        if (group.getType() == GroupType.ANNOUNCEMENT) {
            throw new ChatServiceException("Announcement roles follow account roles");
        }

        if (!group.getCreatedBy().getId().equals(requester.getId())) {
            throw new ChatServiceException("Only the group creator can manage admin roles");
        }

        User targetUser = userRepository.findByUsername(username)
                .orElseThrow(() -> new ChatServiceException(USER_NOT_FOUND));

        if (targetUser.getId().equals(group.getCreatedBy().getId())) {
            throw new ChatServiceException("Cannot change the role of the creator");
        }

        GroupMember member = groupMemberRepository.findByGroupAndUser(group, targetUser)
                .orElseThrow(() -> new ChatServiceException("Target is not a member"));

        try {
            MemberRole parsedRole = MemberRole.valueOf(newRole.toUpperCase());
            member.setRole(parsedRole);
            groupMemberRepository.save(member);
        } catch (IllegalArgumentException e) {
            throw new ChatServiceException("Invalid role");
        }
    }

    @Transactional
    public void kickMember(Long groupId, String username, User requester) {
        ChatGroup group = chatGroupRepository.findById(groupId)
                .orElseThrow(() -> new ChatServiceException(GROUP_NOT_FOUND));

        GroupMember requesterMember = groupMemberRepository.findByGroupAndUser(group, requester)
                .orElseThrow(() -> new ChatServiceException(NOT_A_MEMBER));

        if (effectiveMemberRole(requesterMember) != MemberRole.ADMIN) {
            throw new ChatServiceException("Only admins can kick members");
        }

        User targetUser = userRepository.findByUsername(username)
                .orElseThrow(() -> new ChatServiceException(USER_NOT_FOUND));

        if (targetUser.getId().equals(group.getCreatedBy().getId())) {
            throw new ChatServiceException("Cannot kick the group creator");
        }
        
        if (targetUser.getId().equals(requester.getId())) {
             throw new ChatServiceException("Use leave action instead");
        }

        GroupMember member = groupMemberRepository.findByGroupAndUser(group, targetUser)
                .orElseThrow(() -> new ChatServiceException("Target is not a member"));

        groupMemberRepository.delete(member);
    }

    @Transactional
    public void leaveGroup(Long groupId, User user) {
        ChatGroup group = chatGroupRepository.findById(groupId)
                .orElseThrow(() -> new ChatServiceException(GROUP_NOT_FOUND));

        if (group.getType() == GroupType.ANNOUNCEMENT) {
            throw new ChatServiceException("Cannot leave announcement channel");
        }

        if (group.getType() == GroupType.PRIVATE) {
             throw new ChatServiceException("Cannot leave private chat, delete it instead.");
        }

        if (group.getCreatedBy().getId().equals(user.getId())) {
             // The creator wants to leave. According to plan, this defaults to deleting the group.
             deleteWithEverything(group);
             return;
        }

        GroupMember member = groupMemberRepository.findByGroupAndUser(group, user)
                .orElseThrow(() -> new ChatServiceException(NOT_A_MEMBER));

        groupMemberRepository.delete(member);
    }

    // ── User chat management ──────────────────────────────────────────────────

    @Transactional
    public void clearGroupMessages(Long groupId, User user) {
        ChatGroup group = chatGroupRepository.findById(groupId)
                .orElseThrow(() -> new ChatServiceException(GROUP_NOT_FOUND));

        GroupMember member = groupMemberRepository.findByGroupAndUser(group, user)
                .orElseThrow(() -> new ChatServiceException(NOT_A_MEMBER));

        if (group.getType() != GroupType.PRIVATE && effectiveMemberRole(member) != MemberRole.ADMIN) {
            throw new ChatServiceException("Only group admins can clear messages");
        }

        deleteMessages(group);
    }

    /** Everybody may delete their own messages; the administrators, also those of the announcements. */
    @Transactional
    public void deleteMessage(Long groupId, Long messageId, User user) {
        ChatGroup group = chatGroupRepository.findById(groupId)
                .orElseThrow(() -> new ChatServiceException(GROUP_NOT_FOUND));
        GroupMember member = groupMemberRepository.findByGroupAndUser(group, user)
                .orElseThrow(() -> new ChatServiceException(NOT_A_MEMBER));
        ChatMessage message = messageOf(groupId, messageId);
        boolean moderates = group.getType() == GroupType.ANNOUNCEMENT && effectiveMemberRole(member) == MemberRole.ADMIN;
        if (!moderates && !message.getSender().getId().equals(user.getId())) {
            throw new ChatServiceException("Only its author can delete this message");
        }
        deleteWithReactions(messageId);
    }

    @Transactional
    public ChatMessageDto editMessage(Long groupId, Long messageId, String content, User user) {
        ChatMessage message = memberMessage(groupId, messageId, user);
        if (!message.getSender().getId().equals(user.getId())) {
            throw new ChatServiceException("Only its author can edit this message");
        }
        if ((message.getMessageType() != null && message.getMessageType() != MessageType.TEXT)
                || content == null || content.isBlank() || content.length() > MAX_CONTENT) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Only text can be edited");
        }
        if (!content.trim().equals(message.getContent())) {
            message.setContent(content.trim());
            message.setEdited(true);
            message = chatMessageRepository.save(message);
        }
        return toMessageDtos(List.of(message), user).get(0);
    }

    /** Puts an emoji on a message, or takes it back when it was already there. */
    @Transactional
    public ChatMessageDto react(Long groupId, Long messageId, String emoji, User user) {
        ChatMessage message = memberMessage(groupId, messageId, user);
        if (!REACTIONS.contains(emoji)) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unknown reaction");
        reactionRepository.findByMessageIdAndUserIdAndEmoji(messageId, user.getId(), emoji).ifPresentOrElse(reactionRepository::delete,
                () -> reactionRepository.save(ChatReaction.builder().groupId(groupId).messageId(messageId).userId(user.getId()).emoji(emoji).build()));
        reactionRepository.flush();
        return toMessageDtos(List.of(message), user).get(0);
    }

    private ChatMessage memberMessage(Long groupId, Long messageId, User user) {
        ChatGroup group = chatGroupRepository.findById(groupId)
                .orElseThrow(() -> new ChatServiceException(GROUP_NOT_FOUND));
        if (!groupMemberRepository.existsByGroupAndUser(group, user)) throw new ChatServiceException(NOT_A_MEMBER);
        return messageOf(groupId, messageId);
    }

    private ChatMessage messageOf(Long groupId, Long messageId) {
        return chatMessageRepository.findById(messageId)
                .filter(m -> m.getGroup().getId().equals(groupId))
                .orElseThrow(() -> new ChatServiceException("Message not found"));
    }

    /** Keeps the replies, but without their reference to the message. */
    private void deleteWithReactions(Long messageId) {
        chatMessageRepository.detachReplies(messageId);
        reactionRepository.deleteByMessageId(messageId);
        chatMessageRepository.deleteById(messageId);
    }

    private void deleteMessages(ChatGroup group) {
        chatMessageRepository.detachRepliesToGroup(group.getId());
        reactionRepository.deleteByGroupId(group.getId());
        chatMessageRepository.deleteByGroup(group);
    }

    private void deleteWithEverything(ChatGroup group) {
        deleteMessages(group);
        chatGroupReadRepository.deleteByGroup(group);
        groupMemberRepository.deleteByGroup(group);
        chatGroupRepository.delete(group);
    }

    private static void checkSong(com.everload.everload.dto.SendMessageRequest song) {
        boolean online = song.getVideoId() != null && song.getVideoId().matches("ytmusic|youtube");
        if (song.getContent() == null || song.getContent().isBlank() || song.getContent().length() > MAX_CONTENT
                || song.getVideoTitle() == null || song.getVideoTitle().isBlank()
                || song.getVideoId() == null || !(online || song.getVideoId().matches("[1-9]\\d{0,17}"))) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unknown song");
        }
        if (song.getVideoTitle().length() > 500) song.setVideoTitle(song.getVideoTitle().substring(0, 500));
        if (song.getChannelTitle() != null && song.getChannelTitle().length() > 200) song.setChannelTitle(song.getChannelTitle().substring(0, 200));
        String cover = song.getThumbnailUrl();
        if (!online || cover == null || !cover.startsWith("https://") || cover.length() > 1000) song.setThumbnailUrl(null);
    }

    @Transactional
    public void deleteGroupByUser(Long groupId, User user) {
        ChatGroup group = chatGroupRepository.findById(groupId)
                .orElseThrow(() -> new ChatServiceException(GROUP_NOT_FOUND));

        if (group.getType() == GroupType.ANNOUNCEMENT) {
            throw new ChatServiceException("Cannot delete announcement channel");
        }

        GroupMember member = groupMemberRepository.findByGroupAndUser(group, user)
                .orElseThrow(() -> new ChatServiceException(NOT_A_MEMBER));

        if (group.getType() != GroupType.PRIVATE && effectiveMemberRole(member) != MemberRole.ADMIN) {
            throw new ChatServiceException("Only group admins can delete the group");
        }

        deleteWithEverything(group);
    }

    // ── Admin moderation ──────────────────────────────────────────────────────

    @Transactional(readOnly = true)
    public List<AdminChatGroupDto> adminGetAllGroups() {
        return chatGroupRepository.findAll().stream()
                .map(this::toAdminGroupDto)
                .toList();
    }

    @Transactional
    public void adminClearGroupMessages(Long groupId) {
        ChatGroup group = chatGroupRepository.findById(groupId)
                .orElseThrow(() -> new ChatServiceException(GROUP_NOT_FOUND));
        deleteMessages(group);
    }

    @Transactional(readOnly = true)
    public List<ChatMessageDto> adminGetMessages(Long groupId) {
        ChatGroup group = chatGroupRepository.findById(groupId)
                .orElseThrow(() -> new ChatServiceException(GROUP_NOT_FOUND));
        return chatMessageRepository.findByGroupOrderBySentAtAscIdAsc(group)
                .stream().map(this::toMessageDto).toList();
    }

    @Transactional(readOnly = true)
    public List<Map<String, Object>> adminGetGroupMembers(Long groupId) {
        ChatGroup group = chatGroupRepository.findById(groupId)
                .orElseThrow(() -> new ChatServiceException(GROUP_NOT_FOUND));
        return groupMemberRepository.findByGroup(group).stream()
                .map(m -> {
                    Map<String, Object> info = new HashMap<>();
                    info.put("username", m.getUser().getUsername());
                    info.put("role", effectiveMemberRole(m).name());
                    info.put("avatarUrl", buildAvatarUrl(m.getUser()));
                    info.put("joinedAt", m.getJoinedAt());
                    return info;
                })
                .toList();
    }

    @Transactional
    public void adminDeleteGroup(Long groupId) {
        ChatGroup group = chatGroupRepository.findById(groupId)
                .orElseThrow(() -> new ChatServiceException(GROUP_NOT_FOUND));
        if (group.getType() == GroupType.ANNOUNCEMENT) {
            throw new ChatServiceException("Cannot delete announcement channel");
        }
        deleteWithEverything(group);
    }

    @Transactional
    public void adminDeleteMessage(Long messageId) {
        deleteWithReactions(messageId);
    }

    @Transactional
    public void adminRemoveMember(Long groupId, String username) {
        ChatGroup group = chatGroupRepository.findById(groupId)
                .orElseThrow(() -> new ChatServiceException(GROUP_NOT_FOUND));
        userRepository.findByUsername(username).ifPresent(user ->
                groupMemberRepository.findByGroupAndUser(group, user)
                        .ifPresent(groupMemberRepository::delete));
    }

    // ── Read receipts ─────────────────────────────────────────────────────────

    @Transactional
    public void markRead(Long groupId, User user) {
        ChatGroup group = chatGroupRepository.findById(groupId)
                .orElseThrow(() -> new ChatServiceException(GROUP_NOT_FOUND));
        if (!groupMemberRepository.existsByGroupAndUser(group, user)) {
            throw new ChatServiceException("Access denied");
        }
        com.everload.everload.model.ChatGroupRead readRecord =
                chatGroupReadRepository.findByUserAndGroup(user, group)
                        .orElse(com.everload.everload.model.ChatGroupRead.builder()
                                .user(user).group(group).build());
        readRecord.setLastReadAt(LocalDateTime.now(java.time.ZoneId.systemDefault()));
        chatGroupReadRepository.save(readRecord);
    }

    @Transactional(readOnly = true)
    public Map<String, String> getReadStatus(Long groupId, User user) {
        ChatGroup group = chatGroupRepository.findById(groupId)
                .orElseThrow(() -> new ChatServiceException(GROUP_NOT_FOUND));
        if (!groupMemberRepository.existsByGroupAndUser(group, user)) {
            throw new ChatServiceException("Access denied");
        }
        Map<String, String> result = new HashMap<>();
        for (com.everload.everload.model.ChatGroupRead r : chatGroupReadRepository.findByGroup(group)) {
            result.put(r.getUser().getUsername(),
                    r.getLastReadAt().atOffset(java.time.ZoneOffset.UTC)
                            .format(java.time.format.DateTimeFormatter.ISO_OFFSET_DATE_TIME));
        }
        return result;
    }

    // ─────────────────────────────────────────────────────────────────────────

    @Transactional
    public void ensureAnnouncementChannel() {
        List<ChatGroup> announcements = chatGroupRepository.findAllByType(GroupType.ANNOUNCEMENT);

        ChatGroup announcementGroup;
        if (announcements.isEmpty()) {
            User admin = userRepository.findByUsername("admin").orElse(null);
            announcementGroup = ChatGroup.builder()
                    .name("Avisos EverLoad")
                    .description("Canal oficial de avisos de EverLoad")
                    .type(GroupType.ANNOUNCEMENT)
                    .createdBy(admin)
                    .build();
            announcementGroup = chatGroupRepository.save(announcementGroup);

            if (admin != null) {
                groupMemberRepository.save(GroupMember.builder()
                        .group(announcementGroup)
                        .user(admin)
                        .role(MemberRole.ADMIN)
                        .build());
            }
        } else {
            announcementGroup = announcements.get(0);
        }

        // Add all active users as READONLY if not already members
        final ChatGroup finalGroup = announcementGroup;
        List<User> activeUsers = userRepository.findAll().stream()
                .filter(u -> u.getStatus() == UserStatus.ACTIVE)
                .toList();

        for (User u : activeUsers) {
            if (!groupMemberRepository.existsByGroupAndUser(finalGroup, u)) {
                MemberRole role = u.getRole() == Role.ADMIN ? MemberRole.ADMIN : MemberRole.READONLY;
                groupMemberRepository.save(GroupMember.builder()
                        .group(finalGroup)
                        .user(u)
                        .role(role)
                        .build());
            }
        }
    }

    private ChatGroupDto toGroupDto(ChatGroup g, User currentUser) {
        // Load all members once — used for memberCount, onlineCount, and partner detection
        List<GroupMember> members = groupMemberRepository.findByGroup(g);
        long memberCount = members.size();

        // Count online members
        int onlineCount = (int) members.stream()
                .filter(m -> presenceService.isOnline(m.getUser().getUsername()))
                .count();

        // Get last message
        ChatMessage lm = chatMessageRepository.findFirstByGroupOrderBySentAtDescIdDesc(g).orElse(null);
        String lastMessage = null;
        LocalDateTime lastMessageTime = null;
        String lastSenderAvatarUrl = null;
        if (lm != null) {
            String preview = messagePreview(lm, 50, "Vídeo de YouTube");
            lastMessage = lm.getSender().getUsername() + ": " + preview;
            lastMessageTime = lm.getSentAt();
            lastSenderAvatarUrl = buildAvatarUrl(lm.getSender());
        }

        GroupMembershipView membership = groupMembershipView(g, members, currentUser);

        return ChatGroupDto.builder()
                .id(g.getId())
                .name(g.getName())
                .description(g.getDescription())
                .type(g.getType().name())
                .createdAt(g.getCreatedAt())
                .memberCount((int) memberCount)
                .lastMessage(lastMessage)
                .lastMessageTime(lastMessageTime)
                .imageFilename(g.getImageFilename())
                .createdByUsername(g.getCreatedBy() != null ? g.getCreatedBy().getUsername() : null)
                .lastSenderAvatarUrl(lastSenderAvatarUrl)
                .privatePartnerUsername(membership.partnerUsername())
                .privatePartnerAvatarUrl(membership.partnerAvatarUrl())
                .partnerOnline(membership.partnerOnline())
                .partnerLastSeen(membership.partnerLastSeen())
                .onlineCount(onlineCount)
                .currentUserRole(membership.currentUserRole())
                .unreadCount(lm == null ? 0 : unread(g, members, currentUser))
                .faces(g.getType() == GroupType.GROUP && g.getImageFilename() == null ? members.stream().limit(4)
                        .map(m -> new ChatFaceDto(m.getUser().getUsername(), buildAvatarUrl(m.getUser()))).toList() : List.of())
                .build();
    }

    private long unread(ChatGroup group, List<GroupMember> members, User user) {
        LocalDateTime since = chatGroupReadRepository.findByUserAndGroup(user, group).map(ChatGroupRead::getLastReadAt)
                .orElseGet(() -> members.stream().filter(m -> m.getUser().getId().equals(user.getId()))
                        .map(GroupMember::getJoinedAt).filter(Objects::nonNull).findFirst().orElse(null));
        return since == null ? 0 : chatMessageRepository.countByGroupAndSenderNotAndSentAtAfter(group, user, since);
    }

    /** The messages as this person sees them, with what everybody put on them. */
    private List<ChatMessageDto> toMessageDtos(List<ChatMessage> messages, User viewer) {
        if (messages.isEmpty()) return List.of();
        List<ChatReaction> given = reactionRepository.findByMessageIdInOrderById(messages.stream().map(ChatMessage::getId).toList());
        Map<Long, String> names = new HashMap<>();
        if (!given.isEmpty()) {
            userRepository.findAllById(given.stream().map(ChatReaction::getUserId).distinct().toList())
                    .forEach(person -> names.put(person.getId(), person.getUsername()));
        }
        return messages.stream().map(message -> {
            Map<String, List<String>> people = new LinkedHashMap<>();
            for (ChatReaction reaction : given) {
                String name = names.get(reaction.getUserId());
                if (name != null && reaction.getMessageId().equals(message.getId())) {
                    people.computeIfAbsent(reaction.getEmoji(), emoji -> new ArrayList<>()).add(name);
                }
            }
            ChatMessageDto dto = toMessageDto(message);
            dto.setReactions(people.entrySet().stream()
                    .map(entry -> new ChatReactionDto(entry.getKey(), entry.getValue(), entry.getValue().contains(viewer.getUsername()))).toList());
            return dto;
        }).toList();
    }

    private record GroupMembershipView(String partnerUsername, String partnerAvatarUrl,
                                       Boolean partnerOnline, LocalDateTime partnerLastSeen,
                                       String currentUserRole) {}

    private GroupMembershipView groupMembershipView(ChatGroup group, List<GroupMember> members, User currentUser) {
        if (group.getType() != GroupType.PRIVATE) {
            return new GroupMembershipView(null, null, null, null, currentUserRole(members, currentUser));
        }

        String partnerUsername = null;
        String partnerAvatarUrl = null;
        Boolean partnerOnline = null;
        LocalDateTime partnerLastSeen = null;
        String currentUserRole = null;
        for (GroupMember member : members) {
            User memberUser = member.getUser();
            if (memberUser.getId().equals(currentUser.getId())) {
                currentUserRole = effectiveMemberRole(member).name();
                continue;
            }
            partnerUsername = memberUser.getUsername();
            partnerAvatarUrl = buildAvatarUrl(memberUser);
            partnerOnline = presenceService.isOnline(memberUser.getUsername());
            if (!partnerOnline.booleanValue() && !Boolean.FALSE.equals(memberUser.getShowLastSeen())) {
                partnerLastSeen = memberUser.getLastSeen();
            }
        }
        return new GroupMembershipView(
                partnerUsername, partnerAvatarUrl, partnerOnline, partnerLastSeen, currentUserRole);
    }

    private String currentUserRole(List<GroupMember> members, User currentUser) {
        for (GroupMember member : members) {
            if (member.getUser().getId().equals(currentUser.getId())) {
                return effectiveMemberRole(member).name();
            }
        }
        return null;
    }

    private MemberRole effectiveMemberRole(GroupMember member) {
        // Announcement privileges follow the live account role, not the role at join time.
        if (member.getGroup().getType() == GroupType.ANNOUNCEMENT) {
            return member.getUser().getRole() == Role.ADMIN ? MemberRole.ADMIN : MemberRole.READONLY;
        }
        return member.getRole();
    }

    private ChatMessageDto toMessageDto(ChatMessage m) {
        ChatMessageDto.ChatMessageDtoBuilder builder = ChatMessageDto.builder()
                .id(m.getId())
                .groupId(m.getGroup().getId())
                .senderUsername(m.getSender().getUsername())
                .senderAvatarUrl(buildAvatarUrl(m.getSender()))
                .content(m.getContent())
                .messageType(m.getMessageType() != null ? m.getMessageType().name() : MessageType.TEXT.name())
                .videoId(m.getVideoId())
                .videoTitle(m.getVideoTitle())
                .thumbnailUrl(m.getThumbnailUrl())
                .channelTitle(m.getChannelTitle())
                .durationSeconds(m.getDurationSeconds())
                .sentAt(m.getSentAt())
                .edited(m.isEdited());

        if (m.getReplyTo() != null) {
            ChatMessage rt = m.getReplyTo();
            builder.replyToId(rt.getId())
                   .replyToSender(rt.getSender().getUsername())
	                   .replyToContent(messagePreview(rt, 120, "Vídeo"));
        }

        return builder.build();
    }

    private String buildAvatarUrl(User user) {
        if (user.getAvatarFilename() == null || user.getAvatarFilename().isBlank()) return null;
        return "/api/user/avatar/img/" + user.getAvatarFilename();
    }

    private String messagePreview(ChatMessage message, int maxLength, String defaultVideoTitle) {
        if (message.getMessageType() == MessageType.STICKER) {
            return ChatStickers.preview(message.getContent());
        }
        if (message.getMessageType() == MessageType.YOUTUBE_SHARE) {
            String videoTitle = message.getVideoTitle() != null ? message.getVideoTitle() : defaultVideoTitle;
            return "🎬 " + truncate(videoTitle, maxLength);
        }
        if (message.getMessageType() == MessageType.SONG) {
            return "🎵 " + truncate(message.getVideoTitle(), maxLength);
        }
        if (message.getMessageType() == MessageType.BUZZ) {
            return SYSTEM_SENDER;
        }
        return truncate(message.getContent(), maxLength);
    }

    private AdminChatGroupDto toAdminGroupDto(ChatGroup g) {
        long memberCount = groupMemberRepository.countByGroup(g);
        long messageCount = chatMessageRepository.countByGroup(g);

        return AdminChatGroupDto.builder()
                .id(g.getId())
                .name(g.getName())
                .description(g.getDescription())
                .type(g.getType().name())
                .createdAt(g.getCreatedAt())
                .memberCount((int) memberCount)
                .messageCount(messageCount)
                .createdByUsername(g.getCreatedBy() != null ? g.getCreatedBy().getUsername() : null)
                .build();
    }

    private String truncate(String s, int max) {
        if (s == null) return "";
        return s.length() > max ? s.substring(0, max) + "..." : s;
    }
}
