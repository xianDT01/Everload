package com.everload.everload.config;

import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import static org.junit.jupiter.api.Assertions.*;

class ChatMessageSchemaInitializerTest {
    private JdbcTemplate jdbc;
    private ChatMessageSchemaInitializer initializer;

    @BeforeEach
    void setUp() {
        jdbc = new JdbcTemplate(new DriverManagerDataSource("jdbc:h2:mem:" + UUID.randomUUID() + ";DB_CLOSE_DELAY=-1", "sa", ""));
        initializer = new ChatMessageSchemaInitializer(jdbc);
    }

    @Test
    void expandsOldEnumWithoutLosingMessagesAndIsRepeatable() {
        jdbc.execute("CREATE TABLE chat_messages(id INT PRIMARY KEY, message_type ENUM('TEXT','YOUTUBE_SHARE'))");
        jdbc.execute("INSERT INTO chat_messages VALUES(1,'TEXT'),(2,'YOUTUBE_SHARE')");
        assertThrows(Exception.class, () -> jdbc.execute("INSERT INTO chat_messages VALUES(3,'BUZZ')"));
        initializer.run();
        jdbc.execute("INSERT INTO chat_messages VALUES(3,'BUZZ')");
        jdbc.execute("INSERT INTO chat_messages VALUES(4,'STICKER')");
        jdbc.execute("INSERT INTO chat_messages VALUES(5,'ROOM')");
        jdbc.execute("INSERT INTO chat_messages VALUES(6,'SONG')");
        initializer.run();
        assertEquals(6, jdbc.queryForObject("SELECT COUNT(*) FROM chat_messages", Integer.class));
        assertEquals("TEXT", jdbc.queryForObject("SELECT message_type FROM chat_messages WHERE id=1", String.class));
        assertEquals("YOUTUBE_SHARE", jdbc.queryForObject("SELECT message_type FROM chat_messages WHERE id=2", String.class));
        assertEquals("BUZZ", jdbc.queryForObject("SELECT message_type FROM chat_messages WHERE id=3", String.class));
    }

    @Test
    void upgradesAlreadyBuzzCapableDatabasesWithoutLosingMessages() {
        jdbc.execute("CREATE TABLE chat_messages(message_type ENUM('TEXT','YOUTUBE_SHARE','BUZZ'))");
        jdbc.execute("INSERT INTO chat_messages VALUES('BUZZ')");
        initializer.run();
        jdbc.execute("INSERT INTO chat_messages VALUES('STICKER')");
        initializer.run();
        assertEquals(2, jdbc.queryForObject("SELECT COUNT(*) FROM chat_messages", Integer.class));
    }

    @Test
    void preservesAdditionalEnumValuesAndNullRows() {
        jdbc.execute("CREATE TABLE chat_messages(message_type ENUM('TEXT','YOUTUBE_SHARE','OTHER'))");
        jdbc.execute("INSERT INTO chat_messages VALUES('OTHER'),(NULL)");
        initializer.run();
        jdbc.execute("INSERT INTO chat_messages VALUES('BUZZ')");
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM chat_messages WHERE message_type='OTHER'", Integer.class));
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM chat_messages WHERE message_type IS NULL", Integer.class));
    }

    @Test
    void leavesStringColumnsUntouched() {
        jdbc.execute("CREATE TABLE chat_messages(message_type VARCHAR(30))");
        initializer.run();
        jdbc.execute("INSERT INTO chat_messages VALUES('OTHER')");
        assertEquals("CHARACTER VARYING", jdbc.queryForObject("SELECT DATA_TYPE FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME='CHAT_MESSAGES'", String.class));
    }

    @Test
    void toleratesAnAbsentTable() {
        assertDoesNotThrow(() -> initializer.run());
    }
}
