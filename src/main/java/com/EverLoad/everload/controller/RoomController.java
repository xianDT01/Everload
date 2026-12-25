package com.everload.everload.controller;

import com.everload.everload.dto.RoomDto.*;
import com.everload.everload.model.User;
import com.everload.everload.repository.UserRepository;
import com.everload.everload.service.RoomService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.mvc.method.annotation.ResponseBodyEmitter;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/rooms")
@RequiredArgsConstructor
public class RoomController {
    private final RoomService rooms;
    private final UserRepository users;

    private User user(UserDetails details) {
        return users.findByUsername(details.getUsername()).orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED));
    }

    @GetMapping
    public List<Card> list(@AuthenticationPrincipal UserDetails me) { return rooms.list(user(me)); }

    @PostMapping
    public Card create(@AuthenticationPrincipal UserDetails me, @RequestBody Settings settings) { return rooms.create(user(me), settings); }

    /** Lets each player work out how far its clock is from the server's. */
    @GetMapping("/time")
    public Map<String, Long> time() { return Map.of("now", System.currentTimeMillis()); }

    @PutMapping("/{id}")
    public void change(@AuthenticationPrincipal UserDetails me, @PathVariable String id, @RequestBody Settings settings) {
        rooms.change(user(me), id, settings);
    }

    @DeleteMapping("/{id}")
    public void delete(@AuthenticationPrincipal UserDetails me, @PathVariable String id) { rooms.delete(user(me), id); }

    @PostMapping("/{id}/join")
    public View join(@AuthenticationPrincipal UserDetails me, @PathVariable String id) { return rooms.join(user(me), id); }

    @PostMapping("/{id}/leave")
    public Summary leave(@AuthenticationPrincipal UserDetails me, @PathVariable String id) { return rooms.leave(me.getUsername(), id); }

    /** What this evening has been like so far. */
    @GetMapping("/{id}/summary")
    public Summary summary(@AuthenticationPrincipal UserDetails me, @PathVariable String id) { return rooms.summary(me.getUsername(), id); }

    /** Asks for a call when the room's appointment comes, or stops asking. */
    @PostMapping("/{id}/remind")
    public Map<String, Boolean> remind(@AuthenticationPrincipal UserDetails me, @PathVariable String id) {
        return Map.of("reminded", rooms.remind(user(me), id));
    }

    @PostMapping("/{id}/guess")
    public void guess(@AuthenticationPrincipal UserDetails me, @PathVariable String id, @RequestBody Guess guess) {
        rooms.guess(me.getUsername(), id, guess);
    }

    @PostMapping("/{id}/party")
    public void openParty(@AuthenticationPrincipal UserDetails me, @PathVariable String id) { rooms.party(user(me), id, true); }

    @DeleteMapping("/{id}/party")
    public void closeParty(@AuthenticationPrincipal UserDetails me, @PathVariable String id) { rooms.party(user(me), id, false); }

    /** Does not touch the database: the connection stays open for hours. */
    @GetMapping(value = "/{id}/events", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public ResponseEntity<ResponseBodyEmitter> events(@AuthenticationPrincipal UserDetails me, @PathVariable String id) {
        return ResponseEntity.ok().contentType(MediaType.TEXT_EVENT_STREAM).header("X-Accel-Buffering", "no").header("Cache-Control", "no-store")
                .body(rooms.connect(me.getUsername(), id));
    }

    @PostMapping("/{id}/queue")
    public void add(@AuthenticationPrincipal UserDetails me, @PathVariable String id, @RequestBody Track track) {
        rooms.add(me.getUsername(), id, track);
    }

    @PostMapping("/{id}/queue/{item}/vote")
    public void vote(@AuthenticationPrincipal UserDetails me, @PathVariable String id, @PathVariable String item) {
        rooms.vote(me.getUsername(), id, item);
    }

    @DeleteMapping("/{id}/queue/{item}")
    public void remove(@AuthenticationPrincipal UserDetails me, @PathVariable String id, @PathVariable String item) {
        rooms.remove(me.getUsername(), id, item);
    }

    @PostMapping("/{id}/skip")
    public void skip(@AuthenticationPrincipal UserDetails me, @PathVariable String id, @RequestBody Skip skip) {
        rooms.skip(me.getUsername(), id, skip);
    }

    @PostMapping("/{id}/playback")
    public void playback(@AuthenticationPrincipal UserDetails me, @PathVariable String id, @RequestBody Playback change) {
        rooms.playback(me.getUsername(), id, change);
    }

    @PostMapping("/{id}/length")
    public void length(@AuthenticationPrincipal UserDetails me, @PathVariable String id, @RequestBody Length length) {
        rooms.length(me.getUsername(), id, length);
    }

    @PostMapping("/{id}/messages")
    public void say(@AuthenticationPrincipal UserDetails me, @PathVariable String id, @RequestBody Post post) { rooms.say(user(me), id, post); }

    @PostMapping("/{id}/reactions")
    public void react(@AuthenticationPrincipal UserDetails me, @PathVariable String id, @RequestBody Post post) { rooms.react(user(me), id, post); }

    @PostMapping("/{id}/invite/{username}")
    public void invite(@AuthenticationPrincipal UserDetails me, @PathVariable String id, @PathVariable String username) {
        rooms.invite(user(me), id, username);
    }

    @PostMapping("/{id}/kick/{username}")
    public void kick(@AuthenticationPrincipal UserDetails me, @PathVariable String id, @PathVariable String username) {
        rooms.kick(me.getUsername(), id, username);
    }
}
