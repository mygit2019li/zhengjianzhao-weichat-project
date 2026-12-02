/**
 * 方糖（Server酱³）推送
 *
 * 小程序端直接调用 Server酱³ 的发送接口，把用户提交的问题反馈
 * 推送到方糖 App，从而在手机上实时收到反馈内容。
 *
 * 接口格式：POST https://<uid>.push.ft07.com/send/<sendkey>.send
 * Body：application/json  { title, desp, tags }
 * 成功返回：{ code: 0, message: "SUCCESS" }
 *
 * 注意：SendKey 硬编码在小程序包里，理论上可被反编译获取。
 * 如果反馈量不大、且能接受被刷推送，这是可接受的取舍；
 * 需要收紧权限时应改为后端代理转发。
 */
const SERVERCHAN_UID = '32488';
const SERVERCHAN_SENDKEY = 'sctp32488ta-lfgz8n9irsmkhglazcoq93rp';
const SERVERCHAN_API = 'https://' + SERVERCHAN_UID + '.push.ft07.com/send/' + SERVERCHAN_SENDKEY + '.send';

/**
 * 发送一条方糖推送
 * @param {Object} options
 * @param {string} options.title  推送标题
 * @param {string} options.desp   推送正文（支持 markdown）
 * @param {string} [options.tags] 标签，多个用竖线分隔
 * @returns {Promise<{ok: boolean, reason?: string, domainBlocked?: boolean}>}
 */
function sendPush(options) {
  const title = (options && options.title) || '';
  const desp = (options && options.desp) || '';
  const tags = (options && options.tags) || '';

  if (!title && !desp) {
    console.error('[feedback-push] title 和 desp 不能同时为空');
    return Promise.resolve({ ok: false, reason: 'empty' });
  }

  return new Promise((resolve) => {
    wx.request({
      url: SERVERCHAN_API,
      method: 'POST',
      header: {
        'content-type': 'application/json'
      },
      data: {
        title: title,
        desp: desp,
        tags: tags
      },
      success: (res) => {
        const body = res.data || {};
        if (body.code === 0) {
          // code:0 仅代表服务端已受理，pushid 是这次推送的唯一凭证，
          // 保留下来便于在方糖控制台的推送日志里核对投递状态
          const pushid = (body.data && body.data.pushid) || '';
          console.log('[feedback-push] 推送已受理, pushid=' + pushid);
          resolve({ ok: true, pushid: pushid });
        } else {
          console.error('[feedback-push] 推送失败:', body.code, body.message);
          resolve({ ok: false, reason: body.message || '推送失败' });
        }
      },
      fail: (err) => {
        const msg = (err && err.errMsg) || '';
        // 域名未加白名单时微信会直接拦掉请求，这里给出明确提示便于排查
        if (isDomainNotAllowed(err)) {
          console.error(
            '[feedback-push] 请求被微信拦截：push.ft07.com 未加入小程序「request 合法域名」白名单。' +
            '请在 mp.weixin.qq.com → 开发管理 → 开发设置 → 服务器域名 → request 合法域名中添加 https://32488.push.ft07.com'
          );
          resolve({ ok: false, reason: '域名未加白名单', domainBlocked: true });
        } else {
          console.error('[feedback-push] 请求失败:', msg || err);
          resolve({ ok: false, reason: '网络错误' });
        }
      }
    });
  });
}

/**
 * 把一条用户反馈格式化成推送内容并发送
 * @param {Object} feedback
 * @param {string} feedback.type    反馈类型：问题 / 建议 / 其他
 * @param {string} feedback.content 反馈正文
 * @param {string} [feedback.openid] 用户 openid，便于追溯
 * @returns {Promise<{ok: boolean, pushid?: string, reason?: string, domainBlocked?: boolean}>}
 */
function sendFeedbackPush(feedback) {
  const type = (feedback && feedback.type) || '其他';
  const content = (feedback && feedback.content) || '';
  const openid = (feedback && feedback.openid) || '';

  // Server酱³ 渲染 markdown 时，两个回车（\n\n）才换行，单个 \n 会被挤成一行。
  // 这里把反馈正文里的单换行统一替换成双换行，段落间再各留一个空行。
  const body = content.replace(/\r\n/g, '\n').replace(/\n/g, '\n\n');

  const lines = [];
  lines.push('**类型**：' + type);
  lines.push('');
  lines.push('**内容**：');
  lines.push('');
  lines.push(body);
  if (openid) {
    lines.push('');
    lines.push('**OpenID**：`' + openid + '`');
  }
  lines.push('');
  lines.push('> 来自「朋友圈九宫格」小程序');

  return sendPush({
    title: '【' + type + '反馈】朋友圈九宫格',
    desp: lines.join('\n'),
    tags: '用户反馈|小程序'
  });
}

/**
 * 判断失败原因是否因为 request 合法域名未配置
 * @param {Object} err wx.request 的 fail 回调参数
 * @returns {boolean}
 */
function isDomainNotAllowed(err) {
  const msg = (err && err.errMsg) || '';
  return msg.indexOf('not in domain list') !== -1;
}

module.exports = {
  SERVERCHAN_API,
  sendPush,
  sendFeedbackPush,
  isDomainNotAllowed
};
