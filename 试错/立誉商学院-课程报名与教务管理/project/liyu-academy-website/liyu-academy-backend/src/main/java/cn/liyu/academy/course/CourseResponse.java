package cn.liyu.academy.course;

import java.math.BigDecimal;
import java.time.LocalDateTime;

public record CourseResponse(
        Long id,
        String slug,
        String title,
        String category,
        String summary,
        String description,
        String coverUrl,
        String defaultCity,
        String durationText,
        BigDecimal price,
        Course.Status status,
        boolean enrollmentEnabled,
        boolean homepageVisible,
        int homepageOrder,
        InstructorSummary mainInstructor,
        long version,
        LocalDateTime updatedAt) {

    public record InstructorSummary(
            Long id,
            String displayName,
            String specialty,
            String biography,
            String avatarUrl) {
    }

    static CourseResponse from(Course course) {
        var instructor = course.getMainInstructor();
        return new CourseResponse(
                course.getId(), course.getSlug(), course.getTitle(), course.getCategory(), course.getSummary(),
                course.getDescription(), course.getCoverUrl(), course.getDefaultCity(), course.getDurationText(),
                course.getPrice(), course.getStatus(), course.isEnrollmentEnabled(), course.isHomepageVisible(),
                course.getHomepageOrder(),
                instructor == null ? null : new InstructorSummary(instructor.getId(), instructor.getDisplayName(),
                        instructor.getSpecialty(), instructor.getBiography(), instructor.getAvatarUrl()),
                course.getVersion(), course.getUpdatedAt());
    }
}
