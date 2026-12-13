import { useCallback, useEffect, useState } from "react";
import {
  academyApi,
  apiEnabled,
  ApiError,
  settingsToMap,
} from "../api/academyApi.js";
import { courseFromApi, studentCourseFromApi } from "../api/courseAdapter.js";
import { demoCourses, enrolledCourses } from "../data.js";

export const defaultSiteSettings = {
  "home.hero.title": "让每一次培训都转化为经营动作",
  "home.hero.description":
    "公开课、顾问咨询与学员进度集中管理，为1688商家提供一站式学习服务。",
  "consulting.qr.url": "/assets/wechat-service-qr-demo.png",
  "consulting.qr.title": "扫码联系企业顾问",
  "consulting.qr.description":
    "工作时间内由顾问一对一回复，请说明企业阶段与当前经营问题。",
  "consulting.qr.value": "weixin://liyu-enterprise-advisor",
  "enrollment.qr.title": "扫码提交课程报名",
  "enrollment.qr.description":
    "扫码后填写企业、联系人和上课人信息，课程会自动带入报名表。",
  "enrollment.qr.value": "https://liyu1688.cn/academy/enroll/{slug}",
  "enrollment.qr.imageUrl": "",
  "student.qr.title": "扫码联系学员服务",
  "student.qr.description":
    "仅处理已报名学员的开课地点、请假、补课、资料和发票问题。",
  "student.qr.value": "weixin://liyu-student-service",
  "student.qr.imageUrl": "",
};

export function useBackendStatus() {
  const [state, setState] = useState({ online: false, checked: !apiEnabled });
  useEffect(() => {
    if (!apiEnabled) return undefined;
    let active = true;
    academyApi
      .ping()
      .then(() => active && setState({ online: true, checked: true }))
      .catch(() => active && setState({ online: false, checked: true }));
    return () => {
      active = false;
    };
  }, []);
  return state;
}

function useRemote(
  loader,
  offlineFallback,
  dependencies = [],
  onlineEmpty = null,
) {
  const initialData = apiEnabled ? onlineEmpty : offlineFallback;
  const [data, setData] = useState(initialData);
  const [loading, setLoading] = useState(apiEnabled);
  const [error, setError] = useState(null);
  const reload = useCallback(async () => {
    if (!apiEnabled) return offlineFallback;
    setLoading(true);
    setError(null);
    try {
      const next = await loader();
      setData(next);
      return next;
    } catch (nextError) {
      setError(nextError);
      setData(onlineEmpty);
      if (nextError.status === 401 || nextError.status === 403) {
        window.dispatchEvent(new CustomEvent("liyu-session-expired"));
      }
      return onlineEmpty;
    } finally {
      setLoading(false);
    }
  }, dependencies);
  useEffect(() => {
    reload();
  }, [reload]);
  return {
    data,
    loading,
    error,
    reload,
    source: !apiEnabled ? "offline" : error ? "error" : "database",
  };
}

export function usePublicCourses() {
  return useRemote(
    async () => (await academyApi.publicCourses()).map(courseFromApi),
    demoCourses,
    [],
    [],
  );
}

export function useSiteSettings() {
  return useRemote(
    async () => ({
      ...defaultSiteSettings,
      ...settingsToMap(await academyApi.publicSettings()),
    }),
    defaultSiteSettings,
    [],
    {},
  );
}

export function usePublicCourse(slug, adminPreview = false) {
  const fallback = demoCourses.find((course) => course.id === slug) || null;
  return useRemote(
    async () => {
      if (!adminPreview) {
        return courseFromApi(await academyApi.publicCourse(slug));
      }
      const course = (await academyApi.adminCourses()).find(
        (item) => item.slug === slug,
      );
      if (!course) throw new ApiError(`课程不存在：${slug}`, 404);
      return courseFromApi(course);
    },
    fallback,
    [slug, adminPreview],
    null,
  );
}

export function useStudentCourses() {
  return useRemote(
    async () => (await academyApi.studentCourses()).map(studentCourseFromApi),
    enrolledCourses,
    [],
    [],
  );
}

export function useStudentProfile() {
  return useRemote(
    () => academyApi.studentProfile(),
    {
      name: "王珺",
      phone: "13800132716",
      companyName: "义乌墨禾家居",
      industry: "家居",
      jobTitle: "总经理",
    },
    [],
    null,
  );
}

export function useStudentOrders() {
  return useRemote(() => academyApi.studentOrders(), [], [], []);
}

export function useAdminDashboard() {
  return useRemote(
    () => academyApi.adminDashboard(),
    {
      students: 286,
      activeOfferings: 6,
      pendingEnrollments: 17,
      attendanceRate: 91.6,
    },
    [],
    null,
  );
}

export function useAdminCourses() {
  return useRemote(
    async () => (await academyApi.adminCourses()).map(courseFromApi),
    demoCourses,
    [],
    [],
  );
}

export function useAdminStudents(filters = {}) {
  const key = JSON.stringify(filters);
  return useRemote(() => academyApi.adminStudents(filters), [], [key], []);
}

export function useAdminCourseOfferings(courseId) {
  return useRemote(
    () => (courseId ? academyApi.adminCourseOfferings(courseId) : []),
    [],
    [courseId],
    [],
  );
}

export function useAttendanceOptions() {
  return useRemote(() => academyApi.attendanceOptions(), [], [], []);
}

export function useAdminInstructors() {
  return useRemote(() => academyApi.adminInstructors(), [], [], []);
}

export function useAdminSettings() {
  return useRemote(
    async () => ({
      ...defaultSiteSettings,
      ...settingsToMap(await academyApi.adminSettings()),
    }),
    defaultSiteSettings,
    [],
    {},
  );
}
