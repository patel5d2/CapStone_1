
package com.jonathansoriano.enterprisedevgroupproject.repository;

import com.jonathansoriano.enterprisedevgroupproject.domain.StudentRequest;
import com.jonathansoriano.enterprisedevgroupproject.domain.StudentSignupRequest;
import com.jonathansoriano.enterprisedevgroupproject.dto.StudentAccountDetailsDto;
import com.jonathansoriano.enterprisedevgroupproject.dto.StudentDto;
import com.jonathansoriano.enterprisedevgroupproject.dto.StudentUpdateDto;
import com.jonathansoriano.enterprisedevgroupproject.util.SqlUtils;

import lombok.extern.slf4j.Slf4j;

import org.apache.commons.lang3.StringUtils;
import org.springframework.dao.EmptyResultDataAccessException;
import org.springframework.jdbc.core.BeanPropertyRowMapper;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;

import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.stream.Collectors;

@Slf4j
@Repository
public class StudentRepository {

    public static final String SELECT_VERSION_UNIVERSITY_NAME = """
            SELECT
              s.id AS id,
              s.first_name AS firstName,
              s.last_name AS lastName,
              s.resident_city AS residentCity,
              s.resident_state AS residentState,
              u.name AS universityName,
              s.grade AS grade,
              s.major AS major,
              s.email AS email,
              s.social_media_link AS socialMediaLink,
              s.graduation_year AS graduationYear,
              s.bio AS bio,
              s.photo_url AS photoUrl
            FROM student s
            JOIN university u ON s.university_id = u.id
            WHERE 1 = 1
            """;

    public static final String SELECT_VERSION_UNIVERSITY_ID = """
            SELECT
              s.id AS id,
              s.first_name AS firstName,
              s.last_name AS lastName,
              s.resident_city AS residentCity,
              s.resident_state AS residentState,
              s.university_id AS universityId,
              s.grade AS grade,
              s.major AS major,
              s.email AS email,
              s.clerk_user_id AS clerkUserId,
              s.social_media_link AS socialMediaLink,
              s.graduation_year AS graduationYear,
              s.bio AS bio,
              s.photo_url AS photoUrl
            FROM student s
            WHERE 1 = 1
            """;

    public static final String AND_FIRSTNAME = "AND LOWER(s.first_name) LIKE :firstName";
    public static final String AND_LASTNAME = "AND LOWER(s.last_name) LIKE :lastName";
    public static final String AND_RESIDENT_CITY = "AND LOWER(s.resident_city) LIKE :residentCity";
    public static final String AND_RESIDENT_STATE = "AND s.resident_state = :residentState";
    public static final String AND_UNIVERSITY_NAME = "AND LOWER(u.name) LIKE :universityName";
    public static final String AND_GRADE = "AND s.grade = :grade";
    public static final String AND_MAJOR = "AND LOWER(s.major) LIKE :major";
    public static final String AND_EMAIL = "AND s.email = :email";
    public static final String AND_CLERK_USER_ID = "AND s.clerk_user_id = :clerkUserId";

    public static final String INSERT_NEW_STUDENT = """
            INSERT INTO student (
                first_name, last_name, resident_city, resident_state,
                university_id, grade, major, email, clerk_user_id,
                social_media_link, graduation_year, bio, photo_url
            )
            VALUES (
                :firstName, :lastName, :residentCity, :residentState,
                :universityId, :grade, :major, :email, :clerkUserId,
                :socialMediaLink, :graduationYear, :bio, :photoUrl
            )
            """;

    // clerk_user_id is intentionally excluded from profile updates.
    // Identity changes only through insert or the S1-04 webhook.
    public static final String UPDATE_STUDENT_INFO = """
            UPDATE student
            SET first_name = :firstName,
                last_name = :lastName,
                resident_city = :residentCity,
                resident_state = :residentState,
                university_id = :universityId,
                grade = :grade,
                major = :major,
                email = :email,
                social_media_link = :socialMediaLink,
                graduation_year = :graduationYear,
                bio = :bio,
                photo_url = :photoUrl
            WHERE id = :id
            """;

    private final NamedParameterJdbcTemplate jdbcTemplate;

