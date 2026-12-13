CREATE TABLE roles (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    code VARCHAR(50) NOT NULL UNIQUE,
    name VARCHAR(100) NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE user_accounts (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    phone VARCHAR(30) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    display_name VARCHAR(100) NOT NULL,
    account_status VARCHAR(30) NOT NULL,
    last_login_at TIMESTAMP NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE user_roles (
    user_id BIGINT NOT NULL,
    role_id BIGINT NOT NULL,
    PRIMARY KEY (user_id, role_id),
    CONSTRAINT fk_user_roles_user FOREIGN KEY (user_id) REFERENCES user_accounts(id),
    CONSTRAINT fk_user_roles_role FOREIGN KEY (role_id) REFERENCES roles(id)
);

CREATE TABLE student_profiles (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    account_id BIGINT NULL UNIQUE,
    name VARCHAR(100) NOT NULL,
    phone VARCHAR(30) NOT NULL,
    company_name VARCHAR(200) NULL,
    job_title VARCHAR(100) NULL,
    profile_status VARCHAR(30) NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_student_account FOREIGN KEY (account_id) REFERENCES user_accounts(id)
);

CREATE INDEX idx_student_name ON student_profiles(name);
CREATE INDEX idx_student_phone ON student_profiles(phone);
CREATE INDEX idx_student_company ON student_profiles(company_name);

CREATE TABLE instructors (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    display_name VARCHAR(100) NOT NULL,
    specialty VARCHAR(255) NULL,
    biography TEXT NULL,
    avatar_url VARCHAR(500) NULL,
    verification_status VARCHAR(30) NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE instructor_credentials (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    instructor_id BIGINT NOT NULL,
    credential_type VARCHAR(50) NOT NULL,
    title VARCHAR(200) NOT NULL,
    file_url VARCHAR(500) NULL,
    verification_status VARCHAR(30) NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_credential_instructor FOREIGN KEY (instructor_id) REFERENCES instructors(id)
);

CREATE TABLE courses (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    slug VARCHAR(100) NOT NULL UNIQUE,
    title VARCHAR(200) NOT NULL,
    category VARCHAR(100) NOT NULL,
    summary VARCHAR(500) NULL,
    description TEXT NULL,
    cover_url VARCHAR(500) NULL,
    default_city VARCHAR(100) NULL,
    duration_text VARCHAR(100) NULL,
    price DECIMAL(12, 2) NOT NULL,
    course_status VARCHAR(30) NOT NULL,
    enrollment_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    homepage_visible BOOLEAN NOT NULL DEFAULT FALSE,
    homepage_order INTEGER NOT NULL DEFAULT 0,
    main_instructor_id BIGINT NULL,
    version BIGINT NOT NULL DEFAULT 0,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_course_main_instructor FOREIGN KEY (main_instructor_id) REFERENCES instructors(id)
);

CREATE INDEX idx_course_status ON courses(course_status);
CREATE INDEX idx_course_category ON courses(category);
CREATE INDEX idx_course_city ON courses(default_city);
CREATE INDEX idx_course_homepage ON courses(homepage_visible, homepage_order);

CREATE TABLE course_assets (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    course_id BIGINT NOT NULL,
    asset_type VARCHAR(30) NOT NULL,
    title VARCHAR(200) NULL,
    file_url VARCHAR(500) NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    student_visible BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_asset_course FOREIGN KEY (course_id) REFERENCES courses(id)
);

CREATE INDEX idx_course_asset_sort ON course_assets(course_id, asset_type, sort_order);

CREATE TABLE course_offerings (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    course_id BIGINT NOT NULL,
    offering_code VARCHAR(100) NOT NULL UNIQUE,
    title VARCHAR(200) NOT NULL,
    city VARCHAR(100) NOT NULL,
    venue VARCHAR(255) NULL,
    start_at TIMESTAMP NOT NULL,
    end_at TIMESTAMP NOT NULL,
    enrollment_start_at TIMESTAMP NULL,
    enrollment_end_at TIMESTAMP NULL,
    capacity INTEGER NOT NULL,
    offering_status VARCHAR(30) NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_offering_course FOREIGN KEY (course_id) REFERENCES courses(id)
);

CREATE INDEX idx_offering_course ON course_offerings(course_id);
CREATE INDEX idx_offering_schedule ON course_offerings(start_at, offering_status);

CREATE TABLE lesson_sessions (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    offering_id BIGINT NOT NULL,
    instructor_id BIGINT NULL,
    title VARCHAR(200) NOT NULL,
    start_at TIMESTAMP NOT NULL,
    end_at TIMESTAMP NOT NULL,
    room VARCHAR(100) NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    session_status VARCHAR(30) NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_session_offering FOREIGN KEY (offering_id) REFERENCES course_offerings(id),
    CONSTRAINT fk_session_instructor FOREIGN KEY (instructor_id) REFERENCES instructors(id)
);

CREATE INDEX idx_session_offering ON lesson_sessions(offering_id, sort_order);

CREATE TABLE academy_orders (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    order_number VARCHAR(60) NOT NULL UNIQUE,
    purchaser_account_id BIGINT NULL,
    total_amount DECIMAL(12, 2) NOT NULL,
    order_status VARCHAR(30) NOT NULL,
    payment_status VARCHAR(30) NOT NULL,
    enrollment_note VARCHAR(1000) NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_order_purchaser FOREIGN KEY (purchaser_account_id) REFERENCES user_accounts(id)
);

CREATE TABLE enrollments (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    offering_id BIGINT NOT NULL,
    participant_student_id BIGINT NOT NULL,
    applicant_account_id BIGINT NULL,
    order_id BIGINT NULL,
    enrollment_status VARCHAR(30) NOT NULL,
    enrollment_source VARCHAR(30) NOT NULL,
    note VARCHAR(1000) NULL,
    enrolled_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uk_enrollment_participant_offering UNIQUE (offering_id, participant_student_id),
    CONSTRAINT fk_enrollment_offering FOREIGN KEY (offering_id) REFERENCES course_offerings(id),
    CONSTRAINT fk_enrollment_participant FOREIGN KEY (participant_student_id) REFERENCES student_profiles(id),
    CONSTRAINT fk_enrollment_applicant FOREIGN KEY (applicant_account_id) REFERENCES user_accounts(id),
    CONSTRAINT fk_enrollment_order FOREIGN KEY (order_id) REFERENCES academy_orders(id)
);

CREATE INDEX idx_enrollment_student ON enrollments(participant_student_id);
CREATE INDEX idx_enrollment_status ON enrollments(enrollment_status);

CREATE TABLE attendance_records (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    lesson_session_id BIGINT NOT NULL,
    enrollment_id BIGINT NOT NULL,
    attendance_status VARCHAR(30) NOT NULL,
    note VARCHAR(500) NULL,
    confirmed_by BIGINT NULL,
    confirmed_at TIMESTAMP NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uk_attendance_session_enrollment UNIQUE (lesson_session_id, enrollment_id),
    CONSTRAINT fk_attendance_session FOREIGN KEY (lesson_session_id) REFERENCES lesson_sessions(id),
    CONSTRAINT fk_attendance_enrollment FOREIGN KEY (enrollment_id) REFERENCES enrollments(id),
    CONSTRAINT fk_attendance_confirmer FOREIGN KEY (confirmed_by) REFERENCES user_accounts(id)
);

CREATE TABLE site_settings (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    setting_key VARCHAR(100) NOT NULL UNIQUE,
    setting_value TEXT NULL,
    value_type VARCHAR(30) NOT NULL,
    updated_by BIGINT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_setting_updater FOREIGN KEY (updated_by) REFERENCES user_accounts(id)
);

CREATE TABLE audit_logs (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    operator_account_id BIGINT NULL,
    module_name VARCHAR(80) NOT NULL,
    action_name VARCHAR(80) NOT NULL,
    target_type VARCHAR(80) NULL,
    target_id VARCHAR(100) NULL,
    detail_text TEXT NULL,
    ip_address VARCHAR(80) NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_audit_operator FOREIGN KEY (operator_account_id) REFERENCES user_accounts(id)
);

CREATE INDEX idx_audit_target ON audit_logs(target_type, target_id);
CREATE INDEX idx_audit_created ON audit_logs(created_at);
