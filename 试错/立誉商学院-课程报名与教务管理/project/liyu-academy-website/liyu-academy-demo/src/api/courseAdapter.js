export function courseFromApi(course) {
  return {
    databaseId: course.id,
    id: course.slug,
    title: course.title,
    category: course.category,
    summary: course.summary || "",
    audience: course.description || "",
    image: course.coverUrl || "/assets/academy-hero.png",
    city: course.defaultCity || "待定",
    duration: course.durationText || "待定",
    date: "请查看班次",
    price: Number(course.price),
    teacher: course.mainInstructor?.displayName || "待绑定",
    mainInstructorId: course.mainInstructor?.id || null,
    teacherSpecialty: course.mainInstructor?.specialty || "",
    teacherBiography: course.mainInstructor?.biography || "",
    teacherAvatar:
      course.mainInstructor?.avatarUrl || "/assets/instructor-yunhe.png",
    status: course.status,
    enrollmentEnabled: course.enrollmentEnabled,
    homepageVisible: course.homepageVisible,
    homepageOrder: course.homepageOrder,
    version: course.version,
  };
}

export function studentCourseFromApi(item) {
  const statusMap = {
    PENDING: "待确认",
    PENDING_CONTACT: "待联系",
    CONTACTED: "已联系",
    CONFIRMED: item.progressPercent > 0 ? "进行中" : "未开始",
    COMPLETED: "已完成",
    REJECTED: "未通过",
    CANCELLED: "已取消",
  };
  return {
    id: item.slug,
    databaseId: item.courseId,
    enrollmentId: item.enrollmentId,
    title: item.title,
    image: item.coverUrl || "/assets/academy-hero.png",
    city: item.city || "待定",
    date: `${formatDate(item.startAt)} 至 ${formatDate(item.endAt)}`,
    offeringTitle: item.offeringTitle,
    status: statusMap[item.enrollmentStatus] || item.enrollmentStatus,
    progress: item.progressPercent,
    completed: item.completedSessions,
    total: item.totalSessions,
    nextSession:
      item.progressPercent >= 100 ? "课程已结业" : "请查看班次课次安排",
  };
}

export function formatOffering(offering) {
  return {
    ...offering,
    date: `${formatDate(offering.startAt)} 至 ${formatDate(offering.endAt)}`,
  };
}

function formatDate(value) {
  if (!value) return "待定";
  const date = new Date(value);
  return new Intl.DateTimeFormat("zh-CN", {
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}
