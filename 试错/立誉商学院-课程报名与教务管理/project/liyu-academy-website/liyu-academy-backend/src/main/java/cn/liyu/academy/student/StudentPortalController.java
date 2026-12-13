package cn.liyu.academy.student;

import java.security.Principal;
import java.util.List;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;

import jakarta.validation.Valid;

@RestController
@RequestMapping("/api/student")
public class StudentPortalController {

    private final StudentPortalService service;

    public StudentPortalController(StudentPortalService service) {
        this.service = service;
    }

    @GetMapping("/profile")
    StudentPortalService.Profile profile(Principal principal) {
        return service.profile(principal.getName());
    }

    @PutMapping("/profile")
    StudentPortalService.Profile updateProfile(Principal principal,
            @Valid @RequestBody StudentPortalService.ProfileUpdate request) {
        return service.updateProfile(principal.getName(), request);
    }

    @GetMapping("/courses")
    List<StudentPortalService.MyCourse> courses(Principal principal) {
        return service.courses(principal.getName());
    }

    @GetMapping("/orders")
    List<StudentPortalService.MyOrder> orders(Principal principal) {
        return service.orders(principal.getName());
    }

    @GetMapping("/courses/{enrollmentId}/sessions")
    List<StudentPortalService.MySession> sessions(Principal principal,
            @org.springframework.web.bind.annotation.PathVariable Long enrollmentId) {
        return service.sessions(principal.getName(), enrollmentId);
    }
}
