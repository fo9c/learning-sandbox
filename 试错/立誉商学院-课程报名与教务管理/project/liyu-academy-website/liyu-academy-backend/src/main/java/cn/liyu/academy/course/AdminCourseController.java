package cn.liyu.academy.course;

import java.util.List;

import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/admin/courses")
public class AdminCourseController {

    private final CourseService service;

    public AdminCourseController(CourseService service) {
        this.service = service;
    }

    @GetMapping
    List<CourseResponse> list() {
        return service.listAdmin();
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    CourseResponse create(@Valid @RequestBody CourseRequest request) {
        return service.create(request);
    }

    @PutMapping("/{id}")
    CourseResponse update(@PathVariable Long id, @Valid @RequestBody CourseRequest request) {
        return service.update(id, request);
    }

    @PatchMapping("/{id}/homepage")
    CourseResponse updateHomepage(@PathVariable Long id, @Valid @RequestBody CourseHomepageRequest request) {
        return service.updateHomepage(id, request);
    }
}
