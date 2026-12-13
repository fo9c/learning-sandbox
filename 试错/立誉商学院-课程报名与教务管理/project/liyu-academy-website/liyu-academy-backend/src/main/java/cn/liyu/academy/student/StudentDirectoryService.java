package cn.liyu.academy.student;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.concurrent.ThreadLocalRandom;

import cn.liyu.academy.common.api.ResourceNotFoundException;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

@Service
@Transactional(readOnly = true)
public class StudentDirectoryService {

    public record StudentRow(Long id, String name, String phone, String companyName, String industry,
            String jobTitle, String profileStatus, String serviceStatus, long enrollmentCount,
            String currentCourses) {
    }

    public record StudentCourse(Long enrollmentId, String courseTitle, String offeringTitle, String city,
            LocalDateTime startAt, String enrollmentStatus, String applicantNote, String adminNote) {
    }

    public record StudentDetail(Long id, String name, String phone, String companyName, String industry,
            String jobTitle, String profileStatus, String serviceStatus, String adminNote,
            List<StudentCourse> courses) {
    }

    public record StudentUpdate(
            @NotBlank(message = "学员姓名不能为空") @Size(max = 100) String name,
            @Size(max = 200) String companyName,
            @Size(max = 100) String industry,
            @Size(max = 100) String jobTitle,
            @Pattern(regexp = "ACTIVE|INACTIVE", message = "资料状态不合法") String profileStatus,
            @Pattern(regexp = "NORMAL|FOLLOW_UP|EXCEPTION", message = "服务状态不合法") String serviceStatus,
            @Size(max = 2000) String adminNote) {
    }

    public record EnrollmentStatusUpdate(
            @Pattern(regexp = "PENDING_CONTACT|CONTACTED|CONFIRMED|REJECTED|CANCELLED|COMPLETED",
                    message = "报名状态不合法") String status,
            @Size(max = 2000) String adminNote) {
    }

    private final JdbcClient jdbc;

