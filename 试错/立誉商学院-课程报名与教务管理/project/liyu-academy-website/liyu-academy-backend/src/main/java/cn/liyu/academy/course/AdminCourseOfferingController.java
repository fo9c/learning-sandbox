package cn.liyu.academy.course;

import java.util.List;

import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/admin/courses/{courseId}/offerings")
public class AdminCourseOfferingController {

    private final CourseOfferingService service;

    public AdminCourseOfferingController(CourseOfferingService service) {
        this.service = service;
    }

    @GetMapping
    List<CourseOfferingResponse> list(@PathVariable Long courseId) {
        return service.list(courseId);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    CourseOfferingResponse create(@PathVariable Long courseId,
            @Valid @RequestBody CourseOfferingRequest request) {
        return service.create(courseId, request);
    }
}
