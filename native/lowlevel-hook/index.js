'use strict';

// Wrapper nạp addon đã build. Ném nếu không có .node -> facade (native-hook.js)
// bắt lỗi và chuyển sang chế độ suy biến (available:false).
const path = require('path');

// node-gyp build ra build/Release/lowlevel_hook.node
module.exports = require(path.join(__dirname, 'build', 'Release', 'lowlevel_hook.node'));
