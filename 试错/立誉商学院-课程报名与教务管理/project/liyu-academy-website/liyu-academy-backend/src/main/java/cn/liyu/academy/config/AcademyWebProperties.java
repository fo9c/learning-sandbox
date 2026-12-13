package cn.liyu.academy.config;

import java.util.List;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "academy.web")
public record AcademyWebProperties(List<String> allowedOrigins) {
}
