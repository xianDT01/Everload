package com.everload.everload.model;

import jakarta.persistence.*;
import lombok.*;

import java.time.Instant;

/** A place where an account is open. Follows the access token, which changes, and the saved session of the Android app. */
@Entity
@Table(name = "account_sessions", indexes = {@Index(columnList = "user_id"), @Index(columnList = "expires_at")})
@Getter
@Setter
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class AccountSession {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "user_id", nullable = false)
    private Long userId;

    @Column(nullable = false, unique = true, length = 64)
    private String jti;

    /** Token it had before the last renewal; it is still valid until it expires. */
    @Column(length = 64)
    private String previousJti;

    @Column(name = "token_expires_at", nullable = false)
    private Instant tokenExpiresAt;

    /** Saved session it renews its token with, if any. */
    @Column(name = "persistent_session_id")
    private Long persistentSessionId;

    @Column(length = 300)
    private String device;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    @Column(name = "last_used_at", nullable = false)
    private Instant lastUsedAt;

    @Column(name = "expires_at", nullable = false)
    private Instant expiresAt;
}
