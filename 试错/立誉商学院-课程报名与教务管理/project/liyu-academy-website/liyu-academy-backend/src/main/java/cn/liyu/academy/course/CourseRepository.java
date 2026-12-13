package cn.liyu.academy.course;

import java.util.List;
import java.util.Optional;

import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface CourseRepository extends JpaRepository<Course, Long> {

    boolean existsBySlug(String slug);

    boolean existsBySlugAndIdNot(String slug, Long id);

    @EntityGraph(attributePaths = "mainInstructor")
    Optional<Course> findBySlugAndStatus(String slug, Course.Status status);

    @EntityGraph(attributePaths = "mainInstructor")
    @Query("""
            select c from Course c
            where c.status = cn.liyu.academy.course.Course.Status.PUBLISHED
              and (:keyword is null or lower(c.title) like lower(concat('%', :keyword, '%'))
                   or lower(c.summary) like lower(concat('%', :keyword, '%')))
              and (:city is null or c.defaultCity = :city)
              and (:category is null or c.category = :category)
            order by c.homepageVisible desc, c.homepageOrder asc, c.updatedAt desc
            """)
    List<Course> searchPublished(@Param("keyword") String keyword, @Param("city") String city,
            @Param("category") String category);

    @EntityGraph(attributePaths = "mainInstructor")
    List<Course> findAllByOrderByUpdatedAtDesc();

    @Override
    @EntityGraph(attributePaths = "mainInstructor")
    Optional<Course> findById(Long id);
}
