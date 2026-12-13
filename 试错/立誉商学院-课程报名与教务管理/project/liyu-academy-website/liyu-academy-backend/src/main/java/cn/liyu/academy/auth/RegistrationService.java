package cn.liyu.academy.auth;

import java.util.Map;

import cn.liyu.academy.common.api.ConflictException;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class RegistrationService {

    public record RegistrationRequest(
            @NotBlank(message = "手机号不能为空")
            @Pattern(regexp = "^1\\d{10}$", message = "请输入11位手机号") String phone,
            @NotBlank(message = "密码不能为空")
            @Size(min = 8, max = 72, message = "密码需为8至72位") String password,
            @NotBlank(message = "姓名不能为空") @Size(max = 100) String name,
            @Size(max = 200) String companyName,
            @Size(max = 100) String industry,
            @Size(max = 100) String jobTitle) {
    }

    private final NamedParameterJdbcTemplate jdbc;
    private final PasswordEncoder passwordEncoder;

    public RegistrationService(NamedParameterJdbcTemplate jdbc, PasswordEncoder passwordEncoder) {
        this.jdbc = jdbc;
        this.passwordEncoder = passwordEncoder;
    }

    @Transactional
    public void register(RegistrationRequest request) {
        var exists = jdbc.queryForObject("select count(*) from user_accounts where phone = :phone",
                Map.of("phone", request.phone()), Long.class);
        if (exists != null && exists > 0) {
            throw new ConflictException("该手机号已注册，请直接登录");
        }

        var accountId = insertAndReturnId("""
                insert into user_accounts
                    (phone, password_hash, display_name, account_status, created_at, updated_at)
                values
                    (:phone, :passwordHash, :displayName, 'ACTIVE', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                """, new MapSqlParameterSource()
                .addValue("phone", request.phone())
                .addValue("passwordHash", passwordEncoder.encode(request.password()))
                .addValue("displayName", request.name()));

        jdbc.update("""
                insert into user_roles (user_id, role_id)
                select :accountId, id from roles where code = 'STUDENT'
                """, Map.of("accountId", accountId));

        var existingStudent = jdbc.query("""
                select id from student_profiles
                where phone = :phone and account_id is null
                order by id
                """, Map.of("phone", request.phone()), (rs, rowNum) -> rs.getLong("id"))
                .stream().findFirst();
        if (existingStudent.isPresent()) {
            jdbc.update("""
                    update student_profiles
                    set account_id = :accountId, name = :name, company_name = :companyName,
                        industry = :industry, job_title = :jobTitle, profile_status = 'ACTIVE',
                        updated_at = CURRENT_TIMESTAMP
                    where id = :id
                    """, new MapSqlParameterSource()
                    .addValue("accountId", accountId)
                    .addValue("name", request.name())
                    .addValue("companyName", request.companyName())
                    .addValue("industry", request.industry())
                    .addValue("jobTitle", request.jobTitle())
                    .addValue("id", existingStudent.get()));
        } else {
            insertAndReturnId("""
                    insert into student_profiles
                        (account_id, name, phone, company_name, industry, job_title,
                         profile_status, service_status, created_at, updated_at)
                    values
                        (:accountId, :name, :phone, :companyName, :industry, :jobTitle,
                         'ACTIVE', 'NORMAL', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                    """, new MapSqlParameterSource()
                    .addValue("accountId", accountId)
                    .addValue("name", request.name())
                    .addValue("phone", request.phone())
                    .addValue("companyName", request.companyName())
                    .addValue("industry", request.industry())
                    .addValue("jobTitle", request.jobTitle()));
        }
    }

    private Long insertAndReturnId(String sql, MapSqlParameterSource parameters) {
        var keyHolder = new GeneratedKeyHolder();
        jdbc.update(sql, parameters, keyHolder, new String[] {"id"});
        var key = keyHolder.getKey();
        if (key == null) {
            throw new IllegalStateException("数据库未返回新记录编号");
        }
        return key.longValue();
    }
}
