const Auth = require('../../utils/auth.js');
const Privacy = require('../../utils/privacy.js');

/**
 * 登录页 —— 弹窗授权获取头像与昵称
 *
 * 微信的能力边界（决定了实现形态）：
 * 1. wx.getUserProfile 自 2022-10-25 起，真机上不再返回真实头像昵称，
 *    一律给匿名数据（灰头像 + "微信用户"）。开发者工具里仍可返回模拟数据，
 *    所以仅作为开发期降级路径保留。
 * 2. 真机上取真实头像昵称只有两条路，且都必须由用户主动操作：
 *    - 头像：<button open-type="chooseAvatar">，点击后微信弹出头像面板供选择。
 *    - 昵称：<input type="nickname">，聚焦后微信在键盘上方给出昵称候选，点选即填。
 *
 * 因此「登录」按钮本身做成 chooseAvatar 按钮：未拿到头像时点击直接弹微信
 * 头像面板；拿到头像后变成普通按钮，点它完成登录。
 */
Page({
  data: {
    userInfo: null,
    // 编辑态字段
    avatarUrl: '',
    nickName: '',
    isEditing: false,
    // 昵称输入框聚焦标记：拿到头像后自动聚焦，微信随即弹候选
    nicknameFocus: false,
    // 开发者工具降级入口是否展示
    showProfileFallback: false
  },

  onLoad: function () {
    const userInfo = wx.getStorageSync('userInfo');
    if (userInfo) {
      this.setData({
        userInfo: userInfo,
        avatarUrl: userInfo.avatarUrl || '',
        nickName: userInfo.nickName || ''
      });
    }
  },

  // ==================== 登录 ====================

  /**
   * 主按钮点击。
   * - 未拿到头像：本次点击由 open-type="chooseAvatar" 接管，微信弹头像面板，
   *   bindtap 也会同时触发，这里直接返回避免误提交。
   * - 已拿到头像：校验昵称后完成登录。
   */
  doLogin: function () {
    if (!this.data.avatarUrl) return;

    const nickName = (this.data.nickName || '').trim();
    if (!nickName) {
      wx.showModal({
        title: '还差昵称',
        content: '点一下昵称输入栏，微信会列出你的昵称可选，选一个就行。',
        showCancel: false
      });
      // 再次聚焦，让微信昵称候选弹出来
      this.focusNickname();
      return;
    }

    this.finishLogin({ avatarUrl: this.data.avatarUrl, nickName: nickName });
  },

  // 跳过资料获取，用默认头像 + 生成昵称快速登录
  skipLogin: function () {
    const old = wx.getStorageSync('userInfo');
    this.finishLogin({
      avatarUrl: (old && old.avatarUrl) || '',
      nickName: (old && old.nickName) || this.generateNickName()
    });
  },

  // 生成默认昵称：微信用户 + 4 位随机数字
  generateNickName: function () {
    const n = Math.floor(1000 + Math.random() * 9000);
    return '微信用户' + n;
  },

  // 落盘用户信息 + 后台静默预热 openid（不阻塞），然后回上一页
  finishLogin: function (userInfo) {
    wx.setStorageSync('userInfo', userInfo);
    wx.setStorageSync('isLogin', true);
    this.setData({ userInfo: userInfo, isEditing: false, nicknameFocus: false });

    // 内容安全检测已改为后端本地词库，不再依赖 openid；
    // 这里只做后台静默预热，失败也不影响登录，绝不阻塞跳转。
    Auth.silentLogin();

    wx.showToast({ title: '登录成功', icon: 'success' });
    setTimeout(() => wx.navigateBack({ delta: 1 }), 600);
  },

  // ==================== 修改资料 ====================

  // 进入编辑态：预填已有资料
  startEdit: function () {
    this.setData({
      isEditing: true,
      avatarUrl: this.data.userInfo ? (this.data.userInfo.avatarUrl || '') : '',
      nickName: this.data.userInfo ? (this.data.userInfo.nickName || '') : ''
    });
  },

  /**
   * 微信头像选择回调。
   * 拿到头像后自动聚焦昵称输入框，微信随即在键盘上方弹出昵称候选，
   * 用户点一下即完成填写，无需手打。
   */
  onChooseAvatar: function (e) {
    const avatarUrl = e.detail && e.detail.avatarUrl;
    if (!avatarUrl) {
      // 开发者工具不支持该能力时给出降级入口
      this.setData({ showProfileFallback: true });
      wx.showModal({
        title: '未能获取头像',
        content: '当前环境不支持微信头像选择，可改用「微信授权弹窗」或从相册选择。',
        showCancel: false
      });
      return;
    }

    // 持久化头像，避免临时路径在重启后失效
    this.persistAvatar(avatarUrl)
      .then((savedPath) => {
        this.setData({ avatarUrl: savedPath });
        this.focusNickname();
      })
      .catch(() => {
        this.setData({ avatarUrl: avatarUrl });
        this.focusNickname();
      });
  },

  // 聚焦昵称输入框，触发微信昵称候选弹层
  focusNickname: function () {
    // 先置 false 再置 true，否则连续聚焦不会重新触发
    this.setData({ nicknameFocus: false }, () => {
      this.setData({ nicknameFocus: true });
    });
  },

  /**
   * 降级路径：wx.getUserProfile 授权弹窗。
   * 真机上它已不返回真实数据（会给匿名头像 + "微信用户"），
   * 因此仅在开发者工具等环境下作为兜底，生产环境不依赖它。
   */
  requestProfile: function () {
    if (!wx.getUserProfile) {
      wx.showToast({ title: '当前环境不支持授权弹窗', icon: 'none' });
      return;
    }
    wx.getUserProfile({
      desc: '用于完善个人资料并展示头像昵称',
      success: (res) => {
        const info = (res && res.userInfo) || {};
        const avatarUrl = info.avatarUrl || '';
        const nickName = info.nickName || '';

        if (avatarUrl) {
          // 授权返回的是网络图，需下载到本地才能持久化
          this.persistRemoteAvatar(avatarUrl)
            .then((savedPath) => this.setData({ avatarUrl: savedPath }))
            .catch(() => this.setData({ avatarUrl: avatarUrl }));
        }
        if (nickName) this.setData({ nickName: nickName });
        this.focusNickname();
      },
      fail: (err) => {
        console.warn('[login] getUserProfile 失败', err);
        if (Privacy.handlePrivacyError(err)) return;
        wx.showToast({ title: '授权未完成', icon: 'none' });
      }
    });
  },

  // 备用选头像入口：走相册选图，不依赖 chooseAvatar 能力
  chooseAvatarFromAlbum: function () {
    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sizeType: ['compressed'],
      sourceType: ['album', 'camera'],
      success: (res) => {
        const file = (res.tempFiles || [])[0];
        if (!file || !file.tempFilePath) return;
        const path = file.tempFilePath;
        this.persistAvatar(path)
          .then((savedPath) => this.setData({ avatarUrl: savedPath }))
          .catch(() => this.setData({ avatarUrl: path }));
        this.focusNickname();
      },
      fail: (err) => {
        const msg = String((err && err.errMsg) || '');
        // 用户主动取消，不打扰
        if (msg.indexOf('cancel') > -1) return;
        // 隐私协议类失败给出明确引导
        if (Privacy.handlePrivacyError(err)) return;
        console.warn('[login] chooseMedia 失败', err);
        wx.showToast({ title: '选择图片失败', icon: 'none' });
      }
    });
  },

  // 将选中的头像临时文件持久化到本地用户文件目录
  persistAvatar: function (tempPath) {
    return new Promise((resolve, reject) => {
      wx.getFileSystemManager().saveFile({
        tempFilePath: tempPath,
        success: (res) => resolve(res.savedFilePath),
        fail: (err) => reject(err)
      });
    });
  },

  // 授权返回的网络头像：下载后持久化，失败则退回直接使用网络地址
  persistRemoteAvatar: function (url) {
    return new Promise((resolve, reject) => {
      wx.downloadFile({
        url: url,
        success: (res) => {
          if (res.statusCode !== 200) {
            reject(new Error('下载失败'));
            return;
          }
          this.persistAvatar(res.tempFilePath).then(resolve).catch(reject);
        },
        fail: (err) => reject(err)
      });
    });
  },

  // 昵称输入：微信「昵称填写能力」会触发 bindnickname（detail.nickname），
  // 用户手动输入会触发 bindinput / bindblur（detail.value）。统一处理。
  onNicknameChange: function (e) {
    const detail = e.detail || {};
    const name = (detail.nickname != null && detail.nickname !== '') ? detail.nickname : (detail.value || '');
    if (name) {
      this.setData({ nickName: name });
    }
  },

  // 编辑态保存：头像可留空（回落默认头像），昵称必须有
  completeLogin: function () {
    const that = this;
    const nickName = (that.data.nickName || '').trim();

    // 用 showModal 而非 showToast：toast 1.5 秒即消失，容易被误认为「点了没反应」
    if (!nickName) {
      wx.showModal({
        title: '请选择昵称',
        content: '点击昵称输入框，微信会列出你的昵称供选择。',
        showCancel: false
      });
      that.focusNickname();
      return;
    }

    that.finishLogin({
      avatarUrl: that.data.avatarUrl || '',
      nickName: nickName
    });
  },

  /**
   * 取消 / 返回
   * - 编辑态：退回资料展示态（不保存）
   * - 其他：返回上一页
   */
  cancelLogin: function () {
    if (this.data.isEditing) {
      this.setData({ isEditing: false });
      return;
    }
    wx.navigateBack({ delta: 1 });
  }
});
