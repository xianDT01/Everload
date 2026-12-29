package com.everload.everload.dto;

import java.time.Instant;

/** An open session of the account; `device` is what the browser or the app says it is. */
public record AccountSessionDto(Long id, String device, Instant createdAt, Instant lastUsedAt, boolean current) {}
