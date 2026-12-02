// 首页逻辑：文案列表 + 九宫格切图 / 自由拼图 / 台词拼图 / 生日日历
const { request, BASE_URL } = require('../../utils/request');
const { markSharedToday, guardDownload } = require('../../utils/share-gate');

Page({
  data: {
    banners: [],
    currentBanner: 0,
    baseUrl: BASE_URL,
    hero: { cover: '/images/home/hero.jpg' },
    copyCategories: [],
    currentCopyCategory: '',
    displayCopyItems: [],
    momentsData: []
  },

  onLoad: function () {
    this._viewedIds = new Set();
    const cachedBanners = wx.getStorageSync('index_banners') || [];
    if (cachedBanners.length > 0) this.setData({ banners: cachedBanners });
    this.getMomentsData();
  },

  onUnload: function () {
    if (this._exposureObserver) {
      this._exposureObserver.disconnect();
      this._exposureObserver = null;
    }
  },

  onShow: function () {
    this.getBanners();
  },

  onPageScroll(e) {
    this._scrollTop = e.scrollTop;
  },

  onBannerChange(e) {
    this.setData({ currentBanner: e.detail ? e.detail.current : 0 });
  },

  scrollToCopywriting() {
    wx.createSelectorQuery().in(this).select('#copywriting').boundingClientRect((rect) => {
      if (rect) wx.pageScrollTo({ scrollTop: rect.top + (this._scrollTop || 0) - 20, duration: 300 });
    }).exec();
  },


  getMomentsData: async function () {
    try {
      const res = await request({ url: '/moments/publicList' });
      if (res.code !== 0) return;
      const list = (res.data && res.data.list) || [];
      if (!Array.isArray(list) || list.length === 0) return;

      const momentsData = list.map(entry => {
        const categoryName = typeof entry.category === 'object' ? entry.category.name : entry.category;
        const items = Array.isArray(entry.items) ? entry.items.map(item => {
          let images = [];
          try {
            images = typeof item.images === 'string' ? JSON.parse(item.images || '[]') : (item.images || []);
            images = images.map(img => {
              if (img.startsWith('http')) return img;
              const baseUrl = BASE_URL.replace(/\/$/, '');
              return `${baseUrl}/${img.replace(/^\//, '')}`;
            });
          } catch (e) {
            console.error('Parse images failed', e);
          }
          // 微信朋友圈最多展示 9 张图
          images = images.slice(0, 9);
          const text = String(item.text || '');
          return {
            ...item,
            images,
            // 单图默认样式，首屏即可见；后面按原图比例再校正
            singleImageStyle: 'width: 400rpx; height: 300rpx;',
            isExpanded: false,
            hasText: text.trim().length > 0,
            showExpandBtn: text.split(/\r\n|\r|\n/).length > 6 || text.length > 100,
            viewCount: Number(item.viewCount || item.readCount || item.views || 0),
            downloadCount: Number(item.downloadCount || item.downloads || 0)
          };
        }) : [];
        return { category: categoryName, items };
      });

      this.setData({
        momentsData,
        copyCategories: momentsData.map(t => t.category),
        currentCopyCategory: momentsData[0].category,
        displayCopyItems: momentsData[0].items
      }, () => {
        this.initExposureObserver();
        this.resolveSingleImageSizes();
      });
    } catch (err) {
      console.error('获取朋友圈文案失败', err);
    }
  },

  // 单图按原图比例校正宽高：横图限宽 400rpx、竖图限高 500rpx。
  // 必须在 setData 之后跑，用索引路径更新，避免异步回调拿到旧引用。
  resolveSingleImageSizes: function () {
    const momentsData = this.data.momentsData;
    momentsData.forEach((category, ci) => {
      category.items.forEach((item, ii) => {
        if (!item.images || item.images.length !== 1) return;
        wx.getImageInfo({
          src: item.images[0],
          success: (res) => {
            if (!res.width || !res.height) return;
            const ratio = res.width / res.height;
            let w, h;
            if (ratio >= 1) {
              w = 400;
              h = Math.round(400 / ratio);
            } else {
              h = 500;
              w = Math.round(500 * ratio);
            }
            const style = `width: ${w}rpx; height: ${h}rpx;`;
            const patch = {
              [`momentsData[${ci}].items[${ii}].singleImageStyle`]: style
            };
            // 当前展示的分类同步更新，切换分类后回调也能命中
            const currentIndex = momentsData.findIndex(t => t.category === this.data.currentCopyCategory);
            if (ci === currentIndex) {
              patch[`displayCopyItems[${ii}].singleImageStyle`] = style;
            }
            this.setData(patch);
          },
          fail: () => {
            // 保持默认的 400x300 占位，图片区域不会为空
          }
        });
      });
    });
  },

  selectCopyCategory(e) {
    const category = e.currentTarget.dataset.category;
    const categoryData = this.data.momentsData.find(t => t.category === category);
    this.setData({
      currentCopyCategory: category,
      displayCopyItems: categoryData ? categoryData.items : []
    }, () => this.initExposureObserver());
  },

  // 文案卡片曝光计一次阅读，同一条在一次会话内只计一次
  initExposureObserver: function () {
    if (!wx.createIntersectionObserver) return;
    if (this._exposureObserver) {
      this._exposureObserver.disconnect();
      this._exposureObserver = null;
    }
    this._exposureObserver = wx.createIntersectionObserver(this, { thresholds: [0.3] });
    this._exposureObserver.relativeToViewport().observe('.moments-item', (res) => {
      if (!res.intersectionRatio || res.intersectionRatio < 0.3) return;
      const id = res.dataset.id;
      if (!id || this._viewedIds.has(id)) return;
      this._viewedIds.add(id);
      this.reportCount(id, 'view');
    });
  },

  // 计数上报：静默请求，失败不打扰用户
  reportCount: function (id, type) {
    if (!id || !type) return;
    wx.request({
      url: BASE_URL.replace(/\/$/, '') + '/moments/count',
      method: 'POST',
      data: { id: id, type: type },
      header: { 'content-type': 'application/json' },
      success: (res) => {
        if (res && res.data && res.data.code === 0) {
          this.bumpCount(id, type === 'view' ? 'viewCount' : 'downloadCount');
        }
      },
      fail: () => {}
    });
  },

  // 本地即时 +1，用路径写法保持对象引用不变（避免影响单图比例回调）
  bumpCount: function (id, key) {
    const patch = {};
    const displayIndex = this.data.displayCopyItems.findIndex(it => String(it.id) === String(id));
    if (displayIndex !== -1) {
      patch[`displayCopyItems[${displayIndex}].${key}`] = (Number(this.data.displayCopyItems[displayIndex][key]) || 0) + 1;
    }
    this.data.momentsData.forEach((cat, ci) => {
      const ii = cat.items.findIndex(it => String(it.id) === String(id));
      if (ii !== -1) {
        patch[`momentsData[${ci}].items[${ii}].${key}`] = (Number(cat.items[ii][key]) || 0) + 1;
      }
    });
    if (Object.keys(patch).length) this.setData(patch);
  },

  toggleText(e) {
    const index = e.currentTarget.dataset.index;
    const items = this.data.displayCopyItems;
    const item = items[index];
    if (!item) return;
    const newItem = { ...item, isExpanded: !item.isExpanded };
    const updatedDisplayItems = [...items];
    updatedDisplayItems[index] = newItem;
    const momentsData = this.data.momentsData;
    const categoryIndex = momentsData.findIndex(c => c.category === this.data.currentCopyCategory);
    if (categoryIndex !== -1) momentsData[categoryIndex].items[index] = newItem;
    this.setData({ displayCopyItems: updatedDisplayItems, momentsData });
  },

  copyToClipboard(e) {
    const content = e.currentTarget.dataset.content;
    if (!content || !String(content).trim()) {
      wx.showToast({ title: '暂无可复制文案', icon: 'none' });
      return;
    }
    wx.setClipboardData({ data: content, success: () => wx.showToast({ title: '已复制，去发圈吧', icon: 'none' }) });
  },

  // 点击文案卡片进入详情页：一次拿齐正文 + 全部配图
  goToDetail(e) {
    const index = Number(e.currentTarget.dataset.index);
    const item = this.data.displayCopyItems[index];
    if (!item) return;
    const related = this.data.displayCopyItems
      .filter((it, i) => i !== index && it.hasText)
      .slice(0, 5);
    wx.navigateTo({
      url: '/pages/moments-detail/index',
      success: (res) => {
        res.eventChannel.emit('acceptDataFromOpener', { item, related });
      },
      fail: () => wx.showToast({ title: '页面打开失败', icon: 'none' })
    });
  },

  previewImage(e) {
    wx.previewImage({
      current: e.currentTarget.dataset.src,
      urls: e.currentTarget.dataset.urls
    });
  },

  async downloadAllImages(e) {
    const index = e.currentTarget.dataset.index;
    const item = this.data.displayCopyItems[index];
    if (!item || !item.images || item.images.length === 0) {
      wx.showToast({ title: '该条文案没有配套图片', icon: 'none' });
      return;
    }
    const allowed = await guardDownload();
    if (!allowed) return;
    this.downloadAllImagesInternal(index);
  },

  downloadAllImagesInternal(index) {
    const item = this.data.displayCopyItems[index];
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

  goToJiugongge() { wx.navigateTo({ url: '/pages/jiugongge/index' }); },
  goToPintu() { wx.navigateTo({ url: '/pages/pintu/index' }); },
  goToSubtitlePuzzle() { wx.navigateTo({ url: '/pages/subtitle-puzzle/index' }); },
  goToBirthdayCalendar() { wx.navigateTo({ url: '/pages/birthday-calendar/index' }); },

  getBanners: async function () {
    try {
      const res = await request({ url: '/banner/publicList' });
      if (res.code === 0 && Array.isArray(res.data && res.data.list)) {
        const banners = res.data.list.map(item => {
          if (item.url && !item.url.startsWith('http')) item.url = BASE_URL + '/' + item.url;
          return item;
        });
        this.setData({ banners });
        wx.setStorageSync('index_banners', banners);
      }
    } catch (err) {
      console.error('获取轮播图失败', err);
    }
  },

  getTabPageSet() {
    return new Set(['/pages/index/index', '/pages/my/index']);
  },

  normalizeMiniProgramPath(rawLink) {
    if (!rawLink || typeof rawLink !== 'string') return '';
    const trimmed = rawLink.trim();
    if (!trimmed) return '';
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  },

  isWechatArticleLink(link) {
    return /^https:\/\/mp\.weixin\.qq\.com\//i.test(link || '');
  },

  getPagePathOnly(link) {
    if (!link) return '';
    return link.split('?')[0].split('#')[0];
  },

  navigateByMiniProgramLink(link) {
    const normalized = this.normalizeMiniProgramPath(link);
    if (!normalized) return;
    if (/^https?:\/\//i.test(normalized)) {
      if (this.isWechatArticleLink(normalized)) {
        wx.navigateTo({
          url: `/pages/webview/index?url=${encodeURIComponent(normalized)}`,
          fail: () => wx.showToast({ title: '文章打开失败', icon: 'none' })
        });
        return;
      }
      wx.showToast({ title: '暂不支持该外链', icon: 'none' });
      return;
    }
    const pagePath = this.getPagePathOnly(normalized);
    if (this.getTabPageSet().has(pagePath)) {
      wx.switchTab({ url: pagePath, fail: () => wx.reLaunch({ url: pagePath }) });
      return;
    }
    wx.navigateTo({
      url: normalized,
      fail: () => wx.redirectTo({
        url: normalized,
        fail: () => wx.showToast({ title: '页面跳转失败', icon: 'none' })
      })
    });
  },

  // 图片 / 视频去水印：跳转外部小程序
  goToWatermark: function () {
    wx.navigateToMiniProgram({
      appId: 'wx239668ffaba0edfd',
      path: 'pages/index/index',
      fail(err) {
        console.error('跳转去水印小程序失败', err);
        wx.showToast({ title: '跳转失败', icon: 'none' });
      }
    });
  },

  onBannerTap: function (e) {
    const link = e.currentTarget.dataset.link;
    if (link) this.navigateByMiniProgramLink(link);
  },

  onShareAppMessage: function () {
    markSharedToday();
    return {
      title: '朋友圈九宫格 - 精选文案一键复制',
      desc: '朋友圈文案、九宫格切图、拼图配图，发圈素材一次搞定。',
      path: '/pages/index/index',
      imageUrl: '/images/icon/分享.svg'
    };
  },

  onShareTimeline: function () {
    markSharedToday();
    return {
      title: '朋友圈九宫格 - 发圈素材一次搞定',
      query: 'from=timeline',
      imageUrl: '/images/icon/分享.svg'
    };
  }
});
