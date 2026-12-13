package cn.liyu.academy;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

@SpringBootTest
@AutoConfigureMockMvc
class AcademyApplicationTests {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Test
    void publicPingIsAccessibleWithoutLogin() throws Exception {
        mockMvc.perform(get("/api/public/ping"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("ok"));
    }

    @Test
    void protectedEndpointRequiresAuthentication() throws Exception {
        mockMvc.perform(get("/api/secure/me"))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void jsonLoginCreatesReusableSession() throws Exception {
        var result = mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"username":"developer","password":"dev-only-change-me"}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.authenticated").value(true))
                .andExpect(jsonPath("$.username").value("developer"))
                .andReturn();

        var session = (MockHttpSession) result.getRequest().getSession(false);
        mockMvc.perform(get("/api/auth/session").session(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.username").value("developer"));
    }

    @Test
    @WithMockUser(roles = "DEVELOPER")
    void seededDashboardHasStableMetricShape() throws Exception {
        mockMvc.perform(get("/api/admin/dashboard"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.students").value(5))
                .andExpect(jsonPath("$.activeOfferings").value(5))
                .andExpect(jsonPath("$.pendingEnrollments").value(1))
                .andExpect(jsonPath("$.attendanceRate").value(100.0));
    }

    @Test
    @WithMockUser(roles = "STUDENT")
    void studentRoleCannotAccessAdminApi() throws Exception {
        mockMvc.perform(get("/api/admin/courses"))
                .andExpect(status().isForbidden());
    }

    @Test
    @Transactional
    @WithMockUser(roles = "DEVELOPER")
    void adminCanCreateInstructorAndPublishedCourseForPublicSite() throws Exception {
        var instructorResult = mockMvc.perform(post("/api/admin/instructors").with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "name":"陈晨",
                                  "displayName":"陈晨老师",
                                  "specialty":"组织管理与利润分配实战导师",
                                  "biography":"用于接口测试的讲师资料",
                                  "avatarUrl":"/assets/instructor.png"
                                }
                                """))
                .andExpect(status().isCreated())
                .andReturn();
        JsonNode instructor = objectMapper.readTree(instructorResult.getResponse().getContentAsString());

        var courseJson = """
                {
                  "slug":"profit-camp-test",
                  "title":"科学分钱实战营",
                  "category":"团队管理",
                  "summary":"把经营机制转化为团队动作",
                  "description":"课程详情原型",
                  "coverUrl":"/assets/course.png",
                  "defaultCity":"杭州",
                  "durationText":"4天3晚",
                  "price":15960,
                  "status":"PUBLISHED",
                  "enrollmentEnabled":true,
                  "homepageVisible":true,
                  "homepageOrder":1,
                  "mainInstructorId":%d
                }
                """.formatted(instructor.get("id").asLong());

        mockMvc.perform(post("/api/admin/courses").with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(courseJson))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.slug").value("profit-camp-test"));

        mockMvc.perform(get("/api/public/courses/profit-camp-test"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.title").value("科学分钱实战营"))
                .andExpect(jsonPath("$.mainInstructor.displayName").value("陈晨老师"))
                .andExpect(jsonPath("$.mainInstructor.biography").value("用于接口测试的讲师资料"));
    }

    @Test
    @Transactional
    @WithMockUser(roles = "DEVELOPER")
    void siteSettingCanBeUpdatedAndReadByPublicSite() throws Exception {
        mockMvc.perform(put("/api/admin/site-settings/home.hero.title").with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"value":"让每一次培训都转化为经营动作","valueType":"TEXT"}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.key").value("home.hero.title"));

        mockMvc.perform(get("/api/public/site-settings"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[?(@.key == 'home.hero.title')].value")
                        .value("让每一次培训都转化为经营动作"));
    }

    @Test
    void publicSettingsKeepThreeCustomerContactChannelsSeparate() throws Exception {
        mockMvc.perform(get("/api/public/site-settings"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[?(@.key == 'consulting.qr.value')]").isNotEmpty())
                .andExpect(jsonPath("$[?(@.key == 'enrollment.qr.value')]").isNotEmpty())
                .andExpect(jsonPath("$[?(@.key == 'student.qr.value')]").isNotEmpty());
    }

    @Test
    @Transactional
    @WithMockUser(roles = "DEVELOPER")
    void adminCanUpdateHomepageDisplayWithoutRewritingCourseContent() throws Exception {
        mockMvc.perform(patch("/api/admin/courses/5/homepage").with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"homepageVisible":true,"homepageOrder":2}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.homepageVisible").value(true))
                .andExpect(jsonPath("$.homepageOrder").value(2))
                .andExpect(jsonPath("$.title").value("供应链利润提升课"));
    }

    @Test
    void publicCourseCatalogAndOfferingsComeFromDatabase() throws Exception {
        mockMvc.perform(get("/api/public/courses"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(5))
                .andExpect(jsonPath("$[0].slug").value("profit-camp"));

        mockMvc.perform(get("/api/public/courses/profit-camp/offerings"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].offeringCode").value("PROFIT-HZ-281"));
    }

    @Test
    void databaseStudentCanLoginAndReadOwnLearningData() throws Exception {
        var result = mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"username":"13800132716","password":"demo1234"}
                                """))
                .andExpect(status().isOk())
                .andReturn();

        var session = (MockHttpSession) result.getRequest().getSession(false);
        mockMvc.perform(get("/api/student/courses").session(session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(3))
                .andExpect(jsonPath("$[0].title").isNotEmpty());
    }

    @Test
    @Transactional
    void registeredStudentCanSubmitEnrollmentApplicationWithoutPrematureOrder() throws Exception {
        var registration = mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "phone":"13900001234",
                                  "password":"demo-pass-1234",
                                  "name":"演示新学员",
                                  "companyName":"义乌演示企业",
                                  "industry":"电商",
                                  "jobTitle":"运营负责人"
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.authenticated").value(true))
                .andReturn();

        var session = (MockHttpSession) registration.getRequest().getSession(false);
        mockMvc.perform(post("/api/student/enrollments").session(session).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "courseSlug":"ai-visual",
                                  "learningGoal":"建立商品图工作流",
                                  "note":"本地服务联调测试"
                                }
                                """))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.courseTitle").value("AI商品视觉增长课"))
                .andExpect(jsonPath("$.enrollmentStatus").value("PENDING_CONTACT"))
                .andExpect(jsonPath("$.nextStep").isNotEmpty());
    }
}
