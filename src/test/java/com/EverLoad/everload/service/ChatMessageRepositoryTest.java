package com.everload.everload.service;

import com.everload.everload.model.*;
import com.everload.everload.repository.ChatMessageRepository;
import org.hibernate.SessionFactory;
import org.hibernate.cfg.Configuration;
import org.junit.jupiter.api.*;
import org.springframework.data.jpa.repository.support.JpaRepositoryFactory;
import static org.junit.jupiter.api.Assertions.*;

class ChatMessageRepositoryTest {
    private static SessionFactory factory;

    @BeforeAll static void setup() {
        factory = new Configuration().addAnnotatedClass(User.class).addAnnotatedClass(ChatGroup.class)
                .addAnnotatedClass(ChatMessage.class)
                .setProperty("hibernate.connection.url", "jdbc:h2:mem:chat-deletion;DB_CLOSE_DELAY=-1")
                .setProperty("hibernate.connection.username", "sa")
                .setProperty("hibernate.hbm2ddl.auto", "create-drop").buildSessionFactory();
    }
    @AfterAll static void close() { if (factory != null) factory.close(); }

    @Test void deletingAnnouncementsPreservesRepliesAndDoesNotDeleteOtherGroups() {
        try (var session = factory.openSession()) {
            session.beginTransaction();
            User user = User.builder().username("moderator").email("moderator@example.test")
                    .password(java.util.UUID.randomUUID().toString()).role(Role.ADMIN).status(UserStatus.ACTIVE).build();
            session.persist(user);
            ChatGroup channel = ChatGroup.builder().name("Announcements").type(GroupType.ANNOUNCEMENT).createdBy(user).build();
            ChatGroup other = ChatGroup.builder().name("Other").type(GroupType.GROUP).createdBy(user).build();
            session.persist(channel); session.persist(other);
            ChatMessage original = ChatMessage.builder().group(channel).sender(user).content("Notice").build();
            session.persist(original);
            ChatMessage reply = ChatMessage.builder().group(channel).sender(user).content("Reply").replyTo(original).build();
            session.persist(reply);
            ChatMessage unrelated = ChatMessage.builder().group(other).sender(user).content("Keep").replyTo(reply).build();
            session.persist(unrelated); session.flush();
            var repo = new JpaRepositoryFactory(session).getRepository(ChatMessageRepository.class);
            repo.detachReplies(original.getId());
            repo.delete(original); session.flush(); session.clear();
            assertFalse(repo.findById(original.getId()).isPresent());
            assertNull(repo.findById(reply.getId()).orElseThrow().getReplyTo());
            repo.detachRepliesToGroup(channel.getId());
            repo.deleteByGroup(channel); session.flush(); session.clear();
            assertEquals(0, repo.countByGroup(channel));
            assertEquals(1, repo.countByGroup(other));
            assertNull(repo.findById(unrelated.getId()).orElseThrow().getReplyTo());
            session.getTransaction().rollback();
        }
    }
}
