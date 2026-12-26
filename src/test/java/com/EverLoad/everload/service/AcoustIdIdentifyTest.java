package com.everload.everload.service;

import com.everload.everload.config.AdminConfigService;
import com.everload.everload.service.AcoustIdService.FingerprintResult;
import org.jaudiotagger.audio.AudioFile;
import org.jaudiotagger.audio.AudioFileIO;
import org.jaudiotagger.tag.FieldKey;
import org.jaudiotagger.tag.Tag;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.mockito.MockedConstruction;
import org.mockito.MockedStatic;
import org.springframework.test.util.ReflectionTestUtils;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.net.http.HttpClient;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.mockConstruction;
import static org.mockito.Mockito.mockStatic;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** The whole identification, with the fingerprint tool and the web service replaced. */
class AcoustIdIdentifyTest {
    private static final String FINGERPRINT = "{\"fingerprint\":\"AQAA\",\"duration\":200}";

    @TempDir Path dir;
    private final AdminConfigService config = mock(AdminConfigService.class);
    private final NasService nas = mock(NasService.class);
    private final HttpClient client = mock(HttpClient.class);
    private final AcoustIdService service = new AcoustIdService(config, nas);

    @BeforeEach void ready() throws Exception {
        when(config.getAcoustidApiKey()).thenReturn("clave");
        when(nas.resolveValidatedPath(1L, "a.mp3")).thenReturn(dir.resolve("a.mp3"));
        ReflectionTestUtils.setField(service, "httpClient", client);
    }

    @Test void saysWhatIsMissingBeforeStarting() throws Exception {
        when(config.getAcoustidApiKey()).thenReturn(" ");
        assertTrue(service.identify(1L, "a.mp3").error().contains("no configurada"));
        when(config.getAcoustidApiKey()).thenThrow(new IllegalStateException("roto"));
        assertTrue(service.identify(1L, "a.mp3").error().contains("API key"));
        doReturn("clave").when(config).getAcoustidApiKey();
        when(nas.resolveValidatedPath(1L, "../x")).thenThrow(new SecurityException("fuera"));
        assertTrue(service.identify(1L, "../x").error().contains("no accesible"));
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
            "{\"results\":[]} | no encontrada",
            "{\"results\":[{\"score\":0.3}]} | insuficiente",
            "{\"results\":[{\"score\":0.9}]} | Sin grabaciones",
            "<html> | No se pudo conectar"
    })
    void explainsWhyThereIsNoMatch(String answer, String reason) throws Exception {
        answers(answer);
        FingerprintResult result = identify(FINGERPRINT, 0);
        assertFalse(result.found());
        assertTrue(result.error().contains(reason), result.error());
    }

    @Test void aBrokenFingerprintIsNotSent() throws Exception {
        assertTrue(identify(FINGERPRINT, 1).error().contains("fpcalc"));
        assertTrue(identify("{\"duration\":0}", 0).error().contains("fpcalc"));
        verify(client, never()).send(any(), any());
    }

    @Test void theBestMatchFillsOnlyTheEmptyTags() throws Exception {
        answers("""
                {"results":[{"score":0.71,"recordings":[{"title":"Otra"}]},
                 {"score":0.95,"recordings":[{"title":"Buena","artists":[{"name":"Ana"}],"releasegroups":[{"title":"Disco"}]}]}]}
                """);
        AudioFile audio = mock(AudioFile.class);
        Tag tag = mock(Tag.class);
        when(audio.getTagOrCreateDefault()).thenReturn(tag);
        when(tag.getFirst(FieldKey.TITLE)).thenReturn("Ya puesto");
        try (MockedStatic<AudioFileIO> files = mockStatic(AudioFileIO.class)) {
            files.when(() -> AudioFileIO.read(any(File.class))).thenReturn(audio);
            FingerprintResult result = identify(FINGERPRINT, 0);
            assertEquals("Buena", result.title());
            assertTrue(result.found() && result.tagsUpdated());
            assertFalse(result.coverEmbedded());
        }
        verify(tag, never()).setField(FieldKey.TITLE, "Buena");
        verify(tag).setField(FieldKey.ARTIST, "Ana");
        verify(tag).setField(FieldKey.ALBUM, "Disco");
    }

    @Test void aFileThatCannotBeWrittenStillReturnsTheMatch() throws Exception {
        answers("{\"results\":[{\"score\":0.95,\"recordings\":[{\"title\":\"Buena\",\"releasegroups\":[{\"id\":\"rg\"}]}]}]}");
        FingerprintResult result = identify(FINGERPRINT, 0);
        assertTrue(result.found());
        assertFalse(result.tagsUpdated());
        assertFalse(result.coverEmbedded());
    }

    @SuppressWarnings("unchecked")
    private void answers(String body) throws Exception {
        HttpResponse<Object> response = mock(HttpResponse.class);
        when(response.body()).thenReturn(body);
        when(client.send(any(), any(HttpResponse.BodyHandler.class))).thenReturn(response);
    }

    private FingerprintResult identify(String output, int exit) throws Exception {
        Process process = mock(Process.class);
        when(process.getInputStream()).thenReturn(new ByteArrayInputStream(output.getBytes(StandardCharsets.UTF_8)));
        when(process.waitFor()).thenReturn(exit);
        try (MockedConstruction<ProcessBuilder> ignored = mockConstruction(ProcessBuilder.class, (builder, context) -> {
            when(builder.redirectErrorStream(true)).thenReturn(builder);
            when(builder.start()).thenReturn(process);
        })) {
            return service.identify(1L, "a.mp3");
        }
    }
}
