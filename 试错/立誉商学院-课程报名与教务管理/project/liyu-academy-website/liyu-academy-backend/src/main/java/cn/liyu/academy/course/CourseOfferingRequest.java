package cn.liyu.academy.course;

import java.time.LocalDateTime;

import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

public record CourseOfferingRequest(
        @NotBlank(message = "班次编码不能为空") @Size(max = 100) String offeringCode,
        @NotBlank(message = "班次名称不能为空") @Size(max = 200) String title,
        @NotBlank(message = "开课城市不能为空") @Size(max = 100) String city,
        @Size(max = 255) String venue,
        @NotNull(message = "开始时间不能为空") LocalDateTime startAt,
        @NotNull(message = "结束时间不能为空") LocalDateTime endAt,
        LocalDateTime enrollmentStartAt,
        LocalDateTime enrollmentEndAt,
        @Min(value = 1, message = "班次容量必须大于0") int capacity,
        @NotNull(message = "班次状态不能为空") CourseOffering.Status status) {
}
