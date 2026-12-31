package com.everload.everload.service;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.test.util.ReflectionTestUtils;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class YtDlpUpdaterTest {

    @TempDir
    Path dir;
    private Path bundled;
    private Path tools;
    private String published = "2026.12.12";
    private int updateExit = 0;
    private YtDlpUpdater updater;

    /** The content of each fake program is its version.. */
    @BeforeEach
    void setUp() throws IOException {
        tools = dir.resolve("data/tools");
        bundled = Files.writeString(Files.createDirectories(dir.resolve("bin")).resolve("yt-dlp"), "2026.12.06");
        assertTrue(bundled.toFile().setExecutable(true) || Files.isExecutable(bundled));
        assertTrue(bundled.toFile().setWritable(false));
        updater = new YtDlpUpdater(bundled.toString(), dir.resolve("data/config.json").toString()) {
            @Override
            Result run(Path program, String option) throws IOException {
                if (option.equals("--version")) return new Result(0, Files.readString(program) + "\n");
                assertTrue(program.toFile().setWritable(true));
                if (updateExit == 0) Files.writeString(program, published);
                return new Result(updateExit, "output");
            }
        };
    }

    @AfterEach
    void tearDown() {
        ReflectionTestUtils.setField(YtDlpUpdater.class, "updatedPath", null);
        assertTrue(bundled.toFile().setWritable(true));
    }

    private List<String> kept() throws IOException {
        try (var files = Files.list(tools)) {
            return files.map(file -> file.getFileName().toString()).toList();
        }
    }

    @Test
    void readOnlyProgramIsUpdatedInTheDataFolder() throws Exception {
        assertEquals(0, updater.update().exitCode());
        assertEquals(tools.resolve("yt-dlp-2026.12.12").toString(), YtDlpUpdater.current(bundled.toString()));
        assertEquals("2026.12.06", Files.readString(bundled));
        assertEquals(List.of("yt-dlp-2026.12.12"), kept());
    }

    @Test
    void nothingIsKeptWhenThereIsNoNewVersionOrItFails() throws Exception {
        published = "2026.12.06";
        assertEquals(0, updater.update().exitCode());
        updateExit = 100;
        assertEquals(100, updater.update().exitCode());
        updateExit = 0;
        published = "broken";
        assertEquals(1, updater.update().exitCode());
        assertEquals(bundled.toString(), YtDlpUpdater.current(bundled.toString()));
        assertTrue(kept().isEmpty());
    }

    @Test
    void restartKeepsOnlyTheNewestVersion() throws Exception {
        Files.createDirectories(tools);
        for (String version : List.of("2026.12.05", "2026.12.12", "2027.01.03")) {
            Path file = Files.writeString(tools.resolve("yt-dlp-" + version), version);
            assertTrue(file.toFile().setExecutable(true) || Files.isExecutable(file));
        }
        updater.restore();
        assertEquals(tools.resolve("yt-dlp-2027.01.03").toString(), YtDlpUpdater.current("yt-dlp"));
        assertEquals(List.of("yt-dlp-2027.01.03"), kept());
    }

    @Test
    void newerBundledProgramWins() throws Exception {
        Files.createDirectories(tools);
        Files.writeString(tools.resolve("yt-dlp-2026.11.01"), "2026.11.01");
        updater.restore();
        assertEquals("yt-dlp", YtDlpUpdater.current("yt-dlp"));
        assertFalse(Files.exists(tools.resolve("yt-dlp-2026.11.01")));
    }
}
