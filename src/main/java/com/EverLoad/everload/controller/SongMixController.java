package com.everload.everload.controller;

import com.everload.everload.service.SongMixService;
import io.swagger.v3.oas.annotations.Operation;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@Slf4j
@RestController
@RequestMapping("/api/music")
@RequiredArgsConstructor
public class SongMixController {

    private final SongMixService service;

    @Operation(summary = "Inicio, final y ritmo de una canción para mezclarla con otra")
    @GetMapping("/mix-points")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<Object> mixPoints(@RequestParam Long pathId, @RequestParam String subPath) {
        try {
            return ResponseEntity.ok(service.points(pathId, subPath));
        } catch (SecurityException e) {
            return ResponseEntity.status(403).build();
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().build();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return ResponseEntity.status(503).build();
        } catch (Exception e) {
            log.debug("Mix points of a song failed: {}", e.getMessage());
            return ResponseEntity.status(503).build();
        }
    }
}
