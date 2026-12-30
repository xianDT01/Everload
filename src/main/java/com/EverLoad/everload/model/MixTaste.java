package com.everload.everload.model;

import com.fasterxml.jackson.annotation.JsonIgnore;
import com.fasterxml.jackson.annotation.JsonRawValue;
import jakarta.persistence.*;
import lombok.*;

import java.time.Instant;

/** What one person thinks of the ways of mixing two songs. */
@Entity
@Table(name = "mix_tastes", uniqueConstraints = @UniqueConstraint(columnNames = {"user_id", "pair_hash"}))
@Getter
@Setter
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class MixTaste {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    @JsonIgnore
    private Long id;

    @Column(name = "user_id", nullable = false)
    @JsonIgnore
    private Long userId;

    /** Both paths are too long for an index. */
    @Column(name = "pair_hash", nullable = false, length = 64)
    @JsonIgnore
    private String pairHash;

    @Column(nullable = false, columnDefinition = "TEXT")
    private String pair;

    /** The ways that were liked and the ones that were not, as the player writes them. */
    @Column(nullable = false, columnDefinition = "TEXT")
    @JsonRawValue
    private String taste;

    @Column(nullable = false)
    @JsonIgnore
    private Instant changedAt;
}
