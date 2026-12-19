package com.everload.everload.dto;

import java.time.Instant;
import java.util.List;

public record CommunityChartDto(String period, Instant updatedAt, List<Entry> tracks,
                                List<Entry> artists, List<Entry> albums) {
    public record Entry(String title, String artist, String album, String trackPath, Long nasPathId) {}
}
