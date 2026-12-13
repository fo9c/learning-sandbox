package cn.liyu.academy.student;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;

import cn.liyu.academy.common.api.ResourceNotFoundException;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional(readOnly = true)
public class StudentPortalService {

    public record Profile(Long id, String name, String phone, String companyName, String industry,
            String jobTitle) {
    }

    public record ProfileUpdate(
            @NotBlank(message = "姓名不能为空") @Size(max = 100) String name,
            @Size(max = 200) String companyName,
            @Size(max = 100) String industry,
            @Size(max = 100) String jobTitle) {
    }

    public record MyCourse(Long enrollmentId, Long courseId, String slug, String title, String coverUrl,
            String offeringTitle, String city, LocalDateTime startAt, LocalDateTime endAt,
            String enrollmentStatus, long completedSessions, long totalSessions, int progressPercent) {
    }

    public record MyOrder(Long id, String orderNumber, BigDecimal totalAmount, String orderStatus,
            String paymentStatus, LocalDateTime createdAt, String courseSlug, String courseTitle,
            String coverUrl, String city, LocalDateTime startAt, LocalDateTime endAt) {
    }

    public record MySession(Long id, String title, LocalDateTime startAt, LocalDateTime endAt,
            String room, String instructorName, String sessionStatus, String attendanceStatus) {
    }

    private final JdbcClient jdbc;

    public StudentPortalService(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    public Profile profile(String loginName) {
        return jdbc.sql("""
                select s.id, s.name, s.phone, s.company_name, s.industry, s.job_title
                from student_profiles s
                join user_accounts u on u.id = s.account_id
                where u.phone = :loginName
                """).param("loginName", loginName)
                .query((rs, rowNum) -> new Profile(rs.getLong("id"), rs.getString("name"),
                        rs.getString("phone"), rs.getString("company_name"), rs.getString("industry"),
                        rs.getString("job_title")))
                .optional()
                .orElseThrow(() -> new ResourceNotFoundException("当前登录账号尚未关联学员资料"));
    }

    @Transactional
    public Profile updateProfile(String loginName, ProfileUpdate request) {
        var current = profile(loginName);
        jdbc.sql("""
                update student_profiles
                set name = :name, company_name = :companyName, industry = :industry,
                    job_title = :jobTitle, updated_at = CURRENT_TIMESTAMP
                where id = :id
                """).param("name", request.name().trim())
                .param("companyName", blankToNull(request.companyName()))
                .param("industry", blankToNull(request.industry()))
                .param("jobTitle", blankToNull(request.jobTitle()))
                .param("id", current.id()).update();
        jdbc.sql("""
                update user_accounts set display_name = :name, updated_at = CURRENT_TIMESTAMP
                where phone = :loginName
                """).param("name", request.name().trim()).param("loginName", loginName).update();
        return profile(loginName);
    }

    public List<MyCourse> courses(String loginName) {
        var student = profile(loginName);
        return jdbc.sql("""
                select e.id enrollment_id, c.id course_id, c.slug, c.title, c.cover_url,
                       o.title offering_title, o.city, o.start_at, o.end_at, e.enrollment_status,
                       sum(case when a.attendance_status = 'PRESENT' then 1 else 0 end) completed_sessions,
                       count(distinct ls.id) total_sessions
                from enrollments e
                join course_offerings o on o.id = e.offering_id
                join courses c on c.id = o.course_id
                left join lesson_sessions ls on ls.offering_id = o.id
                left join attendance_records a on a.lesson_session_id = ls.id and a.enrollment_id = e.id
                where e.participant_student_id = :studentId
                group by e.id, c.id, c.slug, c.title, c.cover_url, o.title, o.city, o.start_at, o.end_at,
                         e.enrollment_status
                order by o.start_at desc
                """).param("studentId", student.id())
                .query((rs, rowNum) -> {
                    var completed = rs.getLong("completed_sessions");
                    var total = rs.getLong("total_sessions");
                    var percent = total == 0 ? 0 : (int) Math.round(completed * 100.0 / total);
                    return new MyCourse(rs.getLong("enrollment_id"), rs.getLong("course_id"),
                            rs.getString("slug"), rs.getString("title"), rs.getString("cover_url"),
                            rs.getString("offering_title"), rs.getString("city"),
                            rs.getTimestamp("start_at").toLocalDateTime(),
                            rs.getTimestamp("end_at").toLocalDateTime(), rs.getString("enrollment_status"),
                            completed, total, percent);
                }).list();
    }

    public List<MyOrder> orders(String loginName) {
        return jdbc.sql("""
                select o.id, o.order_number, o.total_amount, o.order_status, o.payment_status, o.created_at,
                       c.slug course_slug, c.title course_title, c.cover_url, co.city, co.start_at, co.end_at
                from academy_orders o
                join user_accounts u on u.id = o.purchaser_account_id
                left join enrollments e on e.order_id = o.id
                left join course_offerings co on co.id = e.offering_id
                left join courses c on c.id = co.course_id
                where u.phone = :loginName
                order by o.created_at desc
                """).param("loginName", loginName)
                .query((rs, rowNum) -> new MyOrder(rs.getLong("id"), rs.getString("order_number"),
                        rs.getBigDecimal("total_amount"), rs.getString("order_status"),
                        rs.getString("payment_status"), rs.getTimestamp("created_at").toLocalDateTime(),
                        rs.getString("course_slug"), rs.getString("course_title"), rs.getString("cover_url"),
                        rs.getString("city"), timestamp(rs, "start_at"), timestamp(rs, "end_at")))
                .list();
    }

    public List<MySession> sessions(String loginName, Long enrollmentId) {
        var student = profile(loginName);
        return jdbc.sql("""
                select ls.id, ls.title, ls.start_at, ls.end_at, ls.room,
                       i.display_name instructor_name, ls.session_status, a.attendance_status
                from enrollments e
                join lesson_sessions ls on ls.offering_id = e.offering_id
                left join instructors i on i.id = ls.instructor_id
                left join attendance_records a
                  on a.lesson_session_id = ls.id and a.enrollment_id = e.id
                where e.id = :enrollmentId and e.participant_student_id = :studentId
                order by ls.sort_order, ls.start_at
                """).param("enrollmentId", enrollmentId)
                .param("studentId", student.id())
                .query((rs, rowNum) -> new MySession(rs.getLong("id"), rs.getString("title"),
                        rs.getTimestamp("start_at").toLocalDateTime(),
                        rs.getTimestamp("end_at").toLocalDateTime(), rs.getString("room"),
                        rs.getString("instructor_name"), rs.getString("session_status"),
                        rs.getString("attendance_status")))
                .list();
    }

    private String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }

    private LocalDateTime timestamp(java.sql.ResultSet rs, String column) throws java.sql.SQLException {
        var value = rs.getTimestamp(column);
        return value == null ? null : value.toLocalDateTime();
    }
}
