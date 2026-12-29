package com.everload.everload.controller;

import com.everload.everload.dto.AuthResponse;
import com.everload.everload.dto.LoginRequest;
import com.everload.everload.dto.RegisterRequest;
import com.everload.everload.dto.RefreshSessionRequest;
import com.everload.everload.dto.LogoutSessionRequest;
import com.everload.everload.service.PersistentSessionService;
import com.everload.everload.security.JwtUtil;
import com.everload.everload.service.AccountSessionService;
import com.everload.everload.service.AuthService;
import com.everload.everload.service.PresenceService;
import com.everload.everload.service.TokenRevocationService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

@Tag(name = "Autenticación", description = "Registro e inicio de sesión de usuarios")
@RestController
@RequestMapping("/api/auth")
@RequiredArgsConstructor
public class AuthController {

    private static final String ERROR_FIELD = "error";
    private static final String USER_AGENT = "User-Agent";
    private static final String BEARER = "Bearer ";

    private final AuthService authService;
    private final JwtUtil jwtUtil;
    private final TokenRevocationService tokenRevocationService;
    private final PresenceService presenceService;
    private final PersistentSessionService persistentSessionService;
    private final AccountSessionService accountSessions;

    @Operation(summary = "Registrar nuevo usuario")
    @PostMapping("/register")
    public ResponseEntity<Object> register(@Valid @RequestBody RegisterRequest request) {
        try {
            AuthResponse response = authService.register(request);
            return ResponseEntity.ok(response);
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(Map.of(ERROR_FIELD, e.getMessage()));
        }
    }

    @Operation(summary = "Iniciar sesión")
    @PostMapping("/login")
    public ResponseEntity<Object> login(@Valid @RequestBody LoginRequest request,
            @RequestHeader(value = USER_AGENT, required = false) String device) {
        try {
            AuthResponse response = authService.login(request);
            if (request.isRememberMe()) {
                response.setRefreshToken(persistentSessionService.create(response.getUsername(), response.getToken(), device));
            }
            return ResponseEntity.ok(response);
        } catch (IllegalArgumentException e) {
            return ResponseEntity.status(401).body(Map.of(ERROR_FIELD, e.getMessage()));
        } catch (IllegalStateException e) {
            return ResponseEntity.status(403).body(Map.of(ERROR_FIELD, e.getMessage()));
        }
    }

    @Operation(summary = "Refrescar token JWT — emite un nuevo token sin requerir contraseña")
    @PostMapping("/refresh")
    public ResponseEntity<Object> refresh(HttpServletRequest request) {
        org.springframework.security.core.Authentication auth =
            org.springframework.security.core.context.SecurityContextHolder.getContext().getAuthentication();

        if (auth == null || !auth.isAuthenticated() || auth.getPrincipal().equals("anonymousUser")) {
            return ResponseEntity.status(401).body(Map.of(ERROR_FIELD, "Token inválido o expirado"));
        }

        try {
            AuthResponse response = authService.refreshToken(auth.getName());
            String header = request.getHeader("Authorization");
            if (header != null && header.startsWith(BEARER)) accountSessions.renewed(header.substring(BEARER.length()), response.getToken());
            return ResponseEntity.ok(response);
        } catch (Exception e) {
            return ResponseEntity.status(401).body(Map.of(ERROR_FIELD, e.getMessage()));
        }
    }

    @PostMapping("/session/refresh")
    public ResponseEntity<Object> refreshSession(@Valid @RequestBody RefreshSessionRequest request,
            @RequestHeader(value = USER_AGENT, required = false) String device) {
        try {
            return ResponseEntity.ok(persistentSessionService.refresh(request.getRefreshToken(), device));
        } catch (IllegalArgumentException | IllegalStateException e) {
            return ResponseEntity.status(401).body(Map.of(ERROR_FIELD, "Sesion invalida o expirada"));
        }
    }

    @Operation(summary = "Cerrar sesión — invalida el token actual")
    @PostMapping("/logout")
    public ResponseEntity<Object> logout(HttpServletRequest request,
            @Valid @RequestBody(required = false) LogoutSessionRequest session) {
        if (session != null) persistentSessionService.revoke(session.getRefreshToken());
        String header = request.getHeader("Authorization");
        if (header != null && header.startsWith(BEARER)) {
            String token = header.substring(BEARER.length());
            try {
                String jti = jwtUtil.extractJti(token);
                java.time.Instant expiresAt = jwtUtil.extractExpiration(token);
                tokenRevocationService.revoke(jti, expiresAt);
                accountSessions.signedOut(jti);
                // Mark user offline immediately on logout
                String username = jwtUtil.extractUsername(token);
                presenceService.setOffline(username);
            } catch (Exception ignored) {
                // Invalid token — logout is idempotent, just return OK
            }
        }
        return ResponseEntity.ok(Map.of("message", "Sesión cerrada correctamente"));
    }
}
