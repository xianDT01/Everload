package com.everload.everload.config;

import java.util.ArrayList;
import java.util.List;
import java.util.stream.Collectors;
import org.slf4j.LoggerFactory;
import org.springframework.boot.CommandLineRunner;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

@Component
@Order(Ordered.HIGHEST_PRECEDENCE)
public class ChatMessageSchemaInitializer implements CommandLineRunner {
    private final JdbcTemplate jdbc;

    public ChatMessageSchemaInitializer(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    public void run(String... args) {
        if (!Boolean.TRUE.equals(jdbc.execute((ConnectionCallback<Boolean>) connection ->
                "H2".equals(connection.getMetaData().getDatabaseProductName())))) return;
        List<String> values = jdbc.queryForList("""
                SELECT e.VALUE_NAME FROM INFORMATION_SCHEMA.ENUM_VALUES e
                JOIN INFORMATION_SCHEMA.COLUMNS c
                  ON c.TABLE_CATALOG = e.OBJECT_CATALOG AND c.TABLE_SCHEMA = e.OBJECT_SCHEMA
                 AND c.TABLE_NAME = e.OBJECT_NAME AND c.DTD_IDENTIFIER = e.ENUM_IDENTIFIER
                WHERE e.OBJECT_TYPE = 'TABLE' AND c.TABLE_SCHEMA = 'PUBLIC'
                  AND c.TABLE_NAME = 'CHAT_MESSAGES' AND c.COLUMN_NAME = 'MESSAGE_TYPE'
                ORDER BY e.VALUE_ORDINAL
                """, String.class);
        if (values.isEmpty()) return;
        // Hibernate schema update does not expand an existing H2 native enum.
        List<String> expanded = new ArrayList<>(values);
        for (String required : List.of("BUZZ", "STICKER", "ROOM", "SONG")) {
            if (!expanded.contains(required)) expanded.add(required);
        }
        if (expanded.equals(values)) return;
        String literals = expanded.stream().map(value -> "'" + value.replace("'", "''") + "'")
                .collect(Collectors.joining(","));
        jdbc.execute("ALTER TABLE PUBLIC.CHAT_MESSAGES ALTER COLUMN MESSAGE_TYPE ENUM(" + literals + ")");
        LoggerFactory.getLogger(getClass()).info("Updated chat message enum with the new message types");
    }
}
