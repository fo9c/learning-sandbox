package cn.liyu.academy.course;

import java.util.List;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/public/courses")
public class PublicCourseController {

    private final CourseService service;
    private final CourseOfferingService offeringService;

    public PublicCourseController(CourseService service, CourseOfferingService offeringService) {
        this.service = service;
        this.offeringService = offeringService;
    }

    @GetMapping
    List<CourseResponse> list(
            @RequestParam(required = false) String keyword,
            @RequestParam(required = false) String city,
            @RequestParam(required = false) String category) {
        return service.searchPublished(keyword, city, category);
    }

    @GetMapping("/{slug}")
    CourseResponse detail(@PathVariable String slug) {
        return service.getPublished(slug);
    }

    @GetMapping("/{slug}/offerings")
    List<CourseOfferingResponse> offerings(@PathVariable String slug) {
        return offeringService.listPublished(slug);
    }
}
