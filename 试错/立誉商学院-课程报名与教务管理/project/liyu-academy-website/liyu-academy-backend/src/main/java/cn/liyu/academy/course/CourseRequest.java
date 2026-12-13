package cn.liyu.academy.course;

import java.math.BigDecimal;

import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.PositiveOrZero;
import jakarta.validation.constraints.Size;

public record CourseRequest(
        @NotBlank(message = "课程标识不能为空")
        @Pattern(regexp = "^[a-z0-9]+(?:-[a-z0-9]+)*$", message = "课程标识只能使用小写字母、数字和连字符")
        @Size(max = 100) String slug,
        @NotBlank(message = "课程名称不能为空") @Size(max = 200) String title,
        @NotBlank(message = "课程分类不能为空") @Size(max = 100) String category,
        @Size(max = 500) String summary,
        String description,
        @Size(max = 500) String coverUrl,
        @Size(max = 100) String defaultCity,
        @Size(max = 100) String durationText,
        @NotNull(message = "课程价格不能为空") @PositiveOrZero(message = "课程价格不能为负数") BigDecimal price,
        @NotNull(message = "课程状态不能为空") Course.Status status,
        boolean enrollmentEnabled,
        boolean homepageVisible,
        @Min(value = 0, message = "首页排序不能小于0") int homepageOrder,
        Long mainInstructorId) {
}
