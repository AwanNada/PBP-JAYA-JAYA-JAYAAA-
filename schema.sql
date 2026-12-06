-- Initial schema for the Student Achievement and Portfolio System.
-- Target: MySQL 8.4. Run once against an empty local database; this is not a migration.
-- DATETIME has no timezone, so this connection and the application pool must use UTC.
-- Application rules not enforceable by these SQL constraints:
-- - Only admins may review achievements; students may modify only their own records.
-- - Competition-level presence is required only for the competition category.
-- - Verification requires at least one active, successfully uploaded, validated evidence file.
-- - Inactive master data cannot be selected for new records.
-- - Generate each student_profiles.public_id as a UUID v4 with crypto.randomUUID().

CREATE DATABASE IF NOT EXISTS student_achievement_portfolio
    CHARACTER SET utf8mb4
    COLLATE utf8mb4_0900_ai_ci;

USE student_achievement_portfolio;

SET time_zone = '+00:00';

CREATE TABLE users (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT,
    email VARCHAR(254) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    role ENUM('admin', 'mahasiswa') NOT NULL DEFAULT 'mahasiswa',
    account_status ENUM('active', 'inactive') NOT NULL DEFAULT 'active',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uq_users_email (email)
) ENGINE=InnoDB;

CREATE TABLE study_programs (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT,
    name VARCHAR(120) NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uq_study_programs_name (name)
) ENGINE=InnoDB;

CREATE TABLE achievement_categories (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT,
    code VARCHAR(40) NOT NULL,
    name_id VARCHAR(100) NOT NULL,
    name_en VARCHAR(100) NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uq_achievement_categories_code (code)
) ENGINE=InnoDB;

CREATE TABLE competition_levels (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT,
    code VARCHAR(40) NOT NULL,
    name_id VARCHAR(100) NOT NULL,
    name_en VARCHAR(100) NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uq_competition_levels_code (code)
) ENGINE=InnoDB;

