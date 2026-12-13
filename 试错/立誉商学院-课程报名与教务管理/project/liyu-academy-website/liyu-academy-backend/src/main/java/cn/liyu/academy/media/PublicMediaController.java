package cn.liyu.academy.media;

import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/public/media")
public class PublicMediaController {

    private final LocalMediaService mediaService;

    public PublicMediaController(LocalMediaService mediaService) {
        this.mediaService = mediaService;
    }

    @GetMapping("/instructors/{filename}")
    ResponseEntity<org.springframework.core.io.Resource> instructorPortrait(@PathVariable String filename) {
        var media = mediaService.instructorPortrait(filename);
        return ResponseEntity.ok().contentType(media.contentType())
                .cacheControl(CacheControl.noCache()).body(media.resource());
    }
}
