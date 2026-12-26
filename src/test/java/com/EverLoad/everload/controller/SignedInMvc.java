package com.everload.everload.controller;

import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.core.userdetails.User;
import org.springframework.security.web.method.annotation.AuthenticationPrincipalArgumentResolver;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.util.List;

/** Real HTTP routing for one controller, with "ana" signed in. */
final class SignedInMvc {
    static final String NAME = "ana";

    private SignedInMvc() {}

    static MockMvc of(Object controller) {
        var ana = new User(NAME, "secret", List.of());
        SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken(ana, null, List.of()));
        return MockMvcBuilders.standaloneSetup(controller)
                .setCustomArgumentResolvers(new AuthenticationPrincipalArgumentResolver()).build();
    }

    static void signOut() { SecurityContextHolder.clearContext(); }
}
