package cn.liyu.academy.instructor;

import java.util.List;

import cn.liyu.academy.media.LocalMediaService;

import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.http.MediaType;

@RestController
@RequestMapping("/api/admin/instructors")
public class AdminInstructorController {

    private final InstructorService service;
    private final LocalMediaService mediaService;

    public AdminInstructorController(InstructorService service, LocalMediaService mediaService) {
        this.service = service;
        this.mediaService = mediaService;
    }

    @GetMapping
    List<InstructorResponse> list() {
        return service.list();
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    InstructorResponse create(@Valid @RequestBody InstructorRequest request) {
        return service.create(request);
    }

    @PutMapping("/{id}")
    InstructorResponse update(@PathVariable Long id, @Valid @RequestBody InstructorRequest request) {
        return service.update(id, request);
    }

    @PostMapping(value = "/portrait", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @ResponseStatus(HttpStatus.CREATED)
    LocalMediaService.StoredMedia uploadPortrait(@RequestPart("file") MultipartFile file) {
        return mediaService.storeInstructorPortrait(file);
    }
}
