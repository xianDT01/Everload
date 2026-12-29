package com.everload.everload.service;

import com.everload.everload.dto.AccountSessionDto;
import com.everload.everload.model.AccountSession;
import com.everload.everload.model.PersistentSession;
import com.everload.everload.model.User;
import com.everload.everload.repository.AccountSessionRepository;
import com.everload.everload.repository.PersistentSessionRepository;
import com.everload.everload.repository.UserRepository;
import com.everload.everload.security.JwtUtil;
import lombok.RequiredArgsConstructor;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/** Where each account is open, and how to close it from somewhere else. */
@Service
@RequiredArgsConstructor
public class AccountSessionService {
    private static final Duration SEEN_EVERY = Duration.ofMinutes(5);
    private static final int MAX_DEVICE = 300;

    private final AccountSessionRepository repository;
    private final PersistentSessionRepository persistentSessions;
    private final UserRepository users;
    private final TokenRevocationService revocations;
    private final JwtUtil jwt;
    /** Token to the last time it was written down, so that not every request reaches the database. */
    private final Map<String, Instant> seen = new ConcurrentHashMap<>();

    /** A signed request arrived with this token. */
    public void seen(String token, String username, String device) {
        String jti = jwt.extractJti(token);
        if (jti == null) return;
        Instant now = Instant.now();
        Instant before = seen.get(jti);
        if (before != null && before.isAfter(now.minus(SEEN_EVERY))) return;
        // Of several requests at the same time only one writes.
        if (before == null ? seen.putIfAbsent(jti, now) != null : !seen.replace(jti, before, now)) return;
        AccountSession session = repository.findByToken(jti).orElse(null);
        if (session == null) {
            Long userId = users.findByUsername(username).map(User::getId).orElse(null);
            if (userId == null) return;
            Instant expires = jwt.extractExpiration(token);
            session = AccountSession.builder().userId(userId).jti(jti).tokenExpiresAt(expires).expiresAt(expires).createdAt(now).build();
        }
        session.setLastUsedAt(now);
        if (device != null && !device.isBlank()) session.setDevice(shorten(device));
        repository.save(session);
    }

    /** The same place goes on with another token. */
    @Transactional
    public void renewed(String oldToken, String newToken) {
        repository.findByToken(jwt.extractJti(oldToken)).ifPresent(session -> {
            follow(session, newToken);
            repository.save(session);
        });
    }

    /** The Android app opened or renewed its saved session. */
    @Transactional
    public void remembered(PersistentSession saved, String token, String device) {
        Instant now = Instant.now();
        AccountSession session = repository.findByPersistentSessionId(saved.getId())
                .orElseGet(() -> AccountSession.builder().userId(saved.getUserId()).persistentSessionId(saved.getId()).createdAt(now).build());
        follow(session, token);
        session.setExpiresAt(saved.getExpiresAt());
        session.setLastUsedAt(now);
        if (device != null && !device.isBlank()) session.setDevice(shorten(device));
        repository.save(session);
    }

    @Transactional(readOnly = true)
    public List<AccountSessionDto> list(User user, String token) {
        String jti = jwt.extractJti(token);
        return open(user).stream().map(session -> new AccountSessionDto(session.getId(), session.getDevice(), session.getCreatedAt(),
                session.getLastUsedAt(), isOf(session, jti))).toList();
    }

    /** False when the account has no such session. */
    @Transactional
    public boolean close(User user, Long id) {
        AccountSession session = open(user).stream().filter(one -> one.getId().equals(id)).findFirst().orElse(null);
        if (session == null) return false;
        end(session);
        return true;
    }

    /** Closes everything except the place that asks for it, also the apps that have not come back since this list exists. */
    @Transactional
    public void closeOthers(User user, String token) {
        String jti = jwt.extractJti(token);
        Long keep = null;
        for (AccountSession session : open(user)) {
            if (isOf(session, jti)) keep = session.getPersistentSessionId();
            else end(session);
        }
        for (PersistentSession saved : persistentSessions.findByUserId(user.getId())) {
            if (!saved.getId().equals(keep)) persistentSessions.delete(saved);
        }
    }

    /** The place signed out by itself. */
    @Transactional
    public void signedOut(String jti) {
        if (jti != null) repository.findByToken(jti).ifPresent(repository::delete);
    }

    /** The app gave up its saved session. */
    @Transactional
    public void forgotten(Long persistentSessionId) {
        repository.findByPersistentSessionId(persistentSessionId).ifPresent(repository::delete);
    }

    @Scheduled(fixedDelay = 3_600_000)
    @Transactional
    public void cleanupExpired() {
        repository.deleteExpired(Instant.now());
        seen.values().removeIf(at -> at.isBefore(Instant.now().minus(SEEN_EVERY)));
    }

    private List<AccountSession> open(User user) {
        return repository.findByUserIdAndExpiresAtAfterOrderByLastUsedAtDesc(user.getId(), Instant.now());
    }

    private void end(AccountSession session) {
        revocations.revoke(session.getJti(), session.getTokenExpiresAt());
        revocations.revoke(session.getPreviousJti(), session.getTokenExpiresAt());
        if (session.getPersistentSessionId() != null) persistentSessions.deleteById(session.getPersistentSessionId());
        repository.delete(session);
    }

    private void follow(AccountSession session, String token) {
        String jti = jwt.extractJti(token);
        if (!jti.equals(session.getJti())) session.setPreviousJti(session.getJti());
        session.setJti(jti);
        session.setTokenExpiresAt(jwt.extractExpiration(token));
        if (session.getExpiresAt() == null || session.getExpiresAt().isBefore(session.getTokenExpiresAt())) session.setExpiresAt(session.getTokenExpiresAt());
    }

    private static boolean isOf(AccountSession session, String jti) {
        return jti != null && (jti.equals(session.getJti()) || jti.equals(session.getPreviousJti()));
    }

    private static String shorten(String device) {
        return device.length() > MAX_DEVICE ? device.substring(0, MAX_DEVICE) : device;
    }
}
