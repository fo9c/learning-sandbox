const browser = require('../browser');
const tasksRepo = require('../db/repositories/tasks');
const factoriesRepo = require('../db/repositories/factories');
const logsRepo = require('../db/repositories/logs');
const {
  sleep,
  randomDelay,
  collectPause,
  humanBrowse,
  execInView,
  waitForPageReady,
  waitForNavigation,
  waitAfterFilterClick,
  waitForFilterBar,
  waitAndClick,
  clickInPage,
  clickElement,
  safeScroll,
  takeScreenshot,
  loadUrl,
} = require('./utils');
const { guardCaptcha } = require('./captcha');

const step1Search = require('./steps/step1-search');
const step2Filter = require('./steps/step2-filter');
const step3FindFactory = require('./steps/step3-find-factory');
const { goToNextSearchPage, restoreSearchListPage, clickShopFromList } = require('./steps/step3-find-factory');
const step4ContactTab = require('./steps/step4-contact-tab');
const step5Extract = require('./steps/step5-extract');
const step5bFactoryArchivePhone = require('./steps/step5b-factory-archive');

const stepTools = {
  sleep,
  execInView,
  waitForPageReady,
  waitForNavigation,
  waitAfterFilterClick,
  waitForFilterBar,
  waitAndClick,
  clickInPage,
  clickElement,
  safeScroll,
  loadUrl,
  randomDelay,
  collectPause,
};

let abortController = null;
let currentTaskId = null;

function sendProgress(mainWindow, taskId, level, message, extra = {}) {
  logsRepo.addLog({ task_id: taskId, level, message, screenshot_path: extra.screenshot || null });
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('task:progress', { taskId, level, message, ...extra });
  }
}

function cancel() {
  if (abortController) abortController.abort();
  if (currentTaskId) {
    tasksRepo.updateTask(currentTaskId, {
      status: 'cancelled',
      finished_at: new Date().toISOString(),
    });
    currentTaskId = null;
  }
}

function isAborted() {
  return abortController?.signal.aborted;
}

