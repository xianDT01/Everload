package com.everload.everload.controller;

import com.everload.everload.dto.PersonalStickerDto;
import com.everload.everload.dto.StickerPackDto;
import com.everload.everload.model.User;
import com.everload.everload.repository.*;
import com.everload.everload.service.PersonalStickersService;
import lombok.RequiredArgsConstructor;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.core.io.Resource;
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
                                      @RequestParam(defaultValue = "Sticker") String label,
                                      @RequestParam(value = "sound", required = false) MultipartFile sound,
                                      @RequestParam(required = false) Long packId) {
        return service.upload(user(details), file, label, sound, packId);
    }

    @GetMapping("/packs")
    public List<StickerPackDto> packs(@AuthenticationPrincipal UserDetails details) { return service.packs(user(details)); }

    @PostMapping("/packs")
    public StickerPackDto createPack(@AuthenticationPrincipal UserDetails details, @RequestBody StickerPackDto.Change request) {
        return service.createPack(user(details), request);
    }

    @PutMapping("/packs/{id}")
    public StickerPackDto changePack(@AuthenticationPrincipal UserDetails details, @PathVariable Long id, @RequestBody StickerPackDto.Change request) {
        return service.changePack(user(details), id, request);
    }

    @DeleteMapping("/packs/{id}")
    public void removePack(@AuthenticationPrincipal UserDetails details, @PathVariable Long id) { service.removePack(user(details), id); }

    @PutMapping("/{id}/pack")
    public void move(@AuthenticationPrincipal UserDetails details, @PathVariable String id, @RequestBody StickerPackDto.Target target) {
        service.move(user(details), id, target.packId());
    }

    @PostMapping(value = "/{id}/sound", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public PersonalStickerDto addSound(@AuthenticationPrincipal UserDetails details, @PathVariable String id, @RequestParam("sound") MultipartFile sound) {
        return service.changeSound(user(details), id, sound);
    }

    @DeleteMapping("/{id}/sound")
    public PersonalStickerDto removeSound(@AuthenticationPrincipal UserDetails details, @PathVariable String id) {
        return service.changeSound(user(details), id, null);
    }

    @GetMapping("/from-message/{messageId}/pack")
    public ResponseEntity<StickerPackDto.Offer> offer(@AuthenticationPrincipal UserDetails details, @PathVariable Long messageId) {
        return service.offer(user(details), messageId).map(ResponseEntity::ok).orElseGet(() -> ResponseEntity.noContent().build());
    }

    @PostMapping("/from-message/{messageId}/pack")
    public StickerPackDto savePack(@AuthenticationPrincipal UserDetails details, @PathVariable Long messageId) {
        return service.saveReceivedPack(user(details), messageId);
    }

    @PostMapping("/from-message/{messageId}")
    public PersonalStickerDto save(@AuthenticationPrincipal UserDetails details, @PathVariable Long messageId) {
        return service.saveReceived(user(details), messageId);
    }

    @DeleteMapping("/{id}")
    public void remove(@AuthenticationPrincipal UserDetails details, @PathVariable String id) { service.remove(user(details), id); }

    // Opaque, non-enumerable media URLs work in img tags, just like avatar URLs. Collections stay private.
    @GetMapping("/media/{id:(?:custom|sounds)-[0-9a-f\\-]{36}}")
    @Transactional(readOnly = true)
    public ResponseEntity<byte[]> media(@PathVariable String id) {
        var sticker = stickers.findById(id).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        return ResponseEntity.ok().contentType(MediaType.parseMediaType(sticker.getMediaType()))
                .header("X-Content-Type-Options", "nosniff").header("Referrer-Policy", "no-referrer")
                .cacheControl(CacheControl.maxAge(java.time.Duration.ofDays(1)).cachePrivate()).body(sticker.getImage());
    }

    // A Resource body lets Spring answer the byte ranges that Safari needs to play audio.
    @GetMapping("/media/{id:sounds-[0-9a-f\\-]{36}}/sound")
    @Transactional(readOnly = true)
    public ResponseEntity<Resource> sound(@PathVariable String id) {
        var sticker = stickers.findById(id).filter(item -> item.getSound() != null)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        return ResponseEntity.ok().contentType(MediaType.parseMediaType("audio/wav"))
                .header("X-Content-Type-Options", "nosniff").header("Referrer-Policy", "no-referrer")
                .cacheControl(CacheControl.maxAge(java.time.Duration.ofDays(1)).cachePrivate()).body(new ByteArrayResource(sticker.getSound()));
    }
}
