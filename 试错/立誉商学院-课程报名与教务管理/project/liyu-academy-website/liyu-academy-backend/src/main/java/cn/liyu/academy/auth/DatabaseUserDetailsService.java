package cn.liyu.academy.auth;

import java.util.List;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.userdetails.User;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional(readOnly = true)
public class DatabaseUserDetailsService implements UserDetailsService {

    private record Account(Long id, String username, String passwordHash, String status) {
    }

    private final JdbcClient jdbc;

    public DatabaseUserDetailsService(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    public UserDetails loadUserByUsername(String username) throws UsernameNotFoundException {
        var account = jdbc.sql("""
                select id, phone, password_hash, account_status
                from user_accounts
                where phone = :username
                """).param("username", username)
                .query((rs, rowNum) -> new Account(
                        rs.getLong("id"), rs.getString("phone"), rs.getString("password_hash"),
                        rs.getString("account_status")))
                .optional()
                .orElseThrow(() -> new UsernameNotFoundException("账号不存在"));

        List<String> roles = jdbc.sql("""
                select r.code
                from roles r
                join user_roles ur on ur.role_id = r.id
                where ur.user_id = :userId
                order by r.code
                """).param("userId", account.id()).query(String.class).list();

        return User.withUsername(account.username())
                .password(account.passwordHash())
                .roles(roles.toArray(String[]::new))
                .disabled(!"ACTIVE".equals(account.status()))
                .build();
    }
}
