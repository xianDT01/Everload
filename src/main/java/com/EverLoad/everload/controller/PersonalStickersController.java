package com.everload.everload.controller;

import com.everload.everload.dto.PersonalStickerDto;
import com.everload.everload.model.User;
import com.everload.everload.repository.*;
import com.everload.everload.service.PersonalStickersService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.*;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.transaction.annotation.Transactional;
import java.util.List;

@RestController
@RequestMapping("/api/chat/stickers")
@RequiredArgsConstructor
public class PersonalStickersController {
    private final PersonalStickersService service;
    private final PersonalChatStickerRepository stickers;
    private final UserRepository users;

    private User user(UserDetails details) {
        return users.findByUsername(details.getUsername()).orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED));
    }

    @GetMapping
    public List<PersonalStickerDto> list(@AuthenticationPrincipal UserDetails details) { return service.list(user(details)); }

    @PostMapping(consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public PersonalStickerDto upload(@AuthenticationPrincipal UserDetails details, @RequestParam("file") MultipartFile file,
                                      @RequestParam(defaultValue = "Sticker") String label) {
        return service.upload(user(details), file, label);
    }

    @PostMapping("/from-message/{messageId}")
    public PersonalStickerDto save(@AuthenticationPrincipal UserDetails details, @PathVariable Long messageId) {
        return service.saveReceived(user(details), messageId);
    }

    @DeleteMapping("/{id}")
    public void remove(@AuthenticationPrincipal UserDetails details, @PathVariable String id) { service.remove(user(details), id); }

    // Opaque, non-enumerable media URLs work in img tags, just like avatar URLs. Collections stay private.
    @GetMapping("/media/{id:custom-[0-9a-f\\-]{36}}")
    @Transactional(readOnly = true)
    public ResponseEntity<byte[]> media(@PathVariable String id) {
        var sticker = stickers.findById(id).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        return ResponseEntity.ok().contentType(MediaType.parseMediaType(sticker.getMediaType()))
                .header("X-Content-Type-Options", "nosniff").header("Referrer-Policy", "no-referrer")
                .cacheControl(CacheControl.maxAge(java.time.Duration.ofDays(1)).cachePrivate()).body(sticker.getImage());
    }
}
