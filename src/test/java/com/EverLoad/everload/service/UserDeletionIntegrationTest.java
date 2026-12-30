package com.everload.everload.service;

import com.everload.everload.model.*;
import com.everload.everload.repository.*;
import org.hibernate.Session;
import org.hibernate.SessionFactory;
import org.hibernate.cfg.Configuration;
import org.junit.jupiter.api.*;
import org.springframework.data.jpa.repository.support.JpaRepositoryFactory;
import java.time.Instant;
import java.time.LocalDateTime;
import java.util.UUID;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.mock;

class UserDeletionIntegrationTest {
    private SessionFactory factory;
    @BeforeEach void start() {
        Configuration config = new Configuration().setProperty("hibernate.connection.url", "jdbc:h2:mem:user-deletion-" + UUID.randomUUID())
                .setProperty("hibernate.connection.username", "sa").setProperty("hibernate.hbm2ddl.auto", "create-drop")
                .setProperty("hibernate.hbm2ddl.halt_on_error", "true")
                .setProperty("hibernate.physical_naming_strategy", "org.hibernate.boot.model.naming.CamelCaseToUnderscoresNamingStrategy");
        for (Class<?> entity : new Class<?>[]{User.class, PlaybackHistory.class, FavoriteTrack.class, SnakeScore.class, MusicRoom.class,
                Notification.class, ArtistProfile.class, Playlist.class, PlaylistTrack.class, PlaylistCollaborator.class,
                ChatGroup.class, ChatMessage.class, ChatGroupRead.class, GroupMember.class, PersonalChatSticker.class, StickerPack.class, PersistentSession.class, ChatReaction.class, AccountSession.class, MixTaste.class})
            config.addAnnotatedClass(entity);
        factory = config.buildSessionFactory();
    }
    @AfterEach void stop() { if (factory != null) factory.close(); }

    @Test void deletesOwnedDataAndPreservesOtherUsersAndSharedContent() {
        try (Session em = factory.openSession()) {
            em.beginTransaction();
            User removed = user(em, "removed"), kept = user(em, "kept");
            ChatGroup group = ChatGroup.builder().name("Shared group").type(GroupType.GROUP).createdBy(removed).build(); em.persist(group);
            em.persist(GroupMember.builder().group(group).user(removed).role(MemberRole.ADMIN).build());
            GroupMember member = GroupMember.builder().group(group).user(kept).role(MemberRole.MEMBER).build(); em.persist(member);
            ChatMessage original = ChatMessage.builder().group(group).sender(removed).content("Removed sender").build(); em.persist(original);
            ChatMessage reply = ChatMessage.builder().group(group).sender(kept).replyTo(original).content("Keep reply").build(); em.persist(reply);
            em.persist(ChatGroupRead.builder().group(group).user(removed).lastReadAt(LocalDateTime.now()).build());
            Playlist owned = playlist(em, removed, "Owned"), shared = playlist(em, kept, "Keep playlist");
            em.persist(PlaylistTrack.builder().playlist(owned).trackPath("song.mp3").title("Song").nasPathId(1L).position(0).build());
            em.persist(PlaylistTrack.builder().playlist(shared).trackPath("keep.mp3").title("Keep song").nasPathId(1L).position(0).build());
            em.persist(PlaylistCollaborator.builder().playlist(owned).user(kept).build());
            em.persist(PlaylistCollaborator.builder().playlist(shared).user(removed).build());
            for (User user : new User[]{removed, kept}) {
                em.persist(PlaybackHistory.builder().user(user).trackPath("song.mp3").title("Song").artist("Artist").nasPathId(1L).completed(true).build());
                em.persist(FavoriteTrack.builder().user(user).trackPath("song.mp3").title("Song").nasPathId(1L).build());
                MusicRoom room = new MusicRoom(); room.setId("room" + user.getId()); room.setOwnerId(user.getId()); room.setState("{}"); em.persist(room);
                em.persist(MixTaste.builder().userId(user.getId()).pairHash("x").pair("a>b").taste("{}").changedAt(Instant.now()).build());
                em.persist(SnakeScore.builder().user(user).score(100).build());
                em.persist(Notification.builder().user(user).type("test").title("Notice").build());
                em.persist(ArtistProfile.builder().user(user).name("Artist " + user.getUsername()).build());
                PersistentSession session = new PersistentSession(); session.setUserId(user.getId());
                session.setTokenHash(UUID.randomUUID().toString()); session.setCredentialHash(UUID.randomUUID().toString());
                session.setExpiresAt(Instant.now().plusSeconds(3600)); em.persist(session);
                em.persist(AccountSession.builder().userId(user.getId()).jti("jti" + user.getId()).tokenExpiresAt(Instant.now()).createdAt(Instant.now())
                        .lastUsedAt(Instant.now()).expiresAt(Instant.now()).build());
                em.persist(ChatReaction.builder().groupId(group.getId()).messageId(original.getId()).userId(user.getId()).emoji("👍").build());
                em.persist(ChatReaction.builder().groupId(group.getId()).messageId(reply.getId()).userId(user.getId()).emoji("👍").build());
            }
            PersonalChatSticker sticker = new PersonalChatSticker(); sticker.setId("shared-sticker"); sticker.setLabel("Shared");
            sticker.setDigest("fixture-digest"); sticker.setMediaType("image/png"); sticker.setImage(new byte[]{1,2,3});
            sticker.getCollectors().add(removed.getId()); sticker.getCollectors().add(kept.getId()); em.persist(sticker);
            for (User owner : new User[]{removed, kept}) {
                StickerPack pack = new StickerPack(); pack.setUserId(owner.getId()); pack.setName("Pack");
                pack.getStickers().add(sticker.getId()); em.persist(pack);
            }
            em.flush(); em.clear();
            var users = new JpaRepositoryFactory(em).getRepository(UserRepository.class);
            new UserService(users, mock(PresenceService.class), new UserDeletionRepository(em)).deleteUser(removed.getId());
            em.flush(); em.clear();
            assertNull(em.find(User.class, removed.getId())); assertNotNull(em.find(User.class, kept.getId()));
            for (String entity : new String[]{"PlaybackHistory", "FavoriteTrack", "SnakeScore", "MixTaste", "Notification", "ArtistProfile"})
                assertEquals(1L, em.createQuery("select count(e) from " + entity + " e", Long.class).getSingleResult(), entity);
            assertEquals(0L, em.createQuery("select count(c) from PlaylistCollaborator c", Long.class).getSingleResult());
            assertEquals(1L, em.createQuery("select count(t) from PlaylistTrack t", Long.class).getSingleResult());
            assertNotNull(em.find(Playlist.class, shared.getId())); assertNull(em.find(Playlist.class, owned.getId()));
            assertNull(em.find(ChatMessage.class, original.getId()));
            assertNull(em.find(ChatMessage.class, reply.getId()).getReplyTo());
            assertEquals(kept.getId(), em.find(ChatGroup.class, group.getId()).getCreatedBy().getId());
            assertEquals(MemberRole.ADMIN, em.find(GroupMember.class, member.getId()).getRole());
            assertEquals(java.util.List.of(kept.getId()), em.createQuery("select p.userId from StickerPack p join p.stickers s", Long.class).getResultList());
            assertEquals(java.util.Set.of(kept.getId()), em.find(PersonalChatSticker.class, sticker.getId()).getCollectors());
            assertEquals(1L, em.createQuery("select count(s) from PersistentSession s", Long.class).getSingleResult());
            assertEquals(1L, em.createQuery("select count(s) from AccountSession s", Long.class).getSingleResult());
            assertEquals(1L, em.createQuery("select count(r) from ChatReaction r", Long.class).getSingleResult());
            assertEquals(0L, em.createQuery("select count(r) from ChatGroupRead r", Long.class).getSingleResult());
            em.getTransaction().rollback();
        }
    }

