package cn.liyu.academy.setting;

import java.util.List;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/public/site-settings")
public class PublicSiteSettingController {

    private final SiteSettingService service;

    public PublicSiteSettingController(SiteSettingService service) {
        this.service = service;
    }

    @GetMapping
    List<SiteSettingService.SettingResponse> list() {
        return service.list();
    }
}
