import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { QRCodeSVG } from "qrcode.react";
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  BookOpenText,
  CalendarBlank,
  CaretRight,
  ChalkboardTeacher,
  ChartLineUp,
  ChatCircleDots,
  Check,
  CheckCircle,
  ClipboardText,
  Clock,
  ClockCountdown,
  DownloadSimple,
  Eye,
  FloppyDisk,
  GearSix,
  House,
  IdentificationBadge,
  ImageSquare,
  LinkSimple,
  List,
  LockKey,
  MagnifyingGlass,
  MapPin,
  Monitor,
  NotePencil,
  Phone,
  Plus,
  QrCode,
  ShoppingBagOpen,
  SignOut,
  Star,
  Ticket,
  TrendUp,
  UploadSimple,
  UserCircle,
  Users,
  UsersThree,
  WarningCircle,
  X,
} from "@phosphor-icons/react";
import { demoCourses } from "./data.js";
import { academyApi, apiEnabled } from "./api/academyApi.js";
import { formatOffering } from "./api/courseAdapter.js";
import {
  useAdminCourses,
  useAdminCourseOfferings,
  useAdminDashboard,
  useAdminInstructors,
  useAdminSettings,
  useAdminStudents,
  useAttendanceOptions,
  useBackendStatus,
  usePublicCourse,
  usePublicCourses,
  useSiteSettings,
  useStudentCourses,
  useStudentOrders,
  useStudentProfile,
} from "./hooks/useAcademyApi.js";

const money = (value) => new Intl.NumberFormat("zh-CN").format(value);
const DEMO_AUTH_KEY = "liyu-demo-auth";
const ADMIN_AUTH_KEY = "liyu-admin-auth";
const AUTH_RETURN_KEY = "liyu-auth-return";
const DemoDialogContext = createContext(null);

function storeSessionState(session) {
  const authorities = session?.authorities || [];
  const studentSignedIn =
    session?.authenticated && authorities.includes("ROLE_STUDENT");
  const adminSignedIn =
    session?.authenticated && authorities.includes("ROLE_DEVELOPER");

  if (studentSignedIn) window.localStorage.setItem(DEMO_AUTH_KEY, "1");
  else window.localStorage.removeItem(DEMO_AUTH_KEY);

  if (adminSignedIn) window.localStorage.setItem(ADMIN_AUTH_KEY, "1");
  else window.localStorage.removeItem(ADMIN_AUTH_KEY);

  window.dispatchEvent(new Event("liyu-demo-auth"));
}

function useDemoAuth() {
  const [signedIn, setSignedIn] = useState(
    () => window.localStorage.getItem(DEMO_AUTH_KEY) === "1",
  );
  useEffect(() => {
    const syncAuth = () =>
      setSignedIn(window.localStorage.getItem(DEMO_AUTH_KEY) === "1");
    window.addEventListener("liyu-demo-auth", syncAuth);
    window.addEventListener("storage", syncAuth);

    let active = true;
    if (apiEnabled) {
      academyApi
        .session()
        .then((session) => {
          if (active) storeSessionState(session);
        })
        .catch(() => {
          if (active) storeSessionState(null);
        });
    }

    return () => {
      active = false;
      window.removeEventListener("liyu-demo-auth", syncAuth);
      window.removeEventListener("storage", syncAuth);
    };
  }, []);
  return signedIn;
}

function setDemoAuth(signedIn) {
  if (signedIn) window.localStorage.setItem(DEMO_AUTH_KEY, "1");
  else window.localStorage.removeItem(DEMO_AUTH_KEY);
  window.dispatchEvent(new Event("liyu-demo-auth"));
}

function rememberAuthReturn(path) {
  window.sessionStorage.setItem(AUTH_RETURN_KEY, path);
}

function pendingAuthReturn(fallback = "/student") {
  return window.sessionStorage.getItem(AUTH_RETURN_KEY) || fallback;
}

function consumeAuthReturn(fallback = "/student") {
  const target = pendingAuthReturn(fallback);
  window.sessionStorage.removeItem(AUTH_RETURN_KEY);
  return target;
}

function useAuthenticatedRedirect(authority, targetHash) {
  useEffect(() => {
    if (!apiEnabled) return undefined;
    let active = true;
    academyApi
      .session()
      .then((session) => {
        if (!active) return;
        storeSessionState(session);
        if (session.authenticated && session.authorities?.includes(authority)) {
          window.location.hash = targetHash;
        }
      })
      .catch(() => {
        if (active) storeSessionState(null);
      });
    return () => {
      active = false;
    };
  }, [authority, targetHash]);
}

function useDemoDialog() {
  const context = useContext(DemoDialogContext);
  if (!context)
    throw new Error("useDemoDialog must be used inside DemoDialogProvider");
  return context;
}

function DemoDialogProvider({ children }) {
  const [dialog, setDialog] = useState(null);
  const openDialog = (kind, payload = {}) => setDialog({ kind, ...payload });
  const closeDialog = () => setDialog(null);

  useEffect(() => {
    const closeOnRouteChange = () => setDialog(null);
    window.addEventListener("hashchange", closeOnRouteChange);
    return () => window.removeEventListener("hashchange", closeOnRouteChange);
  }, []);

  useEffect(() => {
    if (!dialog) return undefined;
    const previousOverflow = document.body.style.overflow;
    const handleKeyDown = (event) => {
      if (event.key === "Escape") closeDialog();
    };
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [dialog]);

  return (
    <DemoDialogContext.Provider value={{ openDialog, closeDialog }}>
      {children}
      {dialog ? (
        <DemoActionDialog dialog={dialog} onClose={closeDialog} />
      ) : null}
    </DemoDialogContext.Provider>
  );
}

function ActionButton({ action, payload, children, ...props }) {
  const { openDialog } = useDemoDialog();
  return (
    <button
      type="button"
      {...props}
      onClick={() => openDialog(action, payload)}
    >
      {children}
    </button>
  );
}

function DialogFormActions({ onClose, confirmLabel = "保存演示信息" }) {
  const [saved, setSaved] = useState(false);
  if (saved) {
    return (
      <div className="dialog-saved">
        <CheckCircle size={22} weight="fill" />
        <span>演示信息已保存，本次操作不会写入真实系统。</span>
        <button className="button button-dark" onClick={onClose}>
          完成
        </button>
      </div>
    );
  }
  return (
    <div className="dialog-footer">
      <button className="button button-outline" onClick={onClose}>
        取消
      </button>
      <button className="button button-orange" onClick={() => setSaved(true)}>
        {confirmLabel}
      </button>
    </div>
  );
}

function courseQrValue(template, slug) {
  if (!template) return `https://liyu1688.cn/academy/enroll/${slug}`;
  if (template.includes("{slug}")) {
    return template.replaceAll("{slug}", slug);
  }
  return `${template.replace(/\/$/, "")}/${slug}`;
}

function DemoQrPanel({ value, imageUrl, title, text, badge = "后台独立配置" }) {
  return (
    <div className="demo-qr-panel">
      <div className="qr-code-frame">
        {imageUrl ? (
          <img src={imageUrl} alt={`${title}二维码`} />
        ) : (
          <QRCodeSVG
            value={value}
            size={224}
            level="H"
            marginSize={2}
            fgColor="#17202b"
            bgColor="#ffffff"
          />
        )}
      </div>
      <div>
        <span className="demo-only-tag">{badge}</span>
        <h3>{title}</h3>
        <p>{text}</p>
        <small>此入口由后台单独维护，不与其他业务入口混用。</small>
      </div>
    </div>
  );
}

function DemoActionDialog({ dialog, onClose }) {
  const course = dialog.course || demoCourses[0];
  const { data: siteSettings } = useSiteSettings();
  const titleMap = {
    registration: "课程报名与咨询",
    checkin: "课程签到码",
    contact: "联系课程助教",
    forgot: "找回登录密码",
    participant: "添加公司员工",
    order: "报名记录详情",
    notifications: "消息通知",
    report: "导出经营周报",
    classEditor: "新建线下班次",
    classDetail: "班次详情",
    instructor: "新增讲师",
    student: "添加学员",
    importStudents: "批量导入学员",
    upload: "替换演示素材",
    general: dialog.title || "演示操作",
  };
  const title = titleMap[dialog.kind] || "演示操作";

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="modal-card modal-card-wide"
        role="dialog"
        aria-modal="true"
        aria-labelledby="demo-dialog-title"
      >
        <div className="modal-head">
          <div>
            <span className="section-label">本地交互原型</span>
            <h2 id="demo-dialog-title">{title}</h2>
          </div>
          <button
            className="icon-button"
            onClick={onClose}
            aria-label="关闭对话框"
          >
            <X size={22} />
          </button>
        </div>
        {dialog.kind === "registration" ? (
          <>
            <DemoQrPanel
              value={courseQrValue(
                siteSettings["enrollment.qr.value"],
                course.id,
              )}
              imageUrl={siteSettings["enrollment.qr.imageUrl"]}
              title={siteSettings["enrollment.qr.title"] || course.title}
              text={`${course.title} · 报名价 ¥${money(course.price)}。${siteSettings["enrollment.qr.description"]}`}
              badge="辅助咨询入口"
            />
            <div className="dialog-footer">
              <button className="button button-outline" onClick={onClose}>
                稍后报名
              </button>
              <a
                className="button button-orange"
                href={`#/enroll/${course.id}`}
                onClick={onClose}
              >
                进入正式报名
              </a>
            </div>
          </>
        ) : null}
        {dialog.kind === "checkin" ? (
          <>
            <DemoQrPanel
              value={`https://liyu1688.cn/academy/checkin/${course.id}?session=demo`}
              title="杭州第281期签到"
              text="学员扫码后核对姓名与手机号，签到结果将在教务后台展示。"
            />
            <div className="dialog-footer">
              <button className="button button-dark" onClick={onClose}>
                关闭
              </button>
            </div>
          </>
        ) : null}
        {dialog.kind === "contact" ? (
          <>
            <DemoQrPanel
              value="weixin://dl/chat?liyu-academy-assistant-demo"
              title="课程助教"
              text="扫码添加课程助教，咨询开课地点、请假、补课或发票事项。"
            />
            <div className="dialog-footer">
              <button className="button button-dark" onClick={onClose}>
                关闭
              </button>
            </div>
          </>
        ) : null}
        {dialog.kind === "forgot" ? (
          <div className="dialog-form">
            <p>输入报名时登记的手机号，演示系统会展示密码重置流程。</p>
            <label className="field-label">
              手机号
              <input defaultValue="13800132716" />
            </label>
            <label className="field-label">
              验证码
              <div className="inline-input-action">
                <input placeholder="输入6位验证码" />
                <button
                  type="button"
                  onClick={(event) => {
                    event.currentTarget.textContent = "验证码已发送";
                  }}
                >
                  获取验证码
                </button>
              </div>
            </label>
            <DialogFormActions onClose={onClose} confirmLabel="重置密码" />
          </div>
        ) : null}
        {dialog.kind === "participant" ? (
          <div className="dialog-form">
            <div className="dialog-grid">
              <label className="field-label">
                员工姓名
                <input placeholder="请输入姓名" />
              </label>
              <label className="field-label">
                手机号
                <input placeholder="请输入手机号" />
              </label>
              <label className="field-label span-2">
                岗位
                <select defaultValue="运营负责人">
                  <option>运营负责人</option>
                  <option>部门经理</option>
                  <option>店铺运营</option>
                  <option>其他</option>
                </select>
              </label>
            </div>
            <DialogFormActions onClose={onClose} confirmLabel="添加员工" />
          </div>
        ) : null}
        {dialog.kind === "order" ? (
          <div className="order-detail-dialog">
            <div className="order-detail-summary">
              <img src={course.image} alt={`${course.title}课程封面`} />
              <div>
                <span className="table-status">
                  {dialog.status || "已付款"}
                </span>
                <h3>{course.title}</h3>
                <p>
                  {course.city}，{course.date}
                </p>
              </div>
              <strong>¥{money(course.price)}</strong>
            </div>
            <dl>
              <div>
                <dt>订单编号</dt>
                <dd>{dialog.orderNo || "LY2026082617"}</dd>
              </div>
              <div>
                <dt>上课人</dt>
                <dd>王珺，138****2716</dd>
              </div>
              <div>
                <dt>企业</dt>
                <dd>义乌墨禾家居</dd>
              </div>
              <div>
                <dt>报名时间</dt>
                <dd>2026-08-26 14:32</dd>
              </div>
            </dl>
            <div className="dialog-footer">
              <ActionButton className="button button-outline" action="contact">
                联系助教
              </ActionButton>
              <button className="button button-dark" onClick={onClose}>
                关闭
              </button>
            </div>
          </div>
        ) : null}
        {dialog.kind === "notifications" ? (
          <div className="notification-list">
            <article>
              <CheckCircle size={22} weight="fill" />
              <div>
                <strong>科学分钱实战营开课提醒</strong>
                <p>请于09月04日 08:30前到达杭州滨江立誉培训中心 A厅。</p>
                <small>今天 09:20</small>
              </div>
            </article>
            <article>
              <Bell size={22} />
              <div>
                <strong>课程资料已更新</strong>
                <p>90天行动计划模板已加入课程资料区。</p>
                <small>昨天 16:42</small>
              </div>
            </article>
            <article>
              <CalendarBlank size={22} />
              <div>
                <strong>补课申请已确认</strong>
                <p>已为你安排义乌第97期对应课次。</p>
                <small>08月25日</small>
              </div>
            </article>
            <div className="dialog-footer">
              <button className="button button-dark" onClick={onClose}>
                全部已读
              </button>
            </div>
          </div>
        ) : null}
        {dialog.kind === "report" ? (
          <div className="dialog-form">
            <p>选择统计周期并生成经营周报。当前下载内容为静态演示说明。</p>
            <div className="dialog-grid">
              <label className="field-label">
                开始日期
                <input type="date" defaultValue="2026-08-24" />
              </label>
              <label className="field-label">
                结束日期
                <input type="date" defaultValue="2026-08-30" />
              </label>
              <label className="field-label span-2">
                包含模块
                <select defaultValue="全部经营数据">
                  <option>全部经营数据</option>
                  <option>报名与收入</option>
                  <option>学员出勤</option>
                </select>
              </label>
            </div>
            <DialogFormActions onClose={onClose} confirmLabel="生成周报" />
          </div>
        ) : null}
        {dialog.kind === "classEditor" ? (
          <div className="dialog-form">
            <div className="dialog-grid">
              <label className="field-label span-2">
                所属课程
                <select defaultValue="科学分钱实战营">
                  {demoCourses.map((item) => (
                    <option key={item.id}>{item.title}</option>
                  ))}
                </select>
              </label>
              <label className="field-label">
                班次名称
                <input defaultValue="杭州第282期" />
              </label>
              <label className="field-label">
                城市
                <select defaultValue="杭州">
                  <option>杭州</option>
                  <option>义乌</option>
                  <option>广州</option>
                  <option>深圳</option>
                </select>
              </label>
              <label className="field-label">
                开课日期
                <input type="date" defaultValue="2026-10-22" />
              </label>
              <label className="field-label">
                名额
                <input type="number" defaultValue="120" />
              </label>
            </div>
            <DialogFormActions onClose={onClose} confirmLabel="保存班次" />
          </div>
        ) : null}
        {dialog.kind === "classDetail" ? (
          <div className="class-detail-dialog">
            <div className="class-detail-heading">
              <div>
                <span className="table-status">
                  {dialog.status || "报名中"}
                </span>
                <h3>{dialog.name || "杭州第281期"}</h3>
                <p>{dialog.courseName || course.title}</p>
              </div>
              <strong>
                {dialog.enrollment || "117/160"}
                <small> 已报名</small>
              </strong>
            </div>
            <div className="detail-stat-grid">
              <div>
                <span>开课日期</span>
                <strong>2026-09-04 至 09-07</strong>
              </div>
              <div>
                <span>上课地点</span>
                <strong>杭州滨江 A厅</strong>
              </div>
              <div>
                <span>主讲导师</span>
                <strong>陈晨老师</strong>
              </div>
              <div>
                <span>教务负责人</span>
                <strong>周老师</strong>
              </div>
            </div>
            <div className="dialog-footer">
              <a
                className="button button-outline"
                href="#/admin/attendance"
                onClick={onClose}
              >
                查看出勤
              </a>
              <button className="button button-dark" onClick={onClose}>
                关闭
              </button>
            </div>
          </div>
        ) : null}
        {dialog.kind === "instructor" ? (
          <div className="dialog-form">
            <div className="dialog-grid">
              <label className="field-label">
                讲师姓名
                <input placeholder="请输入姓名" />
              </label>
              <label className="field-label">
                公开称谓
                <input placeholder="例如 陈晨老师" />
              </label>
              <label className="field-label span-2">
                专业身份
                <input placeholder="填写公开展示的专业身份" />
              </label>
              <label className="field-label span-2">
                讲师简介
                <textarea placeholder="介绍擅长领域与实战经历" />
              </label>
            </div>
            <DialogFormActions onClose={onClose} confirmLabel="创建讲师资料" />
          </div>
        ) : null}
        {dialog.kind === "student" ? (
          <div className="dialog-form">
            <div className="dialog-grid">
              <label className="field-label">
                学员姓名
                <input placeholder="请输入姓名" />
              </label>
              <label className="field-label">
                手机号
                <input placeholder="请输入手机号" />
              </label>
              <label className="field-label">
                企业名称
                <input placeholder="请输入企业名称" />
              </label>
              <label className="field-label">
                分配课程
                <select>
                  {demoCourses.map((item) => (
                    <option key={item.id}>{item.title}</option>
                  ))}
                </select>
              </label>
            </div>
            <DialogFormActions onClose={onClose} confirmLabel="添加学员" />
          </div>
        ) : null}
        {dialog.kind === "importStudents" ? (
          <div className="dialog-form">
            <div className="import-dropzone">
              <UploadSimple size={34} />
              <strong>上传学员名单</strong>
              <p>支持 XLSX 或 CSV，字段包含姓名、手机号、企业和课程。</p>
              <button
                className="button button-outline"
                onClick={(event) => {
                  event.currentTarget.textContent = "已选择：学员名单演示.xlsx";
                }}
              >
                选择演示文件
              </button>
            </div>
            <DialogFormActions onClose={onClose} confirmLabel="开始导入" />
          </div>
        ) : null}
        {dialog.kind === "upload" ? (
          <div className="dialog-form">
            <div className="import-dropzone">
              <UploadSimple size={34} />
              <strong>{dialog.title || "上传新的图片或文件"}</strong>
              <p>{dialog.text || "选择文件后可预览并替换当前演示素材。"}</p>
              <button
                className="button button-outline"
                onClick={(event) => {
                  event.currentTarget.textContent = "已选择演示文件";
                }}
              >
                选择演示文件
              </button>
            </div>
            <DialogFormActions onClose={onClose} confirmLabel="确认替换" />
          </div>
        ) : null}
        {dialog.kind === "general" ? (
          <div className="dialog-form">
            <p>
              {dialog.text ||
                "该操作已经补充静态反馈界面，接入后端后将在这里显示真实结果。"}
            </p>
            <div className="dialog-footer">
              <button className="button button-dark" onClick={onClose}>
                知道了
              </button>
            </div>
          </div>
        ) : null}
      </section>
    </div>
  );
}

