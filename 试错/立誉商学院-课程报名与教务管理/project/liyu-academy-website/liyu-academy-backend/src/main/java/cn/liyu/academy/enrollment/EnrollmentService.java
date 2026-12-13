package cn.liyu.academy.enrollment;

import java.math.BigDecimal;
import java.util.Map;

import cn.liyu.academy.common.api.ConflictException;
import cn.liyu.academy.common.api.ResourceNotFoundException;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class EnrollmentService {

    public record EnrollmentRequest(
            @NotBlank(message = "课程标识不能为空") String courseSlug,
            Long offeringId,
            @Size(max = 1000) String learningGoal,
            @Size(max = 1000) String note) {
    }

    public record EnrollmentResponse(
            Long enrollmentId,
            Long studentId,
            Long offeringId,
            String courseTitle,
            String offeringTitle,
            BigDecimal amount,
            String enrollmentStatus,
            String nextStep) {
    }

    private record Offering(Long id, String courseTitle, String offeringTitle, BigDecimal price) {
    }

    private record Applicant(Long accountId, Long studentId) {
    }

    private final NamedParameterJdbcTemplate jdbc;

    public EnrollmentService(NamedParameterJdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @Transactional
    public EnrollmentResponse create(String loginName, EnrollmentRequest request) {
        var applicant = findApplicant(loginName);
        var offering = findOffering(request.courseSlug(), request.offeringId());
        var duplicate = jdbc.query("""
                select id from enrollments
                where offering_id = :offeringId and participant_student_id = :studentId
                """, Map.of("offeringId", offering.id(), "studentId", applicant.studentId()),
                (rs, rowNum) -> rs.getLong("id"));
        if (!duplicate.isEmpty()) {
            throw new ConflictException("你已提交该班次的报名申请，请到学习中心查看进度");
        }

        var enrollmentId = insertAndReturnId("""
                insert into enrollments
                    (offering_id, participant_student_id, applicant_account_id, order_id,
                     enrollment_status, enrollment_source, note, enrolled_at, created_at, updated_at)
                values
                    (:offeringId, :studentId, :accountId, NULL,
                     'PENDING_CONTACT', 'WEB', :note, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                """, new MapSqlParameterSource()
                .addValue("offeringId", offering.id())
                .addValue("studentId", applicant.studentId())
                .addValue("accountId", applicant.accountId())
                .addValue("note", joinNotes(request.learningGoal(), request.note())));

        return new EnrollmentResponse(enrollmentId, applicant.studentId(), offering.id(), offering.courseTitle(),
                offering.offeringTitle(), offering.price(), "PENDING_CONTACT",
                "报名顾问将在工作时间内与你联系，确认需求和名额后再完成正式录入");
    }

    private Applicant findApplicant(String loginName) {
        return jdbc.query("""
                select u.id account_id, s.id student_id
                from user_accounts u
                join student_profiles s on s.account_id = u.id
                where u.phone = :loginName and u.account_status = 'ACTIVE'
                """, Map.of("loginName", loginName), (rs, rowNum) ->
                        new Applicant(rs.getLong("account_id"), rs.getLong("student_id")))
                .stream().findFirst()
                .orElseThrow(() -> new ResourceNotFoundException("当前账号尚未建立学员资料"));
    }

    private Offering findOffering(String slug, Long requestedOfferingId) {
        var parameters = new MapSqlParameterSource().addValue("slug", slug);
        var offeringFilter = "";
        if (requestedOfferingId != null) {
            offeringFilter = " and o.id = :offeringId";
            parameters.addValue("offeringId", requestedOfferingId);
        }
        return jdbc.query("""
                select o.id, c.title course_title, o.title offering_title, c.price
                from courses c
                join course_offerings o on o.course_id = c.id
                where c.slug = :slug
                  and c.course_status = 'PUBLISHED'
                  and c.enrollment_enabled = true
                  and o.offering_status in ('ENROLLING', 'SCHEDULED')
                """ + offeringFilter + " order by o.start_at", parameters,
                (rs, rowNum) -> new Offering(rs.getLong("id"), rs.getString("course_title"),
                        rs.getString("offering_title"), rs.getBigDecimal("price")))
                .stream().findFirst()
                .orElseThrow(() -> new ResourceNotFoundException("未找到可报名班次"));
    }

    private String joinNotes(String learningGoal, String note) {
        var goal = learningGoal == null ? "" : learningGoal.trim();
        var extra = note == null ? "" : note.trim();
        if (goal.isEmpty()) return extra.isEmpty() ? null : extra;
        if (extra.isEmpty()) return "学习目标：" + goal;
        return "学习目标：" + goal + "\n补充说明：" + extra;
    }

    private Long insertAndReturnId(String sql, MapSqlParameterSource parameters) {
        var keyHolder = new GeneratedKeyHolder();
        jdbc.update(sql, parameters, keyHolder, new String[] {"id"});
        var key = keyHolder.getKey();
        if (key == null) throw new IllegalStateException("数据库未返回新记录编号");
        return key.longValue();
    }
}
