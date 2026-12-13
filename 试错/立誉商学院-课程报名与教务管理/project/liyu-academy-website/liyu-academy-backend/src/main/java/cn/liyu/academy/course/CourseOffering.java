package cn.liyu.academy.course;

import java.time.LocalDateTime;

import cn.liyu.academy.common.persistence.BaseEntity;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.FetchType;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;

@Entity
@Table(name = "course_offerings")
public class CourseOffering extends BaseEntity {

    public enum Status {
        DRAFT, ENROLLING, SCHEDULED, IN_PROGRESS, COMPLETED, CANCELLED
    }

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "course_id", nullable = false)
    private Course course;

    @Column(name = "offering_code", nullable = false, unique = true, length = 100)
    private String offeringCode;

    @Column(nullable = false, length = 200)
    private String title;

    @Column(nullable = false, length = 100)
    private String city;

    @Column(length = 255)
    private String venue;

    @Column(name = "start_at", nullable = false)
    private LocalDateTime startAt;

    @Column(name = "end_at", nullable = false)
    private LocalDateTime endAt;

    @Column(name = "enrollment_start_at")
    private LocalDateTime enrollmentStartAt;

    @Column(name = "enrollment_end_at")
    private LocalDateTime enrollmentEndAt;

    @Column(nullable = false)
    private int capacity;

    @Enumerated(EnumType.STRING)
    @Column(name = "offering_status", nullable = false, length = 30)
    private Status status;

    protected CourseOffering() {
    }

    public CourseOffering(Course course, String offeringCode, String title, String city, String venue,
            LocalDateTime startAt, LocalDateTime endAt, LocalDateTime enrollmentStartAt,
            LocalDateTime enrollmentEndAt, int capacity, Status status) {
        this.course = course;
        this.offeringCode = offeringCode;
        this.title = title;
        this.city = city;
        this.venue = venue;
        this.startAt = startAt;
        this.endAt = endAt;
        this.enrollmentStartAt = enrollmentStartAt;
        this.enrollmentEndAt = enrollmentEndAt;
        this.capacity = capacity;
        this.status = status;
    }

    public Course getCourse() { return course; }
    public String getOfferingCode() { return offeringCode; }
    public String getTitle() { return title; }
    public String getCity() { return city; }
    public String getVenue() { return venue; }
    public LocalDateTime getStartAt() { return startAt; }
    public LocalDateTime getEndAt() { return endAt; }
    public LocalDateTime getEnrollmentStartAt() { return enrollmentStartAt; }
    public LocalDateTime getEnrollmentEndAt() { return enrollmentEndAt; }
    public int getCapacity() { return capacity; }
    public Status getStatus() { return status; }
}
