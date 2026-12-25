package com.everload.everload.controller;

import com.everload.everload.service.NasTrashService;
import com.everload.everload.service.NasTrashService.TrashItem;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;
import java.util.function.Supplier;

@Tag(name = "Papelera NAS", description = "Archivos borrados que se pueden recuperar")
@RestController
@RequestMapping("/api/nas/trash")
@RequiredArgsConstructor
@PreAuthorize("hasAnyRole('ADMIN', 'NAS_USER')")
public class NasTrashController {

    private final NasTrashService trash;

    @GetMapping
    public List<TrashItem> list() { return trash.list(); }

    @PostMapping("/{pathId}")
    public ResponseEntity<Object> trash(@PathVariable Long pathId, @RequestParam String relativePath, Authentication auth) {
        return answer(() -> trash.trash(pathId, relativePath, auth.getName()));
    }

    @PostMapping("/{pathId}/{id}/restore")
    public ResponseEntity<Object> restore(@PathVariable Long pathId, @PathVariable String id) {
        return answer(() -> Map.of("path", trash.restore(pathId, id)));
    }

    @DeleteMapping("/{pathId}/{id}")
    public ResponseEntity<Object> purge(@PathVariable Long pathId, @PathVariable String id) {
        return answer(() -> { trash.purge(pathId, id); return Map.of("deleted", true); });
    }

    private static ResponseEntity<Object> answer(Supplier<Object> action) {
        try {
            return ResponseEntity.ok(action.get());
        } catch (SecurityException e) {
            return ResponseEntity.status(403).body(Map.of("error", e.getMessage()));
        } catch (RuntimeException e) {
            return ResponseEntity.badRequest().body(Map.of("error", String.valueOf(e.getMessage())));
        }
    }
}