    @Test void cleanupRollsBackTogetherWithTheUserDeletion() {
        Long id;
        try (Session em = factory.openSession()) {
            em.beginTransaction(); User user = user(em, "rollback"); id = user.getId();
            em.persist(PlaybackHistory.builder().user(user).trackPath("song").title("Song").nasPathId(1L).completed(true).build());
            em.getTransaction().commit();
            em.beginTransaction();
            new UserService(new JpaRepositoryFactory(em).getRepository(UserRepository.class), mock(PresenceService.class), new UserDeletionRepository(em)).deleteUser(id);
            em.getTransaction().rollback(); em.clear();
            assertNotNull(em.find(User.class, id));
            assertEquals(1L, em.createQuery("select count(h) from PlaybackHistory h where h.user.id = :id", Long.class).setParameter("id", id).getSingleResult());
        }
    }

    @Test void announcementOwnershipPassesToARemainingAdministrator() {
        try (Session em = factory.openSession()) {
            em.beginTransaction();
            User removed = user(em, "creator"), admin = user(em, "admin"); admin.setRole(Role.ADMIN);
            ChatGroup group = ChatGroup.builder().name("Announcements").type(GroupType.ANNOUNCEMENT).createdBy(removed).build(); em.persist(group);
            em.flush(); em.clear();
            new UserService(new JpaRepositoryFactory(em).getRepository(UserRepository.class), mock(PresenceService.class), new UserDeletionRepository(em)).deleteUser(removed.getId());
            em.flush(); em.clear();
            assertEquals(admin.getId(), em.find(ChatGroup.class, group.getId()).getCreatedBy().getId());
            em.getTransaction().rollback();
        }
    }
    private static User user(Session em, String name) {
        User user = User.builder().username(name).email(name + "@example.test").password(UUID.randomUUID().toString())
                .role(Role.NAS_USER).status(UserStatus.ACTIVE).build(); em.persist(user); return user;
    }
    private static Playlist playlist(Session em, User user, String name) {
        Playlist playlist = Playlist.builder().user(user).name(name).build(); em.persist(playlist); return playlist;
    }
}
