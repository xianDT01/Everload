package com.everload.everload.controller;

import com.everload.everload.dto.RoomDto.*;
import com.everload.everload.service.RoomService;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

import java.util.List;

/**
 * Phones that scan the code of a party, without an account. They can only see the queue, search, add a few
 * songs and vote; they never receive audio, file locations or anything else of the people in the room.
 */
@RestController
@RequestMapping("/api/party/{code}")
@RequiredArgsConstructor
public class PartyController {
    private static final String TOKEN = "token";
    private final RoomService rooms;

    @PostMapping
    public GuestPass enter(@PathVariable String code, @RequestBody GuestName guest) { return rooms.enterParty(code, guest.name()); }

    @GetMapping
    public GuestView view(@PathVariable String code, @RequestParam(TOKEN) String token) { return rooms.partyView(code, token); }

    @GetMapping("/search")
    public List<GuestSong> search(@PathVariable String code, @RequestParam(TOKEN) String token, @RequestParam String query,
                                  @RequestParam(defaultValue = "false") boolean online) {
        return rooms.partySearch(code, token, query, online);
    }

    @PostMapping("/queue/{offered}")
    public GuestView add(@PathVariable String code, @RequestParam(TOKEN) String token, @PathVariable String offered) {
        return rooms.partyAdd(code, token, offered);
    }

    @PostMapping("/vote/{item}")
    public GuestView vote(@PathVariable String code, @RequestParam(TOKEN) String token, @PathVariable String item) {
        return rooms.partyVote(code, token, item);
    }
}
