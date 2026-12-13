package cn.liyu.academy.course;

import jakarta.validation.constraints.Min;

public record CourseHomepageRequest(
        boolean homepageVisible,
        @Min(value = 0, message = "首页排序不能小于0") int homepageOrder) {
}
