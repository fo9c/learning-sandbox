package cn.liyu.academy.attendance;

import java.util.List;

import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/admin/attendance")
public class AdminAttendanceController {

    private final AttendanceService service;

    public AdminAttendanceController(AttendanceService service) {
        this.service = service;
    }

    @GetMapping("/options")
    List<AttendanceService.AttendanceOption> options() {
        return service.options();
    }

    @GetMapping("/sessions/{sessionId}")
    List<AttendanceService.AttendanceRow> roster(@PathVariable Long sessionId) {
        return service.roster(sessionId);
    }

    @PutMapping("/sessions/{sessionId}/enrollments/{enrollmentId}")
    AttendanceService.AttendanceRow update(@PathVariable Long sessionId, @PathVariable Long enrollmentId,
            @Valid @RequestBody AttendanceService.AttendanceUpdate request) {
        return service.update(sessionId, enrollmentId, request);
    }
}
