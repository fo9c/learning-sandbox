INSERT INTO roles (id, code, name) VALUES
    (1, 'STUDENT', '学员'),
    (2, 'DEVELOPER', '管理员');

INSERT INTO user_accounts
    (id, phone, password_hash, display_name, account_status, created_at, updated_at)
VALUES
    (1, 'developer', '{noop}dev-only-change-me', '周老师', 'ACTIVE', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    (2, '13800132716', '{noop}demo1234', '王珺', 'ACTIVE', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

INSERT INTO user_roles (user_id, role_id) VALUES
    (1, 2),
    (2, 1);

INSERT INTO student_profiles
    (id, account_id, name, phone, company_name, job_title, profile_status, created_at, updated_at)
VALUES
    (1, 2, '王珺', '13800132716', '义乌墨禾家居', '总经理', 'ACTIVE', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    (2, NULL, '张一鸣', '15900008032', '杭州青策服饰', '运营负责人', 'ACTIVE', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    (3, NULL, '关琳', '18600005910', '宁波禾麦日用', '供应链经理', 'ACTIVE', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    (4, NULL, '刘子轩', '13700004408', '金华朗迈工具', '部门经理', 'ACTIVE', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    (5, NULL, '徐雅雯', '18100000905', '绍兴序棉纺织', '视觉负责人', 'ACTIVE', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

INSERT INTO instructors
    (id, name, display_name, specialty, biography, avatar_url, verification_status, created_at, updated_at)
VALUES
    (1, '陈晨', '陈晨老师', '组织管理与利润分配实战导师', '长期服务电商企业的组织管理与经营增长。', '/assets/instructor-yunhe.png', 'VERIFIED', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    (2, '赵世宁', '赵世宁老师', '1688店铺增长与运营导师', '擅长将访客、询盘和成交问题拆解为店铺经营动作。', '/assets/instructor-yunhe.png', 'VERIFIED', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    (3, '周婧', '周婧老师', 'AI商品视觉与内容生产导师', '负责AI商品图、详情页和短视频素材工作流训练。', '/assets/instructor-yunhe.png', 'VERIFIED', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

INSERT INTO courses
    (id, slug, title, category, summary, description, cover_url, default_city, duration_text, price,
     course_status, enrollment_enabled, homepage_visible, homepage_order, main_instructor_id, version,
     created_at, updated_at)
VALUES
    (1, 'profit-camp', '科学分钱实战营', '团队管理', '把薪酬、目标与利润分配变成可执行的团队机制。', '适合企业负责人、合伙人、人力负责人及核心管理层。', '/assets/academy-hero.png', '杭州', '4天3晚', 15960, 'PUBLISHED', TRUE, TRUE, 1, 1, 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    (2, '1688-growth', '1688店铺增长训练营', '店铺运营', '从访客、询盘到成交，拆解1688店铺的增长动作。', '适合1688店铺负责人、运营主管和业务增长团队。', '/assets/course-ecommerce.png', '义乌', '3天2晚', 6800, 'PUBLISHED', TRUE, TRUE, 2, 2, 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    (3, 'ai-visual', 'AI商品视觉增长课', 'AI提效', '用AI完成主图、详情页和短视频素材的标准化生产。', '适合电商负责人、视觉设计、内容运营和短视频团队。', '/assets/course-ecommerce.png', '义乌', '2天1晚', 3980, 'PUBLISHED', TRUE, TRUE, 3, 3, 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    (4, 'manager-workshop', '高效团队管理工作坊', '团队管理', '围绕岗位、会议、复盘与激励建立团队管理节奏。', '适合企业负责人、部门经理及正在扩张的管理团队。', '/assets/course-consulting.png', '广州', '3天2晚', 8800, 'PUBLISHED', TRUE, TRUE, 4, 1, 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    (5, 'supply-profit', '供应链利润提升课', '供应链', '从采购、库存和交期三个环节识别利润损耗。', '适合企业负责人、采购负责人、供应链经理和仓储主管。', '/assets/course-consulting.png', '深圳', '3天2晚', 9980, 'PUBLISHED', TRUE, FALSE, 5, 2, 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

INSERT INTO course_offerings
    (id, course_id, offering_code, title, city, venue, start_at, end_at, enrollment_start_at,
     enrollment_end_at, capacity, offering_status, created_at, updated_at)
VALUES
    (1, 1, 'PROFIT-HZ-281', '杭州第281期', '杭州', '杭州滨江立誉培训中心 A厅', '2026-09-04 09:00:00', '2026-09-07 17:30:00', '2026-07-01 00:00:00', '2026-09-03 23:59:59', 160, 'ENROLLING', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    (2, 2, 'GROWTH-YW-097', '义乌第97期', '义乌', '义乌立誉培训中心 3号教室', '2026-09-18 09:30:00', '2026-09-20 17:30:00', '2026-07-15 00:00:00', '2026-09-17 23:59:59', 120, 'ENROLLING', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    (3, 3, 'AI-YW-026', '义乌第26期', '义乌', '义乌立誉培训中心 2号教室', '2026-10-10 09:00:00', '2026-10-11 17:30:00', '2026-08-01 00:00:00', '2026-10-09 23:59:59', 100, 'ENROLLING', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    (4, 4, 'MANAGER-GZ-041', '广州第41期', '广州', '广州天河共创中心', '2026-10-16 09:00:00', '2026-10-18 17:30:00', '2026-08-01 00:00:00', '2026-10-15 23:59:59', 100, 'ENROLLING', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    (5, 5, 'SUPPLY-SZ-018', '深圳第18期', '深圳', '深圳龙华产业中心', '2026-11-06 09:00:00', '2026-11-08 17:30:00', '2026-08-15 00:00:00', '2026-11-05 23:59:59', 100, 'SCHEDULED', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

INSERT INTO lesson_sessions
    (id, offering_id, instructor_id, title, start_at, end_at, room, sort_order, session_status, created_at, updated_at)
VALUES
    (1, 1, 1, '组织目标与利润池设计', '2026-09-04 09:00:00', '2026-09-04 12:00:00', 'A厅', 1, 'COMPLETED', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    (2, 1, 1, '岗位价值与薪酬结构', '2026-09-04 14:00:00', '2026-09-04 17:30:00', 'A厅', 2, 'COMPLETED', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    (3, 1, 2, '团队目标拆解实战', '2026-09-05 09:00:00', '2026-09-05 12:00:00', 'A厅', 3, 'COMPLETED', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    (4, 1, 1, '利润分配方案共创', '2026-09-05 14:00:00', '2026-09-05 17:30:00', 'A厅', 4, 'COMPLETED', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    (5, 1, 1, '绩效面谈与激励机制', '2026-09-06 09:00:00', '2026-09-06 12:00:00', 'A厅', 5, 'SCHEDULED', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    (6, 1, 1, '方案答辩与90天行动计划', '2026-09-07 09:00:00', '2026-09-07 12:00:00', 'A厅', 6, 'SCHEDULED', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    (7, 2, 2, '店铺经营诊断', '2026-09-18 09:30:00', '2026-09-18 12:00:00', '3号教室', 1, 'SCHEDULED', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    (8, 2, 2, '访客与询盘提升', '2026-09-18 14:00:00', '2026-09-18 17:30:00', '3号教室', 2, 'SCHEDULED', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    (9, 2, 2, '商品结构优化', '2026-09-19 09:00:00', '2026-09-19 12:00:00', '3号教室', 3, 'SCHEDULED', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    (10, 2, 2, '成交动作复盘', '2026-09-19 14:00:00', '2026-09-19 17:30:00', '3号教室', 4, 'SCHEDULED', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    (11, 2, 2, '店铺90天增长计划', '2026-09-20 09:00:00', '2026-09-20 12:00:00', '3号教室', 5, 'SCHEDULED', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    (12, 4, 1, '岗位职责澄清', '2026-10-16 09:00:00', '2026-10-16 12:00:00', '共创厅', 1, 'COMPLETED', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    (13, 4, 1, '会议机制设计', '2026-10-16 14:00:00', '2026-10-16 17:30:00', '共创厅', 2, 'COMPLETED', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    (14, 4, 1, '绩效沟通训练', '2026-10-17 09:00:00', '2026-10-17 12:00:00', '共创厅', 3, 'COMPLETED', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    (15, 4, 1, '团队复盘节奏', '2026-10-18 09:00:00', '2026-10-18 12:00:00', '共创厅', 4, 'COMPLETED', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

INSERT INTO academy_orders
    (id, order_number, purchaser_account_id, total_amount, order_status, payment_status, enrollment_note, created_at, updated_at)
VALUES
    (1, 'LY2026082617', 2, 15960, 'CONFIRMED', 'PAID', '演示订单', '2026-08-26 14:32:00', CURRENT_TIMESTAMP),
    (2, 'LY2026082618', 2, 6800, 'PENDING', 'UNPAID', '演示订单', '2026-08-26 15:10:00', CURRENT_TIMESTAMP),
    (3, 'LY2026082619', 2, 8800, 'COMPLETED', 'PAID', '演示订单', '2026-08-20 10:00:00', CURRENT_TIMESTAMP);

INSERT INTO enrollments
    (id, offering_id, participant_student_id, applicant_account_id, order_id, enrollment_status,
     enrollment_source, note, enrolled_at, created_at, updated_at)
VALUES
    (1, 1, 1, 2, 1, 'CONFIRMED', 'WEB', '学员中心演示数据', '2026-08-26 14:32:00', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    (2, 2, 1, 2, 2, 'CONFIRMED', 'WEB', '学员中心演示数据', '2026-08-26 15:10:00', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    (3, 4, 1, 2, 3, 'COMPLETED', 'ADMIN', '学员中心演示数据', '2026-08-20 10:00:00', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    (4, 1, 4, NULL, NULL, 'PENDING', 'ADMIN', '待教务确认', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

INSERT INTO attendance_records
    (id, lesson_session_id, enrollment_id, attendance_status, note, confirmed_at, created_at, updated_at)
VALUES
    (1, 1, 1, 'PRESENT', NULL, '2026-09-04 12:10:00', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    (2, 2, 1, 'PRESENT', NULL, '2026-09-04 17:40:00', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    (3, 3, 1, 'PRESENT', NULL, '2026-09-05 12:10:00', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    (4, 4, 1, 'PRESENT', NULL, '2026-09-05 17:40:00', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    (5, 12, 3, 'PRESENT', NULL, '2026-10-16 12:10:00', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    (6, 13, 3, 'PRESENT', NULL, '2026-10-16 17:40:00', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    (7, 14, 3, 'PRESENT', NULL, '2026-10-17 12:10:00', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    (8, 15, 3, 'PRESENT', NULL, '2026-10-18 12:10:00', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

INSERT INTO site_settings (id, setting_key, setting_value, value_type, created_at, updated_at) VALUES
    (1, 'home.hero.title', '让每一次培训都转化为经营动作', 'TEXT', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    (2, 'home.hero.description', '公开课、顾问咨询与学员进度集中管理，为1688商家提供一站式学习服务。', 'TEXT', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    (3, 'consulting.qr.url', '/assets/wechat-service-qr-demo.png', 'IMAGE', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);
