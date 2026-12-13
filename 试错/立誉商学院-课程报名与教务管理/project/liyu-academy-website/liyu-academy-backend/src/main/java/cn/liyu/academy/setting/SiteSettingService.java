package cn.liyu.academy.setting;

import java.time.LocalDateTime;
import java.util.List;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional(readOnly = true)
public class SiteSettingService {

    public record SettingRequest(
            String value,
            @NotBlank(message = "配置类型不能为空")
            @Pattern(regexp = "TEXT|IMAGE|LINK|JSON", message = "配置类型不合法") String valueType) {
    }

    public record SettingResponse(String key, String value, String valueType, LocalDateTime updatedAt) {
        static SettingResponse from(SiteSetting setting) {
            return new SettingResponse(setting.getKey(), setting.getValue(), setting.getValueType(),
                    setting.getUpdatedAt());
        }
    }

    private final SiteSettingRepository repository;

    public SiteSettingService(SiteSettingRepository repository) {
        this.repository = repository;
    }

    public List<SettingResponse> list() {
        return repository.findAllByOrderByKeyAsc().stream().map(SettingResponse::from).toList();
    }

    @Transactional
    public SettingResponse put(String key, SettingRequest request) {
        if (key.length() > 100) {
            throw new IllegalArgumentException("配置键长度不能超过100");
        }
        var setting = repository.findByKey(key)
                .orElseGet(() -> new SiteSetting(key, request.value(), request.valueType()));
        if (setting.getId() != null) {
            setting.update(request.value(), request.valueType());
        }
        return SettingResponse.from(repository.save(setting));
    }
}
