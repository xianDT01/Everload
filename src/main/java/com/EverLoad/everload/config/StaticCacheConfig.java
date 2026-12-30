package com.everload.everload.config;

import org.springframework.context.annotation.Configuration;
import org.springframework.http.CacheControl;
import org.springframework.web.servlet.config.annotation.ResourceHandlerRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

import java.time.Duration;

/**
 * Lets the browser keep the files of the web. Those with a code in their name ("main.9db4e901550635bc.js") never
 * change: a new version has another name. The rest keep being asked for each time.
 */
@Configuration
public class StaticCacheConfig implements WebMvcConfigurer {

    private static final String WEB = "classpath:/static/";

    @Override
    public void addResourceHandlers(ResourceHandlerRegistry registry) {
        registry.addResourceHandler("/{file:[\\w-]+\\.[0-9a-f]{16}\\.(?:js|css|woff2|woff|ttf|png|svg|jpg|webp)}")
                .addResourceLocations(WEB)
                .setCacheControl(CacheControl.maxAge(Duration.ofDays(365)).cachePublic().immutable());
        registry.addResourceHandler("/assets/images/**")
                .addResourceLocations(WEB + "assets/images/")
                .setCacheControl(CacheControl.maxAge(Duration.ofDays(1)).cachePublic());
    }
}
