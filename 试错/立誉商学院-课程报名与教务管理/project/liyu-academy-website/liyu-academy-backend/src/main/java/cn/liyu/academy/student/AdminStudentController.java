package cn.liyu.academy.student;

import java.util.List;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import jakarta.validation.Valid;

@RestController
@RequestMapping("/api/admin/students")
public class AdminStudentController {

    private final StudentDirectoryService service;

    public AdminStudentController(StudentDirectoryService service) {
        this.service = service;
    }

    @GetMapping
    List<StudentDirectoryService.StudentRow> list(@RequestParam(required = false) String keyword,
            @RequestParam(required = false) String profileStatus,
            @RequestParam(required = false) String serviceStatus,
            @RequestParam(required = false) String enrollmentStatus) {
        return service.search(keyword, profileStatus, serviceStatus, enrollmentStatus);
    }

    @GetMapping("/{studentId}")
    StudentDirectoryService.StudentDetail detail(@PathVariable Long studentId) {
        return service.detail(studentId);
    }

    @PutMapping("/{studentId}")
    StudentDirectoryService.StudentDetail update(@PathVariable Long studentId,
            @Valid @RequestBody StudentDirectoryService.StudentUpdate request) {
        return service.update(studentId, request);
    }

    @PatchMapping("/{studentId}/enrollments/{enrollmentId}")
    StudentDirectoryService.StudentCourse updateEnrollment(@PathVariable Long studentId,
            @PathVariable Long enrollmentId,
            @Valid @RequestBody StudentDirectoryService.EnrollmentStatusUpdate request) {
        return service.updateEnrollment(studentId, enrollmentId, request);
    }
}
