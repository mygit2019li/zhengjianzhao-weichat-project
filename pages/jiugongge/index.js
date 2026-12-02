// pages/jiugongge/index.js
const { shapes, getShapeOutlineUrl } = require('../../utils/shapes.js');
const NSFW = require('../../utils/nsfw.js');
const { markSharedToday, guardDownload } = require('../../utils/share-gate');

Page({
    data: {
        // Image data
        imagePath: '',
        showSourceSheet: false,
        showGridSheet: false,
        showShapeSheet: false,
        currentGridLabel: '9宫格',
        currentShapeName: '默认',
        customMaskPath: '', // 自定义数字形状的动态遮罩路径
        imageWidth: 0,
        imageHeight: 0,

        // Crop Box State
        cropX: 0,
        cropY: 0,
        cropW: 0,
        cropH: 0,
        imageRect: { x: 0, y: 0, width: 0, height: 0 },

        // Preview size
        resultSize: 650, // rpx in WXML, but we use px in calculations

        // Grid configuration
        gridRows: 3,
        gridCols: 3,

        // Shape selection
        currentTab: 'shape', // 'shape' or 'grid'
        selectedShape: 'square',
        shapeList: [],
        allShapeList: [],

        // Grid presets
        gridList: [],
        selectedGridId: '3x3',
        maskStyle: '',
        showShapeHint: false,
        currentShapeName: '',
        showShapeOverlay: false,
        shapeOverlayUrl: '',

        // Modal
        showModal: false,
        pageSize: 20,
        currentPage: 1,
        hasMore: true,

        // Touch control
        isMovingBox: false,
        isResizingBox: false,
        activeCorner: '',
        startTouch: {},
        startCrop: {},
        fullMaskedImagePath: '', // Clean masked image for slicing
        shareImagePath: '', // Masked image with grid lines for sharing

    },

    onLoad(options) {
        this.initShapes();
        // Convert rpx to px
        const systemInfo = wx.getSystemInfoSync();
        const rpx2px = systemInfo.windowWidth / 750;
        const pixelRatio = systemInfo.pixelRatio;
        this.setData({
            resultSize: 650 * rpx2px,
            pixelRatio
        });
        // Enable share menu
        wx.showShareMenu({
            menus: ['shareTimeline']
        });

        if (options.imagePath) {
            const incomingPath = decodeURIComponent(options.imagePath);
            NSFW.checkAndAlert(incomingPath, true).then((isSafe) => {
                if (isSafe) this.initCropArea(incomingPath);
            });
        } else {
            this.initCropArea('/images/grid_default.png');
        }

    },

    // Initialize shape list
    initShapes() {
        const pageSize = this.data.pageSize;
        const shapeList = shapes.slice(0, pageSize);
        const hasMore = shapes.length > pageSize;

        const refinedGridList = [
            // 2宫格
            { id: '1x2', rows: 1, cols: 2, label: '2宫格-横' },
            { id: '2x1', rows: 2, cols: 1, label: '2宫格-竖' },
            // 3宫格
            { id: '1x3', rows: 1, cols: 3, label: '3宫格-横' },
            { id: '3x1', rows: 3, cols: 1, label: '3宫格-竖' },
            // 4宫格
            { id: '2x2', rows: 2, cols: 2, label: '4宫格' },
            // 6宫格
            { id: '2x3', rows: 3, cols: 2, label: '6宫格-竖' },
            { id: '3x2', rows: 2, cols: 3, label: '6宫格-横' },
            // 9宫格
            { id: '3x3', rows: 3, cols: 3, label: '9宫格' }
        ];

        this.setData({
            shapeList,
            allShapeList: shapes,
            hasMore,
            gridList: refinedGridList,
            selectedShape: 'square',
            gridRows: 3,
            gridCols: 3,
            selectedGridId: '3x3'
        });

        this.updateShape('square');
    },

    // Load more shapes (pagination)
    onScrollToLower() {
        if (!this.data.hasMore) return;

        const { shapeList, pageSize, currentPage } = this.data;
        const nextPage = currentPage + 1;
        const nextShapes = shapes.slice(0, nextPage * pageSize);
        const hasMore = shapes.length > nextShapes.length;

        this.setData({
            shapeList: nextShapes,
            currentPage: nextPage,
            hasMore
        });
    },

    // Update mask style for selected shape
    updateShape(shapeId) {
        const shape = shapes.find(s => s.id === shapeId);

        if (!shape) {
            this.setData({
                selectedShape: shapeId,
                maskStyle: '',
                showShapeOverlay: false,
                shapeOverlayUrl: '',
                currentShapeName: ''
            });
            return;
        }

        let maskStyle = '';
        let showShapeOverlay = false;
        let shapeOverlayUrl = '';

        // Apply different styles based on shape
        if (shapeId === 'square') {
            // Square: just border
            maskStyle = 'border: 1rpx solid #e0e0e0;';
        } else if (shapeId === 'circle') {
            // Circle: use border-radius (perfect support)
            maskStyle = 'border-radius: 50%; overflow: hidden;';
            } else if (shape.maskUrl) {
                // 预览只显示细线轮廓，不用切分遮罩（那张是白色不透明背景，会盖住图片）
                const outlineUrl = getShapeOutlineUrl(shapeId);
                if (outlineUrl) {
                    showShapeOverlay = true;
                    shapeOverlayUrl = outlineUrl;
                }
                maskStyle = '';
            }

        this.setData({
            selectedShape: shapeId,
            maskStyle: maskStyle,
            showShapeOverlay: showShapeOverlay,
            shapeOverlayUrl: shapeOverlayUrl,
            currentShapeName: shape.name || '',
            showShapeHint: false // Hide hint when showing overlay
        });
    },

    // Select shape from grid
    selectShape(e) {
        const shape = e.currentTarget.dataset.shape;
        if (shape === 'number') {
            this.askCustomNumber();
            return;
        }
        this.updateShape(shape);
        this.setData({ showShapeSheet: false });
    },

    // 自定义数字：输入数字后用 canvas 生成数字镂空的遮罩
    askCustomNumber() {
        wx.showModal({
            title: '自定义数字',
            editable: true,
            placeholderText: '输入 1-6 位数字，如 520',
            confirmText: '生成',
            success: (res) => {
                if (!res.confirm) return;
                const text = (res.content || '').replace(/\D/g, '').slice(0, 6);
                if (!text) {
                    wx.showToast({ title: '请输入数字', icon: 'none' });
                    return;
                }
                wx.showLoading({ title: '生成中...' });
                this.createNumberMask(text)
                    .then((path) => {
                        wx.hideLoading();
                        this.setData({
                            selectedShape: 'number',
                            maskStyle: '',
                            showShapeOverlay: false,
                            shapeOverlayUrl: '',
                            currentShapeName: `数字 ${text}`,
                            customMaskPath: path,
                            showShapeSheet: false
                        });
                    })
                    .catch((err) => {
                        wx.hideLoading();
                        console.error('Create number mask failed:', err);
                        wx.showToast({ title: '生成失败', icon: 'none' });
                    });
            }
        });
    },

    createNumberMask(text) {
        return new Promise((resolve, reject) => {
            const size = 636;
            const ctx = wx.createCanvasContext('numberMaskCanvas', this);
            // 白色不透明背景，数字区域用 destination-out 擦成透明
            ctx.setFillStyle('#ffffff');
            ctx.fillRect(0, 0, size, size);
            ctx.globalCompositeOperation = 'destination-out';
            ctx.setFillStyle('#000000');
            const fontSize = Math.min(400, Math.floor(720 / text.length));
            ctx.setFontSize(fontSize);
            ctx.setTextAlign('center');
            ctx.setTextBaseline('middle');
            ctx.fillText(text, size / 2, size / 2);
            ctx.draw(false, () => {
                wx.canvasToTempFilePath({
                    x: 0, y: 0,
                    width: size, height: size,
                    destWidth: size, destHeight: size,
                    canvasId: 'numberMaskCanvas',
                    fileType: 'png',
                    success: (res) => resolve(res.tempFilePath),
                    fail: reject
                }, this);
            });
        });
    },

    // Choose image from album（唤起统一来源弹窗）
    chooseImage() {
        this.setData({ showSourceSheet: true });
    },

    closeSourceSheet() {
        this.setData({ showSourceSheet: false });
    },

    // 宫格 / 形状 微弹窗开关
    openGridSheet() {
        this.setData({ showGridSheet: true });
    },
    closeGridSheet() {
        this.setData({ showGridSheet: false });
    },
    openShapeSheet() {
        this.setData({ showShapeSheet: true });
    },
    closeShapeSheet() {
        this.setData({ showShapeSheet: false });
    },

    // 统一弹窗选图完成（组件已做大小校验 + 鉴黄）
    onSourceChosen(e) {
        const path = (e.detail && e.detail.paths || [])[0];
        if (!path) return;
        this.setData({ showSourceSheet: false });
        this.initCropArea(path);
    },

    // Initialize crop area with selected image
    initCropArea(imagePath) {
        wx.getImageInfo({
            src: imagePath,
            success: (res) => {
                const imgWidth = res.width;
                const imgHeight = res.height;
                const resultSize = this.data.resultSize;

                // Calculate image display rect (aspectFit within resultSize x resultSize)
                const imgRatio = imgWidth / imgHeight;
                let displayWidth, displayHeight, displayX, displayY;

                if (imgRatio > 1) {
                    displayWidth = resultSize;
                    displayHeight = resultSize / imgRatio;
                } else {
                    displayHeight = resultSize;
                    displayWidth = resultSize * imgRatio;
                }

                displayX = (resultSize - displayWidth) / 2;
                displayY = (resultSize - displayHeight) / 2;

                const imageRect = {
                    x: displayX,
                    y: displayY,
                    width: displayWidth,
                    height: displayHeight
                };

                // Initialize crop box to be square and fit within imageRect
                const minSide = Math.min(displayWidth, displayHeight);
                // Make it slightly smaller than the image for a better UX initially
                const initialSize = minSide * 0.9;
                
                const cropW = initialSize;
                const cropH = initialSize;
                const cropX = displayX + (displayWidth - cropW) / 2;
                const cropY = displayY + (displayHeight - cropH) / 2;

                this.setData({
                    imagePath,
                    imageWidth: imgWidth,
                    imageHeight: imgHeight,
                    imageRect,
                    cropX,
                    cropY,
                    cropW,
                    cropH
                });
                
                // Also update the grid aspect ratio based on selectedGridId
                this.updateCropBoxRatio(this.data.gridRows, this.data.gridCols);
            },
            fail: (err) => {
                console.error('Get image info failed:', err);
                wx.showToast({
                    title: '加载图片失败',
                    icon: 'none'
                });
            }
        });
    },

    updateCropBoxRatio(rows, cols) {
        // Calculate new crop size based on grid ratio to maximize size within imageRect
        let targetRatio = cols / rows;
        const { imageRect } = this.data;
        
        // Start with the maximum possible width and height
        let newW = imageRect.width; // 100% of image width
        let newH = newW / targetRatio;

        // If height exceeds image height, constrain by height instead
        if (newH > imageRect.height) {
            newH = imageRect.height;
            newW = newH * targetRatio;
        }

        // Center it perfectly in the image rect
        let newX = imageRect.x + (imageRect.width - newW) / 2;
        let newY = imageRect.y + (imageRect.height - newH) / 2;

        this.setData({
            cropW: newW,
            cropH: newH,
            cropX: newX,
            cropY: newY
        });
    },

    // Grid Selection
    selectGrid(e) {
        const { id, rows, cols, label } = e.currentTarget.dataset;

        this.setData({
            gridRows: rows,
            gridCols: cols,
            selectedGridId: id,
            currentGridLabel: label || '',
            // When selecting a grid, we usually want the simple square cut
            selectedShape: 'square',
            currentShapeName: '默认',
            maskStyle: 'border: 1rpx solid #e0e0e0;',
            showShapeOverlay: false,
            showGridSheet: false
        });

        this.updateCropBoxRatio(rows, cols);
    },

    // Box movement handlers
    startBoxTouch(e) {
        if (e.touches.length === 1) {
            this.setData({
                isMovingBox: true,
                startTouch: {
                    x: e.touches[0].clientX,
                    y: e.touches[0].clientY
                },
                startCrop: {
                    x: this.data.cropX,
                    y: this.data.cropY
                }
            });
        }
    },

    onBoxMove(e) {
        if (this.data.isMovingBox && e.touches.length === 1) {
            const deltaX = e.touches[0].clientX - this.data.startTouch.x;
            const deltaY = e.touches[0].clientY - this.data.startTouch.y;

            let newX = this.data.startCrop.x + deltaX;
            let newY = this.data.startCrop.y + deltaY;

            // Constrain within imageRect
            const { imageRect, cropW, cropH } = this.data;
            if (newX < imageRect.x) newX = imageRect.x;
            if (newY < imageRect.y) newY = imageRect.y;
            if (newX + cropW > imageRect.x + imageRect.width) newX = imageRect.x + imageRect.width - cropW;
            if (newY + cropH > imageRect.y + imageRect.height) newY = imageRect.y + imageRect.height - cropH;

            this.setData({
                cropX: newX,
                cropY: newY
            });
        }
    },

    endBoxTouch() {
        this.setData({ isMovingBox: false });
    },

    // Corner Resize Handlers
    startResize(e) {
        if (e.touches.length !== 1) return;
        const corner = e.currentTarget.dataset.corner;
        this.setData({
            isResizingBox: true,
            activeCorner: corner,
            startTouch: { x: e.touches[0].clientX, y: e.touches[0].clientY },
            startCrop: {
                x: this.data.cropX,
                y: this.data.cropY,
                w: this.data.cropW,
                h: this.data.cropH
            }
        });
    },

    onResize(e) {
        if (!this.data.isResizingBox || e.touches.length !== 1) return;
        
        const touch = e.touches[0];
        const dx = touch.clientX - this.data.startTouch.x;
        const dy = touch.clientY - this.data.startTouch.y;
        
        let { x, y, w, h } = this.data.startCrop;
        const { imageRect, gridRows, gridCols } = this.data;
        const targetRatio = gridCols / gridRows;
        const minSize = 50;
        
        // We will calculate the new intended width/height, then apply ratio, then constrain
        let newX = x, newY = y, newW = w, newH = h;
        
        // Let's determine dominant axis for resize based on movement
        // To maintain aspect ratio, we can just use dx or dy to drive both
        
        switch (this.data.activeCorner) {
            case 'tl':
                newW = w - dx;
                newH = newW / targetRatio;
                newX = x + w - newW;
                newY = y + h - newH;
                break;
            case 'tr':
                newW = w + dx;
                newH = newW / targetRatio;
                newY = y + h - newH;
                break;
            case 'bl':
                newW = w - dx;
                newH = newW / targetRatio;
                newX = x + w - newW;
                break;
            case 'br':
                newW = w + dx;
                newH = newW / targetRatio;
                break;
        }

        // Constrain min size
        if (newW < minSize || newH < minSize) {
            return; // ignore this move if it makes it too small
        }

        // Constrain bounds
        if (newX < imageRect.x) {
            newX = imageRect.x;
            newW = x + w - newX;
            newH = newW / targetRatio;
            if (this.data.activeCorner === 'tl' || this.data.activeCorner === 'tr') {
                newY = y + h - newH;
            }
        }
        if (newY < imageRect.y) {
            newY = imageRect.y;
            newH = y + h - newY;
            newW = newH * targetRatio;
            if (this.data.activeCorner === 'tl' || this.data.activeCorner === 'bl') {
                newX = x + w - newW;
            }
        }
        if (newX + newW > imageRect.x + imageRect.width) {
            newW = imageRect.x + imageRect.width - newX;
            newH = newW / targetRatio;
            if (this.data.activeCorner === 'tl' || this.data.activeCorner === 'tr') {
                newY = y + h - newH;
            }
        }
        if (newY + newH > imageRect.y + imageRect.height) {
            newH = imageRect.y + imageRect.height - newY;
            newW = newH * targetRatio;
            if (this.data.activeCorner === 'tl' || this.data.activeCorner === 'bl') {
                newX = x + w - newW;
            }
        }
        
        this.setData({
            cropX: newX,
            cropY: newY,
            cropW: newW,
            cropH: newH
        });
    },

    endResize() {
        this.setData({ isResizingBox: false, activeCorner: '' });
    },

    // Save images to album
    async saveImages() {
        if (!this.data.imagePath) {
            wx.showToast({
                title: '请先选择图片',
                icon: 'none'
            });
            return;
        }

        const allowed = await guardDownload();
        if (!allowed) return;

        wx.showLoading({ title: '生成中...' });

        this.generateGridImages()
            .then(imagePaths => {
                wx.hideLoading();
                return this.saveToAlbum(imagePaths);
            })
            .catch(err => {
                wx.hideLoading();
                console.error('Generate images failed:', err);
                wx.showToast({
                    title: '生成图片失败',
                    icon: 'none'
                });
            });
    },

    // Generate grid images
    generateGridImages() {
        return new Promise((resolve, reject) => {
            const { imagePath, cropX, cropY, cropW, cropH, imageRect, imageWidth, imageHeight, selectedShape, gridRows, gridCols } = this.data;
            
            const scaleX = imageWidth / imageRect.width;
            const scaleY = imageHeight / imageRect.height;
            const sourceX = (cropX - imageRect.x) * scaleX;
            const sourceY = (cropY - imageRect.y) * scaleY;
            const sourceW = cropW * scaleX;
            const sourceH = cropH * scaleY;

            // Output size: use original image resolution for the cropped area, capped at 1080 to prevent memory issues
            let destW = sourceW;
            let destH = sourceH;
            const maxDest = 1080;
            if (destW > maxDest || destH > maxDest) {
                const ratio = Math.min(maxDest / destW, maxDest / destH);
                destW *= ratio;
                destH *= ratio;
            }

            const cellWidth = destW / gridCols;
            const cellHeight = destH / gridRows;
            const imagePaths = [];

            // Create canvas context  
            const ctx = wx.createCanvasContext('gridCanvas', this);

            // Step 1: Draw the full image with mask applied
            const drawFullImage = () => {
                return new Promise((resolveImg, rejectImg) => {
                    const shape = shapes.find(s => s.id === selectedShape);

                    const proceedToDraw = (maskImagePath = null) => {
                        // Clear canvas
                        ctx.clearRect(0, 0, destW, destH);

                        // Draw the cropped area
                        ctx.drawImage(
                            imagePath,
                            sourceX, sourceY, sourceW, sourceH,
                            0, 0, destW, destH
                        );

                        // Apply mask to the ENTIRE image if not square
                        if (selectedShape !== 'square') {
                            ctx.save();

                            if (selectedShape === 'circle') {
                                ctx.globalCompositeOperation = 'destination-out';
                                ctx.setFillStyle('#000000');
                                ctx.beginPath();
                                ctx.rect(0, 0, destW, destH);
                                ctx.arc(destW / 2, destH / 2, Math.min(destW, destH) / 2, 0, 2 * Math.PI, true);
                                ctx.fill();
                            } else if (maskImagePath) {
                                ctx.globalCompositeOperation = 'destination-out';
                                ctx.drawImage(maskImagePath, 0, 0, destW, destH);
                            }

                            ctx.restore();
                            ctx.globalCompositeOperation = 'source-over';

                            // Add white background underneath
                            ctx.globalCompositeOperation = 'destination-over';
                            ctx.setFillStyle('#ffffff');
                            ctx.fillRect(0, 0, destW, destH);
                            ctx.globalCompositeOperation = 'source-over';
                        }

                        // Draw and export the full image
                        ctx.draw(false, () => {
                            wx.canvasToTempFilePath({
                                x: 0, y: 0,
                                width: destW, height: destH,
                                destWidth: destW, destHeight: destH,
                                canvasId: 'gridCanvas',
                                fileType: 'png',
                                success: (res) => {
                                    this.setData({ fullMaskedImagePath: res.tempFilePath });

                                    // Step 1.5: Draw grid lines on top for the share preview
                                    this.drawGridLines(ctx, destW, destH, gridRows, gridCols);

                                    ctx.draw(true, () => {
                                        wx.canvasToTempFilePath({
                                            x: 0, y: 0,
                                            width: destW, height: destH,
                                            destWidth: destW, destHeight: destH,
                                            canvasId: 'gridCanvas',
                                            fileType: 'png',
                                            success: (resShare) => {
                                                this.setData({ shareImagePath: resShare.tempFilePath });
                                                resolveImg(res.tempFilePath);
                                            },
                                            fail: rejectImg
                                        }, this);
                                    });
                                },
                                fail: rejectImg
                            }, this);
                        });
                    };

                    // Mask 来源：自定义数字用运行时生成的临时文件，本地形状直接用项目内资源，远程形状下载
                    const maskUrl = shape && shape.maskUrl;
                    const customMask = this.data.customMaskPath;
                    if (selectedShape === 'number' && customMask) {
                        proceedToDraw(customMask);
                    } else if (selectedShape !== 'square' && selectedShape !== 'circle' && maskUrl && maskUrl.charAt(0) === '/') {
                        proceedToDraw(maskUrl);
                    } else if (selectedShape !== 'square' && selectedShape !== 'circle' && maskUrl) {
                        wx.downloadFile({
                            url: maskUrl,
                            success: (res) => {
                                if (res.statusCode === 200) {
                                    proceedToDraw(res.tempFilePath);
                                } else {
                                    console.error('Mask download failed status:', res.statusCode);
                                    proceedToDraw(null);
                                }
                            },
                            fail: (err) => {
                                console.error('Mask download failed:', err);
                                proceedToDraw(null);
                            }
                        });
                    } else {
                        // No external mask needed (square or circle)
                        proceedToDraw(null);
                    }
                });
            };

            // Step 2: Slice the full masked image into cells
            const sliceIntoGrid = (fullImagePath) => {
                const tasks = [];
                for (let row = 0; row < gridRows; row++) {
                    for (let col = 0; col < gridCols; col++) {
                        tasks.push({ row, col });
                    }
                }

                const processNext = (index = 0) => {
                    if (index >= tasks.length) {
                        resolve(imagePaths);
                        return;
                    }

                    const { row, col } = tasks[index];
                    this.sliceCell(ctx, fullImagePath, row, col, cellWidth, cellHeight)
                        .then(path => {
                            imagePaths.push(path);
                            processNext(index + 1);
                        })
                        .catch(reject);
                };

                processNext();
            };

            // Execute: draw full image then slice
            drawFullImage()
                .then(sliceIntoGrid)
                .catch(reject);
        });
    },

    // New helper to draw grid lines on canvas for sharing
    drawGridLines(ctx, w, h, rows, cols) {
        ctx.setStrokeStyle('rgba(255, 255, 255, 0.6)');
        ctx.setLineWidth(2);

        // Horizontal lines
        for (let i = 1; i < rows; i++) {
            const y = (i / rows) * h;
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(w, y);
            ctx.stroke();
        }

        // Vertical lines
        for (let i = 1; i < cols; i++) {
            const x = (i / cols) * w;
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, h);
            ctx.stroke();
        }
    },

    // Helper to slice one cell from the full image
    sliceCell(ctx, fullImagePath, row, col, cellWidth, cellHeight) {
        return new Promise((resolve, reject) => {
            // Clear canvas
            ctx.clearRect(0, 0, cellWidth, cellHeight);

            const sx = col * cellWidth;
            const sy = row * cellHeight;

            // Draw the slice
            ctx.drawImage(
                fullImagePath,
                sx, sy, cellWidth, cellHeight,
                0, 0, cellWidth, cellHeight
            );

            ctx.draw(false, () => {
                wx.canvasToTempFilePath({
                    x: 0,
                    y: 0,
                    width: cellWidth,
                    height: cellHeight,
                    destWidth: cellWidth,
                    destHeight: cellHeight,
                    canvasId: 'gridCanvas',
                    fileType: 'png',
                    success: (res) => {
                        resolve(res.tempFilePath);
                    },
                    fail: reject
                }, this);
            });
        });
    },

    // Save images to album
    saveToAlbum(imagePaths) {
        return new Promise((resolve, reject) => {
            // Check permission first
            wx.getSetting({
                success: (res) => {
                    if (!res.authSetting['scope.writePhotosAlbum']) {
                        wx.authorize({
                            scope: 'scope.writePhotosAlbum',
                            success: () => {
                                this.saveImagesSequentially(imagePaths).then(resolve).catch(reject);
                            },
                            fail: () => {
                                this.showAuthModal();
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

    // Save images one by one
    saveImagesSequentially(imagePaths) {
        return new Promise((resolve, reject) => {
            let savedCount = 0;
            const saveNext = (index = 0) => {
                if (index >= imagePaths.length) {
                    wx.showToast({
                        title: `已保存${savedCount}张图片`,
                        icon: 'success'
                    });
                    resolve();
                    return;
                }

                const filePath = imagePaths[index];
                const proceedToSave = (localPath) => {
                    wx.saveImageToPhotosAlbum({
                        filePath: localPath,
                        success: () => {
                            savedCount++;
                            saveNext(index + 1);
                        },
                        fail: (err) => {
                            console.error('Save image failed:', err);
                            saveNext(index + 1); // Continue even if one fails
                        }
                    });
                };

                if (filePath.startsWith('http')) {
                    wx.downloadFile({
                        url: filePath,
                        success: (res) => {
                            if (res.statusCode === 200) {
                                proceedToSave(res.tempFilePath);
                            } else {
                                console.error('Download failed status:', res.statusCode);
                                saveNext(index + 1);
                            }
                        },
                        fail: (err) => {
                            console.error('Download failed:', err);
                            saveNext(index + 1);
                        }
                    });
                } else {
                    proceedToSave(filePath);
                }
            };

            saveNext();
        });
    },

    showAuthModal() {
        wx.showModal({
            title: '需要相册权限',
            content: '请在设置中开启相册权限',
            confirmText: '去设置',
            success: (res) => {
                if (res.confirm) {
                    wx.openSetting();
                }
            }
        });
    },

    shareGrid() {
        if (!this.data.imagePath) {
            wx.showToast({ title: '请先选择图片', icon: 'none' });
            return;
        }

        // If already generated, show menu directly
        if (this.data.shareImagePath) {
            this.doShowShareMenu();
            return;
        }

        // Otherwise generate first
        wx.showLoading({ title: '正在准备...' });
        this.generateGridImages()
            .then(() => {
                wx.hideLoading();
                this.doShowShareMenu();
            })
            .catch(err => {
                wx.hideLoading();
                console.error('Prepare share failed:', err);
                wx.showToast({ title: '准备分享失败', icon: 'none' });
            });
    },

    doShowShareMenu() {
        wx.showShareImageMenu({
            path: this.data.shareImagePath,
            success: () => markSharedToday(),
            fail: (err) => {
                // If user cancels, it often fails with a "cancel" message, which we can ignore
                if (err.errMsg && err.errMsg.indexOf('cancel') === -1) {
                    console.error('Share menu error:', err);
                }
            }
        });
    },

    onShareTimeline() {
        markSharedToday();
        return {
            title: '切多宫格图，让你的朋友圈更精彩！',
            query: '',
            imageUrl: this.data.shareImagePath || ''
        }
    }
});
