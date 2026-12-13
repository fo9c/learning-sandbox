package cn.liyu.academy.instructor;

import java.util.List;

import cn.liyu.academy.common.api.ResourceNotFoundException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional(readOnly = true)
public class InstructorService {

    private final InstructorRepository repository;

    public InstructorService(InstructorRepository repository) {
        this.repository = repository;
    }

    public List<InstructorResponse> list() {
        return repository.findAllByOrderByUpdatedAtDesc().stream().map(InstructorResponse::from).toList();
    }

    @Transactional
    public InstructorResponse create(InstructorRequest request) {
        var instructor = new Instructor(request.name(), request.displayName(), request.specialty(),
                request.biography(), request.avatarUrl());
        return InstructorResponse.from(repository.save(instructor));
    }

    @Transactional
    public InstructorResponse update(Long id, InstructorRequest request) {
        var instructor = getEntity(id);
        instructor.update(request.name(), request.displayName(), request.specialty(), request.biography(),
                request.avatarUrl());
        return InstructorResponse.from(instructor);
    }

    public Instructor getEntity(Long id) {
        if (id == null) {
            return null;
        }
        return repository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("讲师不存在：" + id));
    }
}
