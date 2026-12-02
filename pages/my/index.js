const Auth = require('../../utils/auth.js');
const { markSharedToday } = require('../../utils/share-gate');
const { sendFeedbackPush } = require('../../utils/feedback-push');

Page({
  data: {
    userInfo: null,
    feedbackTypes: ['问题', '建议', '其他'],
    feedbackType: '问题',
    feedbackContent: '',
    submitting: false
  },

  // 页面加载时检查登录状态
  onLoad: function() {
    this.checkLoginStatus();
    wx.showShareMenu({
      withShareTicket: false, // 关闭ticket获取，避免触发票券服务调用
      menus: ['shareAppMessage', 'shareTimeline'] // 显示好友/朋友圈分享选项
    });
  },

  // 页面显示时检查登录状态
  onShow: function() {
    this.checkLoginStatus();
  },

  // 检查登录状态
  checkLoginStatus: function() {
    const userInfo = wx.getStorageSync('userInfo');
    this.setData({
      userInfo: userInfo
    });
  },

  // 跳转到登录页面
  goToLogin: function() {
    wx.navigateTo({
      url: '/pages/login/index'
    });
  },

  // 退出登录
  logout: function() {
    const that = this;
    
    wx.showModal({
      title: '提示',
      content: '确定要退出登录吗？',
      success: function(res) {
        if (res.confirm) {
          // 清除本地存储的用户信息
          wx.removeStorageSync('userInfo');
          wx.removeStorageSync('isLogin');
          
          // 更新页面数据
          that.setData({
            userInfo: null
          });
          
          wx.showToast({
            title: '退出成功',
            icon: 'success'
          });
        }
      }
    });
  },

  // 跳转到我的作品
  navigateToMyWorks: function() {
    wx.navigateTo({
      url: '/pages/my-works/index'
    });
  },
  
  // 跳转到我的权益
  navigateToMyBenefits: function() {
    wx.showToast({
      title: '我的权益功能开发中',
      icon: 'none'
    });
  },
  
  // 跳转到常见问题
  navigateToFAQ: function() {
    wx.showToast({
      title: '常见问题功能开发中',
      icon: 'none'
    });
  },

  // ---------- 问题反馈 ----------

  selectFeedbackType: function (e) {
    const type = e.currentTarget.dataset.type;
    if (type) this.setData({ feedbackType: type });
  },

  onFeedbackInput: function (e) {
    this.setData({ feedbackContent: e.detail.value });
  },

  submitFeedback: async function () {
    const content = (this.data.feedbackContent || '').trim();
    if (!content) {
      wx.showToast({ title: '写一句再提交吧', icon: 'none' });
      return;
    }
    if (this.data.submitting) return;

    this.setData({ submitting: true });
    try {
      // openid 拿不到也不阻断反馈提交，只是推送里少了追溯信息
      const openid = await Auth.ensureOpenid().catch(() => '');

      const result = await sendFeedbackPush({
        type: this.data.feedbackType,
        content: content,
        openid: openid || ''
      });

      if (!result || !result.ok) {
        if (result && result.domainBlocked) {
          wx.showModal({
            title: '提交未成功',
            content: '推送服务域名未加入小程序白名单，请开发者检查「request 合法域名」配置。',
            showCancel: false
          });
        } else {
          wx.showToast({ title: '提交失败，请稍后再试', icon: 'none' });
        }
        return;
      }

      this.setData({ feedbackContent: '' });
      // 服务端受理 ≠ 已送达，措辞用「已提交」而非「提交成功」
      wx.showToast({ title: '已提交，感谢反馈', icon: 'success' });
    } catch (err) {
      console.error('submitFeedback failed', err);
      wx.showToast({ title: '提交失败，请稍后再试', icon: 'none' });
    } finally {
      this.setData({ submitting: false });
    }
  },

  // 分享给朋友
  onShareAppMessage: function() {
    markSharedToday();
    return {
      title: '朋友圈九宫格 - 发圈素材一次搞定',
      desc: '精选朋友圈文案一键复制，九宫格切图、拼图配图轻松完成。',
      path: '/pages/index/index',
      imageUrl: '/images/icon/分享.svg' // 使用现有的分享图标
    };
  },

  // 分享到朋友圈
  onShareTimeline: function() {
    markSharedToday();
    return {
      title: '朋友圈九宫格 - 发圈素材一次搞定',
      query: 'from=timeline',
      imageUrl: '/images/icon/分享.svg' // 使用现有的分享图标
    };
  },
  
  // 跳转到关于我们
  navigateToAbout: function() {
    wx.showToast({
      title: '关于我们功能开发中',
      icon: 'none'
    });
  },
  
  // 跳转到隐私政策
  navigateToPrivacy: function() {
    wx.showToast({
      title: '隐私政策功能开发中',
      icon: 'none'
    });
  },
  
  // 跳转到用户协议
  navigateToTerms: function() {
    wx.showToast({
      title: '用户协议功能开发中',
      icon: 'none'
    });
  }
});