    public StudentDirectoryService(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    public List<StudentRow> search(String keyword, String profileStatus, String serviceStatus,
            String enrollmentStatus) {
        var normalized = StringUtils.hasText(keyword) ? "%" + keyword.trim().toLowerCase() + "%" : "%";
        var profile = StringUtils.hasText(profileStatus) ? profileStatus : "%";
        var service = StringUtils.hasText(serviceStatus) ? serviceStatus : "%";
        var enrollment = StringUtils.hasText(enrollmentStatus) ? enrollmentStatus : "%";
        return jdbc.sql("""
                select s.id, s.name, s.phone, s.company_name, s.industry, s.job_title,
                       s.profile_status, s.service_status,
                       count(distinct e.id) enrollment_count,
                       coalesce(max(c.title), '') current_courses
                from student_profiles s
                left join enrollments e on e.participant_student_id = s.id
                left join course_offerings o on o.id = e.offering_id
                left join courses c on c.id = o.course_id
                where (lower(s.name) like :keyword
                   or lower(s.phone) like :keyword
                   or lower(coalesce(s.company_name, '')) like :keyword)
                  and s.profile_status like :profileStatus
                  and s.service_status like :serviceStatus
                  and (:enrollmentStatus = '%' or exists (
                      select 1 from enrollments ef
                      where ef.participant_student_id = s.id and ef.enrollment_status like :enrollmentStatus))
                group by s.id, s.name, s.phone, s.company_name, s.industry, s.job_title,
                         s.profile_status, s.service_status, s.updated_at
                order by s.updated_at desc
                """).param("keyword", normalized).param("profileStatus", profile)
                .param("serviceStatus", service).param("enrollmentStatus", enrollment)
                .query((rs, rowNum) -> new StudentRow(rs.getLong("id"), rs.getString("name"),
                        rs.getString("phone"), rs.getString("company_name"), rs.getString("industry"),
                        rs.getString("job_title"), rs.getString("profile_status"),
                        rs.getString("service_status"), rs.getLong("enrollment_count"),
                        rs.getString("current_courses")))
                .list();
    }

    public StudentDetail detail(Long studentId) {
        var student = jdbc.sql("""
                select id, name, phone, company_name, industry, job_title, profile_status,
                       service_status, admin_note
                from student_profiles where id = :id
                """).param("id", studentId)
                .query((rs, rowNum) -> new StudentDetail(rs.getLong("id"), rs.getString("name"),
                        rs.getString("phone"), rs.getString("company_name"), rs.getString("industry"),
                        rs.getString("job_title"), rs.getString("profile_status"),
                        rs.getString("service_status"), rs.getString("admin_note"), List.of()))
                .optional().orElseThrow(() -> new ResourceNotFoundException("学员不存在：" + studentId));
        return new StudentDetail(student.id(), student.name(), student.phone(), student.companyName(),
                student.industry(), student.jobTitle(), student.profileStatus(), student.serviceStatus(),
                student.adminNote(), courses(studentId));
    }

    @Transactional
    public StudentDetail update(Long studentId, StudentUpdate request) {
        var updated = jdbc.sql("""
                update student_profiles
                set name = :name, company_name = :companyName, industry = :industry,
                    job_title = :jobTitle, profile_status = :profileStatus,
                    service_status = :serviceStatus, admin_note = :adminNote,
                    updated_at = CURRENT_TIMESTAMP
                where id = :id
                """).param("name", request.name().trim())
                .param("companyName", blankToNull(request.companyName()))
                .param("industry", blankToNull(request.industry()))
                .param("jobTitle", blankToNull(request.jobTitle()))
                .param("profileStatus", request.profileStatus())
                .param("serviceStatus", request.serviceStatus())
                .param("adminNote", blankToNull(request.adminNote()))
                .param("id", studentId).update();
        if (updated == 0) throw new ResourceNotFoundException("学员不存在：" + studentId);
        return detail(studentId);
    }

    @Transactional
    public StudentCourse updateEnrollment(Long studentId, Long enrollmentId, EnrollmentStatusUpdate request) {
        var current = courses(studentId).stream().filter(item -> item.enrollmentId().equals(enrollmentId))
                .findFirst().orElseThrow(() -> new ResourceNotFoundException("报名记录不存在"));
        if ("CONFIRMED".equals(request.status())) createOrderIfNeeded(enrollmentId);
        jdbc.sql("""
                update enrollments
                set enrollment_status = :status, admin_note = :adminNote,
                    contacted_at = case when :status in ('CONTACTED', 'CONFIRMED')
                        then coalesce(contacted_at, CURRENT_TIMESTAMP) else contacted_at end,
                    confirmed_at = case when :status = 'CONFIRMED' then CURRENT_TIMESTAMP else confirmed_at end,
                    updated_at = CURRENT_TIMESTAMP
                where id = :enrollmentId and participant_student_id = :studentId
                """).param("status", request.status()).param("adminNote", blankToNull(request.adminNote()))
                .param("enrollmentId", enrollmentId).param("studentId", studentId).update();
        return courses(studentId).stream().filter(item -> item.enrollmentId().equals(current.enrollmentId()))
                .findFirst().orElseThrow();
    }

    private List<StudentCourse> courses(Long studentId) {
        return jdbc.sql("""
                select e.id enrollment_id, c.title course_title, o.title offering_title, o.city,
                       o.start_at, e.enrollment_status, e.note applicant_note, e.admin_note
                from enrollments e
                join course_offerings o on o.id = e.offering_id
                join courses c on c.id = o.course_id
                where e.participant_student_id = :studentId
                order by o.start_at desc
                """).param("studentId", studentId)
                .query((rs, rowNum) -> new StudentCourse(rs.getLong("enrollment_id"),
                        rs.getString("course_title"), rs.getString("offering_title"), rs.getString("city"),
                        rs.getTimestamp("start_at").toLocalDateTime(), rs.getString("enrollment_status"),
                        rs.getString("applicant_note"), rs.getString("admin_note")))
                .list();
    }

    private void createOrderIfNeeded(Long enrollmentId) {
        var orderId = jdbc.sql("select order_id from enrollments where id = :id")
                .param("id", enrollmentId).query(Long.class).optional().orElse(null);
        if (orderId != null) return;
        var orderInfo = jdbc.sql("""
                select e.applicant_account_id, c.price
                from enrollments e
                join course_offerings o on o.id = e.offering_id
                join courses c on c.id = o.course_id
                where e.id = :id
                """).param("id", enrollmentId)
                .query((rs, rowNum) -> new Object[] {rs.getObject("applicant_account_id", Long.class),
                        rs.getBigDecimal("price")})
                .optional().orElseThrow(() -> new ResourceNotFoundException("报名记录不存在"));
        var orderNumber = "LY" + LocalDateTime.now().format(DateTimeFormatter.ofPattern("yyyyMMddHHmmss"))
                + ThreadLocalRandom.current().nextInt(100, 1000);
        jdbc.sql("""
                insert into academy_orders
                    (order_number, purchaser_account_id, total_amount, order_status, payment_status,
                     enrollment_note, created_at, updated_at)
                values (:orderNumber, :accountId, :amount, 'CONFIRMED', 'UNPAID',
                        '后台确认报名后生成', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                """).param("orderNumber", orderNumber).param("accountId", orderInfo[0])
                .param("amount", (BigDecimal) orderInfo[1]).update();
        var newOrderId = jdbc.sql("select id from academy_orders where order_number = :orderNumber")
                .param("orderNumber", orderNumber).query(Long.class).single();
        jdbc.sql("update enrollments set order_id = :orderId where id = :id")
                .param("orderId", newOrderId).param("id", enrollmentId).update();
    }

    private String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }
}
