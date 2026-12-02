// 文案详情页：一次拿齐正文 + 全部配图，支持一键复制 / 一键存图
const { BASE_URL } = require('../../utils/request');
const { markSharedToday, guardDownload } = require('../../utils/share-gate');

Page({
  data: {
    item: null,
    related: [],
    imageCount: 0
  },

  onLoad() {
    const eventChannel = this.getOpenerEventChannel();
    eventChannel.on('acceptDataFromOpener', (payload) => {
      const item = (payload && payload.item) || null;
      if (!item) return;
      this.setData({
        item,
        related: (payload && payload.related) || [],
        imageCount: (item.images || []).length
      });
    });
  },

  copyText() {
    const text = (this.data.item && this.data.item.text) || '';
    if (!text.trim()) {
      wx.showToast({ title: '暂无可复制文案', icon: 'none' });
      return;
    }
    wx.setClipboardData({
      data: text,
      success: () => wx.showToast({ title: '已复制，去发圈吧', icon: 'none' })
    });
  },

  previewImage(e) {
    const urls = (this.data.item && this.data.item.images) || [];
    if (!urls.length) return;
    wx.previewImage({
      current: e.currentTarget.dataset.src,
      urls
    });
  },

  // 切换到推荐文案
  switchItem(e) {
    const index = Number(e.currentTarget.dataset.index);
    const target = this.data.related[index];
    if (!target) return;
    const related = this.data.related.filter((_, i) => i !== index).slice(0, 5);
    this.setData({
      item: target,
      related,
      imageCount: (target.images || []).length
    });
    wx.pageScrollTo({ scrollTop: 0, duration: 250 });
  },

  async saveAll() {
    const item = this.data.item;
    if (!item || !item.images || item.images.length === 0) {
      wx.showToast({ title: '该条文案没有配套图片', icon: 'none' });
      return;
    }
    const allowed = await guardDownload();
    if (!allowed) return;
    this.saveAllInternal();
  },

  saveAllInternal() {
    const item = this.data.item;
    if (!item || !item.images || item.images.length === 0) return;
    wx.showLoading({ title: '保存中...' });
    this.saveToAlbum(item.images).then(() => {
      wx.hideLoading();
      this.reportCount(item.id, 'download');
      wx.showModal({
        title: '保存成功',
        content: `已成功保存${item.images.length}张图片到相册`,
        showCancel: false
      });
    }).catch(() => wx.hideLoading());
  },

  reportCount(id, type) {
    if (!id || !type) return;
    wx.request({
      url: BASE_URL.replace(/\/$/, '') + '/moments/count',
      method: 'POST',
      data: { id: id, type: type },
      header: { 'content-type': 'application/json' },
      success: (res) => {
        if (res && res.data && res.data.code === 0) {
          this.setData({ [`item.${type === 'view' ? 'viewCount' : 'downloadCount'}`]: (Number(this.data.item[type === 'view' ? 'viewCount' : 'downloadCount']) || 0) + 1 });
        }
      },
      fail: () => {}
    });
  },

  saveToAlbum(imagePaths) {
    return new Promise((resolve, reject) => {
      wx.getSetting({
        success: (res) => {
          if (!res.authSetting['scope.writePhotosAlbum']) {
            wx.authorize({
              scope: 'scope.writePhotosAlbum',
              success: () => this.saveImagesSequentially(imagePaths).then(resolve).catch(reject),
              fail: () => {
                wx.showModal({
                  title: '需要相册权限',
                  content: '请在设置中开启相册权限',
                  confirmText: '去设置',
                  success: (r) => { if (r.confirm) wx.openSetting(); }
                });
                reject(new Error('Permission denied'));
              }
            });
          } else {
            this.saveImagesSequentially(imagePaths).then(resolve).catch(reject);
          }
        }
      });
    });
  },

  saveImagesSequentially(imagePaths) {
    return new Promise((resolve) => {
      let savedCount = 0;
      const saveNext = (index = 0) => {
        if (index >= imagePaths.length) {
          wx.showToast({ title: `已保存${savedCount}张图片`, icon: 'success' });
          resolve();
          return;
        }
        const filePath = imagePaths[index];
        const proceedToSave = (localPath) => {
          wx.saveImageToPhotosAlbum({
            filePath: localPath,
            success: () => { savedCount++; saveNext(index + 1); },
            fail: () => saveNext(index + 1)
          });
        };
        if (filePath.startsWith('http')) {
          wx.downloadFile({
            url: filePath,
            success: (res) => {
              if (res.statusCode === 200) proceedToSave(res.tempFilePath);
              else saveNext(index + 1);
            },
            fail: () => saveNext(index + 1)
          });
        } else {
          proceedToSave(filePath);
        }
      };
      saveNext();
    });
  },

  onShareAppMessage() {
    markSharedToday();
    return {
      title: '朋友圈九宫格 - 精选文案一键复制',
      desc: '朋友圈文案、九宫格切图、拼图配图，发圈素材一次搞定。',
      path: '/pages/index/index'
    };
  }
});
