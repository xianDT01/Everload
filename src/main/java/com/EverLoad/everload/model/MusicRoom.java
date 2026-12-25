package com.everload.everload.model;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

/** A permanent listening room. The live state is kept in memory; this row lets it survive a restart. */
@Entity
@Table(name = "music_rooms", indexes = @Index(name = "idx_music_room_owner", columnList = "owner_id"))
@Getter @Setter
public class MusicRoom {
    @Id
    @Column(length = 12)
    private String id;
    @Column(name = "owner_id", nullable = false)
    private Long ownerId;
    /** ListeningRoom.Saved as JSON. */
    @Lob
    @Column(nullable = false)
    private String state;
}
