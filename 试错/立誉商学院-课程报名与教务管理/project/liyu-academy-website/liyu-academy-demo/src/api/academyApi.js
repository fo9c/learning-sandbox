const API_PREFIX = import.meta.env.VITE_API_PREFIX || "/api";

export const apiEnabled =
  typeof window !== "undefined" && window.location.protocol !== "file:";

export class ApiError extends Error {
  constructor(message, status = 0, payload = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.payload = payload;
  }
}

async function request(path, options = {}) {
  if (!apiEnabled) throw new ApiError("离线演示版不连接本地服务");
  const { headers: requestHeaders = {}, ...requestOptions } = options;
  const response = await fetch(`${API_PREFIX}${path}`, {
    credentials: "include",
    ...requestOptions,
    headers: {
      Accept: "application/json",
      ...(options.body && !(options.body instanceof FormData)
        ? { "Content-Type": "application/json" }
        : {}),
      ...requestHeaders,
    },
  });
  const contentType = response.headers.get("content-type") || "";
  const payload = contentType.includes("application/json")
    ? await response.json()
    : null;
  if (!response.ok) {
    throw new ApiError(
      payload?.message || `请求失败（${response.status}）`,
      response.status,
      payload,
    );
  }
  return payload;
}

let csrfCache = null;

async function csrfHeaders() {
  if (!csrfCache) csrfCache = await request("/auth/csrf");
  return { [csrfCache.headerName]: csrfCache.token };
}

async function mutate(path, method, body) {
  try {
    return await request(path, {
      method,
      body: JSON.stringify(body),
      headers: await csrfHeaders(),
    });
  } catch (error) {
    if (error.status !== 403) throw error;
    csrfCache = null;
    return request(path, {
      method,
      body: JSON.stringify(body),
      headers: await csrfHeaders(),
    });
  }
}

async function upload(path, file) {
  const body = new FormData();
  body.append("file", file);
  try {
    return await request(path, {
      method: "POST",
      body,
      headers: await csrfHeaders(),
    });
  } catch (error) {
    if (error.status !== 403) throw error;
    csrfCache = null;
    return request(path, {
      method: "POST",
      body,
      headers: await csrfHeaders(),
    });
  }
}

export function settingsToMap(settings = []) {
  return Object.fromEntries(
    settings.map((item) => [item.key, item.value || ""]),
  );
}

export const academyApi = {
  ping: () => request("/public/ping"),
  publicCourses: (params = {}) => {
    const query = new URLSearchParams(
      Object.entries(params).filter(([, value]) => value),
    );
    return request(`/public/courses${query.size ? `?${query}` : ""}`);
  },
  publicCourse: (slug) =>
    request(`/public/courses/${encodeURIComponent(slug)}`),
  publicOfferings: (slug) =>
    request(`/public/courses/${encodeURIComponent(slug)}/offerings`),
  createEnrollment: (body) => mutate("/student/enrollments", "POST", body),
  register: (body) =>
    request("/auth/register", {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "Content-Type": "application/json" },
    }),
  login: (username, password) =>
    request("/auth/login", {
      method: "POST",
      body: JSON.stringify({ username, password }),
      headers: { "Content-Type": "application/json" },
    }),
  session: () => request("/auth/session"),
  logout: () => mutate("/auth/logout", "POST", {}),
  studentProfile: () => request("/student/profile"),
  updateStudentProfile: (body) => mutate("/student/profile", "PUT", body),
  studentCourses: () => request("/student/courses"),
  studentCourseSessions: (enrollmentId) =>
    request(`/student/courses/${enrollmentId}/sessions`),
  studentOrders: () => request("/student/orders"),
  adminDashboard: () => request("/admin/dashboard"),
  adminCourses: () => request("/admin/courses"),
  createCourse: (body) => mutate("/admin/courses", "POST", body),
  updateCourse: (id, body) => mutate(`/admin/courses/${id}`, "PUT", body),
  adminCourseOfferings: (id) => request(`/admin/courses/${id}/offerings`),
  createCourseOffering: (id, body) =>
    mutate(`/admin/courses/${id}/offerings`, "POST", body),
  updateCourseHomepage: (id, body) =>
    mutate(`/admin/courses/${id}/homepage`, "PATCH", body),
  adminInstructors: () => request("/admin/instructors"),
  createInstructor: (body) => mutate("/admin/instructors", "POST", body),
  updateInstructor: (id, body) =>
    mutate(`/admin/instructors/${id}`, "PUT", body),
  uploadInstructorPortrait: (file) =>
    upload("/admin/instructors/portrait", file),
  adminStudents: (params = {}) => {
    const query = new URLSearchParams(
      Object.entries(params).filter(([, value]) => value),
    );
    return request(`/admin/students${query.size ? `?${query}` : ""}`);
  },
  adminStudent: (id) => request(`/admin/students/${id}`),
  updateAdminStudent: (id, body) =>
    mutate(`/admin/students/${id}`, "PUT", body),
  updateEnrollmentStatus: (studentId, enrollmentId, body) =>
    mutate(
      `/admin/students/${studentId}/enrollments/${enrollmentId}`,
      "PATCH",
      body,
    ),
  attendanceOptions: () => request("/admin/attendance/options"),
  attendanceRoster: (sessionId) =>
    request(`/admin/attendance/sessions/${sessionId}`),
  updateAttendance: (sessionId, enrollmentId, body) =>
    mutate(
      `/admin/attendance/sessions/${sessionId}/enrollments/${enrollmentId}`,
      "PUT",
      body,
    ),
  publicSettings: () => request("/public/site-settings"),
  adminSettings: () => request("/admin/site-settings"),
  updateSetting: (key, value, valueType = "TEXT") =>
    mutate(`/admin/site-settings/${encodeURIComponent(key)}`, "PUT", {
      value,
      valueType,
    }),
};