    public StudentRepository(NamedParameterJdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    /**
     * Retrieves students matching the supplied search criteria.
     */
    public List<StudentDto> find(StudentRequest request) {
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue("firstName", "%" + StringUtils.lowerCase(request.getFirstName()) + "%")
                .addValue("lastName", "%" + StringUtils.lowerCase(request.getLastName()) + "%")
                .addValue("residentCity", "%" + StringUtils.lowerCase(request.getResidentCity()) + "%")
                .addValue("residentState", request.getResidentState())
                .addValue("universityName", "%" + StringUtils.lowerCase(request.getUniversityName()) + "%")
                .addValue("grade", request.getGrade())
                .addValue("major", "%" + StringUtils.lowerCase(request.getMajor()) + "%");

        StringBuilder sql = new StringBuilder(SELECT_VERSION_UNIVERSITY_NAME)
                .append(SqlUtils.andAddCondition(AND_FIRSTNAME, request.getFirstName()))
                .append(SqlUtils.andAddCondition(AND_LASTNAME, request.getLastName()))
                .append(SqlUtils.andAddCondition(AND_RESIDENT_CITY, request.getResidentCity()))
                .append(SqlUtils.andAddCondition(AND_RESIDENT_STATE, request.getResidentState()))
                .append(SqlUtils.andAddCondition(AND_UNIVERSITY_NAME, request.getUniversityName()))
                .append(SqlUtils.andAddCondition(AND_GRADE, request.getGrade()))
                .append(SqlUtils.andAddCondition(AND_MAJOR, request.getMajor()));

        return jdbcTemplate.query(
                sql.toString(),
                params,
                new BeanPropertyRowMapper<>(StudentDto.class, true)
        );
    }

    /**
     * Retrieves student account information by email.
     */
    public Optional<StudentAccountDetailsDto> findByEmail(String email) {
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue("email", email);

        StringBuilder sql = new StringBuilder(SELECT_VERSION_UNIVERSITY_NAME)
                .append(SqlUtils.andAddCondition(AND_EMAIL, email));

        try {
            StudentAccountDetailsDto student = jdbcTemplate.queryForObject(
                    sql.toString(),
                    params,
                    new BeanPropertyRowMapper<>(StudentAccountDetailsDto.class, true)
            );

            return Optional.ofNullable(student);
        } catch (EmptyResultDataAccessException ex) {
            return Optional.empty();
        }
    }

    /**
     * Finds a student by email.
     */
    public Optional<StudentUpdateDto> findStudentByEmail(String email) {
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue("email", email);

        StringBuilder sql = new StringBuilder(SELECT_VERSION_UNIVERSITY_ID)
                .append(SqlUtils.andAddCondition(AND_EMAIL, email));

        try {
            StudentUpdateDto student = jdbcTemplate.queryForObject(
                    sql.toString(),
                    params,
                    new BeanPropertyRowMapper<>(StudentUpdateDto.class, true)
            );

            return Optional.ofNullable(student);
        } catch (EmptyResultDataAccessException ex) {
            return Optional.empty();
        }
    }

    /**
     * Finds the student row bound to a Clerk subject.
     */
    public Optional<StudentUpdateDto> findStudentByClerkUserId(String clerkUserId) {
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue("clerkUserId", clerkUserId);

        StringBuilder sql = new StringBuilder(SELECT_VERSION_UNIVERSITY_ID)
                .append(SqlUtils.andAddCondition(AND_CLERK_USER_ID, clerkUserId));

        try {
            StudentUpdateDto student = jdbcTemplate.queryForObject(
                    sql.toString(),
                    params,
                    new BeanPropertyRowMapper<>(StudentUpdateDto.class, true)
            );

            return Optional.ofNullable(student);
        } catch (EmptyResultDataAccessException ex) {
            return Optional.empty();
        }
    }

    /**
     * Inserts a new student using the verified Clerk subject.
     */
    public int insertNewStudent(StudentSignupRequest student, String clerkUserId) {
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue("firstName", student.getFirstName())
                .addValue("lastName", student.getLastName())
                .addValue("residentCity", student.getResidentCity())
                .addValue("residentState", student.getResidentState())
                .addValue("universityId", student.getUniversityId())
                .addValue("grade", student.getGrade())
                .addValue("major", student.getMajor())
                .addValue("email", student.getEmail())
                .addValue("clerkUserId", clerkUserId)
                .addValue("socialMediaLink", student.getSocialMediaLink())
                .addValue("graduationYear", student.getGraduationYear())
                .addValue("bio", student.getBio())
                .addValue("photoUrl", student.getPhotoUrl());

        try {
            return jdbcTemplate.update(INSERT_NEW_STUDENT, params);
        } catch (Exception ex) {
            throw new RuntimeException(
                    "Student insertion failed due to a database error",
                    ex
            );
        }
    }

    /**
     * Updates an existing student's profile information.
     */
    public int updateStudent(StudentUpdateDto updatedStudent) {
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue("id", updatedStudent.getId())
                .addValue("firstName", updatedStudent.getFirstName())
                .addValue("lastName", updatedStudent.getLastName())
                .addValue("residentCity", updatedStudent.getResidentCity())
                .addValue("residentState", updatedStudent.getResidentState())
                .addValue("universityId", updatedStudent.getUniversityId())
                .addValue("grade", updatedStudent.getGrade())
                .addValue("major", updatedStudent.getMajor())
                .addValue("email", updatedStudent.getEmail())
                .addValue("socialMediaLink", updatedStudent.getSocialMediaLink())
                .addValue("graduationYear", updatedStudent.getGraduationYear())
                .addValue("bio", updatedStudent.getBio())
                .addValue("photoUrl", updatedStudent.getPhotoUrl());

        return jdbcTemplate.update(UPDATE_STUDENT_INFO, params);
    }

    /**
     * Batch-loads visible student photos using Clerk subjects.
     *
     * A missing privacy row means private, so the INNER JOIN intentionally
     * excludes students without a profile_privacy record.
     */
    public Map<String, StudentPhoto> findVisiblePhotosByClerkUserIds(
            Collection<String> clerkUserIds) {

        if (clerkUserIds == null || clerkUserIds.isEmpty()) {
            return Map.of();
        }

        String sql = """
            SELECT
                s.clerk_user_id,
                s.id,
                s.photo_url
            FROM student s
            INNER JOIN profile_privacy pp
                ON pp.student_id = s.id
            WHERE s.clerk_user_id IN (:clerkUserIds)
              AND pp.show_photo = TRUE
              AND s.photo_url IS NOT NULL
              AND TRIM(s.photo_url) <> ''
            """;

        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue("clerkUserIds", clerkUserIds);

        return jdbcTemplate.query(
                sql,
                params,
                (rs, rowNum) -> new StudentPhoto(
                        rs.getString("clerk_user_id"),
                        rs.getLong("id"),
                        rs.getString("photo_url")
                )
        ).stream().collect(Collectors.toMap(
                StudentPhoto::clerkUserId,
                photo -> photo
        ));
    }

    /**
     * Student photo information keyed by Clerk identity.
     */
    public record StudentPhoto(
            String clerkUserId,
            Long studentId,
            String photoUrl
    ) {}
}