async function run(task, mainWindow) {
  const { id: taskId, keyword, province, city, max_count } = task;
  currentTaskId = taskId;
  abortController = new AbortController();
  browser.setRunningTaskId(taskId);

  const loggedIn = await browser.checkLoginStatus();
  if (!loggedIn) {
    throw new Error('请先登录 1688 账号（设置页扫码登录）');
  }

  const win = await browser.prepareAutomationWindow();
  const captchaOpts = { isAborted: () => isAborted() };

  try {
    await guardCaptcha(win, mainWindow, taskId, sendProgress, captchaOpts);

    sendProgress(mainWindow, taskId, 'info', `步骤一：搜索关键词「${keyword}」`);
    await step1Search(win, keyword, stepTools);
    if (isAborted()) throw new Error('任务已取消');
    await guardCaptcha(win, mainWindow, taskId, sendProgress, captchaOpts);
    sendProgress(mainWindow, taskId, 'success', '步骤一完成：搜索结果已加载');

    sendProgress(mainWindow, taskId, 'info', `步骤二：筛选地区 ${province} - ${city}，勾选超级工厂并合并供应商`);
    await step2Filter(win, province, city, stepTools, (msg) => {
      sendProgress(mainWindow, taskId, 'warning', msg);
    });
    if (isAborted()) throw new Error('任务已取消');
    await guardCaptcha(win, mainWindow, taskId, sendProgress, captchaOpts);
    sendProgress(mainWindow, taskId, 'success', '步骤二完成：超级工厂列表已就绪');

    let searchListUrl = win.webContents.getURL();
    let collected = 0;
    const seenUrls = new Set();
    let listIndex = 0;
    let currentPage = 1;

    while (collected < max_count) {
      if (isAborted()) throw new Error('任务已取消');

      try {
        sendProgress(mainWindow, taskId, 'info',
          `步骤三：打开第 ${currentPage} 页第 ${listIndex + 1} 个厂家（已采集 ${collected}/${max_count}）`);
        const factoryInfo = await step3FindFactory(win, listIndex, stepTools);

        if (!factoryInfo || !factoryInfo.shopUrl) {
          const pageTurn = await goToNextSearchPage(win, stepTools);
          if (pageTurn.success) {
            currentPage = pageTurn.page;
            listIndex = 0;
            const latestUrl = win.webContents.getURL();
            if (latestUrl && latestUrl.includes('1688.com')) {
              searchListUrl = latestUrl;
            }
            sendProgress(mainWindow, taskId, 'info',
              `当前页厂家已采集完，翻到第 ${currentPage} 页继续（共 ${pageTurn.total || '?'} 页）`);
            continue;
          }
          sendProgress(mainWindow, taskId, 'info', '列表已无更多厂家，采集结束');
          break;
        }

        listIndex++;

        const shopUrlKey = factoriesRepo.normalizeShopUrl(factoryInfo.shopUrl);
        if (seenUrls.has(shopUrlKey)) {
          sendProgress(mainWindow, taskId, 'warning', `跳过重复店铺: ${factoryInfo.shopName || factoryInfo.shopUrl}`);
          continue;
        }
        seenUrls.add(shopUrlKey);

        sendProgress(mainWindow, taskId, 'info', `进入店铺: ${factoryInfo.shopName || factoryInfo.shopUrl}`);
        await clickShopFromList(win, listIndex - 1, stepTools);
        await collectPause();
        await humanBrowse(win);
        await guardCaptcha(win, mainWindow, taskId, sendProgress, captchaOpts);

        sendProgress(mainWindow, taskId, 'info', '步骤四：进入联系方式页面');
        await randomDelay();
        await step4ContactTab(win, stepTools);
        await randomDelay();
        await guardCaptcha(win, mainWindow, taskId, sendProgress, captchaOpts);

        sendProgress(mainWindow, taskId, 'info', '步骤五：提取联系信息');
        const info = await step5Extract(win, stepTools);

        if (!info.phone) {
          sendProgress(mainWindow, taskId, 'info', '联系方式页未找到手机，尝试工厂档案...');
          await randomDelay();
          const archivePhone = await step5bFactoryArchivePhone(win, stepTools).catch(() => null);
          if (archivePhone) {
            info.phone = archivePhone;
            sendProgress(mainWindow, taskId, 'success', `工厂档案获取到手机: ${archivePhone}`);
          }
        }

        await randomDelay();

        if (!info.phone && !info.companyName) {
          const screenshot = await takeScreenshot(win, taskId, `skip_${listIndex}`);
          sendProgress(mainWindow, taskId, 'warning', `厂家数据不完整，已跳过: ${factoryInfo.shopName || factoryInfo.shopUrl}`, { screenshot });
        } else {
          factoriesRepo.upsertFactory({
            task_id: taskId,
            company_name: info.companyName,
            phone: info.phone,
            address: info.address,
            shop_name: info.shopName || factoryInfo.shopName,
            shop_url: factoryInfo.shopUrl,
            keyword,
            province,
            city,
          });

          collected++;
          tasksRepo.updateTask(taskId, { found_count: collected });
          sendProgress(mainWindow, taskId, 'success',
            `已采集第 ${collected} 个厂家: ${info.companyName || info.phone}`,
            { current: collected, total: max_count }
          );
        }

        await restoreSearchListPage(win, searchListUrl, currentPage, stepTools);
        await collectPause();
      } catch (err) {
        const screenshot = await takeScreenshot(win, taskId, `fail_${listIndex}`).catch(() => null);
        sendProgress(mainWindow, taskId, 'warning',
          `第 ${currentPage} 页第 ${listIndex} 个厂家采集失败: ${err.message}`,
          { screenshot }
        );
        try {
          await restoreSearchListPage(win, searchListUrl, currentPage, stepTools);
          await sleep(500);
        } catch (_) {}
      }
    }

    tasksRepo.updateTask(taskId, { status: 'done', finished_at: new Date().toISOString() });
    sendProgress(mainWindow, taskId, 'success', `采集完成，共找到 ${collected} 个厂家`);
  } catch (err) {
    if (err.message === '任务已取消') {
      sendProgress(mainWindow, taskId, 'warning', '任务已取消');
    } else {
      tasksRepo.updateTask(taskId, {
        status: 'error',
        error_msg: err.message,
        finished_at: new Date().toISOString(),
      });
      sendProgress(mainWindow, taskId, 'error', err.message);
      throw err;
    }
  } finally {
    browser.setRunningTaskId(null);
    currentTaskId = null;
    abortController = null;
    browser.closeAutomationWindow();
  }
}

module.exports = { run, cancel };
