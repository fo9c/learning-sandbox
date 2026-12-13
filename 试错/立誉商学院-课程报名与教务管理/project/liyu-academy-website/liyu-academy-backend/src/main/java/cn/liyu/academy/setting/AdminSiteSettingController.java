package cn.liyu.academy.setting;

import java.util.List;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Size;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/admin/site-settings")
public class AdminSiteSettingController {

    private final SiteSettingService service;

    public AdminSiteSettingController(SiteSettingService service) {
        this.service = service;
    }

    @GetMapping
    List<SiteSettingService.SettingResponse> list() {
        return service.list();
    }

    @PutMapping("/{key}")
    SiteSettingService.SettingResponse put(@PathVariable @Size(max = 100) String key,
            @Valid @RequestBody SiteSettingService.SettingRequest request) {
        return service.put(key, request);
    }
}
