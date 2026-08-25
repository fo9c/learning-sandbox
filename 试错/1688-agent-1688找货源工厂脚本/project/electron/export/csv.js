const path = require('node:path');
const fs = require('node:fs');
const { dialog, app } = require('electron');
const factoriesRepo = require('../db/repositories/factories');
const { formatChinaDateTime } = require('../utils/datetime');

function escapeCsvField(value) {
  const str = String(value ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

async function exportToCsv(params = {}) {
  const rows = factoriesRepo.getAllForExport(params);
  if (rows.length === 0) {
    return { success: false, error: '没有可导出的数据' };
  }

  const defaultName = params.filename
    ? String(params.filename).replace(/[/\\?%*:|"<>]/g, '_')
    : `1688厂家_${Date.now()}.csv`;

  const { filePath, canceled } = await dialog.showSaveDialog({
    title: '导出厂家数据',
    defaultPath: path.join(app.getPath('documents'), defaultName),
    filters: [{ name: 'CSV', extensions: ['csv'] }],
  });

  if (canceled || !filePath) {
    return { success: false, error: '已取消导出' };
  }

  const headers = ['公司名称', '手机号', '地址', '店铺名', '店铺链接', '关键词', '省份', '城市', '采集时间'];
  const lines = [headers.join(',')];

  for (const row of rows) {
    lines.push([
      escapeCsvField(row.company_name),
      escapeCsvField(row.phone),
      escapeCsvField(row.address),
      escapeCsvField(row.shop_name),
      escapeCsvField(row.shop_url),
      escapeCsvField(row.keyword),
      escapeCsvField(row.province),
      escapeCsvField(row.city),
      escapeCsvField(formatChinaDateTime(row.updated_at || row.created_at)),
    ].join(','));
  }

  const bom = '\uFEFF';
  fs.writeFileSync(filePath, bom + lines.join('\n'), 'utf8');
  return { success: true, filePath, count: rows.length };
}

module.exports = { exportToCsv };
