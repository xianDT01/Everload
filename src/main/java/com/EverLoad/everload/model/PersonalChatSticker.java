package com.everload.everload.model;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;
import java.util.HashSet;
import java.util.Set;

@Entity
@Table(name = "personal_chat_stickers")
@Getter @Setter
public class PersonalChatSticker {
    public static final String SOUND_PREFIX = "sounds-";
    @Id @Column(length = 43)
    private String id;
    @Column(nullable = false, length = 80)
    private String label;
    @Column(nullable = false, unique = true, length = 64)
    private String digest;
    @Column(nullable = false, length = 20)
    private String mediaType;
    @Lob @Basic(fetch = FetchType.LAZY)
    private byte[] image;
    /** WAV; present exactly when the id starts with SOUND_PREFIX, so messages need no extra field. */
    @Lob @Basic(fetch = FetchType.LAZY)
    private byte[] sound;
    @ElementCollection
    @CollectionTable(name = "chat_sticker_collectors", joinColumns = @JoinColumn(name = "sticker_id"),
            indexes = @Index(name = "idx_sticker_collector_user", columnList = "user_id"),
            uniqueConstraints = @UniqueConstraint(columnNames = {"sticker_id", "user_id"}))
    @Column(name = "user_id", nullable = false)
    private Set<Long> collectors = new HashSet<>();
}
