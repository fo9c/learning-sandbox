package cn.liyu.academy.course;

import java.time.LocalDateTime;

public record CourseOfferingResponse(
        Long id,
        Long courseId,
        String courseTitle,
        String offeringCode,
        String title,
        String city,
        String venue,
        LocalDateTime startAt,
        LocalDateTime endAt,
        LocalDateTime enrollmentStartAt,
        LocalDateTime enrollmentEndAt,
        int capacity,
        CourseOffering.Status status) {

    static CourseOfferingResponse from(CourseOffering offering) {
        return new CourseOfferingResponse(
                offering.getId(), offering.getCourse().getId(), offering.getCourse().getTitle(),
                offering.getOfferingCode(), offering.getTitle(), offering.getCity(), offering.getVenue(),
                offering.getStartAt(), offering.getEndAt(), offering.getEnrollmentStartAt(),
                offering.getEnrollmentEndAt(), offering.getCapacity(), offering.getStatus());
    }
}
