package cn.liyu.academy.enrollment;

import java.security.Principal;

import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/student/enrollments")
public class StudentEnrollmentController {

    private final EnrollmentService service;

    public StudentEnrollmentController(EnrollmentService service) {
        this.service = service;
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    EnrollmentService.EnrollmentResponse create(Principal principal,
            @Valid @RequestBody EnrollmentService.EnrollmentRequest request) {
        return service.create(principal.getName(), request);
    }
}
