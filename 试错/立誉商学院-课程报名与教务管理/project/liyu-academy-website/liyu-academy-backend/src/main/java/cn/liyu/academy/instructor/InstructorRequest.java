package cn.liyu.academy.instructor;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record InstructorRequest(
        @NotBlank(message = "讲师姓名不能为空") @Size(max = 100) String name,
        @NotBlank(message = "公开称谓不能为空") @Size(max = 100) String displayName,
        @Size(max = 255) String specialty,
        String biography,
        @Size(max = 500) String avatarUrl) {
}