function useHashRoute() {
  const current = () => window.location.hash.replace(/^#/, "") || "/";
  const [route, setRoute] = useState(current);
  useEffect(() => {
    const onChange = () => setRoute(current());
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  return route;
}

function useHomeReveal() {
  const rootRef = useRef(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return undefined;

    const items = [...root.querySelectorAll("[data-reveal]")];
    const reduceMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;

    if (reduceMotion || !("IntersectionObserver" in window)) {
      items.forEach((item) => item.classList.add("is-visible"));
      return undefined;
    }

    root.classList.add("reveal-ready");
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          entry.target.classList.add("is-visible");
          observer.unobserve(entry.target);
        });
      },
      { threshold: 0.12, rootMargin: "0px 0px -8%" },
    );

    items.forEach((item) => observer.observe(item));
    return () => observer.disconnect();
  }, []);

  return rootRef;
}

function Logo({ admin = false }) {
  return (
    <a
      className="brand"
      href={admin ? "#/admin" : "#/"}
      aria-label="立誉学院首页"
    >
      <span className="brand-word">立誉</span>
      <span className="brand-sub">{admin ? "学院管理台" : "商学院"}</span>
    </a>
  );
}

function DemoRibbon() {
  const { online, checked } = useBackendStatus();
  const text = !apiEnabled
    ? "离线单文件演示 · 使用内置数据"
    : online
      ? "本地服务原型 · 数据库已连接"
      : checked
        ? "本地服务未连接 · 真实数据暂不可用"
        : "正在连接本地服务…";
  return (
    <div className={`demo-ribbon ${online ? "database-online" : ""}`}>
      {text}
    </div>
  );
}

function Header({ active = "home" }) {
  const navItems = [
    { id: "home", label: "首页", href: "#/" },
    { id: "courses", label: "课程中心", href: "#/courses" },
    { id: "consulting", label: "顾问咨询", href: "#/consulting" },
    { id: "study", label: "学习中心", href: "#/student" },
  ];
  const signedIn = useDemoAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    const closeMenu = () => setMobileMenuOpen(false);
    const closeOnEscape = (event) => {
      if (event.key === "Escape") closeMenu();
    };
    window.addEventListener("hashchange", closeMenu);
    window.addEventListener("keydown", closeOnEscape);
    document.body.classList.toggle("mobile-menu-open", mobileMenuOpen);
    return () => {
      window.removeEventListener("hashchange", closeMenu);
      window.removeEventListener("keydown", closeOnEscape);
      document.body.classList.remove("mobile-menu-open");
    };
  }, [mobileMenuOpen]);

  return (
    <>
      <DemoRibbon />
      <header className="site-header">
        <div className="header-inner">
          <Logo />
          <nav className="desktop-nav" aria-label="主要导航">
            {navItems.map((item) => (
              <a
                key={item.id}
                className={active === item.id ? "active" : ""}
                href={item.href}
              >
                {item.label}
              </a>
            ))}
          </nav>
          <div className="header-actions">
            <a
              className="text-link desktop-only"
              href="https://ai.liyu1688.cn/"
              target="_blank"
              rel="noreferrer"
            >
              AI工具
            </a>
            <a className="text-link desktop-only" href="#/admin/login">
              管理员登录
            </a>
            <a
              className="button button-dark button-small"
              href={signedIn ? "#/profile" : "#/login"}
            >
              <span className="header-account-label">
                {signedIn ? "王珺 · 个人中心" : "学员登录"}
              </span>
              <span className="header-account-label-mobile">
                {signedIn ? "个人中心" : "学员登录"}
              </span>
            </a>
          </div>
          <button
            className="mobile-menu-toggle"
            type="button"
            aria-label={mobileMenuOpen ? "关闭导航菜单" : "打开导航菜单"}
            aria-expanded={mobileMenuOpen}
            aria-controls="mobile-site-navigation"
            onClick={() => setMobileMenuOpen((open) => !open)}
          >
            {mobileMenuOpen ? <X size={23} /> : <List size={23} />}
          </button>
        </div>
        {mobileMenuOpen ? (
          <>
            <button
              className="mobile-nav-backdrop"
              type="button"
              aria-label="关闭导航菜单"
              onClick={() => setMobileMenuOpen(false)}
            />
            <nav
              id="mobile-site-navigation"
              className="mobile-nav-panel"
              aria-label="手机端主要导航"
            >
              <div className="mobile-nav-primary">
                {navItems.map((item) => (
                  <a
                    key={item.id}
                    className={active === item.id ? "active" : ""}
                    href={item.href}
                    onClick={() => setMobileMenuOpen(false)}
                  >
                    <span>{item.label}</span>
                    <CaretRight size={18} />
                  </a>
                ))}
              </div>
              <div className="mobile-nav-secondary">
                <a
                  href="https://ai.liyu1688.cn/"
                  target="_blank"
                  rel="noreferrer"
                  onClick={() => setMobileMenuOpen(false)}
                >
                  AI工具站
                </a>
                <a
                  href="#/admin/login"
                  onClick={() => setMobileMenuOpen(false)}
                >
                  管理员登录
                </a>
              </div>
            </nav>
          </>
        ) : null}
      </header>
    </>
  );
}

function PageShell({ children, active = "home", compact = false }) {
  return (
    <div className={compact ? "app-shell compact-shell" : "app-shell"}>
      <Header active={active} />
      {children}
      <Footer />
    </div>
  );
}

function Footer() {
  return (
    <footer className="footer">
      <div className="footer-grid">
        <div>
          <Logo />
          <p>专业、真诚、利他。为1688商家提供课程、陪跑与团队管理服务。</p>
        </div>
        <div>
          <strong>课程服务</strong>
          <a href="#/courses">公开课程</a>
          <a href="#/student">我的学习</a>
          <a href="#/consulting">顾问咨询</a>
        </div>
        <div>
          <strong>现有网站</strong>
          <a href="https://liyu1688.cn/" target="_blank" rel="noreferrer">
            立誉主站
          </a>
          <a href="https://ai.liyu1688.cn/" target="_blank" rel="noreferrer">
            AI工具站
          </a>
        </div>
        <div>
          <strong>服务说明</strong>
          <p>
            本地服务版已接入课程、报名、订单和学习进度数据库；支付、短信与微信仍为演示边界。
          </p>
        </div>
      </div>
      <div className="footer-bottom">
        © 2026 义乌立誉企业管理咨询有限公司 · 学院项目演示
      </div>
    </footer>
  );
}

function SectionTitle({ label, title, text, action }) {
  return (
    <div className="section-title">
      <div>
        {label ? <span className="section-label">{label}</span> : null}
        <h2>{title}</h2>
        {text ? <p>{text}</p> : null}
      </div>
      {action}
    </div>
  );
}

function CourseCard({ course, compact = false, horizontal = false }) {
  const className = [
    "course-card",
    compact ? "compact" : "",
    horizontal ? "course-card-horizontal" : "",
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <a className={className} href={`#/course/${course.id}`}>
      <div className="course-image-wrap">
        <img
          src={course.image}
          alt={`${course.title}课程场景`}
          className="course-image"
        />
        <span className="course-category">{course.category}</span>
      </div>
      <div className="course-card-body">
        <div className="course-heading-row">
          <div>
            <h3>{course.title}</h3>
            <p>{course.summary}</p>
          </div>
          <span className="course-card-arrow" aria-hidden="true">
            <ArrowRight size={20} />
          </span>
        </div>
        <div className="course-meta">
          <span>
            <MapPin size={16} />
            {course.city}
          </span>
          <span>
            <CalendarBlank size={16} />
            {course.date}
          </span>
          <span>
            <Clock size={16} />
            {course.duration}
          </span>
          {course.rating != null ? (
            <span>
              <Star size={16} weight="fill" />
              {course.rating}
            </span>
          ) : null}
        </div>
        <div className="course-bottom">
          <strong>
            <small>¥</small>
            {money(course.price)}
            <small> 起</small>
          </strong>
          {course.seats != null ? <span>剩余 {course.seats} 席</span> : null}
        </div>
      </div>
    </a>
  );
}

function HomePage() {
  const revealRoot = useHomeReveal();
  const { data: courses } = usePublicCourses();
  const { data: siteSettings } = useSiteSettings();
  const featuredCourses = useMemo(
    () =>
      courses
        .filter((course) => course.homepageVisible)
        .sort((left, right) => left.homepageOrder - right.homepageOrder),
    [courses],
  );
  return (
    <PageShell active="home">
      <main ref={revealRoot}>
        <section className="hero">
          <img
            className="hero-image"
            src="/assets/academy-hero.png"
            alt="立誉线下企业管理培训课堂"
          />
          <div className="hero-overlay" />
          <div className="hero-content">
            <span className="hero-kicker">立誉线下商学院</span>
            <h1>{siteSettings["home.hero.title"]}</h1>
            <p>{siteSettings["home.hero.description"]}</p>
            <div className="hero-actions">
              <a className="button button-orange" href="#/courses">
                查看近期课程
                <ArrowRight size={18} />
              </a>
              <a className="button button-light" href="#/student">
                进入学习中心
              </a>
            </div>
          </div>
        </section>
        <section
          className="quick-strip scroll-reveal"
          data-reveal
          aria-label="学院服务概览"
        >
          <div>
            <strong>线下实战</strong>
            <span>真实企业问题现场拆解</span>
          </div>
          <div>
            <strong>学习可追踪</strong>
            <span>课次、出勤与补课记录清晰</span>
          </div>
          <div>
            <strong>顾问陪跑</strong>
            <span>从课堂方案延伸到企业执行</span>
          </div>
          <div>
            <strong>多地开课</strong>
            <span>义乌、杭州、广州、深圳</span>
          </div>
        </section>
        <section className="section container scroll-reveal" data-reveal>
          <SectionTitle
            label="近期课程"
            title="为经营问题选择一堂实战课"
            text="课程列表同时承担营销展示与已购学员服务入口。"
            action={
              <a className="arrow-link" href="#/courses">
                全部课程
                <ArrowRight size={18} />
              </a>
            }
          />
          <div className="featured-course-list">
            {featuredCourses.slice(0, 4).map((course) => (
              <CourseCard key={course.id} course={course} horizontal />
            ))}
          </div>
        </section>
        <section className="section consulting-band scroll-reveal" data-reveal>
          <div className="container consulting-layout">
            <div className="consulting-copy">
              <span className="section-label">企业顾问</span>
              <h2>课程解决共性，顾问解决你的具体问题</h2>
              <p>围绕岗位、目标、激励和团队协作，形成可执行的企业管理方案。</p>
              <a className="button button-dark" href="#/consulting">
                了解顾问服务
                <ArrowRight size={18} />
              </a>
            </div>
            <img
              src="/assets/course-consulting.png"
              alt="企业管理顾问共创会议"
            />
          </div>
        </section>
        <section
          className="section container learning-preview scroll-reveal"
          data-reveal
        >
          <div className="learning-copy">
            <SectionTitle
              title="购课以后，学习过程看得见"
              text="课程、课次、出勤、补课和完成进度全部集中在学习中心。"
            />
            <div className="feature-list">
              <div>
                <CheckCircle size={24} weight="fill" />
                <span>
                  <strong>我的课程</strong>只展示已报名或后台分配的课程
                </span>
              </div>
              <div>
                <CheckCircle size={24} weight="fill" />
                <span>
                  <strong>课次进度</strong>按确认出勤课次自动计算
                </span>
              </div>
              <div>
                <CheckCircle size={24} weight="fill" />
                <span>
                  <strong>异常记录</strong>清楚区分请假、缺席、待补课
                </span>
              </div>
            </div>
          </div>
          <div className="preview-panel">
            <div className="preview-top">
              <span>科学分钱实战营</span>
              <strong>67%</strong>
            </div>
            <div className="progress-track">
              <span style={{ width: "67%" }} />
            </div>
            <div className="preview-session active">
              <CheckCircle size={22} weight="fill" />
              <div>
                <strong>利润分配方案共创</strong>
                <small>09月05日 14:00 · 已到课</small>
              </div>
            </div>
            <div className="preview-session">
              <ClockCountdown size={22} />
              <div>
                <strong>绩效面谈与激励机制</strong>
                <small>09月06日 09:00 · 待上课</small>
              </div>
            </div>
            <a
              className="button button-orange button-full"
              href="#/student/course"
            >
              查看完整进度
            </a>
          </div>
        </section>
      </main>
    </PageShell>
  );
}

