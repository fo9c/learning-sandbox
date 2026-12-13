package cn.liyu.academy.config;

import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Configuration;

@Configuration
@EnableConfigurationProperties(AcademyWebProperties.class)
public class AcademyConfiguration {
}
