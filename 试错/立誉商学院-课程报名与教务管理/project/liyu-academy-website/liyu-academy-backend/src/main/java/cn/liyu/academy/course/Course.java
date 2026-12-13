package cn.liyu.academy.course;

import java.math.BigDecimal;

import cn.liyu.academy.common.persistence.BaseEntity;
import cn.liyu.academy.instructor.Instructor;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.FetchType;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;
import jakarta.persistence.Version;

@Entity
@Table(name = "courses")
public class Course extends BaseEntity {

    public enum Status {
        DRAFT, PUBLISHED, ARCHIVED
    }

    @Column(nullable = false, unique = true, length = 100)
    private String slug;

    @Column(nullable = false, length = 200)
    private String title;

    @Column(nullable = false, length = 100)
    private String category;

    @Column(length = 500)
    private String summary;

    @Column(columnDefinition = "TEXT")
    private String description;

    @Column(name = "cover_url", length = 500)
    private String coverUrl;

    @Column(name = "default_city", length = 100)
    private String defaultCity;

    @Column(name = "duration_text", length = 100)
    private String durationText;

    @Column(nullable = false, precision = 12, scale = 2)
    private BigDecimal price;

    @Enumerated(EnumType.STRING)
    @Column(name = "course_status", nullable = false, length = 30)
    private Status status;

    @Column(name = "enrollment_enabled", nullable = false)
    private boolean enrollmentEnabled;

    @Column(name = "homepage_visible", nullable = false)
    private boolean homepageVisible;

    @Column(name = "homepage_order", nullable = false)
    private int homepageOrder;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "main_instructor_id")
    private Instructor mainInstructor;

    @Version
    @Column(nullable = false)
    private long version;

    protected Course() {
    }

    public Course(String slug, String title, String category, String summary, String description,
            String coverUrl, String defaultCity, String durationText, BigDecimal price, Status status,
            boolean enrollmentEnabled, boolean homepageVisible, int homepageOrder, Instructor mainInstructor) {
        update(slug, title, category, summary, description, coverUrl, defaultCity, durationText, price,
                status, enrollmentEnabled, homepageVisible, homepageOrder, mainInstructor);
    }

    public void update(String slug, String title, String category, String summary, String description,
            String coverUrl, String defaultCity, String durationText, BigDecimal price, Status status,
            boolean enrollmentEnabled, boolean homepageVisible, int homepageOrder, Instructor mainInstructor) {
        this.slug = slug;
        this.title = title;
        this.category = category;
        this.summary = summary;
        this.description = description;
        this.coverUrl = coverUrl;
        this.defaultCity = defaultCity;
        this.durationText = durationText;
        this.price = price;
        this.status = status;
        this.enrollmentEnabled = enrollmentEnabled;
        this.homepageVisible = homepageVisible;
        this.homepageOrder = homepageOrder;
        this.mainInstructor = mainInstructor;
    }

    public void updateHomepage(boolean homepageVisible, int homepageOrder) {
        this.homepageVisible = homepageVisible;
        this.homepageOrder = homepageOrder;
    }

    public String getSlug() { return slug; }
    public String getTitle() { return title; }
    public String getCategory() { return category; }
    public String getSummary() { return summary; }
    public String getDescription() { return description; }
    public String getCoverUrl() { return coverUrl; }
    public String getDefaultCity() { return defaultCity; }
    public String getDurationText() { return durationText; }
    public BigDecimal getPrice() { return price; }
    public Status getStatus() { return status; }
    public boolean isEnrollmentEnabled() { return enrollmentEnabled; }
    public boolean isHomepageVisible() { return homepageVisible; }
    public int getHomepageOrder() { return homepageOrder; }
    public Instructor getMainInstructor() { return mainInstructor; }
    public long getVersion() { return version; }
}