function CoursesPage() {
  const [query, setQuery] = useState("");
  const [city, setCity] = useState("全国");
  const [category, setCategory] = useState("全部");
  const cities = ["全国", "义乌", "杭州", "广州", "深圳"];
  const categories = ["全部", "团队管理", "店铺运营", "AI提效", "供应链"];
  const { data: courses, loading, source, error } = usePublicCourses();
  const results = useMemo(
    () =>
      courses.filter(
        (course) =>
          (course.title.includes(query) || course.summary.includes(query)) &&
          (city === "全国" || course.city === city) &&
          (category === "全部" || course.category === category),
      ),
    [courses, query, city, category],
  );
  return (
    <PageShell active="courses" compact>
      <main className="container page-main">
        <div className="page-heading">
          <span className="section-label">公开课程</span>
          <h1>找到适合当前经营阶段的课程</h1>
          <p>
            按城市和主题筛选近期线下班次，支持查看详情并提交报名。
            <span className="data-source-note">
              {loading
                ? "正在读取数据库"
                : source === "database"
                  ? "当前来自本地数据库"
                  : "当前为离线演示数据"}
            </span>
          </p>
        </div>
        <div className="course-search-panel">
          <label className="search-field">
            <span>课程名称</span>
            <div>
              <MagnifyingGlass size={20} />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索课程名称或问题"
              />
            </div>
          </label>
          <div className="filter-block">
            <span>开课城市</span>
            <div className="chips">
              {cities.map((item) => (
                <button
                  key={item}
                  className={city === item ? "active" : ""}
                  onClick={() => setCity(item)}
                >
                  {item}
                </button>
              ))}
            </div>
          </div>
          <div className="filter-block">
            <span>课程主题</span>
            <div className="chips">
              {categories.map((item) => (
                <button
                  key={item}
                  className={category === item ? "active" : ""}
                  onClick={() => setCategory(item)}
                >
                  {item}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="results-bar">
          <strong>{results.length} 门课程</strong>
          <span>按数据库发布顺序展示</span>
        </div>
        {error ? (
          <div className="api-error-note">
            课程数据读取失败：{error.message}
          </div>
        ) : null}
        {results.length ? (
          <div className="course-grid">
            {results.map((course) => (
              <CourseCard key={course.id} course={course} />
            ))}
          </div>
        ) : (
          <EmptyState
            title="没有匹配的课程"
            text="换一个城市或清空关键词后再试。"
          />
        )}
      </main>
    </PageShell>
  );
}

function CourseDetailPage({ slug = "profit-camp", adminPreview = false }) {
  const [tab, setTab] = useState("intro");
  const [offering, setOffering] = useState(null);
  const {
    data: remoteCourse,
    loading,
    error,
  } = usePublicCourse(slug, adminPreview);
  const { openDialog } = useDemoDialog();
  useEffect(() => {
    if (!apiEnabled) return undefined;
    let active = true;
    if (adminPreview && !remoteCourse?.databaseId) return undefined;
    const loader = adminPreview
      ? academyApi.adminCourseOfferings(remoteCourse.databaseId)
      : academyApi.publicOfferings(slug);
    loader
      .then((items) => active && setOffering(items[0] || null))
      .catch(() => active && setOffering(null));
    return () => {
      active = false;
    };
  }, [slug, adminPreview, remoteCourse?.databaseId]);
  if (adminPreview && (error?.status === 401 || error?.status === 403)) {
    return <AdminLoginPage />;
  }
  if (!remoteCourse && loading) {
    return (
      <PageShell active="courses" compact>
        <main className="container page-main">
          <EmptyState
            title="正在读取课程"
            text="正在从本地数据库加载课程详情。"
          />
        </main>
      </PageShell>
    );
  }
  if (!remoteCourse) return <NotFoundPage />;
  const course = offering
    ? {
        ...remoteCourse,
        city: offering.city,
        date: formatOffering(offering).date,
        seats: Math.max(0, offering.capacity - remoteCourse.enrolled),
      }
    : remoteCourse;
  return (
    <PageShell active="courses" compact>
      <main className="course-detail-page">
        {adminPreview ? (
          <div className="container api-error-note">
            管理员草稿预览：此页从数据库读取，仅管理员可见；发布后才会出现在公开课程中心。
          </div>
        ) : null}
        <section className="course-detail-hero container">
          <div className="detail-image">
            <img src={course.image} alt={`${course.title}课程现场`} />
          </div>
          <div className="detail-copy">
            <div className="detail-tags">
              <span>{course.category}</span>
              <span>线下实战</span>
            </div>
            <h1>{course.title}</h1>
            <p>
              {course.summary} 课程结束时完成一份本企业可执行的90天行动计划。
            </p>
            {course.rating != null || course.enrolled != null ? (
              <div className="detail-rating">
                {course.rating != null ? (
                  <>
                    <Star size={19} weight="fill" />
                    <strong>{course.rating}</strong>
                  </>
                ) : null}
                {course.enrolled != null ? (
                  <span>{course.enrolled} 人已报名</span>
                ) : null}
              </div>
            ) : null}
            <div className="detail-facts">
              <div>
                <CalendarBlank size={22} />
                <span>
                  开课日期<strong>{course.date}</strong>
                </span>
              </div>
              <div>
                <MapPin size={22} />
                <span>
                  开课地点
                  <strong>
                    {offering?.venue || `${course.city}立誉培训中心`}
                  </strong>
                </span>
              </div>
              <div>
                <Users size={22} />
                <span>
                  班级规模
                  <strong>
                    {offering?.capacity
                      ? `限额${offering.capacity}人`
                      : "以报名班次为准"}
                  </strong>
                </span>
              </div>
            </div>
            <div className="detail-price">
              <span>报名价</span>
              <strong>
                ¥{money(course.price)}
                <small> / 人</small>
              </strong>
            </div>
            <div className="detail-actions">
              {adminPreview ? (
                <a
                  className="button button-outline"
                  href={`#/admin/courses/${course.id}/edit`}
                >
                  返回管理课程
                </a>
              ) : course.enrollmentEnabled ? (
                <button
                  className="button button-orange"
                  onClick={() => openDialog("registration", { course })}
                >
                  立即报名
                </button>
              ) : (
                <span className="api-error-note">该课程当前未开放报名。</span>
              )}
            </div>
          </div>
        </section>
        <section className="container detail-content">
          <div className="detail-tabs">
            <button
              className={tab === "intro" ? "active" : ""}
              onClick={() => setTab("intro")}
            >
              课程介绍
            </button>
            <button
              className={tab === "teacher" ? "active" : ""}
              onClick={() => setTab("teacher")}
            >
              讲师介绍
            </button>
            <button
              className={tab === "schedule" ? "active" : ""}
              onClick={() => setTab("schedule")}
            >
              课程安排
            </button>
          </div>
          {tab === "intro" && <CourseIntro course={course} />}
          {tab === "teacher" && <TeacherIntro course={course} />}
          {tab === "schedule" && (
            <ScheduleIntro course={course} offering={offering} />
          )}
        </section>
      </main>
    </PageShell>
  );
}

function CourseIntro({ course }) {
  return (
    <div className="course-overview">
      <div className="course-overview-lead">
        <img src={course.image} alt={`${course.title}课程现场`} />
        <div>
          <h2>这堂课解决什么问题</h2>
          <p>{course.summary || "课程摘要待补充。"}</p>
          <strong>适合人群</strong>
          <span>{course.audience || "适合人群待补充"}</span>
        </div>
      </div>
    </div>
  );
}

function TeacherIntro({ course }) {
  return (
    <div className="teacher-panel">
      <img
        src={course.teacherAvatar || "/assets/instructor-yunhe.png"}
        alt={`${course.teacher}讲师肖像`}
      />
      <div>
        <span className="section-label">主讲老师</span>
        <h2>{course.teacher}</h2>
        {course.teacherSpecialty ? (
          <strong className="teacher-specialty">
            {course.teacherSpecialty}
          </strong>
        ) : null}
        <p>{course.teacherBiography || "讲师简介待补充。"}</p>
        <div className="teacher-stats">
          <div>
            <strong>企业实战</strong>
            <span>真实案例驱动</span>
          </div>
          <div>
            <strong>现场共创</strong>
            <span>完成本企方案</span>
          </div>
          <div>
            <strong>行动复盘</strong>
            <span>课后持续推进</span>
          </div>
        </div>
      </div>
    </div>
  );
}

function ScheduleIntro({ course, offering }) {
  if (!offering) {
    return (
      <EmptyState title="暂无可展示班次" text="请等待管理员在后台创建班次。" />
    );
  }
  return (
    <div className="schedule-list">
      <div>
        <span>{offering.offeringCode}</span>
        <strong>{offering.title}</strong>
        <small>
          {formatOffering(offering).date} · {offering.city} ·{" "}
          {offering.venue || "地点待定"} · {course.teacher}
        </small>
      </div>
    </div>
  );
}

function EnrollmentPage({ slug = "profit-camp" }) {
  const { data: course, loading } = usePublicCourse(slug);
  const signedIn = useDemoAuth();
  const { data: profile, loading: profileLoading } = useStudentProfile();
  const [offerings, setOfferings] = useState([]);
  const [offeringId, setOfferingId] = useState("");
  const [learningGoal, setLearningGoal] = useState("");
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [result, setResult] = useState(null);
  const { openDialog } = useDemoDialog();
  useEffect(() => {
    if (!apiEnabled || !course) return undefined;
    let active = true;
    academyApi
      .publicOfferings(course.id)
      .then((items) => {
        if (!active) return;
        setOfferings(items);
        if (items.length) setOfferingId(String(items[0].id));
      })
      .catch(() => setOfferings([]));
    return () => {
      active = false;
    };
  }, [course]);
  if (!course && loading) {
    return (
      <PageShell active="courses" compact>
        <main className="container page-main">
          <EmptyState title="正在读取报名课程" text="请稍候。" />
        </main>
      </PageShell>
    );
  }
  if (!course) return <NotFoundPage />;

  const submitEnrollment = async () => {
    if (!apiEnabled) {
      openDialog("registration", { course });
      return;
    }
    setSubmitting(true);
    setSubmitError("");
    try {
      const created = await academyApi.createEnrollment({
        courseSlug: course.id,
        offeringId: offeringId ? Number(offeringId) : null,
        learningGoal,
        note,
      });
      setResult(created);
    } catch (error) {
      setSubmitError(error.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <PageShell active="courses" compact>
      <main className="container narrow-page">
        <a className="back-link" href={`#/course/${course.id}`}>
          <ArrowLeft size={18} />
          返回课程详情
        </a>
        <div className="order-heading">
          <span className="section-label">正式报名申请</span>
          <h1>选择班次并提交课程需求</h1>
          <p>
            提交后先进入待联系状态，报名顾问确认需求、名额和费用后再完成正式录入。
          </p>
        </div>
        <section className="order-course-card">
          <img src={course.image} alt="课程封面" />
          <div>
            <span>{course.category}</span>
            <h2>{course.title}</h2>
            <p>{course.date}</p>
            <p>{course.city} · 立誉培训中心</p>
          </div>
          <strong>¥{money(course.price)}</strong>
        </section>
        {!signedIn || !profile ? (
          <section className="form-section auth-required-card">
            <LockKey size={30} />
            <div>
              <strong>
                {signedIn && profileLoading
                  ? "正在读取学员资料"
                  : "请先登录学员账号"}
              </strong>
              <p>
                {signedIn && profileLoading
                  ? "资料加载完成后即可选择班次并提交报名。"
                  : "登录后自动带入姓名、手机号和企业资料，不需要重复填写。"}
              </p>
            </div>
            {!signedIn ? (
              <div className="order-submit-actions">
                <a
                  className="button button-outline"
                  href="#/register"
                  onClick={() => rememberAuthReturn(`/enroll/${course.id}`)}
                >
                  注册学员账号
                </a>
                <a
                  className="button button-orange"
                  href="#/login"
                  onClick={() => rememberAuthReturn(`/enroll/${course.id}`)}
                >
                  登录后报名
                </a>
              </div>
            ) : null}
          </section>
        ) : (
          <section className="form-section">
            <div className="form-section-head">
              <div>
                <strong>报名人资料</strong>
                <span>来自个人资料，可在个人中心修改</span>
              </div>
              <a className="text-button" href="#/profile">
                修改资料 <CaretRight size={16} />
              </a>
            </div>
            <div className="participant-card">
              <div className="avatar">{profile.name.slice(0, 1)}</div>
              <div>
                <strong>{profile.name}</strong>
                <span>
                  {profile.phone} · {profile.companyName || "未填写企业"} ·{" "}
                  {profile.jobTitle || "未填写岗位"}
                </span>
              </div>
              <CheckCircle size={24} weight="fill" />
            </div>
            <div className="enrollment-contact-grid">
              <label className="field-label span-2">
                报名班次
                <select
                  value={offeringId}
                  onChange={(event) => setOfferingId(event.target.value)}
                >
                  {offerings.length ? (
                    offerings.map((offering) => (
                      <option key={offering.id} value={offering.id}>
                        {offering.title} · {offering.city} ·{" "}
                        {formatOffering(offering).date}
                      </option>
                    ))
                  ) : (
                    <option value="">按最近可报名班次安排</option>
                  )}
                </select>
              </label>
              <label className="field-label span-2">
                本次希望解决的问题
                <textarea
                  value={learningGoal}
                  onChange={(event) => setLearningGoal(event.target.value)}
                  placeholder="例如：希望建立团队利润分配机制，当前团队约30人"
                />
              </label>
            </div>
            <label className="field-label">
              补充说明（选填）
              <textarea
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder="如有饮食、住宿或发票需求，可在此说明"
              />
            </label>
            <label className="check-row">
              <input type="checkbox" defaultChecked />
              <span>我已阅读并同意课程报名须知</span>
            </label>
          </section>
        )}
        {result ? (
          <section className="database-success-card">
            <CheckCircle size={28} weight="fill" />
            <div>
              <strong>报名申请已提交</strong>
              <span>
                {result.courseTitle} · {result.offeringTitle}
              </span>
              <span>状态：待顾问联系；确认报名后才会生成订单。</span>
            </div>
          </section>
        ) : null}
        {submitError ? (
          <div className="api-error-note">{submitError}</div>
        ) : null}
        <section className="order-total">
          <span>课程参考价</span>
          <strong>¥{money(course.price)}</strong>
          <div className="order-submit-actions">
            <button
              className="button button-outline"
              onClick={() => openDialog("registration", { course })}
            >
              需要帮助，扫码咨询
            </button>
            <button
              className="button button-orange"
              onClick={submitEnrollment}
              disabled={!signedIn || submitting || result}
            >
              {result ? "已提交" : submitting ? "正在写入数据库…" : "提交报名"}
            </button>
          </div>
        </section>
      </main>
    </PageShell>
  );
}

function ParticipantModal({ onClose, onSelect }) {
  const { openDialog } = useDemoDialog();
  const people = [
    { name: "王珺", phone: "13800132716", role: "总经理" },
    { name: "刘子轩", phone: "13700004408", role: "运营负责人" },
  ];
  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="选择上课人"
    >
      <div className="modal-card">
        <div className="modal-head">
          <div>
            <span className="section-label">报名信息</span>
            <h2>选择上课人</h2>
          </div>
          <button
            className="icon-button"
            onClick={onClose}
            aria-label="关闭选择上课人"
          >
            <X size={22} />
          </button>
        </div>
        <label className="search-field compact-search">
          <span>搜索员工</span>
          <div>
            <MagnifyingGlass size={19} />
            <input placeholder="输入姓名或手机号" />
          </div>
        </label>
        <div className="people-list">
          {people.map((person) => (
            <button key={person.name} onClick={() => onSelect(person)}>
              <div className="avatar">{person.name.slice(0, 1)}</div>
              <div>
                <strong>{person.name}</strong>
                <span>
                  {person.phone} · {person.role}
                </span>
              </div>
              <CaretRight size={18} />
            </button>
          ))}
        </div>
        <button
          className="button button-outline button-full"
          onClick={() => {
            onClose();
            openDialog("participant");
          }}
        >
          <Plus size={18} />
          添加公司员工
        </button>
      </div>
    </div>
  );
}

function LoginPage() {
  useAuthenticatedRedirect("ROLE_STUDENT", pendingAuthReturn("/student"));
  const [visible, setVisible] = useState(false);
  const [phone, setPhone] = useState("13800132716");
  const [password, setPassword] = useState("demo1234");
  const [submitting, setSubmitting] = useState(false);
  const [loginError, setLoginError] = useState("");
  const login = async () => {
    setSubmitting(true);
    setLoginError("");
    try {
      if (apiEnabled) await academyApi.login(phone, password);
      window.localStorage.removeItem(ADMIN_AUTH_KEY);
      setDemoAuth(true);
      window.location.hash = consumeAuthReturn("/student");
    } catch (error) {
      setLoginError(error.message);
    } finally {
      setSubmitting(false);
    }
  };
  return (
    <div className="login-page">
      <div className="login-visual">
        <img src="/assets/academy-hero.png" alt="立誉商学院课堂" />
        <div>
          <Logo />
          <h1>
            课程不止是报名，
            <br />
            还要跟进到完成。
          </h1>
          <p>统一查看课程、课次、出勤和补课记录。</p>
        </div>
      </div>
      <div className="login-panel">
        <a className="back-link" href="#/">
          <ArrowLeft size={18} />
          返回学院首页
        </a>
        <div className="login-form">
          <span className="section-label">学员登录</span>
          <h2>欢迎回来</h2>
          <p>使用报名时登记的手机号登录学习中心。</p>
          <label className="field-label">
            手机号
            <div className="input-with-icon">
              <Phone size={20} />
              <input value={phone} onChange={(e) => setPhone(e.target.value)} />
            </div>
          </label>
          <label className="field-label">
            密码
            <div className="input-with-icon">
              <LockKey size={20} />
              <input
                type={visible ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <button
                onClick={() => setVisible(!visible)}
                aria-label={visible ? "隐藏密码" : "显示密码"}
              >
                <Eye size={20} />
              </button>
            </div>
          </label>
          <div className="login-options">
            <label>
              <input type="checkbox" defaultChecked />
              记住手机号
            </label>
            <span>忘记密码请联系学员服务</span>
          </div>
          {loginError ? (
            <div className="api-error-note">{loginError}</div>
          ) : null}
          <button
            className="button button-orange button-full"
            onClick={login}
            disabled={submitting}
          >
            {submitting ? "正在登录…" : "登录学习中心"}
          </button>
          <p className="login-register-link">
            还没有学员账号？<a href="#/register">填写基础资料并注册</a>
          </p>
          <p className="form-note">
            <WarningCircle size={17} />
            本页面预填本地数据库演示账号，使用 Spring Security Session 登录。
          </p>
        </div>
      </div>
    </div>
  );
}

function RegisterPage() {
  useAuthenticatedRedirect("ROLE_STUDENT", pendingAuthReturn("/student"));
  const [form, setForm] = useState({
    phone: "",
    password: "",
    confirmPassword: "",
    name: "",
    companyName: "",
    industry: "",
    jobTitle: "",
  });
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const update = (key, value) =>
    setForm((current) => ({ ...current, [key]: value }));
  const register = async () => {
    if (!/^1\d{10}$/.test(form.phone)) {
      setErrorMessage("请输入11位手机号。");
      return;
    }
    if (!form.name.trim() || form.password.length < 8) {
      setErrorMessage("请填写姓名，并设置至少8位密码。");
      return;
    }
    if (form.password !== form.confirmPassword) {
      setErrorMessage("两次输入的密码不一致。");
      return;
    }
    setSubmitting(true);
    setErrorMessage("");
    try {
      if (apiEnabled) {
        await academyApi.register({
          phone: form.phone,
          password: form.password,
          name: form.name.trim(),
          companyName: form.companyName.trim(),
          industry: form.industry.trim(),
          jobTitle: form.jobTitle.trim(),
        });
      }
      window.localStorage.removeItem(ADMIN_AUTH_KEY);
      setDemoAuth(true);
      window.location.hash = consumeAuthReturn("/profile");
    } catch (error) {
      setErrorMessage(error.message);
    } finally {
      setSubmitting(false);
    }
  };
  return (
    <div className="login-page register-page">
      <div className="login-visual">
        <img src="/assets/academy-hero.png" alt="立誉商学院课堂" />
        <div>
          <Logo />
          <h1>
            先建立学员资料，
            <br />
            后续报名不再重复填写。
          </h1>
          <p>资料会用于报名联系、课程服务与个人中心，可随时修改。</p>
        </div>
      </div>
      <div className="login-panel">
        <a className="back-link" href="#/login">
          <ArrowLeft size={18} />
          返回登录
        </a>
        <div className="login-form register-form">
          <span className="section-label">学员注册</span>
          <h2>创建学员账号</h2>
          <p>手机号用于登录；企业资料可先简单填写，之后在个人中心补充。</p>
          <div className="admin-form-grid">
            <label className="field-label">
              姓名
              <input
                value={form.name}
                onChange={(e) => update("name", e.target.value)}
              />
            </label>
            <label className="field-label">
              手机号
              <input
                inputMode="numeric"
                value={form.phone}
                onChange={(e) => update("phone", e.target.value)}
              />
            </label>
            <label className="field-label">
              企业名称
              <input
                value={form.companyName}
                onChange={(e) => update("companyName", e.target.value)}
              />
            </label>
            <label className="field-label">
              所属行业
              <input
                value={form.industry}
                onChange={(e) => update("industry", e.target.value)}
                placeholder="例如 家居、服饰、电商服务"
              />
            </label>
            <label className="field-label span-2">
              岗位
              <input
                value={form.jobTitle}
                onChange={(e) => update("jobTitle", e.target.value)}
              />
            </label>
            <label className="field-label">
              设置密码
              <input
                type="password"
                value={form.password}
                onChange={(e) => update("password", e.target.value)}
              />
            </label>
            <label className="field-label">
              确认密码
              <input
                type="password"
                value={form.confirmPassword}
                onChange={(e) => update("confirmPassword", e.target.value)}
              />
            </label>
          </div>
          {errorMessage ? (
            <div className="api-error-note">{errorMessage}</div>
          ) : null}
          <button
            className="button button-orange button-full"
            onClick={register}
            disabled={submitting}
          >
            {submitting ? "正在创建账号…" : "注册并继续"}
          </button>
          <p className="login-register-link">
            已有账号？<a href="#/login">直接登录</a>
          </p>
        </div>
      </div>
    </div>
  );
}

function StudentPage() {
  const [tab, setTab] = useState("全部");
  const tabs = ["全部", "未开始", "进行中", "已完成"];
  const { data: enrolled, error, source } = useStudentCourses();
  const {
    data: profile,
    loading: profileLoading,
    error: profileError,
  } = useStudentProfile();
  const courses =
    tab === "全部"
      ? enrolled
      : enrolled.filter((course) => course.status === tab);
  if (apiEnabled && (error?.status === 401 || profileError?.status === 401)) {
    return (
      <PageShell active="study" compact>
        <main className="container page-main">
          <EmptyState
            title="请先登录学习中心"
            text="登录后才会从数据库读取本人的课程、课次和出勤记录。"
          />
          <a className="button button-orange empty-state-action" href="#/login">
            前往登录
          </a>
        </main>
      </PageShell>
    );
  }
  if (profileLoading || !profile) {
    return (
      <PageShell active="study" compact>
        <main className="container page-main">
          <EmptyState
            title="正在读取学习中心"
            text="正在从本地数据库加载学员资料和课程进度。"
          />
        </main>
      </PageShell>
    );
  }
  const completedSessions = enrolled.reduce(
    (total, course) => total + Number(course.completed || 0),
    0,
  );
  const pendingCourses = enrolled.filter(
    (course) => course.progress < 100,
  ).length;
  return (
    <PageShell active="study" compact>
      <main className="container student-main">
        <section className="student-welcome">
          <div>
            <span>下午好，{profile.name}</span>
            <h1>我的学习中心</h1>
            <p>
              {source === "database"
                ? "以下课程与进度由本地数据库实时计算。"
                : "当前展示离线演示进度。"}
            </p>
          </div>
          <div className="student-summary">
            <div>
              <strong>{enrolled.length}</strong>
              <span>我的课程</span>
            </div>
            <div>
              <strong>{completedSessions}</strong>
              <span>已完成课次</span>
            </div>
            <div>
              <strong>{pendingCourses}</strong>
              <span>待上课</span>
            </div>
          </div>
        </section>
        <div className="student-toolbar">
          <div className="tabs">
            {tabs.map((item) => (
              <button
                key={item}
                className={tab === item ? "active" : ""}
                onClick={() => setTab(item)}
              >
                {item}
              </button>
            ))}
          </div>
          <label>
            <MagnifyingGlass size={19} />
            <input placeholder="搜索我的课程" />
          </label>
        </div>
        <div className="learning-course-list">
          {courses.map((course) => (
            <article key={course.id} className="learning-card">
              <img src={course.image} alt={`${course.title}课程封面`} />
              <div className="learning-card-body">
                <div className="learning-title">
                  <span className={`status status-${course.status}`}>
                    {course.status}
                  </span>
                  <h2>{course.title}</h2>
                  <p>
                    {course.city} · {course.date}
                  </p>
                </div>
                <div className="learning-progress">
                  <div>
                    <span>学习进度</span>
                    <strong>
                      {course.completed}/{course.total} 课次
                    </strong>
                  </div>
                  <div className="progress-track">
                    <span style={{ width: `${course.progress}%` }} />
                  </div>
                  <small>下次安排：{course.nextSession}</small>
                </div>
                <a
                  className="button button-outline"
                  href={`#/student/course/${course.id}`}
                >
                  查看课程
                </a>
              </div>
            </article>
          ))}
        </div>
      </main>
    </PageShell>
  );
}

function StudentCoursePage({ slug = "profit-camp" }) {
  const { data: courses, loading } = useStudentCourses();
  const course = courses.find((item) => item.id === slug);
  const [learningSessions, setLearningSessions] = useState([]);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  useEffect(() => {
    if (!apiEnabled || !course?.enrollmentId) return undefined;
    let active = true;
    setSessionsLoading(true);
    academyApi
      .studentCourseSessions(course.enrollmentId)
      .then((items) => active && setLearningSessions(items))
      .catch(() => active && setLearningSessions([]))
      .finally(() => active && setSessionsLoading(false));
    return () => {
      active = false;
    };
  }, [course?.enrollmentId]);
  if (loading) {
    return <EmptyState title="正在读取课程" text="请稍候。" />;
  }
  if (!course) return <NotFoundPage />;
  return (
    <PageShell active="study" compact>
      <main className="container student-course-page">
        <a className="back-link" href="#/student">
          <ArrowLeft size={18} />
          返回学习中心
        </a>
        <section className="student-course-head">
          <div>
            <span className={`status status-${course.status}`}>
              {course.status}
            </span>
            <h1>{course.title}</h1>
            <p>
              {course.city}班 · {course.date}
            </p>
          </div>
          <div className="large-progress">
            <strong>{course.progress}%</strong>
            <span>
              已完成 {course.completed}/{course.total} 课次
            </span>
            <div className="progress-track">
              <span style={{ width: `${course.progress}%` }} />
            </div>
          </div>
        </section>
        <div className="student-course-layout">
          <section className="session-panel">
            <div className="panel-title">
              <div>
                <h2>课次与出勤</h2>
                <p>进度由已确认出勤课次自动计算。</p>
              </div>
            </div>
            <div className="timeline">
              {learningSessions.map((item) => {
                const attended = item.attendanceStatus === "PRESENT";
                const start = new Date(item.startAt);
                const end = new Date(item.endAt);
                return (
                  <div key={item.id} className={attended ? "done" : ""}>
                    <span className="timeline-icon">
                      {attended ? (
                        <Check size={16} weight="bold" />
                      ) : (
                        <Clock size={16} />
                      )}
                    </span>
                    <div>
                      <small>
                        {start.toLocaleDateString("zh-CN")} ·{" "}
                        {start.toLocaleTimeString("zh-CN", {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                        -
                        {end.toLocaleTimeString("zh-CN", {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </small>
                      <strong>{item.title}</strong>
                      <span>{item.instructorName || "讲师待定"}</span>
                    </div>
                    <em>{attended ? "已到课" : "待上课"}</em>
                  </div>
                );
              })}
              {!learningSessions.length && !sessionsLoading ? (
                <p className="empty-inline-note">该班次尚未建立课次。</p>
              ) : null}
            </div>
          </section>
          <aside className="student-side">
            <section>
              <h3>上课信息</h3>
              <p>
                <MapPin size={18} />
                {course.city}立誉培训中心
              </p>
              <p>
                <CalendarBlank size={18} />
                {course.date}
              </p>
              <p>
                <Phone size={18} />
                课程助教 0579-8888 1026
              </p>
            </section>
            <section>
              <h3>课程资料</h3>
              <p>当前班次尚未在数据库中配置可下载资料。</p>
            </section>
            <section>
              <h3>异常处理</h3>
              <p>需要请假或补课时，由学员发起申请，教务确认后更新记录。</p>
              <a className="text-button" href="#/student/support">
                联系学员服务
                <ArrowRight size={16} />
              </a>
            </section>
          </aside>
        </div>
      </main>
    </PageShell>
  );
}

function ConsultingPage() {
  const { data: siteSettings } = useSiteSettings();
  const consultingImage = siteSettings["consulting.qr.url"];
  return (
    <PageShell active="consulting" compact>
      <main>
        <section className="consulting-hero container">
          <div>
            <span className="section-label">顾问咨询</span>
            <h1>不空谈，陪你把管理方案落到企业现场</h1>
            <p>
              围绕组织、岗位、目标、薪酬和团队协作，按月形成问题清单、行动计划和复盘记录。
            </p>
            <a className="button button-orange" href="#wechat-contact">
              微信联系课程顾问
            </a>
          </div>
          <img src="/assets/course-consulting.png" alt="立誉企业顾问咨询场景" />
        </section>
        <section className="container section service-layout">
          <div className="service-primary">
            <img
              src="/assets/course-consulting.png"
              alt="科学分钱企业顾问服务"
            />
            <div>
              <span>31天顾问周期</span>
              <h2>科学分钱企业咨询服务</h2>
              <p>
                适合正在调整组织架构、薪酬绩效和利润分配机制的成长型电商企业。
              </p>
              <div className="service-stats">
                <div>
                  <strong>1次</strong>
                  <span>企业诊断</span>
                </div>
                <div>
                  <strong>4次</strong>
                  <span>线上复盘</span>
                </div>
                <div>
                  <strong>1套</strong>
                  <span>行动方案</span>
                </div>
              </div>
            </div>
          </div>
          <aside>
            <h3>服务流程</h3>
            <ol>
              <li>
                <strong>确认问题</strong>
                <span>梳理企业当前阶段与核心矛盾</span>
              </li>
              <li>
                <strong>现场诊断</strong>
                <span>访谈关键岗位并核对经营数据</span>
              </li>
              <li>
                <strong>共同设计</strong>
                <span>形成机制草案与执行责任表</span>
              </li>
              <li>
                <strong>复盘推进</strong>
                <span>按周检查动作并修订方案</span>
              </li>
            </ol>
          </aside>
        </section>
        <section id="wechat-contact" className="consulting-form-band">
          <div className="container consulting-form-layout">
            <div>
              <h2>预约一次需求沟通</h2>
              <p>
                使用微信扫描右侧二维码，添加课程顾问后说明企业阶段与当前关注的问题。
              </p>
            </div>
            <div className="wechat-contact-panel">
              <div className="wechat-qr-visual">
                {consultingImage ? (
                  <img src={consultingImage} alt="企业顾问微信二维码" />
                ) : (
                  <QRCodeSVG
                    value={siteSettings["consulting.qr.value"]}
                    size={188}
                    level="H"
                    marginSize={2}
                  />
                )}
              </div>
              <div>
                <span className="wechat-kicker">企业顾问</span>
                <h3>{siteSettings["consulting.qr.title"]}</h3>
                <p>{siteSettings["consulting.qr.description"]}</p>
              </div>
            </div>
          </div>
        </section>
      </main>
    </PageShell>
  );
}

function StudentSupportPage() {
  const { data: profile, loading, error } = useStudentProfile();
  const { data: siteSettings } = useSiteSettings();
  if (apiEnabled && error?.status === 401) {
    return (
      <PageShell active="study" compact>
        <main className="container page-main">
          <EmptyState
            title="请先登录学习中心"
            text="学员服务仅处理已报名课程相关事项，登录后再进入。"
          />
          <a className="button button-orange empty-state-action" href="#/login">
            前往登录
          </a>
        </main>
      </PageShell>
    );
  }
  if (loading || !profile) {
    return (
      <PageShell active="study" compact>
        <main className="container page-main">
          <EmptyState title="正在读取学员服务" text="正在确认当前学员账号。" />
        </main>
      </PageShell>
    );
  }
  return (
    <PageShell active="study" compact>
      <main className="container student-support-page">
        <a className="back-link" href="#/profile">
          <ArrowLeft size={18} />
          返回个人中心
        </a>
        <section className="student-support-heading">
          <div>
            <span className="section-label">已报名学员专用</span>
            <h1>{profile.name}，课程服务在这里处理</h1>
            <p>
              开课地点、请假、补课、课程资料和发票问题由学员服务统一跟进；经营诊断请使用公开的企业顾问入口。
            </p>
          </div>
          <div className="student-support-account">
            <span>当前学员</span>
            <strong>{profile.name}</strong>
            <small>{profile.companyName}</small>
          </div>
        </section>
        <section className="student-support-contact">
          <DemoQrPanel
            value={siteSettings["student.qr.value"]}
            imageUrl={siteSettings["student.qr.imageUrl"]}
            title={siteSettings["student.qr.title"]}
            text={siteSettings["student.qr.description"]}
            badge="学员专用入口"
          />
          <div className="student-support-boundary">
            <article>
              <CheckCircle size={22} weight="fill" />
              <span>
                <strong>这里处理</strong>
                开课通知、请假补课、资料领取、订单与发票
              </span>
            </article>
            <article>
              <ArrowRight size={22} />
              <span>
                <strong>企业经营咨询</strong>
                请前往顾问咨询页，不与学员服务二维码混用
              </span>
            </article>
          </div>
        </section>
      </main>
    </PageShell>
  );
}

function ProfilePage() {
  const {
    data: profile,
    loading: profileLoading,
    error: profileError,
    reload,
  } = useStudentProfile();
  const { data: courses } = useStudentCourses();
  const [editing, setEditing] = useState(false);
  const [saveMessage, setSaveMessage] = useState("");
  const [profileDraft, setProfileDraft] = useState(profile);
  useEffect(() => setProfileDraft(profile), [profile]);
  const completedSessions = courses.reduce(
    (total, course) => total + Number(course.completed || 0),
    0,
  );
  const completedCourses = courses.filter(
    (course) => course.progress >= 100,
  ).length;
  const logout = async () => {
    try {
      if (apiEnabled) await academyApi.logout();
    } finally {
      setDemoAuth(false);
      window.location.hash = "/login";
    }
  };
  const saveProfile = async () => {
    if (!profileDraft.name?.trim()) {
      setSaveMessage("姓名不能为空。");
      return;
    }
    try {
      if (apiEnabled) {
        await academyApi.updateStudentProfile({
          name: profileDraft.name.trim(),
          companyName: profileDraft.companyName?.trim() || "",
          industry: profileDraft.industry?.trim() || "",
          jobTitle: profileDraft.jobTitle?.trim() || "",
        });
        await reload();
      }
      setEditing(false);
      setSaveMessage("个人资料已保存。");
    } catch (error) {
      setSaveMessage(error.message);
    }
  };
  if (apiEnabled && profileError?.status === 401) {
    return (
      <PageShell active="study" compact>
        <main className="container page-main">
          <EmptyState
            title="请先登录个人中心"
            text="登录后才能读取和修改数据库中的学员资料。"
          />
          <a className="button button-orange empty-state-action" href="#/login">
            前往登录
          </a>
        </main>
      </PageShell>
    );
  }
  if (profileLoading || !profile) {
    return (
      <PageShell active="study" compact>
        <main className="container page-main">
          <EmptyState title="正在读取个人资料" text="正在从本地数据库加载。" />
        </main>
      </PageShell>
    );
  }
  return (
    <PageShell active="profile" compact>
      <main className="container profile-page">
        <section className="profile-head">
          <div className="profile-avatar">{profile.name.slice(0, 1)}</div>
          <div>
            <span className="section-label">个人中心</span>
            <h1>{profile.name}</h1>
            <p>
              {profile.companyName} · {profile.jobTitle} · {profile.phone}
            </p>
          </div>
          <button className="button button-outline" onClick={logout}>
            <SignOut size={18} />
            退出登录
          </button>
        </section>
        <section className="profile-card profile-details-card">
          <div className="panel-title">
            <div>
              <h2>基本资料</h2>
              <p>报名时自动带入这些信息，手机号作为登录账号暂不在这里修改。</p>
            </div>
            {!editing ? (
              <button
                className="button button-outline button-small"
                onClick={() => setEditing(true)}
              >
                <NotePencil size={17} />
                编辑资料
              </button>
            ) : null}
          </div>
          {editing ? (
            <div className="admin-form-grid">
              <label className="field-label">
                姓名
                <input
                  value={profileDraft.name || ""}
                  onChange={(e) =>
                    setProfileDraft((current) => ({
                      ...current,
                      name: e.target.value,
                    }))
                  }
                />
              </label>
              <label className="field-label">
                手机号
                <input value={profile.phone || ""} readOnly />
              </label>
              <label className="field-label">
                企业名称
                <input
                  value={profileDraft.companyName || ""}
                  onChange={(e) =>
                    setProfileDraft((current) => ({
                      ...current,
                      companyName: e.target.value,
                    }))
                  }
                />
              </label>
              <label className="field-label">
                所属行业
                <input
                  value={profileDraft.industry || ""}
                  onChange={(e) =>
                    setProfileDraft((current) => ({
                      ...current,
                      industry: e.target.value,
                    }))
                  }
                />
              </label>
              <label className="field-label span-2">
                岗位
                <input
                  value={profileDraft.jobTitle || ""}
                  onChange={(e) =>
                    setProfileDraft((current) => ({
                      ...current,
                      jobTitle: e.target.value,
                    }))
                  }
                />
              </label>
              <div className="form-actions span-2">
                <button
                  className="button button-outline"
                  onClick={() => {
                    setProfileDraft(profile);
                    setEditing(false);
                  }}
                >
                  取消
                </button>
                <button className="button button-orange" onClick={saveProfile}>
                  保存资料
                </button>
              </div>
            </div>
          ) : (
            <dl className="profile-details-list">
              <div>
                <dt>姓名</dt>
                <dd>{profile.name}</dd>
              </div>
              <div>
                <dt>手机号</dt>
                <dd>{profile.phone}</dd>
              </div>
              <div>
                <dt>企业</dt>
                <dd>{profile.companyName || "未填写"}</dd>
              </div>
              <div>
                <dt>行业</dt>
                <dd>{profile.industry || "未填写"}</dd>
              </div>
              <div>
                <dt>岗位</dt>
                <dd>{profile.jobTitle || "未填写"}</dd>
              </div>
            </dl>
          )}
          {saveMessage ? (
            <div className="form-inline-message">{saveMessage}</div>
          ) : null}
        </section>
        <div className="profile-grid">
          <section className="profile-card profile-summary">
            <h2>学习概览</h2>
            <div>
              <span>
                <strong>{courses.length}</strong>门课程
              </span>
              <span>
                <strong>{completedSessions}</strong>个已完成课次
              </span>
              <span>
                <strong>{completedCourses}</strong>门结业课程
              </span>
            </div>
            <a href="#/student">
              进入学习中心
              <ArrowRight size={17} />
            </a>
          </section>
          <section className="profile-card">
            <h2>课程服务</h2>
            <a href="#/student">
              <BookOpenText size={21} />
              <span>
                <strong>我的课程</strong>
                <small>学习进度、课次与出勤记录</small>
              </span>
              <CaretRight size={18} />
            </a>
            <a href="#/orders">
              <ShoppingBagOpen size={21} />
              <span>
                <strong>课程订单</strong>
                <small>报名记录、付款状态与发票</small>
              </span>
              <CaretRight size={18} />
            </a>
          </section>
          <section className="profile-card">
            <h2>其他服务</h2>
            <a href="#/student/support">
              <ChatCircleDots size={21} />
              <span>
                <strong>学员服务</strong>
                <small>请假、补课、资料与发票问题</small>
              </span>
              <CaretRight size={18} />
            </a>
          </section>
        </div>
      </main>
    </PageShell>
  );
}

function OrdersPage() {
  const { data: databaseOrders, error, source } = useStudentOrders();
  const orders = databaseOrders.map((order) => {
    const statusMap = {
      PAID: "已付款",
      UNPAID: "待付款",
      REFUNDED: "已退款",
    };
    return {
      id: order.id,
      title: order.courseTitle || "课程已删除",
      image: order.coverUrl || "/assets/academy-hero.png",
      city: order.city || "待定",
      date:
        order.startAt && order.endAt
          ? `${new Date(order.startAt).toLocaleDateString("zh-CN")} 至 ${new Date(order.endAt).toLocaleDateString("zh-CN")}`
          : "班次待定",
      orderNo: order.orderNumber,
      price: Number(order.totalAmount),
      status: statusMap[order.paymentStatus] || order.orderStatus,
    };
  });
  return (
    <PageShell active="profile" compact>
      <main className="container narrow-page">
        <a className="back-link" href="#/profile">
          <ArrowLeft size={18} />
          返回个人中心
        </a>
        <div className="page-heading small">
          <span className="section-label">课程订单</span>
          <h1>我的报名记录</h1>
          <p>
            查询报名人、班次、订单和付款状态。{" "}
            <span className="data-source-note">
              {source === "database"
                ? "当前来自本地数据库"
                : source === "offline"
                  ? "当前为离线演示数据"
                  : "数据读取失败"}
            </span>
          </p>
        </div>
        {error?.status === 401 ? (
          <div className="api-error-note">请先登录后查看数据库订单。</div>
        ) : null}
        <div className="order-list">
          {orders.map((course) => {
            const status = course.status;
            const orderNo = course.orderNo;
            return (
              <article key={course.id}>
                <div className="order-row-top">
                  <span>订单号 {orderNo}</span>
                  <em>{status}</em>
                </div>
                <div className="order-row-body">
                  <img src={course.image} alt="课程封面" />
                  <div>
                    <h2>{course.title}</h2>
                    <p>
                      {course.city} · {course.date}
                    </p>
                  </div>
                  <strong>¥{money(course.price)}</strong>
                </div>
              </article>
            );
          })}
        </div>
        {!orders.length && !error ? (
          <EmptyState
            title="暂无报名记录"
            text="提交报名并生成订单后会在这里显示。"
          />
        ) : null}
      </main>
    </PageShell>
  );
}

function EmptyState({ title, text }) {
  return (
    <div className="empty-state">
      <MagnifyingGlass size={46} />
      <h3>{title}</h3>
      <p>{text}</p>
    </div>
  );
}

function AdminLoginPage() {
  useAuthenticatedRedirect("ROLE_DEVELOPER", "/admin");
  const [username, setUsername] = useState("developer");
  const [password, setPassword] = useState("dev-only-change-me");
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const login = async () => {
    setSubmitting(true);
    setErrorMessage("");
    try {
      if (apiEnabled) await academyApi.login(username, password);
      window.localStorage.setItem(ADMIN_AUTH_KEY, "1");
      setDemoAuth(false);
      window.location.hash = "/admin";
    } catch (error) {
      setErrorMessage(error.message);
    } finally {
      setSubmitting(false);
    }
  };
  return (
    <div className="admin-login-page">
      <section className="admin-login-card">
        <Logo admin />
        <span className="section-label">管理端登录</span>
        <h1>进入学院管理台</h1>
        <p>课程、班次、讲师、学员和出勤接口由 Spring Security Session 保护。</p>
        <label className="field-label">
          管理员账号
          <input
            value={username}
            onChange={(event) => setUsername(event.target.value)}
          />
        </label>
        <label className="field-label">
          密码
          <input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </label>
        {errorMessage ? (
          <div className="api-error-note">{errorMessage}</div>
        ) : null}
        <button
          className="button button-orange button-full"
          onClick={login}
          disabled={submitting}
        >
          {submitting ? "正在验证…" : "登录管理台"}
        </button>
        <a className="back-link" href="#/">
          <ArrowLeft size={18} />
          返回学院首页
        </a>
      </section>
    </div>
  );
}

function AdminShell({ children, active = "dashboard" }) {
  const { openDialog } = useDemoDialog();
  const logout = async () => {
    try {
      if (apiEnabled) await academyApi.logout();
    } finally {
      window.localStorage.removeItem(ADMIN_AUTH_KEY);
      window.location.hash = "/admin/login";
    }
  };
  const groups = [
    {
      label: "运营管理",
      items: [
        {
          id: "dashboard",
          label: "经营概览",
          href: "#/admin",
          icon: ChartLineUp,
        },
        {
          id: "courses",
          label: "课程与班次",
          href: "#/admin/courses",
          icon: ChalkboardTeacher,
        },
        {
          id: "instructors",
          label: "讲师资料库",
          href: "#/admin/instructors",
          icon: IdentificationBadge,
        },
        {
          id: "site",
          label: "展示与联系配置",
          href: "#/admin/site-content",
          icon: Monitor,
        },
      ],
    },
    {
      label: "教务服务",
      items: [
        {
          id: "students",
          label: "学员与报名",
          href: "#/admin/students",
          icon: UsersThree,
        },
        {
          id: "attendance",
          label: "出勤与进度",
          href: "#/admin/attendance",
          icon: ClipboardText,
        },
      ],
    },
  ];
  return (
    <div className="admin-app">
      <aside className="admin-sidebar">
        <Logo admin />
        <nav>
          {groups.map((group) => (
            <div className="admin-nav-group" key={group.label}>
              <span className="admin-nav-label">{group.label}</span>
              {group.items.map((item) => {
                const Icon = item.icon;
                return (
                  <a
                    key={item.id}
                    className={active === item.id ? "active" : ""}
                    href={item.href}
                  >
                    <Icon size={20} />
                    <span>{item.label}</span>
                  </a>
                );
              })}
            </div>
          ))}
        </nav>
        <div className="admin-side-bottom">
          <a href="#/">
            <House size={19} />
            <span>返回学员站</span>
          </a>
          <button onClick={logout}>
            <SignOut size={19} />
            <span>退出管理台</span>
          </button>
        </div>
      </aside>
      <div className="admin-content">
        <header className="admin-header">
          <div>
            <strong>立誉商学院</strong>
            <span>内容运营与教务管理</span>
          </div>
          <div>
            {!apiEnabled ? (
              <button
                className="icon-button"
                aria-label="通知"
                onClick={() => openDialog("notifications")}
              >
                <Bell size={20} />
              </button>
            ) : null}
            <div className="admin-user">
              <span>管理员</span>
              <strong>周老师</strong>
            </div>
          </div>
        </header>
        {children}
      </div>
    </div>
  );
}

function AdminTitle({ title, text, action }) {
  return (
    <div className="admin-title">
      <div>
        <h1>{title}</h1>
        <p>{text}</p>
      </div>
      {action}
    </div>
  );
}

function AdminDashboard() {
  const { openDialog } = useDemoDialog();
  const { data: summary, source, error } = useAdminDashboard();
  if (error?.status === 401 || error?.status === 403) return <AdminLoginPage />;
  const metrics = summary || {
    students: 0,
    activeOfferings: 0,
    pendingEnrollments: 0,
    attendanceRate: 0,
  };
  return (
    <AdminShell active="dashboard">
      <main className="admin-main">
        <AdminTitle
          title="经营概览"
          text={
            source === "database"
              ? "课程、报名和学员进度均由本地数据库实时统计。"
              : "真实数据暂不可用。"
          }
          action={null}
        />
        <div className="metric-grid">
          <Metric
            icon={UsersThree}
            label="在册学员"
            value={String(metrics.students)}
            note="数据库有效学员"
          />
          <Metric
            icon={ChalkboardTeacher}
            label="进行中班次"
            value={String(metrics.activeOfferings)}
            note="进行中与招生中"
          />
          <Metric
            icon={Ticket}
            label="待跟进报名"
            value={String(metrics.pendingEnrollments)}
            note="待联系或已联系"
            warn
          />
          <Metric
            icon={TrendUp}
            label="平均到课率"
            value={`${metrics.attendanceRate}%`}
            note="近30天"
          />
        </div>
        {error?.status === 401 || error?.status === 403 ? (
          <div className="api-error-note">
            管理端接口尚未登录，请先使用管理员账号验证。
          </div>
        ) : null}
        {!apiEnabled ? (
          <div className="admin-dashboard-grid">
            <section className="admin-panel">
              <div className="panel-title">
                <div>
                  <h2>今日课程</h2>
                  <p>2026年08月26日</p>
                </div>
                <a className="text-button" href="#/admin/courses">
                  全部班次
                  <ArrowRight size={16} />
                </a>
              </div>
              <div className="today-classes">
                <button
                  onClick={() =>
                    openDialog("classDetail", {
                      name: "杭州第281期",
                      courseName: "科学分钱实战营",
                      enrollment: "117/160",
                      status: "进行中",
                    })
                  }
                >
                  <span>09:00</span>
                  <div>
                    <strong>科学分钱实战营</strong>
                    <small>杭州第281期 · A厅 · 陈晨老师</small>
                  </div>
                  <em>进行中</em>
                </button>
                <button
                  onClick={() =>
                    openDialog("classDetail", {
                      name: "义乌第96期",
                      courseName: "1688店铺增长训练营",
                      enrollment: "86/120",
                      status: "待开始",
                    })
                  }
                >
                  <span>14:00</span>
                  <div>
                    <strong>1688店铺增长训练营</strong>
                    <small>义乌第96期 · 3号教室 · 赵世宁老师</small>
                  </div>
                  <em>待开始</em>
                </button>
              </div>
            </section>
            <section className="admin-panel">
              <div className="panel-title">
                <div>
                  <h2>待办事项</h2>
                  <p>教务需要处理的工作</p>
                </div>
              </div>
              <div className="todo-list">
                <label>
                  <input type="checkbox" />
                  确认17条新报名
                </label>
                <label>
                  <input type="checkbox" />
                  录入杭州班上午出勤
                </label>
                <label>
                  <input type="checkbox" />
                  审核3条请假申请
                </label>
                <label>
                  <input type="checkbox" />
                  发布广州班开课提醒
                </label>
              </div>
            </section>
          </div>
        ) : null}
        {!apiEnabled ? (
          <section className="admin-panel">
            <div className="panel-title">
              <div>
                <h2>近期班次</h2>
                <p>按开课时间排序</p>
              </div>
              <button
                className="button button-outline button-small"
                onClick={() => openDialog("classEditor")}
              >
                <Plus size={18} />
                新建班次
              </button>
            </div>
            <AdminClassTable />
          </section>
        ) : null}
      </main>
    </AdminShell>
  );
}

function Metric({ icon: Icon, label, value, note, warn }) {
  return (
    <div className={warn ? "metric-card warn" : "metric-card"}>
      <span>
        <Icon size={22} />
      </span>
      <div>
        <small>{label}</small>
        <strong>{value}</strong>
        <em>{note}</em>
      </div>
    </div>
  );
}

function AdminClassTable() {
  const { openDialog } = useDemoDialog();
  const rows = [
    ["科学分钱实战营", "杭州第281期", "09-04 至 09-07", "117/160", "报名中"],
    ["1688店铺增长训练营", "义乌第96期", "09-18 至 09-20", "86/120", "报名中"],
    ["AI商品视觉增长课", "义乌第18期", "10-10 至 10-11", "64/100", "待开课"],
    ["高效团队管理工作坊", "广州第42期", "10-16 至 10-18", "73/90", "待开课"],
  ];
  return (
    <div className="admin-table">
      <div className="admin-tr admin-th">
        <span>课程</span>
        <span>班次</span>
        <span>日期</span>
        <span>报名</span>
        <span>状态</span>
        <span></span>
      </div>
      {rows.map((row) => (
        <div className="admin-tr" key={row[1]}>
          {row.map((cell, i) => (
            <span key={cell} className={i === 4 ? "table-status" : ""}>
              {cell}
            </span>
          ))}
          <button
            className="icon-button"
            aria-label={`查看${row[1]}详情`}
            onClick={() =>
              openDialog("classDetail", {
                courseName: row[0],
                name: row[1],
                enrollment: row[3],
                status: row[4],
              })
            }
          >
            <CaretRight size={18} />
          </button>
        </div>
      ))}
    </div>
  );
}

function AdminCourses() {
  const { data: courses, source, loading, error } = useAdminCourses();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("ALL");
  const [sort, setSort] = useState("UPDATED");
  if (error?.status === 401 || error?.status === 403) return <AdminLoginPage />;
  const visibleCourses = [...courses]
    .filter(
      (course) =>
        (status === "ALL" || course.status === status) &&
        `${course.title}${course.teacher}${course.city}`.includes(query.trim()),
    )
    .sort((left, right) =>
      sort === "PRICE"
        ? left.price - right.price
        : sort === "HOMEPAGE"
          ? left.homepageOrder - right.homepageOrder
          : 0,
    );
  return (
    <AdminShell active="courses">
      <main className="admin-main">
        <AdminTitle
          title="课程与班次"
          text={
            source === "database"
              ? "课程列表来自本地数据库，编辑后通过管理接口保存。"
              : "维护课程内容、详情图片、主讲导师、公开状态和线下班次。"
          }
          action={
            <a className="button button-orange" href="#/admin/courses/new">
              <Plus size={18} />
              新建课程
            </a>
          }
        />
        <div className="admin-subnav">
          <a className="active" href="#/admin/courses">
            课程列表
          </a>
          <a href="#/admin/instructors">讲师资料库</a>
          <a href="#/admin/site-content">首页展示配置</a>
        </div>
        <div className="admin-toolbar">
          <label>
            <MagnifyingGlass size={19} />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="搜索课程、讲师或开课城市"
            />
          </label>
          <select
            value={status}
            onChange={(event) => setStatus(event.target.value)}
          >
            <option value="ALL">全部状态</option>
            <option value="PUBLISHED">已发布</option>
            <option value="DRAFT">草稿</option>
            <option value="ARCHIVED">已归档</option>
          </select>
          <select
            value={sort}
            onChange={(event) => setSort(event.target.value)}
          >
            <option value="UPDATED">最近更新</option>
            <option value="PRICE">价格升序</option>
            <option value="HOMEPAGE">首页顺序</option>
          </select>
        </div>
        <div className="admin-course-grid">
          {visibleCourses.map((course) => (
            <article key={course.id}>
              <div className="admin-course-cover">
                <img src={course.image} alt={`${course.title}课程封面`} />
                <span
                  className={
                    course.status === "DRAFT"
                      ? "course-publish-state draft"
                      : "course-publish-state"
                  }
                >
                  {course.status === "DRAFT" ? "草稿" : "已发布"}
                </span>
              </div>
              <div>
                <div className="course-admin-tags">
                  <span>{course.category}</span>
                  {course.homepageVisible ? <em>首页展示</em> : null}
                </div>
                <h2>{course.title}</h2>
                <p>
                  {course.city} · {course.date}
                </p>
                <div className="admin-course-owner">
                  <span>
                    <UserCircle size={16} />
                    主讲：{course.teacher}
                  </span>
                  <span>
                    <ImageSquare size={16} />
                    班次在课程管理页查看
                  </span>
                </div>
                <div className="admin-course-numbers">
                  <small>
                    {course.status === "PUBLISHED" ? "已公开" : "未公开"}
                  </small>
                  <strong>¥{money(course.price)}</strong>
                </div>
                <footer>
                  <a
                    className="text-button"
                    href={`#/admin/preview/${course.id}`}
                  >
                    <Eye size={17} />
                    预览前台
                  </a>
                  <a
                    className="button button-outline button-small"
                    href={`#/admin/courses/${course.id}/edit`}
                  >
                    管理课程
                  </a>
                </footer>
              </div>
            </article>
          ))}
        </div>
        {!loading && !visibleCourses.length ? (
          <EmptyState title="没有匹配的课程" text="请调整搜索或状态筛选。" />
        ) : null}
      </main>
    </AdminShell>
  );
}

function AdminBreadcrumb({ current }) {
  return (
    <nav className="admin-breadcrumb" aria-label="面包屑">
      <a href="#/admin/courses">课程与班次</a>
      <CaretRight size={14} />
      <span>{current}</span>
    </nav>
  );
}

function AdminCourseEditor({ mode = "edit", course = demoCourses[0] }) {
  const isNew = mode === "new";
  const [activeTab, setActiveTab] = useState("content");
  const [saveState, setSaveState] = useState({ status: "idle", message: "" });
  const { data: instructors } = useAdminInstructors();
  const [instructorId, setInstructorId] = useState(
    course.mainInstructorId ? String(course.mainInstructorId) : "",
  );
  useEffect(() => {
    if (!instructorId && instructors.length) {
      setInstructorId(String(instructors[0].id));
    }
  }, [instructorId, instructors]);
  const currentInstructor = instructors.find(
    (instructor) => String(instructor.id) === instructorId,
  );
  const [draft, setDraft] = useState({
    slug: isNew ? "" : course.id,
    title: isNew ? "" : course.title,
    category: course.category || "团队管理",
    price: isNew ? "" : String(course.price),
    city: course.city || "杭州",
    duration: isNew ? "" : course.duration,
    summary: isNew ? "" : course.summary,
    coverUrl: isNew ? "" : course.image,
    published: isNew ? false : course.status !== "DRAFT",
    enrollmentEnabled: course.enrollmentEnabled ?? true,
  });
  const updateDraft = (key, value) =>
    setDraft((current) => ({ ...current, [key]: value }));
  const saveCourse = async () => {
    if (!draft.slug.trim() || !draft.title.trim() || draft.price === "") {
      setSaveState({
        status: "error",
        message: "请先填写课程标识、课程名称和报名价格。",
      });
      return;
    }
    const payload = {
      slug: draft.slug.trim(),
      title: draft.title.trim(),
      category: draft.category,
      summary: draft.summary.trim(),
      description: course.audience || "适合企业负责人及核心业务团队。",
      coverUrl: draft.coverUrl.trim() || null,
      defaultCity: draft.city,
      durationText: draft.duration.trim(),
      price: Number(draft.price),
      status: draft.published ? "PUBLISHED" : "DRAFT",
      enrollmentEnabled: draft.enrollmentEnabled,
      homepageVisible: isNew ? false : Boolean(course.homepageVisible),
      homepageOrder: isNew ? 0 : Number(course.homepageOrder || 0),
      mainInstructorId: instructorId ? Number(instructorId) : null,
    };
    setSaveState({ status: "saving", message: "正在写入数据库…" });
    try {
      if (apiEnabled) {
        if (isNew) await academyApi.createCourse(payload);
        else await academyApi.updateCourse(course.databaseId, payload);
      }
      setSaveState({
        status: "saved",
        message: apiEnabled
          ? "课程已写入数据库，公开页和学员端会读取最新内容。"
          : "离线演示状态已更新；连接本地服务后会写入数据库。",
      });
      if (isNew && apiEnabled) window.location.hash = "/admin/courses";
    } catch (error) {
      setSaveState({ status: "error", message: error.message });
    }
  };
  return (
    <AdminShell active="courses">
      <main className="admin-main admin-editor-main">
        <AdminBreadcrumb current={isNew ? "新建课程" : "编辑课程"} />
        <AdminTitle
          title={isNew ? "新建课程" : `编辑：${course.title}`}
          text="课程资料只维护一次，公开详情、报名页和学员端共用同一份内容。"
          action={
            <div className="admin-title-actions">
              <a
                className="button button-outline"
                href={`#/admin/preview/${draft.slug || course.id}`}
              >
                <Eye size={18} />
                预览前台
              </a>
              <button
                className="button button-orange"
                onClick={saveCourse}
                disabled={saveState.status === "saving"}
              >
                <FloppyDisk size={18} />
                {saveState.status === "saving" ? "保存中…" : "保存课程"}
              </button>
            </div>
          }
        />
        {saveState.status === "saved" ? (
          <div className="toast database-save-toast">
            <CheckCircle size={20} weight="fill" /> {saveState.message}
          </div>
        ) : null}
        {saveState.status === "error" ? (
          <div className="api-error-note">{saveState.message}</div>
        ) : null}
        <section className="course-editor-preview admin-panel">
          <img
            src={draft.coverUrl || "/assets/academy-hero.png"}
            alt="课程前台预览"
          />
          <div>
            <span className="section-label">前台效果预览</span>
            <h2>{draft.title || "待填写课程名称"}</h2>
            <p>
              {draft.summary || "填写课程摘要后，这里会同步显示前台卡片文案。"}
            </p>
            <div>
              <span>{draft.category}</span>
              <span>{draft.city}</span>
              <span>{draft.duration || "时长待定"}</span>
              <strong>¥{money(Number(draft.price || 0))}</strong>
            </div>
          </div>
        </section>
        <div
          className="course-editor-tabs"
          role="tablist"
          aria-label="课程管理内容"
        >
          <button
            className={activeTab === "content" ? "active" : ""}
            onClick={() => setActiveTab("content")}
          >
            课程资料
          </button>
          <button
            className={activeTab === "offerings" ? "active" : ""}
            onClick={() => setActiveTab("offerings")}
            disabled={isNew}
          >
            班次管理
          </button>
          {isNew ? <span>保存课程后即可新建班次</span> : null}
        </div>
        {activeTab === "content" ? (
          <div className="admin-editor-layout">
            <div className="admin-editor-sections">
              <section className="admin-panel editor-section">
                <div className="panel-title">
                  <div>
                    <h2>基础信息</h2>
                    <p>用于课程列表、详情页和报名记录。</p>
                  </div>
                  <span className="section-complete">
                    <CheckCircle size={17} weight="fill" />
                    已填写
                  </span>
                </div>
                <div className="admin-form-grid">
                  <label className="field-label span-2">
                    课程名称
                    <input
                      value={draft.title}
                      onChange={(event) =>
                        updateDraft("title", event.target.value)
                      }
                      placeholder="输入公开课程名称"
                    />
                  </label>
                  <label className="field-label span-2">
                    课程标识（URL）
                    <input
                      value={draft.slug}
                      onChange={(event) =>
                        updateDraft("slug", event.target.value)
                      }
                      placeholder="例如 profit-camp，仅小写字母、数字和连字符"
                    />
                  </label>
                  <label className="field-label">
                    课程分类
                    <select
                      value={draft.category}
                      onChange={(event) =>
                        updateDraft("category", event.target.value)
                      }
                    >
                      <option>团队管理</option>
                      <option>店铺运营</option>
                      <option>AI提效</option>
                      <option>供应链</option>
                    </select>
                  </label>
                  <label className="field-label">
                    报名价格
                    <input
                      type="number"
                      min="0"
                      value={draft.price}
                      onChange={(event) =>
                        updateDraft("price", event.target.value)
                      }
                      placeholder="例如 15960"
                    />
                  </label>
                  <label className="field-label">
                    默认城市
                    <select
                      value={draft.city}
                      onChange={(event) =>
                        updateDraft("city", event.target.value)
                      }
                    >
                      <option>杭州</option>
                      <option>义乌</option>
                      <option>广州</option>
                      <option>深圳</option>
                    </select>
                  </label>
                  <label className="field-label">
                    课程时长
                    <input
                      value={draft.duration}
                      onChange={(event) =>
                        updateDraft("duration", event.target.value)
                      }
                      placeholder="例如 4天3夜"
                    />
                  </label>
                  <label className="field-label span-2">
                    课程摘要
                    <textarea
                      value={draft.summary}
                      onChange={(event) =>
                        updateDraft("summary", event.target.value)
                      }
                      placeholder="建议控制在80字以内"
                    />
                  </label>
                </div>
              </section>
              <section className="admin-panel editor-section">
                <div className="panel-title">
                  <div>
                    <h2>课程封面</h2>
                    <p>封面地址会与课程一起写入数据库。</p>
                  </div>
                </div>
                <div className="admin-form-grid">
                  <label className="field-label span-2">
                    封面图片地址
                    <input
                      value={draft.coverUrl}
                      onChange={(event) =>
                        updateDraft("coverUrl", event.target.value)
                      }
                      placeholder="请输入已上传的封面地址"
                    />
                  </label>
                  <p className="config-helper-text span-2">
                    详情长图尚无数据表与上传接口，已移除原先的伪上传和伪删除按钮。
                  </p>
                </div>
              </section>
              <section className="admin-panel editor-section">
                <div className="panel-title">
                  <div>
                    <h2>绑定主讲导师</h2>
                    <p>
                      从讲师资料库选择，避免同一位讲师在不同课程中重复编辑。
                    </p>
                  </div>
                  <a className="text-button" href="#/admin/instructors">
                    <LinkSimple size={17} />
                    管理讲师库
                  </a>
                </div>
                <div className="teacher-binding">
                  <label className="field-label">
                    主讲导师
                    <select
                      value={instructorId}
                      onChange={(event) => setInstructorId(event.target.value)}
                    >
                      {instructors.map((instructor) => (
                        <option key={instructor.id} value={instructor.id}>
                          {instructor.displayName}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="teacher-record">
                    <img
                      src={
                        currentInstructor?.avatarUrl ||
                        course.teacherAvatar ||
                        "/assets/instructor-yunhe.png"
                      }
                      alt={`${currentInstructor?.displayName || course.teacher}讲师形象照`}
                    />
                    <div>
                      <span className="verified-label">
                        <CheckCircle size={15} weight="fill" />
                        公开展示资料
                      </span>
                      <strong>
                        {currentInstructor?.displayName || course.teacher}
                      </strong>
                      <p>
                        {currentInstructor?.specialty ||
                          course.teacherSpecialty}
                      </p>
                      <small>
                        课程页会直接读取讲师库中的称谓、头像、专业方向和简介。
                      </small>
                    </div>
                    <a
                      className="button button-outline button-small"
                      href="#/admin/instructors"
                    >
                      查看资料
                    </a>
                  </div>
                </div>
              </section>
            </div>
            <aside className="admin-editor-side">
              <section className="admin-panel publish-panel">
                <h3>发布设置</h3>
                <label className="switch-row">
                  <span>
                    <strong>公开课程</strong>
                    <small>在课程中心允许访客查看</small>
                  </span>
                  <input
                    type="checkbox"
                    checked={draft.published}
                    onChange={(event) =>
                      updateDraft("published", event.target.checked)
                    }
                  />
                </label>
                <label className="switch-row">
                  <span>
                    <strong>允许报名</strong>
                    <small>显示报名按钮和可选班次</small>
                  </span>
                  <input
                    type="checkbox"
                    checked={draft.enrollmentEnabled}
                    onChange={(event) =>
                      updateDraft("enrollmentEnabled", event.target.checked)
                    }
                  />
                </label>
                <div className="publish-meta">
                  <span>最近更新</span>
                  <strong>2026-08-27 11:42</strong>
                  <span>更新人员</span>
                  <strong>周老师</strong>
                </div>
              </section>
              <section className="admin-panel reuse-note">
                <GearSix size={22} />
                <h3>内容复用规则</h3>
                <p>
                  课程名称、封面、详情图与导师关系只在这里维护。班次仅保存日期、地点、名额和上课安排。
                </p>
              </section>
              <div className="sticky-editor-actions">
                <a className="button button-outline" href="#/admin/courses">
                  返回列表
                </a>
                <button
                  className="button button-orange"
                  onClick={saveCourse}
                  disabled={saveState.status === "saving"}
                >
                  {saveState.status === "saving" ? "保存中…" : "保存并发布"}
                </button>
              </div>
            </aside>
          </div>
        ) : (
          <CourseOfferingsManager course={course} />
        )}
      </main>
    </AdminShell>
  );
}

function CourseOfferingsManager({ course }) {
  const {
    data: offerings,
    loading,
    reload,
  } = useAdminCourseOfferings(course.databaseId);
  const [draft, setDraft] = useState({
    offeringCode: "",
    title: "",
    city: course.city || "杭州",
    venue: "",
    startAt: "",
    endAt: "",
    enrollmentStartAt: "",
    enrollmentEndAt: "",
    capacity: 100,
    status: "ENROLLING",
  });
  const [message, setMessage] = useState("");
  const update = (key, value) =>
    setDraft((current) => ({ ...current, [key]: value }));
  const createOffering = async () => {
    if (
      !draft.offeringCode.trim() ||
      !draft.title.trim() ||
      !draft.startAt ||
      !draft.endAt
    ) {
      setMessage("请填写班次编码、名称和起止时间。");
      return;
    }
    try {
      await academyApi.createCourseOffering(course.databaseId, {
        ...draft,
        capacity: Number(draft.capacity),
        enrollmentStartAt: draft.enrollmentStartAt || null,
        enrollmentEndAt: draft.enrollmentEndAt || null,
      });
      setMessage("班次已保存到数据库。");
      setDraft((current) => ({
        ...current,
        offeringCode: "",
        title: "",
        venue: "",
        startAt: "",
        endAt: "",
      }));
      await reload();
    } catch (error) {
      setMessage(error.message);
    }
  };
  return (
    <div className="offering-workspace">
      <section className="admin-panel">
        <div className="panel-title">
          <div>
            <h2>现有班次</h2>
            <p>班次只负责日期、地点、容量和报名状态。</p>
          </div>
          <span>{loading ? "读取中" : `${offerings.length} 个班次`}</span>
        </div>
        <div className="offering-list">
          {offerings.map((offering) => (
            <article key={offering.id}>
              <div>
                <strong>{offering.title}</strong>
                <span>{offering.offeringCode}</span>
              </div>
              <p>
                {offering.city} · {offering.venue || "地点待定"}
              </p>
              <p>{formatOffering(offering).date}</p>
              <span className="table-status">{offering.status}</span>
            </article>
          ))}
          {!offerings.length && !loading ? (
            <EmptyState title="还没有班次" text="在右侧创建第一个线下班次。" />
          ) : null}
        </div>
      </section>
      <section className="admin-panel offering-editor">
        <div className="panel-title">
          <div>
            <h2>新建班次</h2>
            <p>创建后可继续配置课次和出勤。</p>
          </div>
        </div>
        <div className="admin-form-grid">
          <label className="field-label">
            班次编码
            <input
              value={draft.offeringCode}
              onChange={(e) => update("offeringCode", e.target.value)}
              placeholder="例如 PROFIT-HZ-282"
            />
          </label>
          <label className="field-label">
            班次名称
            <input
              value={draft.title}
              onChange={(e) => update("title", e.target.value)}
              placeholder="例如 杭州第282期"
            />
          </label>
          <label className="field-label">
            城市
            <input
              value={draft.city}
              onChange={(e) => update("city", e.target.value)}
            />
          </label>
          <label className="field-label">
            详细地点
            <input
              value={draft.venue}
              onChange={(e) => update("venue", e.target.value)}
            />
          </label>
          <label className="field-label">
            开课时间
            <input
              type="datetime-local"
              value={draft.startAt}
              onChange={(e) => update("startAt", e.target.value)}
            />
          </label>
          <label className="field-label">
            结束时间
            <input
              type="datetime-local"
              value={draft.endAt}
              onChange={(e) => update("endAt", e.target.value)}
            />
          </label>
          <label className="field-label">
            报名开始
            <input
              type="datetime-local"
              value={draft.enrollmentStartAt}
              onChange={(e) => update("enrollmentStartAt", e.target.value)}
            />
          </label>
          <label className="field-label">
            报名截止
            <input
              type="datetime-local"
              value={draft.enrollmentEndAt}
              onChange={(e) => update("enrollmentEndAt", e.target.value)}
            />
          </label>
          <label className="field-label">
            容量
            <input
              type="number"
              min="1"
              value={draft.capacity}
              onChange={(e) => update("capacity", e.target.value)}
            />
          </label>
          <label className="field-label">
            状态
            <select
              value={draft.status}
              onChange={(e) => update("status", e.target.value)}
            >
              <option value="DRAFT">草稿</option>
              <option value="ENROLLING">报名中</option>
              <option value="SCHEDULED">待开课</option>
            </select>
          </label>
        </div>
        {message ? <div className="form-inline-message">{message}</div> : null}
        <button
          className="button button-orange button-full"
          onClick={createOffering}
        >
          保存班次
        </button>
      </section>
    </div>
  );
}

function AdminCourseEditorRoute({ slug }) {
  const { data: courses, loading, error } = useAdminCourses();
  if (loading) {
    return (
      <AdminShell active="courses">
        <main className="admin-main">
          <div className="empty-state">正在从数据库读取课程…</div>
        </main>
      </AdminShell>
    );
  }
  if (error?.status === 401 || error?.status === 403) {
    return <AdminLoginPage />;
  }
  const course = courses.find((item) => item.id === slug);
  return course ? (
    <AdminCourseEditor key={course.databaseId || course.id} course={course} />
  ) : (
    <NotFoundPage />
  );
}

function AdminInstructors() {
  const { data: instructors, loading, error, reload } = useAdminInstructors();
  const { data: courses } = useAdminCourses();
  const [selectedId, setSelectedId] = useState(null);
  const [query, setQuery] = useState("");
  const [isNew, setIsNew] = useState(false);
  const [saveState, setSaveState] = useState({ status: "idle", message: "" });
  const [uploadingPortrait, setUploadingPortrait] = useState(false);
  const portraitInputRef = useRef(null);
  const emptyDraft = {
    name: "",
    displayName: "",
    specialty: "",
    biography: "",
    avatarUrl: "/assets/instructor-yunhe.png",
  };
  const [draft, setDraft] = useState(emptyDraft);
  const current = instructors.find((item) => item.id === selectedId);
  useEffect(() => {
    if (!selectedId && instructors.length && !isNew) {
      setSelectedId(instructors[0].id);
    }
  }, [instructors, selectedId, isNew]);
  useEffect(() => {
    if (!current || isNew) return;
    setDraft({
      name: current.name || "",
      displayName: current.displayName || "",
      specialty: current.specialty || "",
      biography: current.biography || "",
      avatarUrl: current.avatarUrl || "/assets/instructor-yunhe.png",
    });
  }, [current, isNew]);
  const visibleInstructors = instructors.filter((item) =>
    `${item.name}${item.displayName}${item.specialty}`.includes(query),
  );
  const boundCourses = courses.filter(
    (course) => course.mainInstructorId === selectedId,
  );
  const updateDraft = (key, value) =>
    setDraft((valueBefore) => ({ ...valueBefore, [key]: value }));
  const startNew = () => {
    setIsNew(true);
    setSelectedId(null);
    setDraft(emptyDraft);
    setSaveState({ status: "idle", message: "" });
  };
  const saveInstructor = async () => {
    if (!draft.name.trim() || !draft.displayName.trim()) {
      setSaveState({ status: "error", message: "请填写讲师姓名和公开称谓。" });
      return;
    }
    setSaveState({ status: "saving", message: "正在写入数据库…" });
    try {
      const payload = {
        name: draft.name.trim(),
        displayName: draft.displayName.trim(),
        specialty: draft.specialty.trim(),
        biography: draft.biography.trim(),
        avatarUrl: draft.avatarUrl.trim(),
      };
      const saved = isNew
        ? await academyApi.createInstructor(payload)
        : await academyApi.updateInstructor(selectedId, payload);
      await reload();
      setSelectedId(saved.id);
      setIsNew(false);
      setSaveState({
        status: "saved",
        message: "公开讲师资料已保存，绑定课程会立即读取最新内容。",
      });
    } catch (nextError) {
      setSaveState({ status: "error", message: nextError.message });
    }
  };
  const uploadPortrait = async (file) => {
    if (!file) return;
    setUploadingPortrait(true);
    setSaveState({ status: "idle", message: "" });
    try {
      const stored = await academyApi.uploadInstructorPortrait(file);
      updateDraft("avatarUrl", stored.url);
      setSaveState({
        status: "saved",
        message: "形象照已保存到本地服务，请继续保存讲师资料。",
      });
    } catch (error) {
      setSaveState({ status: "error", message: error.message });
    } finally {
      setUploadingPortrait(false);
      if (portraitInputRef.current) portraitInputRef.current.value = "";
    }
  };
  if (error?.status === 401 || error?.status === 403) return <AdminLoginPage />;
  return (
    <AdminShell active="instructors">
      <main className="admin-main">
        <AdminTitle
          title="讲师资料库"
          text="只维护课程页需要公开展示的资料；保存一次即可在多门课程中快速绑定。"
          action={
            <button className="button button-orange" onClick={startNew}>
              <Plus size={18} />
              新增讲师
            </button>
          }
        />
        {saveState.status === "saved" ? (
          <div className="toast">
            <CheckCircle size={20} weight="fill" />
            {saveState.message}
          </div>
        ) : null}
        {saveState.status === "error" ? (
          <div className="api-error-note">{saveState.message}</div>
        ) : null}
        <div className="instructor-layout">
          <section className="admin-panel instructor-directory">
            <div className="panel-title">
              <div>
                <h2>讲师列表</h2>
                <p>
                  {loading ? "正在读取数据库" : `${instructors.length} 位讲师`}
                  ，{courses.filter((course) => course.mainInstructorId).length}{" "}
                  个课程绑定
                </p>
              </div>
            </div>
            <label className="directory-search">
              <MagnifyingGlass size={18} />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="搜索讲师"
              />
            </label>
            <div className="instructor-list">
              {visibleInstructors.map((instructor) => {
                const count = courses.filter(
                  (course) => course.mainInstructorId === instructor.id,
                ).length;
                return (
                  <button
                    key={instructor.id}
                    className={
                      !isNew && selectedId === instructor.id ? "active" : ""
                    }
                    onClick={() => {
                      setSelectedId(instructor.id);
                      setIsNew(false);
                      setSaveState({ status: "idle", message: "" });
                    }}
                  >
                    <span className="instructor-avatar">
                      {instructor.name.slice(0, 1)}
                    </span>
                    <span>
                      <strong>{instructor.displayName}</strong>
                      <small>{instructor.specialty || "待补充专业方向"}</small>
                    </span>
                    <em>{count} 门课程</em>
                  </button>
                );
              })}
            </div>
          </section>
          <section className="admin-panel instructor-editor">
            <div className="panel-title">
              <div>
                <h2>{isNew ? "新增公开讲师资料" : "编辑公开讲师资料"}</h2>
                <p>该资料会被所有绑定课程直接引用。</p>
              </div>
              <span className="verified-label">
                <Eye size={15} />
                课程页展示资料
              </span>
            </div>
            <div className="instructor-profile-row">
              <div className="instructor-photo">
                <img
                  src={draft.avatarUrl || "/assets/instructor-yunhe.png"}
                  alt={`${draft.displayName || "待新增"}讲师形象照`}
                />
                <input
                  ref={portraitInputRef}
                  className="visually-hidden"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(event) => uploadPortrait(event.target.files?.[0])}
                />
                <button
                  onClick={() => portraitInputRef.current?.click()}
                  disabled={uploadingPortrait}
                >
                  <ImageSquare size={17} />
                  {uploadingPortrait ? "正在上传…" : "选择本地照片"}
                </button>
                <small>支持 JPG、PNG、WebP，最大 5MB</small>
              </div>
              <div className="admin-form-grid">
                <label className="field-label">
                  讲师姓名
                  <input
                    value={draft.name}
                    onChange={(event) =>
                      updateDraft("name", event.target.value)
                    }
                    placeholder="例如 陈晨"
                  />
                </label>
                <label className="field-label">
                  公开称谓
                  <input
                    value={draft.displayName}
                    onChange={(event) =>
                      updateDraft("displayName", event.target.value)
                    }
                    placeholder="例如 陈晨老师"
                  />
                </label>
                <label className="field-label span-2">
                  专业方向
                  <input
                    value={draft.specialty}
                    onChange={(event) =>
                      updateDraft("specialty", event.target.value)
                    }
                    placeholder="课程页展示的一句话专业方向"
                  />
                </label>
                <label className="field-label span-2">
                  讲师简介
                  <textarea
                    value={draft.biography}
                    onChange={(event) =>
                      updateDraft("biography", event.target.value)
                    }
                    placeholder="用于课程详情页的公开介绍"
                  />
                </label>
              </div>
            </div>
            <div className="course-bindings">
              <div>
                <h3>已绑定课程</h3>
                <p>修改讲师资料后以下课程自动同步，无需逐门课程重复录入。</p>
              </div>
              <div>
                {boundCourses.length ? (
                  boundCourses.map((course) => (
                    <a
                      key={course.id}
                      href={`#/admin/courses/${course.id}/edit`}
                    >
                      <img src={course.image} alt="课程封面" />
                      <span>
                        <strong>{course.title}</strong>
                        <small>主讲导师：{draft.displayName}</small>
                      </span>
                      <CaretRight size={17} />
                    </a>
                  ))
                ) : (
                  <div className="empty-inline-note">
                    {isNew
                      ? "保存讲师后，即可在课程编辑页选择并绑定。"
                      : "当前没有课程绑定这位讲师。"}
                  </div>
                )}
              </div>
            </div>
            <div className="form-actions">
              <button
                className="button button-outline"
                onClick={() => {
                  if (current) {
                    setDraft({
                      name: current.name || "",
                      displayName: current.displayName || "",
                      specialty: current.specialty || "",
                      biography: current.biography || "",
                      avatarUrl:
                        current.avatarUrl || "/assets/instructor-yunhe.png",
                    });
                  } else {
                    setDraft(emptyDraft);
                  }
                  setSaveState({ status: "idle", message: "" });
                }}
              >
                取消修改
              </button>
              <button
                className="button button-orange"
                onClick={saveInstructor}
                disabled={saveState.status === "saving"}
              >
                <FloppyDisk size={18} />
                {saveState.status === "saving" ? "保存中…" : "保存公开资料"}
              </button>
            </div>
          </section>
        </div>
      </main>
    </AdminShell>
  );
}

function AdminSiteContent() {
  const {
    data: storedSettings,
    error,
    reload: reloadSettings,
  } = useAdminSettings();
  const { data: courses, reload: reloadCourses } = useAdminCourses();
  const [draft, setDraft] = useState(storedSettings);
  const [courseDraft, setCourseDraft] = useState([]);
  const [saveState, setSaveState] = useState({ status: "idle", message: "" });
  useEffect(() => setDraft(storedSettings), [storedSettings]);
  useEffect(
    () =>
      setCourseDraft(
        courses.map((course) => ({
          ...course,
          homepageVisible: Boolean(course.homepageVisible),
          homepageOrder: Number(course.homepageOrder || 0),
        })),
      ),
    [courses],
  );
  const updateSetting = (key, value) =>
    setDraft((current) => ({ ...current, [key]: value }));
  const updateHomepageCourse = (id, changes) =>
    setCourseDraft((current) =>
      current.map((course) =>
        course.id === id ? { ...course, ...changes } : course,
      ),
    );
  const saveSettings = async () => {
    setSaveState({ status: "saving", message: "正在写入数据库…" });
    const settingType = (key) => {
      if (key === "consulting.qr.url" || key.endsWith("imageUrl"))
        return "IMAGE";
      if (key.endsWith(".value")) return "LINK";
      return "TEXT";
    };
    try {
      await Promise.all([
        ...Object.entries(draft).map(([key, value]) =>
          academyApi.updateSetting(key, value, settingType(key)),
        ),
        ...courseDraft
          .filter((course) => course.databaseId)
          .map((course) =>
            academyApi.updateCourseHomepage(course.databaseId, {
              homepageVisible: course.homepageVisible,
              homepageOrder: Number(course.homepageOrder || 0),
            }),
          ),
      ]);
      await Promise.all([reloadSettings(), reloadCourses()]);
      setSaveState({
        status: "saved",
        message: "展示配置已写入数据库，三个二维码入口保持独立。",
      });
    } catch (nextError) {
      setSaveState({ status: "error", message: nextError.message });
    }
  };
  const qrConfigs = [
    {
      key: "consulting",
      heading: "企业顾问二维码",
      description: "用于公开顾问咨询页，承接访客的经营与课程咨询。",
      imageKey: "consulting.qr.url",
      previewHref: "#/consulting",
      previewLabel: "查看顾问页",
    },
    {
      key: "enrollment",
      heading: "课程报名二维码",
      description: "用于课程详情报名弹窗，可用 {slug} 自动带入当前课程。",
      imageKey: "enrollment.qr.imageUrl",
      previewHref: "#/course/profit-camp",
      previewLabel: "查看课程页",
    },
    {
      key: "student",
      heading: "学员服务二维码",
      description: "仅用于已报名学员的请假、补课、资料和发票事项。",
      imageKey: "student.qr.imageUrl",
      previewHref: "#/student/support",
      previewLabel: "查看学员页",
    },
  ];
  if (error?.status === 401 || error?.status === 403) return <AdminLoginPage />;
  return (
    <AdminShell active="site">
      <main className="admin-main">
        <AdminTitle
          title="展示与联系配置"
          text="维护首页展示，并把企业顾问、课程报名、学员服务三个入口分别配置。"
          action={
            <div className="admin-title-actions">
              <a className="button button-outline" href="#/">
                <Eye size={18} />
                预览首页
              </a>
              <button
                className="button button-orange"
                onClick={saveSettings}
                disabled={saveState.status === "saving"}
              >
                <FloppyDisk size={18} />
                {saveState.status === "saving" ? "保存中…" : "保存配置"}
              </button>
            </div>
          }
        />
        {saveState.status === "saved" ? (
          <div className="toast">
            <CheckCircle size={20} weight="fill" />
            {saveState.message}
          </div>
        ) : null}
        {saveState.status === "error" ? (
          <div className="api-error-note">{saveState.message}</div>
        ) : null}
        <div className="site-content-layout">
          <div className="site-config-sections">
            <section className="admin-panel editor-section">
              <div className="panel-title">
                <div>
                  <h2>首页主视觉</h2>
                  <p>维护首页首屏图片、标题和主要按钮。</p>
                </div>
                <span className="section-complete">
                  <CheckCircle size={17} weight="fill" />
                  已上线
                </span>
              </div>
              <div className="hero-config">
                <div className="hero-config-image">
                  <img src="/assets/academy-hero.png" alt="当前首页主视觉" />
                  <small>
                    主视觉文件上传尚未接入，已移除原先的伪替换按钮。
                  </small>
                </div>
                <div className="admin-form-grid">
                  <label className="field-label span-2">
                    首页主标题
                    <input
                      value={draft["home.hero.title"] || ""}
                      onChange={(event) =>
                        updateSetting("home.hero.title", event.target.value)
                      }
                    />
                  </label>
                  <label className="field-label span-2">
                    首页说明
                    <textarea
                      value={draft["home.hero.description"] || ""}
                      onChange={(event) =>
                        updateSetting(
                          "home.hero.description",
                          event.target.value,
                        )
                      }
                    />
                  </label>
                  <div className="binding-note span-2">
                    <LinkSimple size={18} />
                    <span>
                      首页主按钮固定进入课程中心，避免管理员配置出无效路由。
                    </span>
                  </div>
                </div>
              </div>
            </section>
            <section className="admin-panel editor-section">
              <div className="panel-title">
                <div>
                  <h2>首页课程展示</h2>
                  <p>
                    选择要展示的课程并调整上下顺序，课程详情仍从课程库读取。
                  </p>
                </div>
                <a className="text-button" href="#/admin/courses">
                  <LinkSimple size={17} />
                  打开课程库
                </a>
              </div>
              <div className="homepage-course-list">
                {[...courseDraft]
                  .sort(
                    (left, right) => left.homepageOrder - right.homepageOrder,
                  )
                  .map((course) => (
                    <article key={course.id}>
                      <span className="sort-handle" aria-hidden="true">
                        {course.homepageOrder}
                      </span>
                      <img src={course.image} alt="课程封面" />
                      <div>
                        <strong>{course.title}</strong>
                        <small>
                          {course.city} · {course.date} · 主讲 {course.teacher}
                        </small>
                      </div>
                      <label className="mini-switch">
                        <span>首页显示</span>
                        <input
                          type="checkbox"
                          checked={course.homepageVisible}
                          onChange={(event) =>
                            updateHomepageCourse(course.id, {
                              homepageVisible: event.target.checked,
                            })
                          }
                        />
                      </label>
                      <label className="homepage-order-field">
                        <span>顺序</span>
                        <input
                          type="number"
                          min="0"
                          value={course.homepageOrder}
                          onChange={(event) =>
                            updateHomepageCourse(course.id, {
                              homepageOrder: Number(event.target.value || 0),
                            })
                          }
                        />
                      </label>
                    </article>
                  ))}
              </div>
              <p className="config-helper-text">
                这里只调整已发布课程的首页可见性和顺序；课程内容仍在课程库维护。
              </p>
            </section>
            {qrConfigs.map((config) => {
              const valueKey = `${config.key}.qr.value`;
              const titleKey = `${config.key}.qr.title`;
              const descriptionKey = `${config.key}.qr.description`;
              const previewValue =
                config.key === "enrollment"
                  ? courseQrValue(draft[valueKey], "profit-camp")
                  : draft[valueKey] || `weixin://liyu-${config.key}`;
              return (
                <section
                  className="admin-panel editor-section"
                  key={config.key}
                >
                  <div className="panel-title">
                    <div>
                      <h2>{config.heading}</h2>
                      <p>{config.description}</p>
                    </div>
                    <span className="section-complete">
                      <QrCode size={17} />
                      独立配置
                    </span>
                  </div>
                  <div className="qr-config">
                    <div className="qr-preview">
                      {draft[config.imageKey] ? (
                        <img
                          src={draft[config.imageKey]}
                          alt={`${config.heading}当前预览`}
                        />
                      ) : (
                        <QRCodeSVG
                          value={previewValue}
                          size={190}
                          level="H"
                          marginSize={2}
                        />
                      )}
                      <span>当前二维码预览</span>
                    </div>
                    <div className="qr-settings">
                      <label className="field-label">
                        对外标题
                        <input
                          value={draft[titleKey] || ""}
                          onChange={(event) =>
                            updateSetting(titleKey, event.target.value)
                          }
                        />
                      </label>
                      <label className="field-label">
                        服务说明
                        <textarea
                          value={draft[descriptionKey] || ""}
                          onChange={(event) =>
                            updateSetting(descriptionKey, event.target.value)
                          }
                        />
                      </label>
                      <label className="field-label">
                        二维码内容或跳转地址
                        <input
                          value={draft[valueKey] || ""}
                          onChange={(event) =>
                            updateSetting(valueKey, event.target.value)
                          }
                        />
                      </label>
                      <label className="field-label">
                        二维码图片地址（可选）
                        <input
                          value={draft[config.imageKey] || ""}
                          onChange={(event) =>
                            updateSetting(config.imageKey, event.target.value)
                          }
                          placeholder="留空时由系统根据上方内容生成"
                        />
                      </label>
                      <div className="admin-title-actions">
                        <a
                          className="button button-outline"
                          href={config.previewHref}
                        >
                          <Eye size={18} />
                          {config.previewLabel}
                        </a>
                      </div>
                    </div>
                  </div>
                </section>
              );
            })}
          </div>
          <aside className="admin-panel site-live-preview">
            <div className="panel-title">
              <div>
                <h2>首页效果预览</h2>
                <p>桌面端主要展示区域</p>
              </div>
              <Monitor size={21} />
            </div>
            <div className="mini-browser">
              <div className="mini-browser-top">
                <span></span>
                <span></span>
                <span></span>
                <strong>liyu academy</strong>
              </div>
              <div className="mini-hero">
                <img src="/assets/academy-hero.png" alt="首页主视觉缩略预览" />
                <div>
                  <h3>{draft["home.hero.title"]}</h3>
                  <a href="#/courses">查看近期课程</a>
                </div>
              </div>
              <div className="mini-course-stack">
                {courseDraft
                  .filter((course) => course.homepageVisible)
                  .sort(
                    (left, right) => left.homepageOrder - right.homepageOrder,
                  )
                  .slice(0, 3)
                  .map((course) => (
                    <div key={course.id}>
                      <img src={course.image} alt="课程缩略图" />
                      <span>{course.title}</span>
                    </div>
                  ))}
              </div>
            </div>
            <div className="preview-note">
              <InfoLine />
            </div>
          </aside>
        </div>
      </main>
    </AdminShell>
  );
}

function InfoLine() {
  return (
    <>
      <GearSix size={18} />
      <p>这里预览当前草稿；点击保存后，公开页面会重新读取数据库配置。</p>
    </>
  );
}

function AdminStudents() {
  const [filters, setFilters] = useState({
    keyword: "",
    profileStatus: "",
    serviceStatus: "",
    enrollmentStatus: "",
  });
  const { data: students, source, reload } = useAdminStudents(filters);
  const [detail, setDetail] = useState(null);
  const [detailDraft, setDetailDraft] = useState(null);
  const [message, setMessage] = useState("");
  const openStudent = async (studentId) => {
    setMessage("");
    try {
      const next = await academyApi.adminStudent(studentId);
      setDetail(next);
      setDetailDraft(next);
    } catch (error) {
      setMessage(error.message);
    }
  };
  const saveStudent = async () => {
    try {
      const saved = await academyApi.updateAdminStudent(detail.id, {
        name: detailDraft.name,
        companyName: detailDraft.companyName || "",
        industry: detailDraft.industry || "",
        jobTitle: detailDraft.jobTitle || "",
        profileStatus: detailDraft.profileStatus,
        serviceStatus: detailDraft.serviceStatus,
        adminNote: detailDraft.adminNote || "",
      });
      setDetail(saved);
      setDetailDraft(saved);
      setMessage("学员档案已保存。");
      await reload();
    } catch (error) {
      setMessage(error.message);
    }
  };
  const updateCourse = (enrollmentId, changes) =>
    setDetailDraft((current) => ({
      ...current,
      courses: current.courses.map((course) =>
        course.enrollmentId === enrollmentId
          ? { ...course, ...changes }
          : course,
      ),
    }));
  const saveEnrollment = async (course) => {
    try {
      await academyApi.updateEnrollmentStatus(detail.id, course.enrollmentId, {
        status: course.enrollmentStatus,
        adminNote: course.adminNote || "",
      });
      await openStudent(detail.id);
      await reload();
      setMessage("报名跟进状态已保存。");
    } catch (error) {
      setMessage(error.message);
    }
  };
  const labelMap = {
    NORMAL: "正常",
    FOLLOW_UP: "需跟进",
    EXCEPTION: "异常",
    ACTIVE: "有效",
    INACTIVE: "停用",
  };
  return (
    <AdminShell active="students">
      <main className="admin-main">
        <AdminTitle
          title="学员与报名"
          text={
            source === "database"
              ? "分别管理学员资料状态、服务状态和每一条报名进度。"
              : "请连接本地服务读取学员数据。"
          }
        />
        <div className="admin-toolbar student-filter-toolbar">
          <label>
            <MagnifyingGlass size={19} />
            <input
              value={filters.keyword}
              onChange={(e) =>
                setFilters((current) => ({
                  ...current,
                  keyword: e.target.value,
                }))
              }
              placeholder="姓名、手机号或企业名称"
            />
          </label>
          <select
            aria-label="资料状态"
            value={filters.profileStatus}
            onChange={(e) =>
              setFilters((current) => ({
                ...current,
                profileStatus: e.target.value,
              }))
            }
          >
            <option value="">全部资料状态</option>
            <option value="ACTIVE">有效</option>
            <option value="INACTIVE">停用</option>
          </select>
          <select
            aria-label="服务状态"
            value={filters.serviceStatus}
            onChange={(e) =>
              setFilters((current) => ({
                ...current,
                serviceStatus: e.target.value,
              }))
            }
          >
            <option value="">全部服务状态</option>
            <option value="NORMAL">正常</option>
            <option value="FOLLOW_UP">需跟进</option>
            <option value="EXCEPTION">异常</option>
          </select>
          <select
            aria-label="报名状态"
            value={filters.enrollmentStatus}
            onChange={(e) =>
              setFilters((current) => ({
                ...current,
                enrollmentStatus: e.target.value,
              }))
            }
          >
            <option value="">全部报名状态</option>
            <option value="PENDING_CONTACT">待联系</option>
            <option value="CONTACTED">已联系</option>
            <option value="CONFIRMED">已报名</option>
            <option value="COMPLETED">已结业</option>
            <option value="REJECTED">未通过</option>
          </select>
        </div>
        {message ? (
          <div className="toast">
            <CheckCircle size={20} />
            {message}
          </div>
        ) : null}
        <div className="student-management-layout">
          <section className="admin-panel">
            <div className="student-table admin-table real-student-table">
              <div className="admin-tr admin-th">
                <span>学员</span>
                <span>手机号</span>
                <span>企业 / 行业</span>
                <span>报名课程</span>
                <span>服务状态</span>
                <span>资料状态</span>
                <span></span>
              </div>
              {students.map((student) => (
                <div className="admin-tr" key={student.id}>
                  <span className="student-name">
                    <i>{student.name.slice(0, 1)}</i>
                    {student.name}
                  </span>
                  <span>{student.phone}</span>
                  <span>
                    {student.companyName || "未填写"}
                    <small>{student.industry || "行业未填"}</small>
                  </span>
                  <span>
                    {student.enrollmentCount
                      ? `${student.enrollmentCount} 条报名 · 查看档案`
                      : "暂无报名"}
                  </span>
                  <span className="table-status">
                    {labelMap[student.serviceStatus] || student.serviceStatus}
                  </span>
                  <span>
                    {labelMap[student.profileStatus] || student.profileStatus}
                  </span>
                  <button
                    className="button button-outline button-small"
                    onClick={() => openStudent(student.id)}
                  >
                    查看档案
                  </button>
                </div>
              ))}
            </div>
          </section>
          {detailDraft ? (
            <aside className="admin-panel student-detail-panel">
              <div className="panel-title">
                <div>
                  <h2>{detailDraft.name}的学员档案</h2>
                  <p>{detailDraft.phone}</p>
                </div>
                <button
                  className="icon-button"
                  aria-label="关闭学员档案"
                  onClick={() => {
                    setDetail(null);
                    setDetailDraft(null);
                  }}
                >
                  <X size={19} />
                </button>
              </div>
              <div className="admin-form-grid">
                <label className="field-label">
                  姓名
                  <input
                    value={detailDraft.name}
                    onChange={(e) =>
                      setDetailDraft((current) => ({
                        ...current,
                        name: e.target.value,
                      }))
                    }
                  />
                </label>
                <label className="field-label">
                  手机号
                  <input value={detailDraft.phone} readOnly />
                </label>
                <label className="field-label">
                  企业
                  <input
                    value={detailDraft.companyName || ""}
                    onChange={(e) =>
                      setDetailDraft((current) => ({
                        ...current,
                        companyName: e.target.value,
                      }))
                    }
                  />
                </label>
                <label className="field-label">
                  行业
                  <input
                    value={detailDraft.industry || ""}
                    onChange={(e) =>
                      setDetailDraft((current) => ({
                        ...current,
                        industry: e.target.value,
                      }))
                    }
                  />
                </label>
                <label className="field-label">
                  岗位
                  <input
                    value={detailDraft.jobTitle || ""}
                    onChange={(e) =>
                      setDetailDraft((current) => ({
                        ...current,
                        jobTitle: e.target.value,
                      }))
                    }
                  />
                </label>
                <label className="field-label">
                  资料状态
                  <select
                    value={detailDraft.profileStatus}
                    onChange={(e) =>
                      setDetailDraft((current) => ({
                        ...current,
                        profileStatus: e.target.value,
                      }))
                    }
                  >
                    <option value="ACTIVE">有效</option>
                    <option value="INACTIVE">停用</option>
                  </select>
                </label>
                <label className="field-label span-2">
                  服务状态
                  <select
                    value={detailDraft.serviceStatus}
                    onChange={(e) =>
                      setDetailDraft((current) => ({
                        ...current,
                        serviceStatus: e.target.value,
                      }))
                    }
                  >
                    <option value="NORMAL">正常</option>
                    <option value="FOLLOW_UP">需跟进</option>
                    <option value="EXCEPTION">异常</option>
                  </select>
                </label>
                <label className="field-label span-2">
                  后台跟进记录
                  <textarea
                    value={detailDraft.adminNote || ""}
                    onChange={(e) =>
                      setDetailDraft((current) => ({
                        ...current,
                        adminNote: e.target.value,
                      }))
                    }
                    placeholder="仅后台可见"
                  />
                </label>
              </div>
              <button
                className="button button-orange button-full"
                onClick={saveStudent}
              >
                保存学员档案
              </button>
              <div className="student-course-records">
                <h3>报名课程</h3>
                {detailDraft.courses.length ? (
                  detailDraft.courses.map((course) => (
                    <article key={course.enrollmentId}>
                      <div>
                        <strong>{course.courseTitle}</strong>
                        <span>
                          {course.offeringTitle} · {course.city}
                        </span>
                      </div>
                      <p>{course.applicantNote || "学员未填写补充需求"}</p>
                      <select
                        value={course.enrollmentStatus}
                        onChange={(e) =>
                          updateCourse(course.enrollmentId, {
                            enrollmentStatus: e.target.value,
                          })
                        }
                      >
                        <option value="PENDING_CONTACT">待联系</option>
                        <option value="CONTACTED">已联系</option>
                        <option value="CONFIRMED">已报名</option>
                        <option value="REJECTED">未通过</option>
                        <option value="CANCELLED">已取消</option>
                        <option value="COMPLETED">已结业</option>
                      </select>
                      <input
                        value={course.adminNote || ""}
                        onChange={(e) =>
                          updateCourse(course.enrollmentId, {
                            adminNote: e.target.value,
                          })
                        }
                        placeholder="本次报名跟进记录"
                      />
                      <button
                        className="button button-outline button-small"
                        onClick={() => saveEnrollment(course)}
                      >
                        保存报名记录
                      </button>
                    </article>
                  ))
                ) : (
                  <p>暂无报名课程。</p>
                )}
              </div>
            </aside>
          ) : null}
        </div>
      </main>
    </AdminShell>
  );
}

function AdminAttendance() {
  const { data: options } = useAttendanceOptions();
  const [courseId, setCourseId] = useState("");
  const [offeringId, setOfferingId] = useState("");
  const [sessionId, setSessionId] = useState("");
  const [roster, setRoster] = useState([]);
  const [message, setMessage] = useState("");
  const courses = Array.from(
    new Map(options.map((item) => [item.courseId, item])).values(),
  );
  const offerings = Array.from(
    new Map(
      options
        .filter((item) => !courseId || String(item.courseId) === courseId)
        .map((item) => [item.offeringId, item]),
    ).values(),
  );
  const sessionOptions = options.filter(
    (item) => !offeringId || String(item.offeringId) === offeringId,
  );
  useEffect(() => {
    if (!options.length || courseId) return;
    setCourseId(String(options[0].courseId));
    setOfferingId(String(options[0].offeringId));
    setSessionId(String(options[0].sessionId));
  }, [options, courseId]);
  const loadRoster = async () => {
    if (!sessionId) return;
    try {
      setRoster(await academyApi.attendanceRoster(sessionId));
      setMessage("");
    } catch (error) {
      setMessage(error.message);
    }
  };
  const updateRow = (enrollmentId, changes) =>
    setRoster((current) =>
      current.map((row) =>
        row.enrollmentId === enrollmentId ? { ...row, ...changes } : row,
      ),
    );
  const saveRoster = async () => {
    try {
      await Promise.all(
        roster.map((row) =>
          academyApi.updateAttendance(sessionId, row.enrollmentId, {
            status: row.attendanceStatus,
            note: row.note || "",
          }),
        ),
      );
      await loadRoster();
      setMessage("出勤记录已保存，学员进度会按已到课次重新计算。");
    } catch (error) {
      setMessage(error.message);
    }
  };
  const currentSession = options.find(
    (item) => String(item.sessionId) === sessionId,
  );
  return (
    <AdminShell active="attendance">
      <main className="admin-main">
        <AdminTitle
          title="出勤与进度"
          text="按课次批量确认出勤，系统据此自动更新学员进度。"
          action={null}
        />
        {message ? (
          <div className="toast">
            <CheckCircle size={20} weight="fill" />
            {message}
          </div>
        ) : null}
        <section className="attendance-selector">
          <label className="field-label">
            课程
            <select
              value={courseId}
              onChange={(event) => {
                const next = event.target.value;
                const first = options.find(
                  (item) => String(item.courseId) === next,
                );
                setCourseId(next);
                setOfferingId(first ? String(first.offeringId) : "");
                setSessionId(first ? String(first.sessionId) : "");
                setRoster([]);
              }}
            >
              {courses.map((item) => (
                <option key={item.courseId} value={item.courseId}>
                  {item.courseTitle}
                </option>
              ))}
            </select>
          </label>
          <label className="field-label">
            班次
            <select
              value={offeringId}
              onChange={(event) => {
                const next = event.target.value;
                const first = options.find(
                  (item) => String(item.offeringId) === next,
                );
                setOfferingId(next);
                setSessionId(first ? String(first.sessionId) : "");
                setRoster([]);
              }}
            >
              {offerings.map((item) => (
                <option key={item.offeringId} value={item.offeringId}>
                  {item.offeringTitle}
                </option>
              ))}
            </select>
          </label>
          <label className="field-label">
            课次
            <select
              value={sessionId}
              onChange={(event) => {
                setSessionId(event.target.value);
                setRoster([]);
              }}
            >
              {sessionOptions.map((item) => (
                <option key={item.sessionId} value={item.sessionId}>
                  {item.sessionTitle}
                </option>
              ))}
            </select>
          </label>
          <button className="button button-dark" onClick={loadRoster}>
            加载名单
          </button>
        </section>
        {roster.length ? (
          <section className="admin-panel">
            <div className="panel-title">
              <div>
                <h2>
                  {currentSession?.offeringTitle} ·{" "}
                  {currentSession?.sessionTitle}
                </h2>
                <p>
                  {currentSession?.sessionStartAt
                    ? new Date(currentSession.sessionStartAt).toLocaleString(
                        "zh-CN",
                      )
                    : ""}{" "}
                  · 当前名单 {roster.length} 人
                </p>
              </div>
              <div className="legend">
                <span>已到</span>
                <span>请假</span>
                <span>缺席</span>
              </div>
            </div>
            <div className="attendance-table admin-table">
              <div className="admin-tr admin-th">
                <span>学员</span>
                <span>企业</span>
                <span>手机号</span>
                <span>出勤状态</span>
                <span>备注</span>
              </div>
              {roster.map((student) => (
                <div className="admin-tr" key={student.enrollmentId}>
                  <span className="student-name">
                    <i>{student.studentName.slice(0, 1)}</i>
                    {student.studentName}
                  </span>
                  <span>{student.companyName || "未填写"}</span>
                  <span>{student.phone}</span>
                  <span>
                    <select
                      value={student.attendanceStatus}
                      onChange={(e) =>
                        updateRow(student.enrollmentId, {
                          attendanceStatus: e.target.value,
                        })
                      }
                    >
                      <option value="PENDING">待确认</option>
                      <option value="PRESENT">已到</option>
                      <option value="LEAVE">请假</option>
                      <option value="ABSENT">缺席</option>
                      <option value="MAKEUP_PENDING">待补课</option>
                      <option value="MAKEUP_COMPLETED">已补课</option>
                    </select>
                  </span>
                  <span>
                    <input
                      placeholder="选填备注"
                      value={student.note || ""}
                      onChange={(e) =>
                        updateRow(student.enrollmentId, {
                          note: e.target.value,
                        })
                      }
                    />
                  </span>
                </div>
              ))}
            </div>
            <div className="attendance-actions">
              <button
                className="button button-outline"
                onClick={() => {
                  setRoster([]);
                }}
              >
                取消修改
              </button>
              <button className="button button-orange" onClick={saveRoster}>
                保存并更新进度
              </button>
            </div>
          </section>
        ) : (
          <EmptyState
            title="尚未加载出勤名单"
            text="先选择课程、班次和课次，再加载已确认报名的学员。"
          />
        )}
      </main>
    </AdminShell>
  );
}

function NotFoundPage() {
  return (
    <PageShell compact>
      <main className="container narrow-page">
        <div className="not-found-page">
          <WarningCircle size={54} />
          <h1>这个演示页面还没有对应地址</h1>
          <p>
            请从顶部导航或页面内按钮继续浏览，所有已确认的功能入口都已经补充落点。
          </p>
          <a className="button button-orange" href="#/">
            返回学院首页
          </a>
        </div>
      </main>
    </PageShell>
  );
}

export function App() {
  const route = useHashRoute();
  const staticPages = {
    "/": <HomePage />,
    "/courses": <CoursesPage />,
    "/enroll": <EnrollmentPage />,
    "/login": <LoginPage />,
    "/register": <RegisterPage />,
    "/student": <StudentPage />,
    "/student/course": <StudentCoursePage />,
    "/student/support": <StudentSupportPage />,
    "/consulting": <ConsultingPage />,
    "/profile": <ProfilePage />,
    "/orders": <OrdersPage />,
    "/admin/login": <AdminLoginPage />,
    "/admin": <AdminDashboard />,
    "/admin/courses": <AdminCourses />,
    "/admin/courses/new": <AdminCourseEditor mode="new" />,
    "/admin/instructors": <AdminInstructors />,
    "/admin/site-content": <AdminSiteContent />,
    "/admin/students": <AdminStudents />,
    "/admin/attendance": <AdminAttendance />,
  };
  const courseMatch = route.match(/^\/course\/([^/]+)$/);
  const enrollMatch = route.match(/^\/enroll\/([^/]+)$/);
  const studentCourseMatch = route.match(/^\/student\/course\/([^/]+)$/);
  const adminCourseMatch = route.match(/^\/admin\/courses\/([^/]+)\/edit$/);
  const adminPreviewMatch = route.match(/^\/admin\/preview\/([^/]+)$/);
  let page = staticPages[route];
  if (courseMatch) {
    page = <CourseDetailPage slug={courseMatch[1]} />;
  }
  if (enrollMatch) {
    page = <EnrollmentPage slug={enrollMatch[1]} />;
  }
  if (studentCourseMatch) {
    page = <StudentCoursePage slug={studentCourseMatch[1]} />;
  }
  if (adminCourseMatch) {
    page = <AdminCourseEditorRoute slug={adminCourseMatch[1]} />;
  }
  if (adminPreviewMatch) {
    page = <CourseDetailPage slug={adminPreviewMatch[1]} adminPreview />;
  }
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [route]);
  useEffect(() => {
    const handleExpiredSession = () => {
      storeSessionState(null);
      if (
        window.location.hash.startsWith("#/admin/") &&
        route !== "/admin/login"
      ) {
        window.location.hash = "/admin/login";
      }
    };
    window.addEventListener("liyu-session-expired", handleExpiredSession);
    return () =>
      window.removeEventListener("liyu-session-expired", handleExpiredSession);
  }, [route]);
  return (
    <DemoDialogProvider>
      <div key={route} className="route-stage">
        {page || <NotFoundPage />}
      </div>
    </DemoDialogProvider>
  );
}
