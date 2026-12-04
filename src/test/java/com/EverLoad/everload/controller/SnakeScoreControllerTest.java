package com.everload.everload.controller;

import com.everload.everload.model.*;
import com.everload.everload.repository.SnakeScoreRepository;
import com.everload.everload.repository.UserRepository;
import org.hibernate.SessionFactory;
import org.hibernate.cfg.Configuration;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.data.jpa.repository.support.JpaRepositoryFactory;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;

import java.nio.file.Path;
import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class SnakeScoreControllerTest {
    @TempDir Path directory;

    private SessionFactory database(String schemaMode) {
        return new Configuration().addAnnotatedClass(User.class).addAnnotatedClass(SnakeScore.class)
                .setProperty("hibernate.connection.url", "jdbc:h2:file:" + directory.resolve("snake").toString().replace('\\', '/'))
                .setProperty("hibernate.connection.username", "sa")
                .setProperty("hibernate.hbm2ddl.auto", schemaMode).buildSessionFactory();
    }

    @Test void savesAuthenticatedPlayersAndKeepsBestScoresAcrossDatabaseRestart() {
        try (var factory = database("create"); var session = factory.openSession()) {
            session.beginTransaction();
            var scores = new JpaRepositoryFactory(session).getRepository(SnakeScoreRepository.class);
            var users = mock(UserRepository.class);
            var controller = new SnakeScoreController(scores, users);
            for (String name : new String[]{"Ada", "Brais", "Cris"}) {
                var user = User.builder().username(name).email(name + "@example.test").password("test-only")
                        .role(Role.NAS_USER).status(UserStatus.ACTIVE).build();
                session.persist(user);
                when(users.findByUsername(name)).thenReturn(Optional.of(user));
            }
            var ada = new UsernamePasswordAuthenticationToken("Ada", "");
            controller.submitScore(Map.of("score", 90), ada);
            controller.submitScore(Map.of("score", 10), ada);
            controller.submitScore(Map.of("score", 90), new UsernamePasswordAuthenticationToken("Brais", ""));
            controller.submitScore(Map.of("score", 0), new UsernamePasswordAuthenticationToken("Cris", ""));
            session.getTransaction().commit();
            verify(users, times(2)).findByUsername("Ada");
        }
        try (var factory = database("validate"); var session = factory.openSession()) {
            var scores = new JpaRepositoryFactory(session).getRepository(SnakeScoreRepository.class);
            var controller = new SnakeScoreController(scores, mock(UserRepository.class));
            var ranking = controller.getLeaderboard().getBody();
            assertNotNull(ranking);
            assertEquals(4, scores.count());
            assertEquals(3, ranking.size());
            assertEquals("Ada", ranking.get(0).get("username"));
            assertEquals(90, ranking.get(0).get("score"));
            assertEquals("Brais", ranking.get(1).get("username"));
            assertEquals(2, ranking.get(1).get("rank"));
            assertEquals("Cris", ranking.get(2).get("username"));
            assertEquals("", ranking.get(0).get("avatarUrl"));
        }
    }

    @Test void rejectsInvalidScoresWithoutWritingAnything() {
        var scores = mock(SnakeScoreRepository.class);
        var users = mock(UserRepository.class);
        var controller = new SnakeScoreController(scores, users);
        var auth = new UsernamePasswordAuthenticationToken("Ada", "");
        for (var body : java.util.List.of(Map.<String, Integer>of(), Map.of("score", -1), Map.of("score", 100001))) {
            assertEquals(400, controller.submitScore(body, auth).getStatusCode().value());
        }
        verifyNoInteractions(scores, users);
    }
}
