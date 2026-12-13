package cn.liyu.academy.course;

import java.util.List;

import cn.liyu.academy.common.api.ConflictException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional(readOnly = true)
public class CourseOfferingService {

    private final CourseOfferingRepository repository;
    private final CourseService courseService;

    public CourseOfferingService(CourseOfferingRepository repository, CourseService courseService) {
        this.repository = repository;
        this.courseService = courseService;
    }

    public List<CourseOfferingResponse> list(Long courseId) {
        return repository.findByCourseIdOrderByStartAtAsc(courseId).stream()
                .map(CourseOfferingResponse::from)
                .toList();
    }

    public List<CourseOfferingResponse> listPublished(String slug) {
        var course = courseService.getPublishedEntity(slug);
        return repository.findByCourseIdOrderByStartAtAsc(course.getId()).stream()
                .filter(offering -> offering.getStatus() != CourseOffering.Status.CANCELLED)
                .map(CourseOfferingResponse::from)
                .toList();
    }

    @Transactional
    public CourseOfferingResponse create(Long courseId, CourseOfferingRequest request) {
        if (!request.endAt().isAfter(request.startAt())) {
            throw new ConflictException("班次结束时间必须晚于开始时间");
        }
        if (repository.existsByOfferingCode(request.offeringCode())) {
            throw new ConflictException("班次编码已存在：" + request.offeringCode());
        }
        var offering = new CourseOffering(courseService.getEntity(courseId), request.offeringCode(), request.title(),
                request.city(), request.venue(), request.startAt(), request.endAt(), request.enrollmentStartAt(),
                request.enrollmentEndAt(), request.capacity(), request.status());
        return CourseOfferingResponse.from(repository.save(offering));
    }
}
