package com.everload.everload.service;

import com.everload.everload.dto.ChatGroupDto;
import com.everload.everload.dto.ChatMessageDto;
import com.everload.everload.dto.ChatReactionDto;
import com.everload.everload.dto.SendMessageRequest;
import com.everload.everload.model.*;
import com.everload.everload.repository.*;
import org.hibernate.Session;
import org.hibernate.SessionFactory;
import org.hibernate.cfg.Configuration;
import org.junit.jupiter.api.*;
import org.springframework.data.jpa.repository.support.JpaRepositoryFactory;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.stream.IntStream;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.mock;

/** The chat against a real database: what is related to a message must not stop it from being deleted. */
class ChatDatabaseTest {
    private static SessionFactory factory;
    private Session session;
    private ChatService chat;
    private ChatMessageRepository messages;
    private ChatReactionRepository reactions;
    private User ana, beto, cris;
    private ChatGroup band;

    @BeforeAll static void open() {
        Configuration config = new Configuration().setProperty("hibernate.connection.url", "jdbc:h2:mem:chat-service;DB_CLOSE_DELAY=-1")
                .setProperty("hibernate.connection.username", "sa").setProperty("hibernate.hbm2ddl.auto", "create-drop");
        for (Class<?> entity : List.of(User.class, ChatGroup.class, GroupMember.class, ChatMessage.class, ChatGroupRead.class, ChatReaction.class)) config.addAnnotatedClass(entity);
        factory = config.buildSessionFactory();
    }
    @AfterAll static void close() { if (factory != null) factory.close(); }

    @BeforeEach void setUp() {
        session = factory.openSession();
        session.beginTransaction();
        JpaRepositoryFactory repositories = new JpaRepositoryFactory(session);
        messages = repositories.getRepository(ChatMessageRepository.class);
        reactions = repositories.getRepository(ChatReactionRepository.class);
        chat = new ChatService(repositories.getRepository(ChatGroupRepository.class), repositories.getRepository(GroupMemberRepository.class), messages,
                repositories.getRepository(UserRepository.class), mock(PresenceService.class), mock(AvatarService.class), mock(NotificationService.class),
                mock(PersonalChatStickerRepository.class), repositories.getRepository(ChatGroupReadRepository.class), reactions);
        ana = person("ana"); beto = person("beto"); cris = person("cris");
        band = ChatGroup.builder().name("Verbena").type(GroupType.GROUP).createdBy(ana).build();
        session.persist(band);
        session.persist(GroupMember.builder().group(band).user(ana).role(MemberRole.ADMIN).build());
        session.persist(GroupMember.builder().group(band).user(beto).role(MemberRole.MEMBER).build());
        session.flush();
    }
    @AfterEach void rollback() { session.getTransaction().rollback(); session.close(); }

    @Test void aGroupWithRepliesReactionsAndReadsCanBeDeleted() {
        ChatMessageDto first = send(ana, "Hola", null);
        send(beto, "Buenas", first.getId());
        chat.react(band.getId(), first.getId(), "👍", beto);
        chat.markRead(band.getId(), beto);
        session.flush(); session.clear();

        chat.deleteGroupByUser(band.getId(), ana);
        session.flush();

        assertEquals(0, messages.count());
        assertEquals(0, reactions.count());
        assertTrue(chat.getGroupsForUser(beto).isEmpty());
    }

    @Test void reactionsAddUpAndAreTakenBack() {
        Long id = send(ana, "Temazo", null).getId();
        chat.react(band.getId(), id, "🔥", beto);
        ChatMessageDto both = chat.react(band.getId(), id, "🔥", ana);
        assertEquals(List.of(new ChatReactionDto("🔥", List.of("beto", "ana"), true)), both.getReactions());
        chat.react(band.getId(), id, "🔥", ana);
        assertEquals(List.of(new ChatReactionDto("🔥", List.of("beto"), false)), chat.getMessages(band.getId(), ana, null).get(0).getReactions());
        assertThrows(ResponseStatusException.class, () -> chat.react(band.getId(), id, "<b>", ana));
        assertThrows(ChatServiceException.class, () -> chat.react(band.getId(), id, "🔥", cris));
    }

