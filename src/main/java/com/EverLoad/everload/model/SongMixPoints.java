package com.everload.everload.model;

import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.persistence.*;
import lombok.*;

import java.util.List;

/** What the automatic mix needs to know about a song, in seconds. A tempo of 0 means that it has no clear pulse. */
@Entity
@Table(name = "song_mix_points", uniqueConstraints = @UniqueConstraint(columnNames = {"nasPathId", "relativePath"}))
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class SongMixPoints {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    @JsonIgnore
    private Long id;

    @Column(nullable = false)
    @JsonIgnore
    private Long nasPathId;

    @Column(nullable = false, length = 2048)
    @JsonIgnore
    private String relativePath;

    @JsonIgnore
    private long lastModified;
    /** Of the way of listening: songs heard with an older one are heard again. */
    @JsonIgnore
    private int revision;

    private double startAt;
    private double endAt;
    private double bpm;
    private double headBpm;
    private double headBar;
    private double tailBpm;
    private double tailBar;
    // Added later: empty in the songs heard before.
    /** Where the song gets going, the clearest first. */
    @Column(length = 1000)
    @Convert(converter = MixMoment.Column.class)
    private List<MixMoment> rises;
    /** Where a strong part of it ends, the clearest first. */
    @Column(length = 1000)
    @Convert(converter = MixMoment.Column.class)
    private List<MixMoment> falls;
    /** From 0, C major, to 23, B minor; -1 when it is not clear. */
    private Integer tonality;
    /** How loud it feels, in decibels. */
    private Double level;
}
