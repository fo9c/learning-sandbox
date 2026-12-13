INSERT INTO site_settings (id, setting_key, setting_value, value_type, created_at, updated_at) VALUES
    (4, 'consulting.qr.title', '扫码联系企业顾问', 'TEXT', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    (5, 'consulting.qr.description', '工作时间内由顾问一对一回复，请说明企业阶段与当前经营问题。', 'TEXT', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    (6, 'consulting.qr.value', 'weixin://liyu-enterprise-advisor', 'LINK', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    (7, 'enrollment.qr.title', '扫码提交课程报名', 'TEXT', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    (8, 'enrollment.qr.description', '扫码后填写企业、联系人和上课人信息，课程会自动带入报名表。', 'TEXT', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    (9, 'enrollment.qr.value', 'https://liyu1688.cn/academy/enroll/{slug}', 'LINK', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    (10, 'enrollment.qr.imageUrl', '', 'IMAGE', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    (11, 'student.qr.title', '扫码联系学员服务', 'TEXT', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    (12, 'student.qr.description', '仅处理已报名学员的开课地点、请假、补课、资料和发票问题。', 'TEXT', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    (13, 'student.qr.value', 'weixin://liyu-student-service', 'LINK', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    (14, 'student.qr.imageUrl', '', 'IMAGE', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);
