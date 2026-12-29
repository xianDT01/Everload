package com.everload.everload.controller;

import com.everload.everload.dto.AccountSessionDto;
import com.everload.everload.dto.ChangePasswordRequest;
import com.everload.everload.dto.UpdateProfileRequest;
import com.everload.everload.dto.UserDto;
import com.everload.everload.model.User;
import com.everload.everload.repository.UserRepository;
import com.everload.everload.security.JwtUtil;
import com.everload.everload.security.UserDetailsServiceImpl;
import com.everload.everload.service.AccountSessionService;
import com.everload.everload.service.ProfileService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/user/profile")
@RequiredArgsConstructor
public class ProfileController {

    private final ProfileService profileService;
    private final JwtUtil jwtUtil;
    private final UserDetailsServiceImpl userDetailsService;
    private final AccountSessionService accountSessions;
    private final UserRepository users;

    @GetMapping
    public ResponseEntity<UserDto> getProfile(@AuthenticationPrincipal UserDetails userDetails) {
        return ResponseEntity.ok(profileService.getProfile(userDetails.getUsername()));
    }

    @PutMapping
    public ResponseEntity<Object> updateProfile(
            @AuthenticationPrincipal UserDetails userDetails,
            @RequestHeader(value = "Authorization", required = false) String authorization,
            @Valid @RequestBody UpdateProfileRequest request) {
        try {
            UserDto updated = profileService.updateProfile(userDetails.getUsername(), request);
            // Regenerate JWT with the (possibly new) username so the client stays authenticated
            UserDetails freshDetails = userDetailsService.loadUserByUsername(updated.getUsername());
            String newToken = jwtUtil.generateToken(freshDetails);
            if (authorization != null) accountSessions.renewed(token(authorization), newToken);
            return ResponseEntity.ok(Map.of("user", updated, "newToken", newToken));
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }

    @PutMapping("/password")
    public ResponseEntity<Object> changePassword(
            @AuthenticationPrincipal UserDetails userDetails,
            @Valid @RequestBody ChangePasswordRequest request) {
        try {
            profileService.changePassword(userDetails.getUsername(), request);
            return ResponseEntity.ok(Map.of("message", "Contraseña actualizada correctamente"));
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }

    @GetMapping("/sessions")
    public List<AccountSessionDto> sessions(@AuthenticationPrincipal UserDetails userDetails, @RequestHeader("Authorization") String authorization) {
        return accountSessions.list(user(userDetails), token(authorization));
    }

    @DeleteMapping("/sessions/{id}")
    public ResponseEntity<Void> closeSession(@AuthenticationPrincipal UserDetails userDetails, @PathVariable Long id) {
        return accountSessions.close(user(userDetails), id) ? ResponseEntity.noContent().build() : ResponseEntity.notFound().build();
    }

    @DeleteMapping("/sessions")
    public ResponseEntity<Void> closeOtherSessions(@AuthenticationPrincipal UserDetails userDetails, @RequestHeader("Authorization") String authorization) {
        accountSessions.closeOthers(user(userDetails), token(authorization));
        return ResponseEntity.noContent().build();
    }

    private User user(UserDetails userDetails) { return users.findByUsername(userDetails.getUsername()).orElseThrow(); }

    private static String token(String authorization) { return authorization.replaceFirst("^Bearer ", ""); }
}
