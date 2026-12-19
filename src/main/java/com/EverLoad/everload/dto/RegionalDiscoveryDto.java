package com.everload.everload.dto;

import java.time.Instant;
import java.util.List;

public record RegionalDiscoveryDto(String country, Instant updatedAt, List<YtDiscoverShelfDto> shelves) {}
