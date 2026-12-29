package com.everload.everload.service;

import com.everload.everload.dto.AccountSessionDto;
import com.everload.everload.model.*;
import com.everload.everload.repository.*;
import com.everload.everload.security.JwtUtil;
import org.hibernate.Session;
import org.hibernate.SessionFactory;
import org.hibernate.cfg.Configuration;
import org.junit.jupiter.api.*;
import org.springframework.data.jpa.repository.support.JpaRepositoryFactory;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.test.util.ReflectionTestUtils;

import java.time.Instant;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

/** Where an account is open, with real tokens and a real database. */
class AccountSessionServiceTest {
    private static SessionFactory factory;
    private final JwtUtil jwt = new JwtUtil();
    private Session session;
    private AccountSessionService service;
    private TokenRevocationService revocations;
    private PersistentSessionRepository saved;
    private User ana, beto;

    @BeforeAll static void open() {
        Configuration config = new Configuration().setProperty("hibernate.connection.url", "jdbc:h2:mem:account-sessions;DB_CLOSE_DELAY=-1")
                .setProperty("hibernate.connection.username", "sa").setProperty("hibernate.hbm2ddl.auto", "create-drop");
        for (Class<?> entity : List.of(User.class, AccountSession.class, PersistentSession.class, RevokedToken.class)) config.addAnnotatedClass(entity);
        factory = config.buildSessionFactory();
    }
    @AfterAll static void close() { if (factory != null) factory.close(); }

    @BeforeEach void setUp() {
        ReflectionTestUtils.setField(jwt, "secret", "0123456789".repeat(5));
        ReflectionTestUtils.setField(jwt, "expiration", 86_400_000L);
        session = factory.openSession();
        session.beginTransaction();
        JpaRepositoryFactory repositories = new JpaRepositoryFactory(session);
        revocations = new TokenRevocationService(repositories.getRepository(RevokedTokenRepository.class));
        saved = repositories.getRepository(PersistentSessionRepository.class);
        service = new AccountSessionService(repositories.getRepository(AccountSessionRepository.class), saved,
                repositories.getRepository(UserRepository.class), revocations, jwt);
        ana = person("ana"); beto = person("beto");
    }
    @AfterEach void rollback() { session.getTransaction().rollback(); session.close(); }

    @Test void eachPlaceIsListedOnceAlthoughItsTokenChanges() {
        String chrome = token("ana");
        service.seen(chrome, "ana", "Chrome"); service.seen(chrome, "ana", "Chrome");
        String next = token("ana");
        service.renewed(chrome, next);
        service.seen(next, "ana", "Chrome");
        service.seen(token("beto"), "beto", "x".repeat(400));

        List<AccountSessionDto> list = service.list(ana, next);

        assertEquals(1, list.size());
        assertTrue(list.get(0).current());
        assertEquals("Chrome", list.get(0).device());
        assertEquals(300, service.list(beto, next).get(0).device().length());
    }

    @Test void closingAPlaceStopsItsTokensAndNobodyClosesThoseOfOthers() {
        String here = token("ana"), old = token("ana"), away = token("ana");
        service.seen(here, "ana", "Chrome");
        service.seen(old, "ana", "Firefox"); service.renewed(old, away);
        Long id = service.list(ana, here).stream().filter(one -> !one.current()).findFirst().orElseThrow().id();

        assertFalse(service.close(beto, id));
        assertTrue(service.close(ana, id));
        session.flush();

        assertTrue(revocations.isRevoked(jwt.extractJti(away)));
        assertTrue(revocations.isRevoked(jwt.extractJti(old)));
        assertFalse(revocations.isRevoked(jwt.extractJti(here)));
        assertEquals(1, service.list(ana, here).size());
    }

    @Test void closingTheOthersKeepsThisPhoneAndForgetsTheRest() {
        PersistentSession mine = remembered(ana, "a"), lost = remembered(ana, "b"), other = remembered(beto, "c");
        String phone = token("ana"), web = token("ana");
        service.remembered(mine, phone, "Everload Android");
        service.seen(web, "ana", "Chrome");

        service.closeOthers(ana, phone);
        session.flush(); session.clear();

        assertEquals(List.of(mine.getId(), other.getId()), saved.findAll().stream().map(PersistentSession::getId).sorted().toList());
        assertFalse(saved.existsById(lost.getId()));
        assertTrue(revocations.isRevoked(jwt.extractJti(web)));
        assertEquals(List.of(true), service.list(ana, phone).stream().map(AccountSessionDto::current).toList());
        assertEquals(mine.getExpiresAt().getEpochSecond(), session.createQuery("select s.expiresAt from AccountSession s", Instant.class).getSingleResult().getEpochSecond());
    }

    @Test void signingOutTakesThePlaceOffTheList() {
        String web = token("ana");
        service.seen(web, "ana", null);
        PersistentSession app = remembered(ana, "a");
        service.remembered(app, token("ana"), "Android");
        assertEquals(2, service.list(ana, web).size());
        service.signedOut(jwt.extractJti(web)); service.forgotten(app.getId()); service.signedOut(null);
        session.flush();
        assertTrue(service.list(ana, web).isEmpty());
        service.cleanupExpired();
    }

    private String token(String name) {
        UserDetails details = org.springframework.security.core.userdetails.User.withUsername(name).password("").authorities(List.of()).build();
        return jwt.generateToken(details);
    }

    private PersistentSession remembered(User user, String hash) {
        PersistentSession one = new PersistentSession();
        one.setUserId(user.getId()); one.setTokenHash(hash); one.setCredentialHash("x"); one.setExpiresAt(Instant.now().plusSeconds(90 * 86400));
        session.persist(one);
        return one;
    }

    private User person(String name) {
        User user = User.builder().username(name).email(name + "@example.test").password("x").role(Role.NAS_USER).status(UserStatus.ACTIVE).build();
        session.persist(user);
        return user;
    }
}
