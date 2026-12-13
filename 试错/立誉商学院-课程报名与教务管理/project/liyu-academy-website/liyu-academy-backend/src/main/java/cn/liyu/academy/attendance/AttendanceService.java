package cn.liyu.academy.attendance;

import java.time.LocalDateTime;
import java.util.List;

import cn.liyu.academy.common.api.ResourceNotFoundException;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AttendanceService {

    public record AttendanceUpdate(
            @NotBlank(message = "出勤状态不能为空")
            @Pattern(regexp = "PRESENT|LEAVE|ABSENT|MAKEUP_PENDING|MAKEUP_COMPLETED|PENDING", message = "出勤状态不合法")
            String status,
            @Size(max = 500) String note) {
    }

    public record AttendanceRow(Long enrollmentId, Long studentId, String studentName, String phone,
            String companyName, String attendanceStatus, String note) {
    }

    public record AttendanceOption(Long courseId, String courseTitle, Long offeringId, String offeringTitle,
            Long sessionId, String sessionTitle, LocalDateTime sessionStartAt) {
    }

    private final JdbcClient jdbc;

    public AttendanceService(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @Transactional(readOnly = true)
    public List<AttendanceOption> options() {
        return jdbc.sql("""
                select c.id course_id, c.title course_title, o.id offering_id, o.title offering_title,
                       ls.id session_id, ls.title session_title, ls.start_at session_start_at
                from lesson_sessions ls
                join course_offerings o on o.id = ls.offering_id
                join courses c on c.id = o.course_id
                order by ls.start_at desc
                """).query((rs, rowNum) -> new AttendanceOption(rs.getLong("course_id"),
                        rs.getString("course_title"), rs.getLong("offering_id"),
                        rs.getString("offering_title"), rs.getLong("session_id"),
                        rs.getString("session_title"), rs.getTimestamp("session_start_at").toLocalDateTime()))
                .list();
    }

    @Transactional(readOnly = true)
    public List<AttendanceRow> roster(Long sessionId) {
        return jdbc.sql("""
                select e.id enrollment_id, s.id student_id, s.name student_name, s.phone,
                       s.company_name, coalesce(a.attendance_status, 'PENDING') attendance_status, a.note
                from lesson_sessions ls
                join enrollments e on e.offering_id = ls.offering_id
                join student_profiles s on s.id = e.participant_student_id
                left join attendance_records a
                  on a.lesson_session_id = ls.id and a.enrollment_id = e.id
                where ls.id = :sessionId and e.enrollment_status in ('CONFIRMED', 'COMPLETED')
                order by s.name
                """)
                .param("sessionId", sessionId)
                .query((rs, rowNum) -> new AttendanceRow(
                        rs.getLong("enrollment_id"), rs.getLong("student_id"), rs.getString("student_name"),
                        rs.getString("phone"), rs.getString("company_name"),
                        rs.getString("attendance_status"), rs.getString("note")))
                .list();
    }

    @Transactional
    public AttendanceRow update(Long sessionId, Long enrollmentId, AttendanceUpdate update) {
        var validRelation = jdbc.sql("""
                select count(*) from lesson_sessions ls
                join enrollments e on e.offering_id = ls.offering_id
                where ls.id = :sessionId and e.id = :enrollmentId
                """).param("sessionId", sessionId).param("enrollmentId", enrollmentId)
                .query(Long.class).single();
        if (validRelation == 0) {
            throw new ResourceNotFoundException("课次与报名记录不匹配");
        }
        var updated = jdbc.sql("""
                update attendance_records
                set attendance_status = :status, note = :note, confirmed_at = :confirmedAt, updated_at = :confirmedAt
                where lesson_session_id = :sessionId and enrollment_id = :enrollmentId
                """).param("status", update.status()).param("note", update.note())
                .param("confirmedAt", LocalDateTime.now()).param("sessionId", sessionId)
                .param("enrollmentId", enrollmentId).update();
        if (updated == 0) {
            jdbc.sql("""
                    insert into attendance_records
                        (lesson_session_id, enrollment_id, attendance_status, note, confirmed_at, created_at, updated_at)
                    values (:sessionId, :enrollmentId, :status, :note, :confirmedAt, :confirmedAt, :confirmedAt)
                    """).param("sessionId", sessionId).param("enrollmentId", enrollmentId)
                    .param("status", update.status()).param("note", update.note())
                    .param("confirmedAt", LocalDateTime.now()).update();
        }
        return roster(sessionId).stream()
                .filter(row -> row.enrollmentId().equals(enrollmentId))
                .findFirst()
                .orElseThrow(() -> new ResourceNotFoundException("报名记录不存在：" + enrollmentId));
    }
}
