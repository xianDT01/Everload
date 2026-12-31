package com.everload.everload.controller;

import com.everload.everload.service.YtDlpUpdater;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.mockito.MockedConstruction;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.test.util.ReflectionTestUtils;

import java.io.ByteArrayInputStream;
import java.nio.file.Files;
import java.nio.file.Path;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.mockConstruction;
import static org.mockito.Mockito.when;

class YtDlpAdminControllerTest {

    @TempDir
    Path tempDir;

    @Test
    void emptyAndMissingExecutableReturnConfigurationErrors() {
        YtDlpAdminController controller = controller(" ");
        assertEquals(HttpStatus.BAD_REQUEST, controller.updateYtDlp().getStatusCode());

        controller = controller(tempDir.resolve("missing-yt-dlp").toString());
        assertEquals(HttpStatus.NOT_FOUND, controller.updateYtDlp().getStatusCode());
    }

    @Test
    void invalidExecutableReturnsInternalServerError() throws Exception {
        Path invalidExecutable = Files.writeString(tempDir.resolve("fake-yt-dlp.exe"), "not an executable");
        assertTrue(invalidExecutable.toFile().setExecutable(true) || invalidExecutable.toFile().canExecute());
        YtDlpAdminController controller = controller(invalidExecutable.toString());

        Process process = mock(Process.class);
        when(process.getInputStream()).thenReturn(new ByteArrayInputStream("update failed".getBytes()));
        when(process.waitFor()).thenReturn(126);

        try (MockedConstruction<ProcessBuilder> ignored = mockConstruction(
                ProcessBuilder.class,
                (builder, context) -> {
                    when(builder.directory(invalidExecutable.getParent().toFile())).thenReturn(builder);
                    when(builder.redirectErrorStream(true)).thenReturn(builder);
                    when(builder.start()).thenReturn(process);
                })) {
            ResponseEntity<String> response = controller.updateYtDlp();

            assertEquals(HttpStatus.INTERNAL_SERVER_ERROR, response.getStatusCode());
            assertTrue(response.getBody().contains("Exit code: 126"));
        }
    }

    @Test
    void successfulUpdateReturnsOk() throws Exception {
        Path executable = Files.writeString(tempDir.resolve("yt-dlp.exe"), "binary");
        assertTrue(executable.toFile().setExecutable(true) || executable.toFile().canExecute());
        YtDlpAdminController controller = controller(executable.toString());
        Process process = mock(Process.class);
        when(process.getInputStream()).thenReturn(new ByteArrayInputStream("already up to date".getBytes()));
        when(process.waitFor()).thenReturn(0);

        try (MockedConstruction<ProcessBuilder> ignored = mockConstruction(
                ProcessBuilder.class,
                (builder, context) -> {
                    when(builder.directory(executable.getParent().toFile())).thenReturn(builder);
                    when(builder.redirectErrorStream(true)).thenReturn(builder);
                    when(builder.start()).thenReturn(process);
                })) {
            ResponseEntity<String> response = controller.updateYtDlp();

            assertEquals(HttpStatus.OK, response.getStatusCode());
            assertTrue(response.getBody().contains("already up to date"));
        }
    }

    @Test
    void interruptedUpdatePreservesFlagAndReturnsServiceUnavailable() throws Exception {
        Path executable = Files.writeString(tempDir.resolve("yt-dlp.exe"), "binary");
        assertTrue(executable.toFile().setExecutable(true) || executable.toFile().canExecute());
        YtDlpAdminController controller = controller(executable.toString());
        Process process = mock(Process.class);
        when(process.getInputStream()).thenReturn(new ByteArrayInputStream(new byte[0]));
        when(process.waitFor()).thenThrow(new InterruptedException("stop"));

        try (MockedConstruction<ProcessBuilder> ignored = mockConstruction(
                ProcessBuilder.class,
                (builder, context) -> {
                    when(builder.directory(executable.getParent().toFile())).thenReturn(builder);
                    when(builder.redirectErrorStream(true)).thenReturn(builder);
                    when(builder.start()).thenReturn(process);
                })) {
            ResponseEntity<String> response = controller.updateYtDlp();

            assertEquals(HttpStatus.SERVICE_UNAVAILABLE, response.getStatusCode());
            assertTrue(Thread.currentThread().isInterrupted());
            Thread.interrupted();
        }
    }

    private YtDlpAdminController controller(String path) {
        YtDlpAdminController controller = new YtDlpAdminController(
                new YtDlpUpdater(path, tempDir.resolve("config.json").toString()));
        ReflectionTestUtils.setField(controller, "ytDlpPath", path);
        return controller;
    }
}
