package cn.liyu.academy.course;

import java.util.List;

import cn.liyu.academy.common.api.ConflictException;
import cn.liyu.academy.common.api.ResourceNotFoundException;
import cn.liyu.academy.instructor.InstructorService;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

@Service
@Transactional(readOnly = true)
public class CourseService {

    private final CourseRepository repository;
    private final InstructorService instructorService;

    public CourseService(CourseRepository repository, InstructorService instructorService) {
        this.repository = repository;
        this.instructorService = instructorService;
    }

    public List<CourseResponse> searchPublished(String keyword, String city, String category) {
        return repository.searchPublished(normalize(keyword), normalize(city), normalize(category)).stream()
                .map(CourseResponse::from)
                .toList();
    }

    public CourseResponse getPublished(String slug) {
        return CourseResponse.from(getPublishedEntity(slug));
    }

    Course getPublishedEntity(String slug) {
        return repository.findBySlugAndStatus(slug, Course.Status.PUBLISHED)
                .orElseThrow(() -> new ResourceNotFoundException("公开课程不存在：" + slug));
    }

    public List<CourseResponse> listAdmin() {
        return repository.findAllByOrderByUpdatedAtDesc().stream().map(CourseResponse::from).toList();
    }

    @Transactional
    public CourseResponse create(CourseRequest request) {
        ensureSlugAvailable(request.slug(), null);
        var course = new Course(request.slug(), request.title(), request.category(), request.summary(),
                request.description(), request.coverUrl(), request.defaultCity(), request.durationText(),
                request.price(), request.status(), request.enrollmentEnabled(), request.homepageVisible(),
                request.homepageOrder(), instructorService.getEntity(request.mainInstructorId()));
        return CourseResponse.from(repository.save(course));
    }

    @Transactional
    public CourseResponse update(Long id, CourseRequest request) {
        var course = getEntity(id);
        ensureSlugAvailable(request.slug(), id);
        course.update(request.slug(), request.title(), request.category(), request.summary(), request.description(),
                request.coverUrl(), request.defaultCity(), request.durationText(), request.price(), request.status(),
                request.enrollmentEnabled(), request.homepageVisible(), request.homepageOrder(),
                instructorService.getEntity(request.mainInstructorId()));
        return CourseResponse.from(course);
    }

    @Transactional
    public CourseResponse updateHomepage(Long id, CourseHomepageRequest request) {
        var course = getEntity(id);
        course.updateHomepage(request.homepageVisible(), request.homepageOrder());
        return CourseResponse.from(course);
    }

    Course getEntity(Long id) {
        return repository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("课程不存在：" + id));
    }

    private void ensureSlugAvailable(String slug, Long currentId) {
        var exists = currentId == null ? repository.existsBySlug(slug) : repository.existsBySlugAndIdNot(slug, currentId);
        if (exists) {
            throw new ConflictException("课程标识已存在：" + slug);
        }
    }

    private String normalize(String value) {
        return StringUtils.hasText(value) ? value.trim() : null;
    }
}
