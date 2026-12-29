package com.everload.everload.dto;

import java.util.List;

/** Everybody who put the same emoji on a message. */
public record ChatReactionDto(String emoji, List<String> users, boolean mine) {}
