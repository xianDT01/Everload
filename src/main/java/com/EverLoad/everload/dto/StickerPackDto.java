package com.everload.everload.dto;

import java.util.List;

public record StickerPackDto(Long id, String name, boolean shared, List<String> stickers) {
    /** Omitted fields stay as they are. */
    public record Change(String name, Boolean shared, Integer position) {}
    public record Offer(String name, int size) {}
    public record Target(Long packId) {}
}
