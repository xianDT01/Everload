package com.everload.everload.model;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.persistence.AttributeConverter;

import java.util.List;

/**
 * A bar in which a song changes by [strength] decibels, and how much of each note, from C to B and from 0 to 9, there
 * is around it.
 */
public record MixMoment(double bpm, double at, double strength, String notes) {

    /** Keeps all the moments of a song in one column. */
    public static class Column implements AttributeConverter<List<MixMoment>, String> {
        private static final ObjectMapper JSON = new ObjectMapper();

        @Override
        public String convertToDatabaseColumn(List<MixMoment> moments) {
            try {
                return moments == null ? null : JSON.writeValueAsString(moments);
            } catch (JsonProcessingException e) {
                throw new IllegalArgumentException(e);
            }
        }

        @Override
        public List<MixMoment> convertToEntityAttribute(String text) {
            try {
                return text == null ? List.of() : JSON.readValue(text, new TypeReference<>() {});
            } catch (JsonProcessingException e) {
                return List.of();
            }
        }
    }
}
