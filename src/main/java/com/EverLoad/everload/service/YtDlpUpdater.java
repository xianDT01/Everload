package com.everload.everload.service;

import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Service;

import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.DirectoryStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;

/**
 * Updates yt-dlp. Inside Docker the bundled program belongs to root and cannot be replaced, so newer versions
 * are kept in the data folder, one file each: a download in progress never sees its program change.
 */
@Slf4j
@Service
public class YtDlpUpdater {

    private static final String PREFIX = "yt-dlp-";
    private static final Pattern VERSION = Pattern.compile("\\d{4}\\.\\d{2}\\.\\d{2}[\\w.]*");
    private static final long TIMEOUT_SECONDS = 180;

    /** Program of the newest downloaded version; null while the configured one is the best. */
    private static volatile String updatedPath;

    private final String configuredPath;
    private final Path toolsDir;

    public YtDlpUpdater(@Value("${everload.ytdlp.path:}") String configuredPath,
                        @Value("${app.config.path:./config.json}") String configPath) {
        this.configuredPath = configuredPath;
        this.toolsDir = Path.of(configPath).toAbsolutePath().normalize().resolveSibling("tools");
    }

    public record Result(int exitCode, String output) {}

    /** Program to run: the downloaded version when there is a newer one, otherwise the configured one. */
    public static String current(String configured) {
        String updated = updatedPath;
        return updated != null && Files.isExecutable(Path.of(updated)) ? updated : configured;
    }

    /** After a restart, or a newer image, picks the best version again and removes the outdated ones. */
    @EventListener(ApplicationReadyEvent.class)
    public void restore() {
        try {
            selectNewest();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } catch (IOException e) {
            log.warn("Could not check the downloaded yt-dlp versions: {}", e.getMessage());
        }
    }

    public synchronized Result update() throws IOException, InterruptedException {
        Path configured = Path.of(configuredPath).toAbsolutePath();
        if (Files.isWritable(configured) && Files.isWritable(configured.getParent())) {
            return run(configured, "-U");
        }
        Files.createDirectories(toolsDir);
        Path candidate = toolsDir.resolve("yt-dlp.new");
        try {
            Files.copy(Path.of(current(configured.toString())), candidate, StandardCopyOption.REPLACE_EXISTING);
            makeExecutable(candidate);
            String before = version(candidate);
            Result result = run(candidate, "-U");
            if (result.exitCode() != 0) return result;
            String after = version(candidate);
            if (after.isEmpty()) return new Result(1, result.output() + "\nThe new version does not start.");
            if (after.compareTo(before) > 0) {
                Files.move(candidate, toolsDir.resolve(PREFIX + after), StandardCopyOption.REPLACE_EXISTING);
                updatedPath = toolsDir.resolve(PREFIX + after).toString();
            }
            return result;
        } finally {
            Files.deleteIfExists(candidate);
        }
    }

    synchronized void selectNewest() throws IOException, InterruptedException {
        updatedPath = null;
        if (!Files.isDirectory(toolsDir)) return;
        String best = version(Path.of(configuredPath));
        Path newest = null;
        try (DirectoryStream<Path> files = Files.newDirectoryStream(toolsDir, PREFIX + "*")) {
            for (Path file : files) {
                String version = version(file);
                if (version.compareTo(best) > 0) {
                    if (newest != null) Files.deleteIfExists(newest);
                    best = version;
                    newest = file;
                } else {
                    Files.deleteIfExists(file);
                }
            }
        }
        if (newest != null) {
            updatedPath = newest.toString();
            log.info("Using yt-dlp {} from the data folder", best);
        }
    }

    /** Empty when the program does not work. */
    private String version(Path program) throws InterruptedException {
        try {
            Result result = run(program, "--version");
            String version = result.output().trim();
            return result.exitCode() == 0 && VERSION.matcher(version).matches() ? version : "";
        } catch (IOException e) {
            return "";
        }
    }

    /** Replaceable in tests, which have no real program to run. */
    Result run(Path program, String option) throws IOException, InterruptedException {
        ProcessBuilder builder = new ProcessBuilder(program.toString(), option);
        File folder = program.toFile().getParentFile();
        if (folder != null) builder.directory(folder);
        builder.redirectErrorStream(true);
        Process process = builder.start();
        CompletableFuture.delayedExecutor(TIMEOUT_SECONDS, TimeUnit.SECONDS).execute(process::destroyForcibly);
        String output = new String(process.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
        return new Result(process.waitFor(), output);
    }

    private static void makeExecutable(Path file) throws IOException {
        if (!file.toFile().setExecutable(true, true) && !Files.isExecutable(file)) {
            throw new IOException("Could not make yt-dlp executable");
        }
    }
}
