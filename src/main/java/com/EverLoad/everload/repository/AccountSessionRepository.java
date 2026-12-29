package com.everload.everload.repository;

import com.everload.everload.model.AccountSession;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

public interface AccountSessionRepository extends JpaRepository<AccountSession, Long> {

    @Query("select s from AccountSession s where s.jti = :jti or s.previousJti = :jti")
    Optional<AccountSession> findByToken(@Param("jti") String jti);

    Optional<AccountSession> findByPersistentSessionId(Long persistentSessionId);

    List<AccountSession> findByUserIdAndExpiresAtAfterOrderByLastUsedAtDesc(Long userId, Instant now);

    @Modifying
    @Query("delete from AccountSession s where s.expiresAt <= :now")
    void deleteExpired(@Param("now") Instant now);
}
