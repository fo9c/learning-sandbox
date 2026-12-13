package cn.liyu.academy.media;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.UUID;

import cn.liyu.academy.common.api.ResourceNotFoundException;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.Resource;
import org.springframework.core.io.UrlResource;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

@Service
public class LocalMediaService {

    public record StoredMedia(String url, String filename) {
    }

    public record MediaResource(Resource resource, MediaType contentType) {
    }

    private static final long MAX_IMAGE_SIZE = 5L * 1024 * 1024;
    private final Path instructorDirectory;

    public LocalMediaService(@Value("${academy.media.instructor-dir:./data/uploads/instructors}")
            String instructorDirectory) {
        this.instructorDirectory = Path.of(instructorDirectory).toAbsolutePath().normalize();
    }

    public StoredMedia storeInstructorPortrait(MultipartFile file) {
        if (file == null || file.isEmpty()) throw new IllegalArgumentException("请选择讲师形象照");
        if (file.getSize() > MAX_IMAGE_SIZE) throw new IllegalArgumentException("图片不能超过5MB");
        var extension = detectImageExtension(file);
        var filename = UUID.randomUUID().toString().replace("-", "") + extension;
        try {
            Files.createDirectories(instructorDirectory);
            file.transferTo(instructorDirectory.resolve(filename));
        } catch (IOException exception) {
            throw new IllegalStateException("讲师图片保存失败", exception);
        }
        return new StoredMedia("/api/public/media/instructors/" + filename, filename);
    }

    private String detectImageExtension(MultipartFile file) {
        try (var input = file.getInputStream()) {
            var header = input.readNBytes(12);
            if (header.length >= 8 && (header[0] & 0xff) == 0x89 && header[1] == 0x50
                    && header[2] == 0x4e && header[3] == 0x47) return ".png";
            if (header.length >= 3 && (header[0] & 0xff) == 0xff && (header[1] & 0xff) == 0xd8
                    && (header[2] & 0xff) == 0xff) return ".jpg";
            if (header.length >= 12 && header[0] == 0x52 && header[1] == 0x49
                    && header[2] == 0x46 && header[3] == 0x46
                    && header[8] == 0x57 && header[9] == 0x45
                    && header[10] == 0x42 && header[11] == 0x50) return ".webp";
        } catch (IOException exception) {
            throw new IllegalArgumentException("无法读取图片文件", exception);
        }
        throw new IllegalArgumentException("仅支持 JPG、PNG 或 WebP 图片");
    }

    public MediaResource instructorPortrait(String filename) {
        if (filename == null || !filename.matches("[a-f0-9]{32}\\.(jpg|png|webp)")) {
            throw new ResourceNotFoundException("图片不存在");
        }
        try {
            var target = instructorDirectory.resolve(filename).normalize();
            if (!target.startsWith(instructorDirectory) || !Files.isRegularFile(target)) {
                throw new ResourceNotFoundException("图片不存在");
            }
            var mediaType = switch (filename.substring(filename.lastIndexOf('.') + 1)) {
                case "png" -> MediaType.IMAGE_PNG;
                case "webp" -> MediaType.parseMediaType("image/webp");
                default -> MediaType.IMAGE_JPEG;
            };
            return new MediaResource(new UrlResource(target.toUri()), mediaType);
        } catch (IOException exception) {
            throw new ResourceNotFoundException("图片不存在");
        }
    }
}
