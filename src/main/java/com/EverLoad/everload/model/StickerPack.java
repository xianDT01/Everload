package com.everload.everload.model;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;
import java.util.ArrayList;
import java.util.List;

/** A user's own ordered group of stickers. Each sticker is in at most one pack per user. */
@Entity
@Table(name = "chat_sticker_packs", indexes = @Index(name = "idx_sticker_pack_user", columnList = "user_id"))
@Getter @Setter
public class StickerPack {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(name = "user_id", nullable = false)
    private Long userId;
    @Column(nullable = false, length = 60)
    private String name;
    @Column(name = "sort_order", nullable = false)
    private int sortOrder;
    /** People who receive one of its stickers may copy the whole pack. */
    @Column(nullable = false)
    private boolean shared;
    @ElementCollection
    @CollectionTable(name = "chat_sticker_pack_items", joinColumns = @JoinColumn(name = "pack_id"))
    @OrderColumn(name = "item_order")
    @Column(name = "sticker_id", nullable = false, length = 43)
    private List<String> stickers = new ArrayList<>();
}
