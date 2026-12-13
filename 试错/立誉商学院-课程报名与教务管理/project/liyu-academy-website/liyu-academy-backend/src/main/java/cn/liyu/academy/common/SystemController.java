package cn.liyu.academy.common;

import java.security.Principal;
import java.time.Instant;
import java.util.Map;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api")
public class SystemController {

    @GetMapping("/public/ping")
    Map<String, Object> ping() {
        return Map.of(
                "service", "liyu-academy-backend",
                "status", "ok",
                "time", Instant.now().toString());
    }

    @GetMapping("/secure/me")
    Map<String, String> currentUser(Principal principal) {
        return Map.of("username", principal.getName());
    }
}
