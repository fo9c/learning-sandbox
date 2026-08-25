module.exports = async function step5Extract(win, { execInView, waitForPageReady }) {
  await waitForPageReady(win);

  return execInView(win, `
    (function() {
      const result = { companyName: '', phone: '', address: '', shopName: '' };

      function cleanText(text) {
        return (text || '').replace(/\\s+/g, ' ').trim();
      }

      function normalizePhone(value) {
        const raw = cleanText(value);
        if (!raw || raw.includes('暂无') || raw.includes('无')) return '';
        const digits = raw.replace(/\\D/g, '');
        const m = digits.match(/1[3-9]\\d{9}/);
        return m ? m[0] : '';
      }

      function isValidValue(value) {
        const v = cleanText(value);
        return v && v !== '暂无' && v !== '无';
      }

      function readLabeledValue(root, label) {
        if (!root) return '';
        const rows = root.querySelectorAll('div');
        for (const row of rows) {
          const children = Array.from(row.children);
          if (children.length < 2) continue;
          const labelText = cleanText(children[0].textContent);
          if (!labelText.startsWith(label)) continue;
          const value = cleanText(children[1].getAttribute('title') || children[1].textContent);
          if (isValidValue(value)) return value;
        }
        return '';
      }

      const contactModule = document.querySelector('[data-modulename="wp_pc_contactsmall"]');
      const contactRoot = contactModule
        ? (contactModule.closest('.module-wrapper') || contactModule.parentElement)
        : document.querySelector('.module-wrapper');

      if (contactRoot) {
        const blocks = Array.from(contactRoot.querySelectorAll('div')).filter((el) => {
          const text = cleanText(el.textContent);
          return text === '联系方式' && el.children.length === 0;
        });
        const titleEl = blocks[0];
        if (titleEl && titleEl.nextElementSibling) {
          const name = cleanText(titleEl.nextElementSibling.textContent);
          if (name && name !== '联系方式') result.companyName = name;
        }

        const mobile = readLabeledValue(contactRoot, '手机');
        const tel = readLabeledValue(contactRoot, '电话');
        result.phone = normalizePhone(mobile || tel);
        result.address = readLabeledValue(contactRoot, '地址');
      }

      const body = document.body.innerText || '';

      if (!result.phone) {
        const phoneMatch = body.match(/手机[：:]\\s*(1[3-9]\\d{9})/);
        if (phoneMatch) result.phone = phoneMatch[1];
      }
      if (!result.phone) {
        const telMatch = body.match(/电话[：:]\\s*([\\d\\s+-]{7,20})/);
        if (telMatch) result.phone = normalizePhone(telMatch[1]);
      }
      result.phone = normalizePhone(result.phone);
      if (!result.address) {
        const addrMatch = body.match(/地址[：:]\\s*([^\\n]+)/);
        if (addrMatch) result.address = cleanText(addrMatch[1]);
      }
      if (!result.companyName) {
        const mapName = document.querySelector('.amap-info-content h3');
        if (mapName) result.companyName = cleanText(mapName.textContent);
      }
      if (!result.companyName) {
        const nameMatch = body.match(/([\\u4e00-\\u9fa5（）()·\\-]{4,}(?:有限公司|有限责任公司|股份有限公司|科技有限公司))/);
        if (nameMatch) result.companyName = nameMatch[1];
      }

      const shopEl = document.querySelector(
        '.shop-company-name, .company-name, .header-company-name, [class*="shop-name"], h1'
      );
      if (shopEl) result.shopName = cleanText(shopEl.textContent);

      return result;
    })()
  `);
};