    @Test void everybodyEditsAndDeletesOnlyTheirOwn() {
        Long id = send(ana, "Ola", null).getId();
        Long answer = send(beto, "¿Ola?", id).getId();
        assertThrows(ChatServiceException.class, () -> chat.editMessage(band.getId(), id, "No", beto));
        assertThrows(ChatServiceException.class, () -> chat.deleteMessage(band.getId(), id, beto));
        assertThrows(ResponseStatusException.class, () -> chat.editMessage(band.getId(), id, "  ", ana));
        assertFalse(chat.editMessage(band.getId(), id, "Ola", ana).isEdited());
        ChatMessageDto edited = chat.editMessage(band.getId(), id, " Hola ", ana);
        assertEquals("Hola", edited.getContent());
        assertTrue(edited.isEdited());

        chat.react(band.getId(), id, "👍", beto);
        chat.deleteMessage(band.getId(), id, ana);
        session.flush(); session.clear();
        List<ChatMessageDto> left = chat.getMessages(band.getId(), ana, null);
        assertEquals(List.of(answer), left.stream().map(ChatMessageDto::getId).toList());
        assertNull(left.get(0).getReplyToId());
        assertEquals(0, reactions.count());
    }

    @Test void olderMessagesComeInPagesWithoutRepeating() {
        List<Long> sent = IntStream.range(0, 130).mapToObj(n -> send(ana, "Mensaje " + n, null).getId()).toList();
        List<ChatMessageDto> last = chat.getMessages(band.getId(), beto, null);
        List<ChatMessageDto> older = chat.getMessages(band.getId(), beto, last.get(0).getId());
        assertEquals(sent.subList(30, 130), last.stream().map(ChatMessageDto::getId).toList());
        assertEquals(sent.subList(0, 30), older.stream().map(ChatMessageDto::getId).toList());
    }

    @Test void theListCountsWhatOthersWroteSinceTheLastVisit() {
        send(ana, "Uno", null); send(ana, "Dos", null); send(beto, "Mío", null);
        assertEquals(2, only(beto).getUnreadCount());
        assertEquals(1, only(ana).getUnreadCount());
        assertEquals(List.of("ana", "beto"), only(beto).getFaces().stream().map(face -> face.username()).toList());
        chat.markRead(band.getId(), beto);
        session.flush();
        assertEquals(0, only(beto).getUnreadCount());
    }

    @Test void aSongIsSharedOnlyWithDataThatCanBePlayed() {
        SendMessageRequest song = SendMessageRequest.builder().messageType("SONG").content("Panorama/Tema.mp3").videoId("68").videoTitle("Tema")
                .channelTitle("Panorama").thumbnailUrl("https://example.test/x.jpg").durationSeconds(222).build();
        ChatMessageDto sent = chat.sendMessage(band.getId(), song, ana);
        assertEquals("SONG", sent.getMessageType());
        assertEquals(222, sent.getDurationSeconds());
        assertNull(sent.getThumbnailUrl());
        assertEquals("ana: 🎵 Tema", only(beto).getLastMessage());
        song.setVideoId("0");
        assertThrows(ResponseStatusException.class, () -> chat.sendMessage(band.getId(), song, ana));
        song.setVideoId("ytmusic"); song.setThumbnailUrl("javascript:alert(1)");
        assertNull(chat.sendMessage(band.getId(), song, ana).getThumbnailUrl());
    }

    private ChatGroupDto only(User user) { return chat.getGroupsForUser(user).get(0); }

    private ChatMessageDto send(User sender, String text, Long reply) {
        return chat.sendMessage(band.getId(), SendMessageRequest.builder().content(text).replyToMessageId(reply).build(), sender);
    }

    private User person(String name) {
        User user = User.builder().username(name).email(name + "@example.test").password("x").role(Role.NAS_USER).status(UserStatus.ACTIVE).build();
        session.persist(user);
        return user;
    }
}
