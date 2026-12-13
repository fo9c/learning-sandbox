package cn.liyu.academy.course;

import java.util.List;

import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;

public interface CourseOfferingRepository extends JpaRepository<CourseOffering, Long> {

    boolean existsByOfferingCode(String offeringCode);

    @EntityGraph(attributePaths = "course")
    List<CourseOffering> findByCourseIdOrderByStartAtAsc(Long courseId);
}
