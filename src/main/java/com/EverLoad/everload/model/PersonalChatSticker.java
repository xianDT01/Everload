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
    @ElementCollection
    @CollectionTable(name = "chat_sticker_collectors", joinColumns = @JoinColumn(name = "sticker_id"),
            indexes = @Index(name = "idx_sticker_collector_user", columnList = "user_id"),
            uniqueConstraints = @UniqueConstraint(columnNames = {"sticker_id", "user_id"}))
    @Column(name = "user_id", nullable = false)
    private Set<Long> collectors = new HashSet<>();
}