CREATE TABLE student_profiles (
    user_id INT UNSIGNED NOT NULL,
    public_id CHAR(36) NOT NULL,
    nim VARCHAR(20) NOT NULL,
    full_name VARCHAR(150) NOT NULL,
    study_program_id INT UNSIGNED NOT NULL,
    profile_photo_path VARCHAR(500) NULL
        COMMENT 'Optional local path; application validates JPEG/PNG and maximum 2 MiB',
    bio TEXT NULL,
    portfolio_is_public BOOLEAN NOT NULL DEFAULT FALSE,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id),
    UNIQUE KEY uq_student_profiles_public_id (public_id),
    UNIQUE KEY uq_student_profiles_nim (nim),
    KEY idx_student_profiles_program_name (study_program_id, full_name),
    CONSTRAINT fk_student_profiles_user
        FOREIGN KEY (user_id) REFERENCES users (id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT fk_student_profiles_program
        FOREIGN KEY (study_program_id) REFERENCES study_programs (id)
        ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB;

CREATE TABLE achievements (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT,
    student_user_id INT UNSIGNED NOT NULL,
    title VARCHAR(200) NOT NULL,
    description TEXT NULL,
    category_id INT UNSIGNED NOT NULL,
    competition_level_id INT UNSIGNED NULL,
    organizer VARCHAR(150) NOT NULL,
    achievement_year YEAR NOT NULL,
    event_date DATE NULL,
    rank_or_award VARCHAR(120) NULL,
    verification_status ENUM('pending', 'verified', 'rejected')
        NOT NULL DEFAULT 'pending',
    reviewed_by INT UNSIGNED NULL,
    reviewed_at DATETIME NULL,
    rejection_reason VARCHAR(500) NULL,
    is_public BOOLEAN NOT NULL DEFAULT FALSE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    KEY idx_achievements_owner_active_year
        (student_user_id, is_active, achievement_year),
    KEY idx_achievements_review_queue
        (verification_status, updated_at),
    KEY idx_achievements_category_year_visibility
        (category_id, achievement_year, verification_status, is_active, is_public),
    KEY idx_achievements_competition_level (competition_level_id),
    KEY idx_achievements_reviewed_by (reviewed_by),
    CONSTRAINT fk_achievements_student
        FOREIGN KEY (student_user_id) REFERENCES student_profiles (user_id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT fk_achievements_category
        FOREIGN KEY (category_id) REFERENCES achievement_categories (id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT fk_achievements_competition_level
        FOREIGN KEY (competition_level_id) REFERENCES competition_levels (id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT fk_achievements_reviewer
        FOREIGN KEY (reviewed_by) REFERENCES users (id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT chk_achievements_event_year
        CHECK (event_date IS NULL OR YEAR(event_date) = achievement_year),
    CONSTRAINT chk_achievements_review_metadata
        CHECK (
            (
                verification_status = 'pending'
                AND reviewed_by IS NULL
                AND reviewed_at IS NULL
                AND rejection_reason IS NULL
            )
            OR (
                verification_status = 'verified'
                AND reviewed_by IS NOT NULL
                AND reviewed_at IS NOT NULL
                AND rejection_reason IS NULL
            )
            OR (
                verification_status = 'rejected'
                AND reviewed_by IS NOT NULL
                AND reviewed_at IS NOT NULL
                AND rejection_reason IS NOT NULL
                AND CHAR_LENGTH(TRIM(rejection_reason)) > 0
            )
        )
) ENGINE=InnoDB;

CREATE TABLE achievement_documents (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT,
    achievement_id INT UNSIGNED NOT NULL,
    original_filename VARCHAR(255) NOT NULL,
    storage_path VARCHAR(500) NOT NULL,
    mime_type ENUM('application/pdf', 'image/jpeg', 'image/png') NOT NULL,
    file_size_bytes INT UNSIGNED NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uq_achievement_documents_storage_path (storage_path),
    KEY idx_achievement_documents_parent_active (achievement_id, is_active),
    CONSTRAINT fk_achievement_documents_achievement
        FOREIGN KEY (achievement_id) REFERENCES achievements (id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT chk_achievement_documents_size
        CHECK (file_size_bytes BETWEEN 1 AND 5242880)
) ENGINE=InnoDB;

CREATE TABLE organization_experiences (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT,
    student_user_id INT UNSIGNED NOT NULL,
    organization_name VARCHAR(150) NOT NULL,
    position VARCHAR(100) NOT NULL,
    description TEXT NULL,
    start_date DATE NOT NULL,
    end_date DATE NULL,
    is_public BOOLEAN NOT NULL DEFAULT FALSE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    KEY idx_organization_experiences_owner_visibility
        (student_user_id, is_active, is_public),
    CONSTRAINT fk_organization_experiences_student
        FOREIGN KEY (student_user_id) REFERENCES student_profiles (user_id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT chk_organization_experiences_dates
        CHECK (end_date IS NULL OR end_date >= start_date)
) ENGINE=InnoDB;

CREATE TABLE trainings (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT,
    student_user_id INT UNSIGNED NOT NULL,
    name VARCHAR(200) NOT NULL,
    organizer VARCHAR(150) NOT NULL,
    start_date DATE NOT NULL,
    end_date DATE NULL,
    description TEXT NULL,
    is_public BOOLEAN NOT NULL DEFAULT FALSE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    KEY idx_trainings_owner_visibility
        (student_user_id, is_active, is_public),
    CONSTRAINT fk_trainings_student
        FOREIGN KEY (student_user_id) REFERENCES student_profiles (user_id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT chk_trainings_dates
        CHECK (end_date IS NULL OR end_date >= start_date)
) ENGINE=InnoDB;

CREATE TABLE training_documents (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT,
    training_id INT UNSIGNED NOT NULL,
    original_filename VARCHAR(255) NOT NULL,
    storage_path VARCHAR(500) NOT NULL,
    mime_type ENUM('application/pdf', 'image/jpeg', 'image/png') NOT NULL,
    file_size_bytes INT UNSIGNED NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uq_training_documents_storage_path (storage_path),
    KEY idx_training_documents_parent_active (training_id, is_active),
    CONSTRAINT fk_training_documents_training
        FOREIGN KEY (training_id) REFERENCES trainings (id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT chk_training_documents_size
        CHECK (file_size_bytes BETWEEN 1 AND 5242880)
) ENGINE=InnoDB;

CREATE TABLE notifications (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT,
    achievement_id INT UNSIGNED NOT NULL,
    achievement_title_snapshot VARCHAR(200) NOT NULL,
    notification_type ENUM(
        'achievement_verified',
        'achievement_rejected'
    ) NOT NULL,
    read_at DATETIME NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    KEY idx_notifications_achievement_read_created
        (achievement_id, read_at, created_at),
    CONSTRAINT fk_notifications_achievement
        FOREIGN KEY (achievement_id) REFERENCES achievements (id)
        ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB;

INSERT INTO study_programs (name) VALUES
    ('Agribisnis'),
    ('Teknik Informatika'),
    ('Sistem Informasi'),
    ('Matematika'),
    ('Biologi'),
    ('Kimia'),
    ('Fisika'),
    ('Teknik Pertambangan');

INSERT INTO achievement_categories (code, name_id, name_en) VALUES
    ('academic', 'Akademik', 'Academic'),
    ('non_academic', 'Nonakademik', 'Non-academic'),
    ('research', 'Penelitian', 'Research'),
    ('competition', 'Kompetisi', 'Competition'),
    ('organization', 'Organisasi', 'Organization'),
    ('training', 'Pelatihan', 'Training'),
    ('community_service', 'Pengabdian Masyarakat', 'Community Service');

INSERT INTO competition_levels (code, name_id, name_en) VALUES
    ('campus', 'Internal Kampus', 'Campus'),
    ('regional', 'Regional', 'Regional'),
    ('national', 'Nasional', 'National'),
    ('international', 'Internasional', 'International');
