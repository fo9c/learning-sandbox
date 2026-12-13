ALTER TABLE student_profiles ADD COLUMN industry VARCHAR(100) NULL;
ALTER TABLE student_profiles ADD COLUMN service_status VARCHAR(30) NOT NULL DEFAULT 'NORMAL';
ALTER TABLE student_profiles ADD COLUMN admin_note VARCHAR(2000) NULL;

ALTER TABLE enrollments ADD COLUMN admin_note VARCHAR(2000) NULL;
ALTER TABLE enrollments ADD COLUMN contacted_at TIMESTAMP NULL;
ALTER TABLE enrollments ADD COLUMN confirmed_at TIMESTAMP NULL;

UPDATE enrollments
SET enrollment_status = 'PENDING_CONTACT'
WHERE enrollment_status = 'PENDING';

UPDATE student_profiles SET industry = '家居' WHERE id = 1;
UPDATE student_profiles SET industry = '服饰' WHERE id = 2;
UPDATE student_profiles SET industry = '日用百货' WHERE id = 3;
UPDATE student_profiles SET industry = '五金工具' WHERE id = 4;
UPDATE student_profiles SET industry = '纺织' WHERE id = 5;

CREATE INDEX idx_student_service_status ON student_profiles(service_status);
