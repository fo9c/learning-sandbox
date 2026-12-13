package cn.liyu.academy.instructor;

import java.time.LocalDateTime;

public record InstructorResponse(
        Long id,
        String name,
        String displayName,
        String specialty,
        String biography,
        String avatarUrl,
        LocalDateTime updatedAt) {

    static InstructorResponse from(Instructor instructor) {
        return new InstructorResponse(
                instructor.getId(),
                instructor.getName(),
                instructor.getDisplayName(),
                instructor.getSpecialty(),
                instructor.getBiography(),
                instructor.getAvatarUrl(),
                instructor.getUpdatedAt());
    }
}
