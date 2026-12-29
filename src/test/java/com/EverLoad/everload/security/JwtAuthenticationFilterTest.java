package com.everload.everload.security;

import com.everload.everload.service.AccountSessionService;
import com.everload.everload.service.TokenRevocationService;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.core.userdetails.User;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class JwtAuthenticationFilterTest {
    @Test
    void existingSessionUsesTheCurrentDatabaseRoleAfterDemotion() throws Exception {
        JwtUtil jwt = mock(JwtUtil.class);
        UserDetailsServiceImpl users = mock(UserDetailsServiceImpl.class);
        TokenRevocationService revoked = mock(TokenRevocationService.class);
        AccountSessionService sessions = mock(AccountSessionService.class);
        org.mockito.Mockito.doThrow(new IllegalStateException("database busy")).when(sessions).seen("existing-session", "listener", null);
        JwtAuthenticationFilter filter = new JwtAuthenticationFilter(jwt, users, revoked,
                new org.springframework.beans.factory.support.StaticListableBeanFactory(java.util.Map.of("sessions", sessions))
                        .getBeanProvider(AccountSessionService.class));
        var current = User.withUsername("listener").password("").roles("NAS_USER").build();
        when(jwt.extractUsername("existing-session")).thenReturn("listener");
        when(users.loadUserByUsername("listener")).thenReturn(current);
        when(jwt.isTokenValid("existing-session", current)).thenReturn(true);
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/presence/heartbeat");
        request.addHeader("Authorization", "Bearer existing-session");

        SecurityContextHolder.clearContext();
        try {
            filter.doFilter(request, new MockHttpServletResponse(), (req, res) -> {
                var authentication = SecurityContextHolder.getContext().getAuthentication();
                assertEquals("ROLE_NAS_USER", authentication.getAuthorities().iterator().next().getAuthority());
            });
            verify(sessions).seen("existing-session", "listener", null);
        } finally {
            SecurityContextHolder.clearContext();
        }
    }
}
