package com.everload.everload.service;

import com.everload.everload.model.*;
import com.everload.everload.repository.PlaybackHistoryRepository;
import org.hibernate.SessionFactory;
import org.hibernate.cfg.Configuration;
import org.junit.jupiter.api.*;
import org.springframework.data.jpa.repository.support.JpaRepositoryFactory;

import java.time.LocalDateTime;
import static org.junit.jupiter.api.Assertions.*;

class CommunityListeningRepositoryTest {
    private static SessionFactory factory;
    @BeforeAll static void setup() {
        factory = new Configuration().addAnnotatedClass(User.class).addAnnotatedClass(PlaybackHistory.class)
                .setProperty("hibernate.connection.url","jdbc:h2:mem:community-listening;DB_CLOSE_DELAY=-1")
                .setProperty("hibernate.connection.username","sa")
                .setProperty("hibernate.hbm2ddl.auto","create-drop").buildSessionFactory();
    }
    @AfterAll static void close() { if (factory != null) factory.close(); }
    @Test void groupsCompletedNasListeningAndRespectsThePeriod() {
        try (var session = factory.openSession()) {
            session.beginTransaction();
            User user = User.builder().username("listener").email("listener@example.test").password("unused")
                    .role(Role.NAS_USER).status(UserStatus.ACTIVE).build();
            session.persist(user);
            session.persist(entry(user,"shared",true,1L)); session.persist(entry(user,"shared",true,1L));
            session.persist(entry(user,"unfinished",false,1L)); session.persist(entry(user,"external",true,-20L));
            var old = entry(user,"old",true,1L); session.persist(old); session.flush();
            session.createMutationQuery("update PlaybackHistory h set h.playedAt=:date where h.id=:id")
                    .setParameter("date",LocalDateTime.now().minusDays(40)).setParameter("id",old.getId()).executeUpdate();
            var repo = new JpaRepositoryFactory(session).getRepository(PlaybackHistoryRepository.class);
            var rows = repo.findDiscoveryListening(LocalDateTime.now().minusDays(7));
            assertEquals(1,rows.size()); assertEquals("shared",rows.get(0)[1]);
            assertEquals(2L,((Number)rows.get(0)[6]).longValue());
            assertEquals(2,repo.findDiscoveryListening(LocalDateTime.now().minusYears(1)).size());
            session.getTransaction().rollback();
        }
    }
    private PlaybackHistory entry(User user,String path,boolean completed,Long nas) {
        return PlaybackHistory.builder().user(user).trackPath(path).title(path).artist("Artist").album("Album")
                .nasPathId(nas).completed(completed).durationSeconds(180).build();
    }
}
