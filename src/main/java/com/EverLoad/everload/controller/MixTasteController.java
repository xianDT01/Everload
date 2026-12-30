package com.everload.everload.controller;

import com.everload.everload.model.MixTaste;
import com.everload.everload.repository.MixTasteRepository;
import com.everload.everload.repository.UserRepository;
import com.fasterxml.jackson.databind.JsonNode;
import io.swagger.v3.oas.annotations.Operation;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.web.bind.annotation.*;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.util.HexFormat;
import java.util.List;

/** The mixes that each person liked and the ones they did not. Nobody else sees them. */
@RestController
@RequestMapping("/api/music/mix-tastes")
@RequiredArgsConstructor
public class MixTasteController {

    static final int MOST_PAIRS = 20_000;
    private static final int LONGEST_PAIR = 4200;
    private static final int LONGEST_TASTE = 32_000;

    private final MixTasteRepository repository;
    private final UserRepository users;

    record Judged(String pair, JsonNode taste) {}

    @Operation(summary = "Mezclas que le gustan o no al usuario")
    @GetMapping
    @PreAuthorize("isAuthenticated()")
    public List<MixTaste> list(@AuthenticationPrincipal UserDetails person) {
        return repository.findByUserIdOrderByChangedAt(id(person));
    }

    @Operation(summary = "Guarda lo que opina el usuario de las mezclas de dos canciones; vacío lo olvida")
    @PutMapping
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<Void> save(@AuthenticationPrincipal UserDetails person, @RequestBody Judged judged) {
        String pair = judged.pair();
        JsonNode taste = judged.taste();
        if (pair == null || pair.isBlank() || pair.length() > LONGEST_PAIR || taste == null || !taste.isObject()
                || taste.toString().length() > LONGEST_TASTE) return ResponseEntity.badRequest().build();
        Long userId = id(person);
        MixTaste known = repository.findByUserIdAndPairHash(userId, hash(pair)).orElse(null);
        if (taste.isEmpty()) {
            if (known != null) repository.delete(known);
            return ResponseEntity.noContent().build();
        }
        if (known == null) {
            if (repository.countByUserId(userId) >= MOST_PAIRS) repository.leastUseful(userId, PageRequest.of(0, 1)).forEach(repository::delete);
            known = MixTaste.builder().userId(userId).pairHash(hash(pair)).pair(pair).build();
        }
        known.setTaste(taste.toString());
        known.setChangedAt(Instant.now());
        repository.save(known);
        return ResponseEntity.noContent().build();
    }

    private Long id(UserDetails person) {
        return users.findByUsername(person.getUsername()).orElseThrow(() -> new UsernameNotFoundException("User not found")).getId();
    }

    private static String hash(String pair) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(pair.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
