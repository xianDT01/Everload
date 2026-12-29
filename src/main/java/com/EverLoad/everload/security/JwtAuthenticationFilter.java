package com.everload.everload.security;

import com.everload.everload.service.AccountSessionService;
import com.everload.everload.service.TokenRevocationService;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.security.web.authentication.WebAuthenticationDetailsSource;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;

@Component
@RequiredArgsConstructor
public class JwtAuthenticationFilter extends OncePerRequestFilter {

    private final JwtUtil jwtUtil;
    private final UserDetailsServiceImpl userDetailsService;
    private final TokenRevocationService tokenRevocationService;
    private final ObjectProvider<AccountSessionService> accountSessions;

    @Override
    protected void doFilterInternal(HttpServletRequest request,
                                    HttpServletResponse response,
                                    FilterChain filterChain) throws ServletException, IOException {

        String authHeader = request.getHeader("Authorization");
        String jwt = null;

        if (authHeader != null && authHeader.startsWith("Bearer ")) {
            jwt = authHeader.substring(7);
        } else if (allowsQueryToken(request.getServletPath()) && request.getParameter("token") != null) {
            jwt = request.getParameter("token");
        }

        if (jwt == null) {
            filterChain.doFilter(request, response);
            return;
        }

        try {
            final String username = jwtUtil.extractUsername(jwt);
            if (username != null && SecurityContextHolder.getContext().getAuthentication() == null) {

                // Reject explicitly revoked tokens (logged-out sessions)
                String jti = jwtUtil.extractJti(jwt);
                if (tokenRevocationService.isRevoked(jti)) {
                    filterChain.doFilter(request, response);
                    return;
                }

                UserDetails userDetails = userDetailsService.loadUserByUsername(username);
                if (jwtUtil.isTokenValid(jwt, userDetails)) {
                    UsernamePasswordAuthenticationToken authToken =
                            new UsernamePasswordAuthenticationToken(userDetails, null, userDetails.getAuthorities());
                    authToken.setDetails(new WebAuthenticationDetailsSource().buildDetails(request));
                    SecurityContextHolder.getContext().setAuthentication(authToken);
                    if (authHeader != null) noteSession(jwt, username, request.getHeader("User-Agent"));
                }
            }
        } catch (Exception ignored) {
            // Invalid or expired token — proceed unauthenticated
        }

        filterChain.doFilter(request, response);
    }

    /** Writing down where the account is used never stops a request. */
    private void noteSession(String jwt, String username, String device) {
        try {
            accountSessions.ifAvailable(sessions -> sessions.seen(jwt, username, device));
        } catch (RuntimeException ignored) {
            // It is noted with the next request
        }
    }

    private boolean allowsQueryToken(String path) {
        return path.equals("/api/music/stream")
                || path.equals("/api/music/hls/playlist")
                || path.equals("/api/music/hls/segment")
                || path.equals("/api/music/cover")
                || path.equals("/api/music/folder-cover")
                || path.equals("/api/music/youtube/stream")
                || path.equals("/api/music/youtube/cover")
                || path.matches("^/api/ytmusic/stream/[A-Za-z0-9_-]{1,100}/audio$");
    }
}
