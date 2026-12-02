// 下载门禁：看广告 或 分享，任选其一完成即解锁今天一整天免费下载。
// 解锁标记按自然日存本地，跨天自动失效。
//
// 微信硬限制：没有"分享成功"回调。onShareAppMessage / onShareTimeline 在用户点
// 转发的那一刻就触发，取消发送同样触发，所以分享按"发起分享动作即解锁"记。
// 激励广告有 isEnded 回调，可以确认完整观看，相对可靠。
const UNLOCK_DATE_KEY = 'download_gate_unlock_date';
const AD_UNIT_ID = 'adunit-a84658cf6b64f8e0';

// 激励广告是全局单例，整个 App 只建一个实例，避免多处 onClose 互相覆盖。
let videoAd = null;
let adCloseHandler = null;

function getTodayStr() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function hasUnlockedToday() {
  try {
    return wx.getStorageSync(UNLOCK_DATE_KEY) === getTodayStr();
  } catch (e) {
    return false;
  }
}

function markUnlockedToday() {
  try {
    wx.setStorageSync(UNLOCK_DATE_KEY, getTodayStr());
  } catch (e) {
    // 存储失败不影响分享/看广告本身
  }
}

// 兼容旧调用名：分享回调仍写 markSharedToday，语义即"解锁今日下载"
function markSharedToday() {
  markUnlockedToday();
}

function getVideoAd() {
  if (!wx.createRewardedVideoAd) return null;
  if (!videoAd) {
    videoAd = wx.createRewardedVideoAd({ adUnitId: AD_UNIT_ID });
  }
  return videoAd;
}

/**
 * 播放激励广告解锁。完整看完 -> resolve(true) 并解锁今天；
 * 中途退出 / 广告不可用 -> resolve(false)。
 */
function playAdForUnlock() {
  return new Promise((resolve) => {
    const ad = getVideoAd();
    if (!ad) {
      wx.showToast({ title: '广告暂不可用，可分享解锁', icon: 'none', duration: 2000 });
      resolve(false);
      return;
    }
    // 每次播放重新挂 onClose，先摘掉上一次的监听，避免多次叠加
    if (adCloseHandler) {
      ad.offClose(adCloseHandler);
      adCloseHandler = null;
    }
    adCloseHandler = (res) => {
      adCloseHandler = null;
      if (res && res.isEnded) {
        markUnlockedToday();
        wx.showToast({ title: '已解锁今天免费下载', icon: 'success', duration: 1500 });
        resolve(true);
      } else {
        wx.showToast({ title: '请完整观看广告以解锁', icon: 'none', duration: 2000 });
        resolve(false);
      }
    };
    ad.onClose(adCloseHandler);
    ad.show().catch(() => {
      ad.load()
        .then(() => ad.show())
        .catch(() => {
          if (adCloseHandler) {
            ad.offClose(adCloseHandler);
            adCloseHandler = null;
          }
          wx.showToast({ title: '广告加载失败，可分享解锁', icon: 'none', duration: 2000 });
          resolve(false);
        });
    });
  });
}

/**
 * 下载前门禁。已解锁直接放行；未解锁弹两个选项：
 * 看广告 -> 完整看完即解锁并放行本次下载；
 * 去分享 -> 引导右上角转发，由分享回调 markSharedToday 解锁，本次不下载。
 */
function guardDownload() {
  if (hasUnlockedToday()) return Promise.resolve(true);
  return new Promise((resolve) => {
    wx.showModal({
      title: '解锁今天免费下载',
      content: '看一段广告，或把本页面分享出去，完成任意一个即可解锁今天一整天的免费下载。',
      confirmText: '看广告',
      cancelText: '去分享',
      success: (res) => {
        if (res.confirm) {
          playAdForUnlock().then(resolve);
        } else {
          wx.showToast({ title: '点右上角「···」转发本页面', icon: 'none', duration: 2500 });
          resolve(false);
        }
      },
      fail: () => resolve(false)
    });
  });
}

module.exports = {
  hasUnlockedToday,
  markUnlockedToday,
  markSharedToday,
  guardDownload,
  UNLOCK_DATE_KEY,
  AD_UNIT_ID
};
