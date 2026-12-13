package cn.liyu.academy.dashboard;

import java.math.BigDecimal;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional(readOnly = true)
public class DashboardService {

    public record DashboardSummary(long students, long activeOfferings, long pendingEnrollments,
            BigDecimal attendanceRate) {
    }

    private final JdbcClient jdbc;

    public DashboardService(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    public DashboardSummary summary() {
        var students = count("select count(*) from student_profiles where profile_status = 'ACTIVE'");
        var activeOfferings = count("""
                select count(*) from course_offerings
                where offering_status in ('ENROLLING', 'SCHEDULED', 'IN_PROGRESS')
                """);
        var pendingEnrollments = count("""
                select count(*) from enrollments where enrollment_status in ('PENDING_CONTACT', 'CONTACTED')
                """);
        var attendanceRate = jdbc.sql("""
                select case when count(*) = 0 then 0
                            else round(100.0 * sum(case when attendance_status = 'PRESENT' then 1 else 0 end) / count(*), 1)
                       end
                from attendance_records
                where attendance_status in ('PRESENT', 'LEAVE', 'ABSENT')
                """).query(BigDecimal.class).single();
        return new DashboardSummary(students, activeOfferings, pendingEnrollments, attendanceRate);
    }

    private long count(String sql) {
        return jdbc.sql(sql).query(Long.class).single();
    }
}
