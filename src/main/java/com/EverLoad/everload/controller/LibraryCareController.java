package com.everload.everload.controller;

import com.everload.everload.service.LibraryCareService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/library/care/{pathId}")
@RequiredArgsConstructor
@PreAuthorize("hasAnyRole('ADMIN', 'NAS_USER')")
public class LibraryCareController {
    private final LibraryCareService care;

    public record Keep(String keep, List<String> remove) {}

    @GetMapping
    public LibraryCareService.Report inspect(@PathVariable Long pathId) {
        try {
            return care.inspect(pathId);
        } catch (IllegalArgumentException e) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, e.getMessage());
        }
    }

    @PostMapping("/duplicates")
    public Map<String, Integer> keep(@PathVariable Long pathId, @RequestBody Keep choice, Authentication auth) {
        if (choice.keep() == null || choice.remove() == null) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        try {
            return Map.of("trashed", care.keep(pathId, choice.keep(), choice.remove(), auth.getName()));
        } catch (IllegalArgumentException e) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, e.getMessage());
        }
    }
}
