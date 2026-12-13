package cn.liyu.academy.instructor;

import cn.liyu.academy.common.persistence.BaseEntity;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Table;

@Entity
@Table(name = "instructors")
public class Instructor extends BaseEntity {

    @Column(nullable = false, length = 100)
    private String name;

    @Column(name = "display_name", nullable = false, length = 100)
    private String displayName;

    @Column(length = 255)
    private String specialty;

    @Column(columnDefinition = "TEXT")
    private String biography;

    @Column(name = "avatar_url", length = 500)
    private String avatarUrl;

    // 兼容早期原型数据库中的必填列。讲师库只维护公开展示资料，
    // 后续接口和页面均不再暴露“身份认证”业务概念。
    @Column(name = "verification_status", nullable = false, length = 30)
    private String legacyVerificationStatus;

    protected Instructor() {
    }

    public Instructor(String name, String displayName, String specialty, String biography, String avatarUrl) {
        this.name = name;
        this.displayName = displayName;
        this.specialty = specialty;
        this.biography = biography;
        this.avatarUrl = avatarUrl;
        this.legacyVerificationStatus = "VERIFIED";
    }

    public void update(String name, String displayName, String specialty, String biography, String avatarUrl) {
        this.name = name;
        this.displayName = displayName;
        this.specialty = specialty;
        this.biography = biography;
        this.avatarUrl = avatarUrl;
    }

    public String getName() { return name; }
    public String getDisplayName() { return displayName; }
    public String getSpecialty() { return specialty; }
    public String getBiography() { return biography; }
    public String getAvatarUrl() { return avatarUrl; }
}
